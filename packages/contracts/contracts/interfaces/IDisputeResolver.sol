// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

import {DisputeView} from "../types/MilestoneXTypes.sol";
import {IProjectRegistry} from "./IProjectRegistry.sol";
import {IMilestoneEscrow} from "./IMilestoneEscrow.sol";

/// @title IDisputeResolver
/// @notice Opens disputes, records dispute evidence commitments, authorizes the agreement's arbitrator
///         and sends bounded settlement instructions to MilestoneEscrow. Holds no ETH.
/// @dev See docs/CONTRACT_DESIGN.md §5.5, §6, §7 and docs/SRS.md §7.4.
interface IDisputeResolver {
    // ----------------------------------------------------------------------------------------- events
    event DisputeOpened(
        uint256 indexed disputeId,
        uint256 indexed agreementId,
        uint256 indexed milestoneId,
        address openedBy,
        uint256 amount,
        uint64 deadline,
        bytes32 reasonHash,
        string reasonURI
    );
    event DisputeEvidenceSubmitted(
        uint256 indexed disputeId,
        uint256 indexed agreementId,
        uint256 indexed milestoneId,
        address party,
        bytes32 evidenceHash,
        string evidenceURI
    );
    event DisputeResolved(
        uint256 indexed disputeId,
        uint256 indexed agreementId,
        uint256 indexed milestoneId,
        address resolvedBy,
        uint256 recipientAmount,
        uint256 funderAmount,
        bool byTimeout,
        bytes32 rulingHash,
        string rulingURI
    );

    // ----------------------------------------------------------------------------------------- errors
    error NotDisputeParty(address caller);
    error DisputeNotFound(uint256 disputeId);
    error DisputeNotOpen(uint256 disputeId);
    error NotArbitrator(address caller);
    error ArbitratorNoLongerApproved(address arbitrator);
    error ArbitrationWindowClosed(uint64 deadline);
    error ArbitrationWindowOpen(uint64 deadline);
    error RecipientAmountTooHigh(uint256 requested, uint256 max);
    error EmptyCommitment();
    error ModuleMismatch();

    // ----------------------------------------------------------------------------------------- actions
    function openDispute(uint256 agreementId, uint256 milestoneId, bytes32 reasonHash, string calldata reasonURI)
        external
        returns (uint256 disputeId);

    function submitDisputeEvidence(uint256 disputeId, bytes32 evidenceHash, string calldata evidenceURI) external;

    function resolveDispute(uint256 disputeId, uint256 recipientAmount, bytes32 rulingHash, string calldata rulingURI)
        external;

    function resolveByTimeout(uint256 disputeId) external;

    // ----------------------------------------------------------------------------------------- views
    function registry() external view returns (IProjectRegistry);

    function escrow() external view returns (IMilestoneEscrow);

    function disputeCount() external view returns (uint256);

    function disputeIdOf(uint256 agreementId, uint256 milestoneId) external view returns (uint256);

    function getDispute(uint256 disputeId) external view returns (DisputeView memory);
}
