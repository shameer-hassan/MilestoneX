// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

import {GovernedModule} from "../base/GovernedModule.sol";
import {IEscrowGovernance} from "../interfaces/IEscrowGovernance.sol";
import {IProjectRegistry} from "../interfaces/IProjectRegistry.sol";
import {IMilestoneEscrow} from "../interfaces/IMilestoneEscrow.sol";
import {
    AgreementStatus,
    CancelReason,
    AgreementParams,
    MilestoneInput,
    AgreementView,
    MAX_MILESTONES,
    MIN_WINDOW,
    MAX_WINDOW,
    BPS_DENOMINATOR
} from "../types/MilestoneXTypes.sol";

/// @title ProjectRegistry
/// @notice Stores immutable agreement terms and participants, validates them, binds acceptance to a terms hash,
///         and owns the agreement lifecycle status (SRS §5).
/// @dev Leaf module: it never calls other MilestoneX modules. Lifecycle hooks are accepted only from the wired
///      MilestoneEscrow. D3 packed storage layout (OPT-1, DEC-C24); the external ABI keeps uint256 amounts.
contract ProjectRegistry is IProjectRegistry, GovernedModule {
    /// @dev Packed agreement record: 7 slots (D2 baseline: 16). Bounds (OPT-1, docs/GAS_EVALUATION.md §3):
    ///      milestoneCount <= MAX_MILESTONES (20) < 2^8; timeoutRecipientBps <= 10 000 < 2^16; the three windows and
    ///      activationDeadline already arrive as uint32 / uint64 in AgreementParams; createdAt / activatedAt are
    ///      block timestamps (< 2^64 for ~5.8e11 years); totalAmount <= type(uint128).max is enforced in
    ///      createAgreement (each milestone amount and the running sum).
    struct Agreement {
        // slot 0: 20 + 1 + 1 + 2 + 4 = 28 bytes
        address funder;
        AgreementStatus status;
        uint8 milestoneCount;
        uint16 timeoutRecipientBps;
        uint32 reviewWindow;
        // slot 1: 20 + 8 = 28 bytes
        address recipient;
        uint64 activationDeadline;
        // slot 2: 20 + 4 + 4 = 28 bytes
        address approver;
        uint32 disputeWindow;
        uint32 arbitrationWindow;
        // slot 3: 20 + 8 = 28 bytes
        address arbitrator;
        uint64 activatedAt;
        // slot 4: 16 + 8 = 24 bytes
        uint128 totalAmount;
        uint64 createdAt;
        // slots 5, 6
        bytes32 metadataHash;
        bytes32 termsHash;
    }

    /// @dev Packed milestone terms: 2 slots (D2 baseline: 3). amount <= type(uint128).max (checked at creation);
    ///      dueDate arrives as uint64 in MilestoneInput.
    struct MilestoneTerms {
        // slot 0: 16 + 8 = 24 bytes
        uint128 amount;
        uint64 dueDate;
        // slot 1
        bytes32 specHash;
    }

    /// @inheritdoc IProjectRegistry
    uint256 public agreementCount;
    /// @inheritdoc IProjectRegistry
    address public escrow;

    mapping(uint256 agreementId => Agreement) internal _agreements;
    mapping(uint256 agreementId => mapping(uint256 milestoneId => MilestoneTerms)) internal _milestones;

    /// @param governance_ The shared EscrowGovernance instance.
    constructor(IEscrowGovernance governance_) GovernedModule(governance_) {}

    /// @dev Restricts lifecycle hooks to the wired escrow.
    modifier onlyEscrow() {
        if (escrow == address(0)) revert EscrowNotSet();
        if (msg.sender != escrow) revert CallerNotEscrow(msg.sender);
        _;
    }

    // ============================================================================================ user actions

    /// @notice Create an agreement with 1–20 milestones. The caller becomes the funder.
    /// @dev Validates BR-01..BR-07. `totalAmount` is the sum of the milestone amounts, and funding must equal it
    ///      exactly. The terms hash is domain-separated (chainId, registry, agreementId, funder) so it cannot be
    ///      replayed across deployments or agreements.
    /// @param params Agreement-level terms (participants, deadlines, windows, timeout split, metadata hash).
    /// @param milestones Per-milestone amount (wei), due date and specification hash.
    /// @return agreementId The new agreement id (starts at 1).
    /// @return termsHash The hash the recipient must pass to `acceptAgreement`.
    function createAgreement(AgreementParams calldata params, MilestoneInput[] calldata milestones)
        external
        whenProtocolNotPaused
        returns (uint256 agreementId, bytes32 termsHash)
    {
        uint256 count = milestones.length;
        if (count == 0 || count > MAX_MILESTONES) revert InvalidMilestoneCount(count);
        _validateParticipants(msg.sender, params);
        if (params.activationDeadline <= block.timestamp) revert InvalidActivationDeadline();
        _validateWindow(params.reviewWindow);
        _validateWindow(params.disputeWindow);
        _validateWindow(params.arbitrationWindow);
        if (params.timeoutRecipientBps > BPS_DENOMINATOR) revert InvalidBps(params.timeoutRecipientBps);
        if (!governance.isApprovedArbitrator(params.arbitrator)) revert ArbitratorNotApproved(params.arbitrator);

        uint256 total;
        for (uint256 i = 0; i < count; ++i) {
            uint256 amount = milestones[i].amount;
            if (amount == 0 || amount > type(uint128).max) revert InvalidMilestoneAmount(i);
            if (milestones[i].dueDate <= params.activationDeadline) revert InvalidDueDate(i);
            total += amount; // at most 20 * (2^128 - 1): cannot overflow uint256
            // OPT-1 bound: the total must fit the packed uint128 field. A larger total could never be funded anyway
            // (it exceeds the total ETH supply by ~12 orders of magnitude), so only unfundable agreements are refused.
            if (total > type(uint128).max) revert InvalidMilestoneAmount(i);
        }

        agreementId = ++agreementCount;
        termsHash = keccak256(abi.encode(block.chainid, address(this), agreementId, msg.sender, params, milestones));

        Agreement storage a = _agreements[agreementId];
        a.funder = msg.sender;
        a.recipient = params.recipient;
        a.approver = params.approver;
        a.arbitrator = params.arbitrator;
        a.status = AgreementStatus.Proposed;
        a.milestoneCount = uint8(count); // count <= MAX_MILESTONES (checked above)
        a.timeoutRecipientBps = params.timeoutRecipientBps;
        a.reviewWindow = params.reviewWindow;
        a.disputeWindow = params.disputeWindow;
        a.arbitrationWindow = params.arbitrationWindow;
        a.activationDeadline = params.activationDeadline;
        a.createdAt = uint64(block.timestamp);
        a.totalAmount = uint128(total); // total <= type(uint128).max (checked above)
        a.metadataHash = params.metadataHash;
        a.termsHash = termsHash;

        _emitCreated(agreementId);

        for (uint256 i = 0; i < count; ++i) {
            MilestoneInput calldata m = milestones[i];
            // m.amount <= type(uint128).max (checked above)
            _milestones[agreementId][i] =
                MilestoneTerms({amount: uint128(m.amount), dueDate: m.dueDate, specHash: m.specHash});
            emit MilestoneDefined(agreementId, i, m.amount, m.dueDate, m.specHash);
        }
    }

    /// @notice Recipient accepts the exact terms identified by `termsHash` (Proposed → Accepted, Funded → Active).
    /// @param agreementId The agreement to accept.
    /// @param termsHash Must equal the hash returned by `createAgreement` (binds consent to the shown terms).
    function acceptAgreement(uint256 agreementId, bytes32 termsHash) external whenProtocolNotPaused {
        Agreement storage a = _getAgreement(agreementId);
        if (msg.sender != a.recipient) revert NotAgreementParty(msg.sender);
        AgreementStatus status = a.status;
        if (status != AgreementStatus.Proposed && status != AgreementStatus.Funded) {
            revert InvalidAgreementStatus(agreementId, status);
        }
        if (block.timestamp > a.activationDeadline) revert ActivationDeadlinePassed(a.activationDeadline);
        if (termsHash != a.termsHash) revert TermsHashMismatch();

        emit AgreementAccepted(agreementId, msg.sender);
        if (status == AgreementStatus.Funded) {
            _activate(agreementId, a);
        } else {
            a.status = AgreementStatus.Accepted;
        }
    }

    /// @notice Funder cancels, or recipient declines, an agreement that is not yet Active.
    /// @dev A funded agreement's deposit is then refundable via MilestoneEscrow.refundCancelledAgreement.
    /// @param agreementId The agreement to cancel.
    function cancelAgreement(uint256 agreementId) external whenProtocolNotPaused {
        Agreement storage a = _getAgreement(agreementId);
        CancelReason reason;
        if (msg.sender == a.funder) {
            reason = CancelReason.FunderCancelled;
        } else if (msg.sender == a.recipient) {
            reason = CancelReason.RecipientDeclined;
        } else {
            revert NotAgreementParty(msg.sender);
        }
        _requirePreActive(agreementId, a.status);
        a.status = AgreementStatus.Cancelled;
        emit AgreementCancelled(agreementId, msg.sender, reason);
    }

    /// @notice Anyone may cancel an agreement that did not become Active by its activation deadline.
    /// @param agreementId The agreement to expire.
    function expireAgreement(uint256 agreementId) external whenProtocolNotPaused {
        Agreement storage a = _getAgreement(agreementId);
        _requirePreActive(agreementId, a.status);
        if (block.timestamp <= a.activationDeadline) {
            revert ActivationDeadlineNotReached(a.activationDeadline);
        }
        _requireTimeoutsEnabled();
        a.status = AgreementStatus.Cancelled;
        emit AgreementCancelled(agreementId, msg.sender, CancelReason.ActivationExpired);
    }

    // ============================================================================================ escrow hooks

    /// @notice Escrow hook after an exact deposit: Proposed → Funded, or Accepted → Active.
    /// @dev Only the wired MilestoneEscrow. The escrow has already checked the funder, amount and deadline.
    function onEscrowFunded(uint256 agreementId) external onlyEscrow returns (AgreementStatus newStatus) {
        Agreement storage a = _getAgreement(agreementId);
        AgreementStatus status = a.status;
        if (status == AgreementStatus.Proposed) {
            a.status = AgreementStatus.Funded;
        } else if (status == AgreementStatus.Accepted) {
            _activate(agreementId, a);
        } else {
            revert InvalidAgreementStatus(agreementId, status);
        }
        return a.status;
    }

    /// @notice Escrow hook when the last milestone reaches a terminal state: Active → Completed.
    /// @dev Only the wired MilestoneEscrow.
    function markCompleted(uint256 agreementId) external onlyEscrow {
        Agreement storage a = _getAgreement(agreementId);
        if (a.status != AgreementStatus.Active) revert InvalidAgreementStatus(agreementId, a.status);
        a.status = AgreementStatus.Completed;
        emit AgreementCompleted(agreementId);
    }

    // ============================================================================================ admin

    /// @notice One-time wiring of the MilestoneEscrow allowed to call the lifecycle hooks.
    /// @dev Only DEFAULT_ADMIN_ROLE. Reverts if already set, or if the escrow points to a different registry or
    ///      governance (ModuleMismatch).
    /// @param escrow_ The MilestoneEscrow deployed for this registry.
    function setEscrow(address escrow_) external onlyGovernanceRole(GOVERNANCE_ADMIN_ROLE) {
        if (escrow_ == address(0)) revert ZeroAddress();
        if (escrow != address(0)) revert EscrowAlreadySet();
        if (
            address(IMilestoneEscrow(escrow_).registry()) != address(this)
                || address(GovernedModule(escrow_).governance()) != address(governance)
        ) revert ModuleMismatch();
        escrow = escrow_;
        emit EscrowSet(escrow_);
    }

    // ============================================================================================ views

    /// @notice Full agreement terms and status.
    /// @dev Reverts AgreementNotFound for unknown ids.
    function getAgreement(uint256 agreementId) external view returns (AgreementView memory v) {
        Agreement storage a = _getAgreement(agreementId);
        v.funder = a.funder;
        v.recipient = a.recipient;
        v.approver = a.approver;
        v.arbitrator = a.arbitrator;
        v.status = a.status;
        v.milestoneCount = a.milestoneCount;
        v.timeoutRecipientBps = a.timeoutRecipientBps;
        v.reviewWindow = a.reviewWindow;
        v.disputeWindow = a.disputeWindow;
        v.arbitrationWindow = a.arbitrationWindow;
        v.activationDeadline = a.activationDeadline;
        v.activatedAt = a.activatedAt;
        v.createdAt = a.createdAt;
        v.totalAmount = a.totalAmount;
        v.metadataHash = a.metadataHash;
        v.termsHash = a.termsHash;
    }

    /// @notice Amount (wei) and due date of one milestone.
    function getMilestoneTerms(uint256 agreementId, uint256 milestoneId)
        external
        view
        returns (uint256 amount, uint64 dueDate)
    {
        MilestoneTerms storage m = _getMilestone(agreementId, milestoneId);
        return (m.amount, m.dueDate);
    }

    /// @notice Specification hash committed for one milestone.
    function getMilestoneSpecHash(uint256 agreementId, uint256 milestoneId) external view returns (bytes32) {
        return _getMilestone(agreementId, milestoneId).specHash;
    }

    /// @notice Lifecycle status of an agreement (reverts AgreementNotFound for unknown ids).
    function statusOf(uint256 agreementId) external view returns (AgreementStatus) {
        return _getAgreement(agreementId).status;
    }

    /// @notice Protocol limits applied by `createAgreement` (for clients).
    function protocolLimits()
        external
        pure
        returns (uint256 maxMilestones, uint32 minWindow, uint32 maxWindow, uint16 bpsDenominator)
    {
        return (MAX_MILESTONES, MIN_WINDOW, MAX_WINDOW, BPS_DENOMINATOR);
    }

    // ============================================================================================ internal

    function _getAgreement(uint256 agreementId) internal view returns (Agreement storage a) {
        if (agreementId == 0 || agreementId > agreementCount) revert AgreementNotFound(agreementId);
        return _agreements[agreementId];
    }

    function _getMilestone(uint256 agreementId, uint256 milestoneId)
        internal
        view
        returns (MilestoneTerms storage)
    {
        Agreement storage a = _getAgreement(agreementId);
        if (milestoneId >= a.milestoneCount) revert InvalidMilestoneId(agreementId, milestoneId);
        return _milestones[agreementId][milestoneId];
    }

    function _activate(uint256 agreementId, Agreement storage a) internal {
        a.status = AgreementStatus.Active;
        a.activatedAt = uint64(block.timestamp);
        emit AgreementActivated(agreementId, uint64(block.timestamp));
    }

    function _requirePreActive(uint256 agreementId, AgreementStatus status) internal pure {
        if (status != AgreementStatus.Proposed && status != AgreementStatus.Accepted && status != AgreementStatus.Funded)
        {
            revert InvalidAgreementStatus(agreementId, status);
        }
    }

    /// @dev BR-03 role separation: funder ≠ recipient, approver ≠ recipient, arbitrator ∉ {funder, recipient,
    ///      approver}, no zero addresses. approver == funder is allowed.
    function _validateParticipants(address funder, AgreementParams calldata p) internal pure {
        if (
            p.recipient == address(0) || p.approver == address(0) || p.arbitrator == address(0)
                || p.recipient == funder || p.approver == p.recipient || p.arbitrator == funder
                || p.arbitrator == p.recipient || p.arbitrator == p.approver
        ) revert InvalidParticipants();
    }

    function _validateWindow(uint32 window) internal pure {
        if (window < MIN_WINDOW || window > MAX_WINDOW) revert InvalidWindow();
    }

    /// @dev Emits AgreementCreated from storage (keeps the 14-field event within the legacy-pipeline stack limit).
    function _emitCreated(uint256 agreementId) internal {
        Agreement storage a = _agreements[agreementId];
        emit AgreementCreated(
            agreementId,
            a.funder,
            a.recipient,
            a.approver,
            a.arbitrator,
            a.totalAmount,
            a.milestoneCount,
            a.activationDeadline,
            a.reviewWindow,
            a.disputeWindow,
            a.arbitrationWindow,
            a.timeoutRecipientBps,
            a.metadataHash,
            a.termsHash
        );
    }
}
