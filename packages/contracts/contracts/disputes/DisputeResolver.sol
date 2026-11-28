// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

import {GovernedModule} from "../base/GovernedModule.sol";
import {IEscrowGovernance} from "../interfaces/IEscrowGovernance.sol";
import {IProjectRegistry} from "../interfaces/IProjectRegistry.sol";
import {IMilestoneEscrow} from "../interfaces/IMilestoneEscrow.sol";
import {IDisputeResolver} from "../interfaces/IDisputeResolver.sol";
import {AgreementView, DisputeStatus, DisputeView, BPS_DENOMINATOR} from "../types/MilestoneXTypes.sol";

/// @title DisputeResolver
/// @notice Opens disputes, records dispute evidence commitments, authorizes the agreement's arbitrator and sends
///         bounded settlement instructions to MilestoneEscrow (SRS §7.4). Holds no ETH.
/// @dev Re-validates party, window and amount before every escrow hook; the escrow re-checks state and amount
///      independently (defence in depth). D3 packed storage layout (OPT-1, DEC-C24).
contract DisputeResolver is IDisputeResolver, GovernedModule {
    /// @dev Packed dispute record: 4 slots (D2 baseline: 9). Bounds (OPT-1): milestoneId < milestoneCount <= 20
    ///      (validated by the escrow in markDisputed before it is stored); openedAt / deadline are block timestamps
    ///      plus a uint32 window (< 2^64); amount is one milestone amount (<= type(uint128).max, registry bound) and
    ///      recipientAmount <= amount; evidenceCount uses checked uint32 arithmetic.
    struct Dispute {
        // slot 0
        uint256 agreementId;
        // slot 1: 20 + 1 + 1 + 1 + 4 = 27 bytes
        address openedBy;
        uint8 milestoneId;
        DisputeStatus status;
        bool resolvedByTimeout;
        uint32 evidenceCount;
        // slot 2
        uint64 openedAt;
        uint64 deadline; // openedAt + arbitrationWindow
        // slot 3
        uint128 amount; // milestone amount at stake
        uint128 recipientAmount;
    }

    /// @inheritdoc IDisputeResolver
    IProjectRegistry public immutable registry;
    /// @inheritdoc IDisputeResolver
    IMilestoneEscrow public immutable escrow;
    /// @inheritdoc IDisputeResolver
    uint256 public disputeCount;
    /// @inheritdoc IDisputeResolver
    mapping(uint256 agreementId => mapping(uint256 milestoneId => uint256 disputeId)) public disputeIdOf;

    mapping(uint256 disputeId => Dispute) internal _disputes;

    /// @param governance_ The shared EscrowGovernance instance.
    /// @param registry_ The ProjectRegistry.
    /// @param escrow_ The MilestoneEscrow; must point to `registry_` and `governance_` (ModuleMismatch otherwise).
    constructor(IEscrowGovernance governance_, IProjectRegistry registry_, IMilestoneEscrow escrow_)
        GovernedModule(governance_)
    {
        if (address(registry_) == address(0) || address(escrow_) == address(0)) revert ZeroAddress();
        if (
            address(escrow_.registry()) != address(registry_)
                || address(GovernedModule(address(escrow_)).governance()) != address(governance_)
                || address(GovernedModule(address(registry_)).governance()) != address(governance_)
        ) revert ModuleMismatch();
        registry = registry_;
        escrow = escrow_;
    }

    /// @notice Open a dispute on a milestone. Funder: a Submitted milestone during its review window.
    ///         Recipient: a Rejected milestone during its dispute window. One dispute per milestone.
    /// @param agreementId The Active agreement.
    /// @param milestoneId Milestone index (0-based).
    /// @param reasonHash keccak256 of the pinned dispute-statement manifest (non-zero).
    /// @param reasonURI `ipfs://<CID>` of the statement (emitted only).
    /// @return disputeId The new dispute id (starts at 1).
    function openDispute(uint256 agreementId, uint256 milestoneId, bytes32 reasonHash, string calldata reasonURI)
        external
        whenProtocolNotPaused
        returns (uint256 disputeId)
    {
        if (reasonHash == bytes32(0)) revert EmptyCommitment();
        AgreementView memory a = registry.getAgreement(agreementId);
        if (msg.sender != a.funder && msg.sender != a.recipient) revert NotDisputeParty(msg.sender);

        // The escrow checks agreement/milestone state, the opener's right and the window, and freezes the milestone.
        uint256 amount = escrow.markDisputed(agreementId, milestoneId, msg.sender);

        disputeId = ++disputeCount;
        uint256 deadline = block.timestamp + a.arbitrationWindow;
        Dispute storage d = _disputes[disputeId];
        d.agreementId = agreementId;
        d.milestoneId = uint8(milestoneId); // < milestoneCount <= 20 (escrow.markDisputed reverts otherwise)
        d.openedBy = msg.sender;
        d.status = DisputeStatus.Open;
        d.openedAt = uint64(block.timestamp);
        d.deadline = uint64(deadline);
        d.amount = uint128(amount); // one milestone amount <= type(uint128).max
        disputeIdOf[agreementId][milestoneId] = disputeId;

        emit DisputeOpened(
            disputeId, agreementId, milestoneId, msg.sender, amount, uint64(deadline), reasonHash, reasonURI
        );
    }

    /// @notice Funder or recipient adds an evidence commitment to an open dispute.
    /// @param disputeId The open dispute.
    /// @param evidenceHash keccak256 of the pinned evidence manifest (non-zero).
    /// @param evidenceURI `ipfs://<CID>` of the manifest (emitted only).
    function submitDisputeEvidence(uint256 disputeId, bytes32 evidenceHash, string calldata evidenceURI)
        external
        whenProtocolNotPaused
    {
        Dispute storage d = _getOpen(disputeId);
        if (evidenceHash == bytes32(0)) revert EmptyCommitment();
        AgreementView memory a = registry.getAgreement(d.agreementId);
        if (msg.sender != a.funder && msg.sender != a.recipient) revert NotDisputeParty(msg.sender);
        d.evidenceCount += 1;
        emit DisputeEvidenceSubmitted(disputeId, d.agreementId, d.milestoneId, msg.sender, evidenceHash, evidenceURI);
    }

    /// @notice The agreement's arbitrator (still holding ARBITRATOR_ROLE) rules before the arbitration deadline.
    /// @dev `recipientAmount == amount` pays the recipient, `0` refunds the funder, anything between splits.
    /// @param disputeId The open dispute.
    /// @param recipientAmount Wei to the recipient (≤ disputed amount); the remainder goes to the funder.
    /// @param rulingHash keccak256 of the pinned ruling manifest (non-zero).
    /// @param rulingURI `ipfs://<CID>` of the ruling (emitted only).
    function resolveDispute(uint256 disputeId, uint256 recipientAmount, bytes32 rulingHash, string calldata rulingURI)
        external
        whenProtocolNotPaused
    {
        Dispute storage d = _getOpen(disputeId);
        AgreementView memory a = registry.getAgreement(d.agreementId);
        if (msg.sender != a.arbitrator) revert NotArbitrator(msg.sender);
        if (!governance.isApprovedArbitrator(msg.sender)) revert ArbitratorNoLongerApproved(msg.sender);
        if (block.timestamp >= d.deadline) revert ArbitrationWindowClosed(d.deadline);
        if (rulingHash == bytes32(0)) revert EmptyCommitment();
        if (recipientAmount > d.amount) revert RecipientAmountTooHigh(recipientAmount, d.amount);

        _settle(disputeId, d, recipientAmount, false, rulingHash, rulingURI);
    }

    /// @notice Anyone applies the pre-agreed timeout split once the arbitration deadline has passed:
    ///         recipient gets floor(amount × timeoutRecipientBps / 10 000), the funder gets the remainder.
    /// @param disputeId The open dispute.
    function resolveByTimeout(uint256 disputeId) external whenProtocolNotPaused {
        Dispute storage d = _getOpen(disputeId);
        if (block.timestamp < d.deadline) revert ArbitrationWindowOpen(d.deadline);
        _requireTimeoutsEnabled();
        AgreementView memory a = registry.getAgreement(d.agreementId);
        // Widen before multiplying: a uint128 product could overflow for amounts near 2^128 (packing pitfall).
        uint256 recipientAmount = (uint256(d.amount) * a.timeoutRecipientBps) / BPS_DENOMINATOR;

        _settle(disputeId, d, recipientAmount, true, bytes32(0), "");
    }

    /// @notice Full dispute record.
    function getDispute(uint256 disputeId) external view returns (DisputeView memory v) {
        Dispute storage d = _getDispute(disputeId);
        v.agreementId = d.agreementId;
        v.milestoneId = d.milestoneId;
        v.openedBy = d.openedBy;
        v.status = d.status;
        v.resolvedByTimeout = d.resolvedByTimeout;
        v.evidenceCount = d.evidenceCount;
        v.openedAt = d.openedAt;
        v.deadline = d.deadline;
        v.amount = d.amount;
        v.recipientAmount = d.recipientAmount;
    }

    function _getDispute(uint256 disputeId) internal view returns (Dispute storage d) {
        if (disputeId == 0 || disputeId > disputeCount) revert DisputeNotFound(disputeId);
        return _disputes[disputeId];
    }

    function _getOpen(uint256 disputeId) internal view returns (Dispute storage d) {
        d = _getDispute(disputeId);
        if (d.status != DisputeStatus.Open) revert DisputeNotOpen(disputeId);
    }

    function _settle(
        uint256 disputeId,
        Dispute storage d,
        uint256 recipientAmount,
        bool byTimeout,
        bytes32 rulingHash,
        string memory rulingURI
    ) internal {
        uint256 funderAmount = uint256(d.amount) - recipientAmount;
        d.status = DisputeStatus.Resolved;
        d.resolvedByTimeout = byTimeout;
        d.recipientAmount = uint128(recipientAmount); // <= d.amount (checked by both callers)
        emit DisputeResolved(
            disputeId,
            d.agreementId,
            d.milestoneId,
            msg.sender,
            recipientAmount,
            funderAmount,
            byTimeout,
            rulingHash,
            rulingURI
        );
        escrow.settleDispute(d.agreementId, d.milestoneId, recipientAmount, funderAmount, byTimeout);
    }
}
