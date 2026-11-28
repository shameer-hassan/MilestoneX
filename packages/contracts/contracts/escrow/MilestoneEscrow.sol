// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

import {Address} from "@openzeppelin/contracts/utils/Address.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {GovernedModule} from "../base/GovernedModule.sol";
import {IEscrowGovernance} from "../interfaces/IEscrowGovernance.sol";
import {IProjectRegistry} from "../interfaces/IProjectRegistry.sol";
import {IMilestoneEscrow} from "../interfaces/IMilestoneEscrow.sol";
import {IDisputeResolver} from "../interfaces/IDisputeResolver.sol";
import {
    AgreementStatus,
    MilestoneStatus,
    CreditReason,
    AgreementView,
    MilestoneView,
    AGREEMENT_LEVEL
} from "../types/MilestoneXTypes.sol";

/// @title MilestoneEscrow
/// @notice The only ETH-holding MilestoneX module: exact deposits, the milestone state machine (SRS §6),
///         per-agreement accounting, pull-based claims, cancellation refunds and dispute settlement.
/// @dev Security model (docs/SECURITY_DESIGN.md):
///      - ETH leaves only via `claim`/`claimTo` (beneficiary-initiated) and `sweepSurplus` (surplus only).
///      - Every credit goes through `_credit` with an explicit CreditReason (INV-06).
///      - CEI + `nonReentrant` on every state-changing entry point (INV-12).
///      - No receive()/fallback(), so plain ETH transfers revert (INV-15).
///      - Claims are never paused (INV-14).
///      D3 OPTIMIZED (DEC-C24/C25): transient-storage reentrancy guard (OPT-2, EIP-1153) and packed structs
///      (OPT-1). Terms are still read from the registry on every operation (OPT-4 measured and rejected, DEC-C26).
contract MilestoneEscrow is IMilestoneEscrow, GovernedModule, ReentrancyGuardTransient {
    /// @dev Packed per-agreement accounting: 2 slots (D2 baseline: 5). Bounds (OPT-1): funded is 0 or the
    ///      agreement's totalAmount, which the registry caps at type(uint128).max; released and refunded are sums of
    ///      credits out of `funded` and never exceed it (INV-02), so all three fit uint128. settledCount <= 20.
    struct AgreementAccount {
        // slot 0
        uint128 funded; // 0 or totalAmount
        uint128 released; // credited to the recipient
        // slot 1: 16 + 1 + 1 bytes
        uint128 refunded; // credited to the funder (including a cancellation refund)
        uint8 settledCount; // milestones in a terminal state (<= MAX_MILESTONES)
        bool cancelRefunded;
    }

    /// @dev Packed per-milestone escrow state: 2 slots (D2 baseline: 4). `Pending` is the zero value.
    ///      lastActionAt is a block timestamp (< 2^64); submissionCount uses checked uint32 arithmetic.
    struct MilestoneState {
        // slot 0: 1 + 8 + 4 bytes
        MilestoneStatus status;
        uint64 lastActionAt; // submittedAt while Submitted, rejectedAt while Rejected, disputedAt while Disputed
        uint32 submissionCount;
        // slot 1
        bytes32 evidenceHash; // latest submission commitment
    }

    /// @inheritdoc IMilestoneEscrow
    IProjectRegistry public immutable registry;
    /// @inheritdoc IMilestoneEscrow
    address public disputeResolver;
    /// @inheritdoc IMilestoneEscrow
    uint256 public totalLiabilities;
    /// @inheritdoc IMilestoneEscrow
    mapping(uint256 agreementId => mapping(address account => uint256 amount)) public claimable;

    mapping(uint256 agreementId => AgreementAccount) internal _accounts;
    mapping(uint256 agreementId => mapping(uint256 milestoneId => MilestoneState)) internal _milestoneStates;

    /// @param governance_ The shared EscrowGovernance instance.
    /// @param registry_ The ProjectRegistry holding the agreement terms.
    constructor(IEscrowGovernance governance_, IProjectRegistry registry_) GovernedModule(governance_) {
        if (address(registry_) == address(0)) revert ZeroAddress();
        registry = registry_;
    }

    /// @dev Restricts dispute hooks to the wired DisputeResolver.
    modifier onlyResolver() {
        if (disputeResolver == address(0)) revert ResolverNotSet();
        if (msg.sender != disputeResolver) revert CallerNotResolver(msg.sender);
        _;
    }

    // ============================================================================================ funding

    /// @notice Deposit exactly the agreement's total amount (one payment, once) before its activation deadline.
    /// @dev Funder only; agreement must be Proposed or Accepted. Moves the registry to Funded or Active.
    /// @param agreementId The agreement to fund.
    function fund(uint256 agreementId) external payable whenProtocolNotPaused nonReentrant {
        AgreementView memory a = registry.getAgreement(agreementId);
        if (msg.sender != a.funder) revert NotFunder(msg.sender);
        AgreementAccount storage acct = _accounts[agreementId];
        if (acct.funded != 0) revert AlreadyFunded(agreementId);
        if (a.status != AgreementStatus.Proposed && a.status != AgreementStatus.Accepted) {
            revert InvalidAgreementStatus(agreementId, a.status);
        }
        if (block.timestamp > a.activationDeadline) revert ActivationDeadlinePassed(a.activationDeadline);
        if (msg.value != a.totalAmount) revert IncorrectFundingAmount(a.totalAmount, msg.value);

        acct.funded = uint128(msg.value); // msg.value == totalAmount <= type(uint128).max (registry bound)
        totalLiabilities += msg.value;
        emit EscrowFunded(agreementId, msg.sender, msg.value);

        registry.onEscrowFunded(agreementId); // trusted, wired module; makes no calls back into the escrow
    }

    /// @notice Credit the full deposit of a cancelled (or expired) funded agreement back to its funder.
    /// @dev Permissionless; funds can only go to the funder. At most once per agreement (INV-17).
    /// @param agreementId The cancelled agreement.
    function refundCancelledAgreement(uint256 agreementId) external whenProtocolNotPaused nonReentrant {
        AgreementView memory a = registry.getAgreement(agreementId);
        if (a.status != AgreementStatus.Cancelled) revert NotCancelled(agreementId);
        AgreementAccount storage acct = _accounts[agreementId];
        if (acct.funded == 0) revert NothingToRefund(agreementId);
        if (acct.cancelRefunded) revert AlreadyRefunded(agreementId);

        acct.cancelRefunded = true;
        _credit(agreementId, AGREEMENT_LEVEL, a, false, acct.funded, CreditReason.CancellationRefund);
    }

    // ============================================================================================ milestones

    /// @notice Recipient commits evidence for a Pending or Rejected milestone, on or before its due date.
    /// @param agreementId The Active agreement.
    /// @param milestoneId Milestone index (0-based).
    /// @param evidenceHash keccak256 of the pinned evidence manifest bytes (ADR-021); must be non-zero.
    /// @param evidenceURI `ipfs://<manifest CID>` (emitted only, never stored).
    function submitMilestone(
        uint256 agreementId,
        uint256 milestoneId,
        bytes32 evidenceHash,
        string calldata evidenceURI
    ) external whenProtocolNotPaused nonReentrant {
        AgreementView memory a = _loadActive(agreementId, milestoneId);
        if (msg.sender != a.recipient) revert NotRecipient(msg.sender);
        if (evidenceHash == bytes32(0)) revert EmptyCommitment();
        MilestoneState storage m = _milestoneStates[agreementId][milestoneId];
        if (m.status != MilestoneStatus.Pending && m.status != MilestoneStatus.Rejected) {
            revert InvalidMilestoneStatus(agreementId, milestoneId, m.status);
        }
        (, uint64 dueDate) = registry.getMilestoneTerms(agreementId, milestoneId);
        if (block.timestamp > dueDate) revert DeadlinePassed(dueDate);

        uint32 submissionCount = m.submissionCount + 1;
        m.status = MilestoneStatus.Submitted;
        m.lastActionAt = uint64(block.timestamp);
        m.submissionCount = submissionCount;
        m.evidenceHash = evidenceHash;
        emit MilestoneSubmitted(agreementId, milestoneId, msg.sender, evidenceHash, evidenceURI, submissionCount);
    }

    /// @notice Approver accepts a Submitted milestone; its amount is credited to the recipient.
    /// @dev Allowed at any time while Submitted (even after the review window, with the same outcome).
    /// @param agreementId The Active agreement.
    /// @param milestoneId Milestone index (0-based).
    function approveMilestone(uint256 agreementId, uint256 milestoneId) external whenProtocolNotPaused nonReentrant {
        AgreementView memory a = _loadActive(agreementId, milestoneId);
        if (msg.sender != a.approver) revert NotApprover(msg.sender);
        MilestoneState storage m = _requireStatus(agreementId, milestoneId, MilestoneStatus.Submitted);
        _approve(agreementId, milestoneId, a, m, false);
    }

    /// @notice Approver rejects a Submitted milestone strictly inside the review window.
    /// @param agreementId The Active agreement.
    /// @param milestoneId Milestone index (0-based).
    /// @param reasonHash keccak256 of the pinned rejection-reason manifest (non-zero).
    /// @param reasonURI `ipfs://<CID>` of the reason manifest (emitted only).
    function rejectMilestone(uint256 agreementId, uint256 milestoneId, bytes32 reasonHash, string calldata reasonURI)
        external
        whenProtocolNotPaused
        nonReentrant
    {
        AgreementView memory a = _loadActive(agreementId, milestoneId);
        if (msg.sender != a.approver) revert NotApprover(msg.sender);
        MilestoneState storage m = _requireStatus(agreementId, milestoneId, MilestoneStatus.Submitted);
        if (reasonHash == bytes32(0)) revert EmptyCommitment();
        uint256 reviewEnd = uint256(m.lastActionAt) + a.reviewWindow;
        if (block.timestamp >= reviewEnd) revert ReviewWindowClosed(reviewEnd);

        m.status = MilestoneStatus.Rejected;
        m.lastActionAt = uint64(block.timestamp);
        emit MilestoneRejected(agreementId, milestoneId, msg.sender, reasonHash, reasonURI);
    }

    /// @notice Anyone finalizes approval of a Submitted milestone once the review window has elapsed
    ///         (approver silence counts as approval; SRS §7.3, DEC-C05).
    /// @param agreementId The Active agreement.
    /// @param milestoneId Milestone index (0-based).
    function approveAfterReviewTimeout(uint256 agreementId, uint256 milestoneId)
        external
        whenProtocolNotPaused
        nonReentrant
    {
        AgreementView memory a = _loadActive(agreementId, milestoneId);
        MilestoneState storage m = _requireStatus(agreementId, milestoneId, MilestoneStatus.Submitted);
        uint256 reviewEnd = uint256(m.lastActionAt) + a.reviewWindow;
        if (block.timestamp < reviewEnd) revert ReviewWindowOpen(reviewEnd);
        _requireTimeoutsEnabled();
        _approve(agreementId, milestoneId, a, m, true);
    }

    /// @notice Funder reclaims a milestone that was not delivered by its due date (Pending), or whose rejection was
    ///         neither resubmitted before the due date nor disputed within the dispute window (Rejected).
    /// @param agreementId The Active agreement.
    /// @param milestoneId Milestone index (0-based).
    function reclaimExpiredMilestone(uint256 agreementId, uint256 milestoneId)
        external
        whenProtocolNotPaused
        nonReentrant
    {
        AgreementView memory a = _loadActive(agreementId, milestoneId);
        if (msg.sender != a.funder) revert NotFunder(msg.sender);
        MilestoneState storage m = _milestoneStates[agreementId][milestoneId];
        MilestoneStatus status = m.status;
        if (status != MilestoneStatus.Pending && status != MilestoneStatus.Rejected) {
            revert InvalidMilestoneStatus(agreementId, milestoneId, status);
        }
        (uint256 amount, uint64 dueDate) = registry.getMilestoneTerms(agreementId, milestoneId);
        if (block.timestamp <= dueDate) revert DeadlineNotReached(dueDate);
        if (status == MilestoneStatus.Rejected) {
            uint256 disputeEnd = uint256(m.lastActionAt) + a.disputeWindow;
            if (block.timestamp < disputeEnd) revert DisputeWindowOpen(disputeEnd);
        }
        _requireTimeoutsEnabled();

        m.status = MilestoneStatus.Refunded;
        emit MilestoneRefunded(agreementId, milestoneId, msg.sender, amount);
        _credit(agreementId, milestoneId, a, false, amount, CreditReason.DeadlineRefund);
        _afterSettlement(agreementId, a.milestoneCount);
    }

    // ============================================================================================ withdrawals

    /// @notice Withdraw the caller's whole claimable balance for `agreementId` to the caller.
    /// @dev Never paused. CEI + nonReentrant. Emits PaymentClaimed (recipient) or RefundClaimed (funder).
    /// @param agreementId The agreement whose balance is withdrawn.
    /// @return amount The amount sent.
    function claim(uint256 agreementId) external nonReentrant returns (uint256 amount) {
        return _claim(agreementId, payable(msg.sender));
    }

    /// @notice Withdraw the caller's whole claimable balance for `agreementId` to another address `to`
    ///         (for example, when the caller's own address cannot receive ETH).
    /// @param agreementId The agreement whose balance is withdrawn.
    /// @param to Destination of the ETH (non-zero).
    /// @return amount The amount sent.
    function claimTo(uint256 agreementId, address payable to) external nonReentrant returns (uint256 amount) {
        if (to == address(0)) revert ZeroAddress();
        return _claim(agreementId, to);
    }

    // ============================================================================================ resolver hooks

    /// @notice Resolver hook: freeze a milestone into Disputed after checking the opener's right and window.
    /// @dev Funder may dispute a Submitted milestone before the review window ends; recipient may dispute a
    ///      Rejected milestone before the dispute window ends.
    /// @param agreementId The Active agreement.
    /// @param milestoneId Milestone index (0-based).
    /// @param opener The party that called DisputeResolver.openDispute.
    /// @return amount The milestone amount at stake.
    function markDisputed(uint256 agreementId, uint256 milestoneId, address opener)
        external
        onlyResolver
        nonReentrant
        returns (uint256 amount)
    {
        AgreementView memory a = _loadActive(agreementId, milestoneId);
        MilestoneState storage m = _milestoneStates[agreementId][milestoneId];
        MilestoneStatus status = m.status;
        if (status == MilestoneStatus.Submitted) {
            if (opener != a.funder) revert NotFunder(opener);
            uint256 reviewEnd = uint256(m.lastActionAt) + a.reviewWindow;
            if (block.timestamp >= reviewEnd) revert ReviewWindowClosed(reviewEnd);
        } else if (status == MilestoneStatus.Rejected) {
            if (opener != a.recipient) revert NotRecipient(opener);
            uint256 disputeEnd = uint256(m.lastActionAt) + a.disputeWindow;
            if (block.timestamp >= disputeEnd) revert DisputeWindowClosed(disputeEnd);
        } else {
            revert InvalidMilestoneStatus(agreementId, milestoneId, status);
        }
        (amount,) = registry.getMilestoneTerms(agreementId, milestoneId);
        m.status = MilestoneStatus.Disputed;
        m.lastActionAt = uint64(block.timestamp);
        emit MilestoneDisputed(agreementId, milestoneId, opener);
    }

    /// @notice Resolver hook: settle a Disputed milestone; `toRecipient + toFunder` must equal its amount exactly.
    /// @param agreementId The Active agreement.
    /// @param milestoneId Milestone index (0-based).
    /// @param toRecipient Wei credited to the recipient.
    /// @param toFunder Wei credited to the funder.
    /// @param byTimeout True when settled by the arbitration-timeout split.
    function settleDispute(
        uint256 agreementId,
        uint256 milestoneId,
        uint256 toRecipient,
        uint256 toFunder,
        bool byTimeout
    ) external onlyResolver nonReentrant {
        AgreementView memory a = _loadActive(agreementId, milestoneId);
        MilestoneState storage m = _requireStatus(agreementId, milestoneId, MilestoneStatus.Disputed);
        (uint256 amount,) = registry.getMilestoneTerms(agreementId, milestoneId);
        if (toRecipient > amount || toFunder != amount - toRecipient) {
            revert InvalidSettlement(toRecipient, toFunder, amount);
        }

        m.status = MilestoneStatus.Resolved;
        emit MilestoneSettled(agreementId, milestoneId, toRecipient, toFunder, byTimeout);
        CreditReason reason = byTimeout ? CreditReason.ArbitrationTimeout : CreditReason.ArbitrationRuling;
        if (toRecipient != 0) _credit(agreementId, milestoneId, a, true, toRecipient, reason);
        if (toFunder != 0) _credit(agreementId, milestoneId, a, false, toFunder, reason);
        _afterSettlement(agreementId, a.milestoneCount);
    }

    // ============================================================================================ admin

    /// @notice One-time wiring of the DisputeResolver allowed to call the dispute hooks.
    /// @dev Only DEFAULT_ADMIN_ROLE. Checks the resolver points at this escrow, the same registry and governance.
    /// @param resolver The DisputeResolver deployed for this escrow.
    function setDisputeResolver(address resolver) external onlyGovernanceRole(GOVERNANCE_ADMIN_ROLE) {
        if (resolver == address(0)) revert ZeroAddress();
        if (disputeResolver != address(0)) revert ResolverAlreadySet();
        if (
            address(IDisputeResolver(resolver).escrow()) != address(this)
                || address(IDisputeResolver(resolver).registry()) != address(registry)
                || address(GovernedModule(resolver).governance()) != address(governance)
        ) revert ModuleMismatch();
        disputeResolver = resolver;
        emit DisputeResolverSet(resolver);
    }

    /// @notice Send ETH held above recorded liabilities (force-sent ETH) to `to`. User funds are untouchable.
    /// @dev Only DEFAULT_ADMIN_ROLE. Amount = balance − totalLiabilities (INV-13, INV-15).
    /// @param to Destination of the surplus (non-zero).
    /// @return amount The surplus sent.
    function sweepSurplus(address payable to)
        external
        onlyGovernanceRole(GOVERNANCE_ADMIN_ROLE)
        nonReentrant
        returns (uint256 amount)
    {
        if (to == address(0)) revert ZeroAddress();
        uint256 balance = address(this).balance;
        if (balance <= totalLiabilities) revert NoSurplus();
        amount = balance - totalLiabilities;
        emit SurplusSwept(to, amount);
        Address.sendValue(to, amount);
    }

    // ============================================================================================ views

    /// @notice Milestone terms plus escrow state.
    function getMilestone(uint256 agreementId, uint256 milestoneId) external view returns (MilestoneView memory v) {
        (uint256 amount, uint64 dueDate) = registry.getMilestoneTerms(agreementId, milestoneId);
        MilestoneState storage m = _milestoneStates[agreementId][milestoneId];
        v.amount = amount;
        v.dueDate = dueDate;
        v.status = m.status;
        v.lastActionAt = m.lastActionAt;
        v.submissionCount = m.submissionCount;
        v.evidenceHash = m.evidenceHash;
    }

    /// @notice Per-agreement accounting.
    function getAccount(uint256 agreementId)
        external
        view
        returns (uint256 funded, uint256 released, uint256 refunded, uint8 settledCount, bool cancelRefunded)
    {
        AgreementAccount storage acct = _accounts[agreementId];
        return (acct.funded, acct.released, acct.refunded, acct.settledCount, acct.cancelRefunded);
    }

    /// @notice Funds still locked in an agreement (funded − released − refunded).
    function lockedOf(uint256 agreementId) external view returns (uint256) {
        AgreementAccount storage acct = _accounts[agreementId];
        return acct.funded - acct.released - acct.refunded;
    }

    /// @notice ETH held above recorded liabilities (0 if none).
    function surplus() external view returns (uint256) {
        uint256 balance = address(this).balance;
        return balance > totalLiabilities ? balance - totalLiabilities : 0;
    }

    // ============================================================================================ internal

    function _loadActive(uint256 agreementId, uint256 milestoneId) internal view returns (AgreementView memory a) {
        a = registry.getAgreement(agreementId);
        if (a.status != AgreementStatus.Active) revert AgreementNotActive(agreementId, a.status);
        if (milestoneId >= a.milestoneCount) revert InvalidMilestoneId(agreementId, milestoneId);
    }

    function _requireStatus(uint256 agreementId, uint256 milestoneId, MilestoneStatus expected)
        internal
        view
        returns (MilestoneState storage m)
    {
        m = _milestoneStates[agreementId][milestoneId];
        if (m.status != expected) revert InvalidMilestoneStatus(agreementId, milestoneId, m.status);
    }

    function _approve(
        uint256 agreementId,
        uint256 milestoneId,
        AgreementView memory a,
        MilestoneState storage m,
        bool autoApproved
    ) internal {
        (uint256 amount,) = registry.getMilestoneTerms(agreementId, milestoneId);
        m.status = MilestoneStatus.Approved;
        emit MilestoneApproved(agreementId, milestoneId, msg.sender, amount, autoApproved);
        _credit(
            agreementId, milestoneId, a, true, amount, autoApproved ? CreditReason.ReviewTimeout : CreditReason.Approval
        );
        _afterSettlement(agreementId, a.milestoneCount);
    }

    /// @dev The ONLY function that increases a claimable balance (INV-06). `toRecipient` selects the beneficiary:
    ///      the agreement's recipient (counted in `released`) or its funder (counted in `refunded`). Liabilities are
    ///      unchanged: value moves from "locked" to "claimable". Every caller passes at most one milestone amount or
    ///      `funded` (both <= type(uint128).max), and released + refunded <= funded (INV-02), so the uint128
    ///      narrowing below is lossless and the checked additions cannot overflow.
    function _credit(
        uint256 agreementId,
        uint256 milestoneId,
        AgreementView memory a,
        bool toRecipient,
        uint256 amount,
        CreditReason reason
    ) internal {
        AgreementAccount storage acct = _accounts[agreementId];
        address account;
        if (toRecipient) {
            account = a.recipient;
            acct.released += uint128(amount);
        } else {
            account = a.funder;
            acct.refunded += uint128(amount);
        }
        claimable[agreementId][account] += amount;
        emit FundsCredited(agreementId, milestoneId, account, amount, reason);
    }

    function _afterSettlement(uint256 agreementId, uint256 milestoneCount) internal {
        AgreementAccount storage acct = _accounts[agreementId];
        uint8 settled = acct.settledCount + 1; // <= milestoneCount <= MAX_MILESTONES (single settlement, INV-05)
        acct.settledCount = settled;
        if (settled == milestoneCount) registry.markCompleted(agreementId);
    }

    function _claim(uint256 agreementId, address payable to) internal returns (uint256 amount) {
        amount = claimable[agreementId][msg.sender];
        if (amount == 0) revert NothingToClaim();
        // Effects before the interaction (CEI).
        claimable[agreementId][msg.sender] = 0;
        totalLiabilities -= amount;
        AgreementView memory a = registry.getAgreement(agreementId);
        if (msg.sender == a.recipient) {
            emit PaymentClaimed(agreementId, msg.sender, to, amount);
        } else {
            emit RefundClaimed(agreementId, msg.sender, to, amount);
        }
        Address.sendValue(to, amount);
    }
}
