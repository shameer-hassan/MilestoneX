// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

import {
    AgreementStatus,
    CancelReason,
    AgreementParams,
    MilestoneInput,
    AgreementView
} from "../types/MilestoneXTypes.sol";

/// @title IProjectRegistry
/// @notice Agreement terms, participants, acceptance, cancellation and lifecycle status.
/// @dev Leaf module: never calls other MilestoneX modules. Lifecycle hooks are accepted only from the
///      wired MilestoneEscrow. See docs/CONTRACT_DESIGN.md §5.3, §6, §7 and docs/SRS.md §5.
interface IProjectRegistry {
    // ----------------------------------------------------------------------------------------- events
    event AgreementCreated(
        uint256 indexed agreementId,
        address indexed funder,
        address indexed recipient,
        address approver,
        address arbitrator,
        uint256 totalAmount,
        uint8 milestoneCount,
        uint64 activationDeadline,
        uint32 reviewWindow,
        uint32 disputeWindow,
        uint32 arbitrationWindow,
        uint16 timeoutRecipientBps,
        bytes32 metadataHash,
        bytes32 termsHash
    );
    event MilestoneDefined(
        uint256 indexed agreementId, uint256 indexed milestoneId, uint256 amount, uint64 dueDate, bytes32 specHash
    );
    event AgreementAccepted(uint256 indexed agreementId, address indexed recipient);
    event AgreementActivated(uint256 indexed agreementId, uint64 activatedAt);
    event AgreementCancelled(uint256 indexed agreementId, address indexed caller, CancelReason reason);
    event AgreementCompleted(uint256 indexed agreementId);
    event EscrowSet(address indexed escrow);

    // ----------------------------------------------------------------------------------------- errors
    error InvalidMilestoneCount(uint256 count);
    error InvalidMilestoneId(uint256 agreementId, uint256 milestoneId);
    error InvalidMilestoneAmount(uint256 index);
    error InvalidDueDate(uint256 index);
    error InvalidActivationDeadline();
    error InvalidWindow();
    error InvalidBps(uint256 bps);
    error InvalidParticipants();
    error ArbitratorNotApproved(address arbitrator);
    error AgreementNotFound(uint256 agreementId);
    error InvalidAgreementStatus(uint256 agreementId, AgreementStatus current);
    error NotAgreementParty(address caller);
    error TermsHashMismatch();
    error ActivationDeadlinePassed(uint64 deadline);
    error ActivationDeadlineNotReached(uint64 deadline);
    error CallerNotEscrow(address caller);
    error EscrowAlreadySet();
    error EscrowNotSet();
    error ModuleMismatch();

    // ----------------------------------------------------------------------------------------- user actions
    function createAgreement(AgreementParams calldata params, MilestoneInput[] calldata milestones)
        external
        returns (uint256 agreementId, bytes32 termsHash);

    function acceptAgreement(uint256 agreementId, bytes32 termsHash) external;

    function cancelAgreement(uint256 agreementId) external;

    function expireAgreement(uint256 agreementId) external;

    // ----------------------------------------------------------------------------------------- escrow hooks
    function onEscrowFunded(uint256 agreementId) external returns (AgreementStatus newStatus);

    function markCompleted(uint256 agreementId) external;

    // ----------------------------------------------------------------------------------------- admin
    function setEscrow(address escrow_) external;

    // ----------------------------------------------------------------------------------------- views
    function escrow() external view returns (address);

    function agreementCount() external view returns (uint256);

    function getAgreement(uint256 agreementId) external view returns (AgreementView memory);

    function getMilestoneTerms(uint256 agreementId, uint256 milestoneId)
        external
        view
        returns (uint256 amount, uint64 dueDate);

    function getMilestoneSpecHash(uint256 agreementId, uint256 milestoneId) external view returns (bytes32);

    function statusOf(uint256 agreementId) external view returns (AgreementStatus);
}
