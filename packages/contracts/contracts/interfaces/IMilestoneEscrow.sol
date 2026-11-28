// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

import {AgreementStatus, MilestoneStatus, CreditReason, MilestoneView} from "../types/MilestoneXTypes.sol";
import {IProjectRegistry} from "./IProjectRegistry.sol";

/// @title IMilestoneEscrow
/// @notice The only ETH-holding module: deposits, milestone state machine, per-agreement accounting,
///         pull-based claims, cancellation refunds and dispute settlement.
/// @dev No receive()/fallback(): plain ETH transfers revert. Claims are never paused.
///      See docs/CONTRACT_DESIGN.md §5.4, §6, §7, docs/SRS.md §6 and docs/SECURITY_DESIGN.md §3, §6, §9.
interface IMilestoneEscrow {
    // ----------------------------------------------------------------------------------------- events
    event EscrowFunded(uint256 indexed agreementId, address indexed funder, uint256 amount);
    event MilestoneSubmitted(
        uint256 indexed agreementId,
        uint256 indexed milestoneId,
        address indexed recipient,
        bytes32 evidenceHash,
        string evidenceURI,
        uint32 submissionCount
    );
    event MilestoneApproved(
        uint256 indexed agreementId,
        uint256 indexed milestoneId,
        address indexed caller,
        uint256 amount,
        bool autoApproved
    );
    event MilestoneRejected(
        uint256 indexed agreementId,
        uint256 indexed milestoneId,
        address indexed approver,
        bytes32 reasonHash,
        string reasonURI
    );
    event MilestoneRefunded(
        uint256 indexed agreementId, uint256 indexed milestoneId, address indexed funder, uint256 amount
    );
    event MilestoneDisputed(uint256 indexed agreementId, uint256 indexed milestoneId, address indexed opener);
    event MilestoneSettled(
        uint256 indexed agreementId,
        uint256 indexed milestoneId,
        uint256 toRecipient,
        uint256 toFunder,
        bool byTimeout
    );
    event FundsCredited(
        uint256 indexed agreementId,
        uint256 indexed milestoneId,
        address indexed account,
        uint256 amount,
        CreditReason reason
    );
    event PaymentClaimed(uint256 indexed agreementId, address indexed recipient, address indexed to, uint256 amount);
    event RefundClaimed(uint256 indexed agreementId, address indexed funder, address indexed to, uint256 amount);
    event DisputeResolverSet(address indexed resolver);
    event SurplusSwept(address indexed to, uint256 amount);

    // ----------------------------------------------------------------------------------------- errors
    error InvalidAgreementStatus(uint256 agreementId, AgreementStatus current);
    error IncorrectFundingAmount(uint256 expected, uint256 received);
    error AlreadyFunded(uint256 agreementId);
    error ActivationDeadlinePassed(uint64 deadline);
    error NotFunder(address caller);
    error NotRecipient(address caller);
    error NotApprover(address caller);
    error AgreementNotActive(uint256 agreementId, AgreementStatus current);
    error InvalidMilestoneId(uint256 agreementId, uint256 milestoneId);
    error InvalidMilestoneStatus(uint256 agreementId, uint256 milestoneId, MilestoneStatus current);
    error EmptyCommitment();
    error DeadlinePassed(uint64 dueDate);
    error DeadlineNotReached(uint64 dueDate);
    error ReviewWindowClosed(uint256 endsAt);
    error ReviewWindowOpen(uint256 endsAt);
    error DisputeWindowClosed(uint256 endsAt);
    error DisputeWindowOpen(uint256 endsAt);
    error NotCancelled(uint256 agreementId);
    error AlreadyRefunded(uint256 agreementId);
    error NothingToRefund(uint256 agreementId);
    error NothingToClaim();
    error CallerNotResolver(address caller);
    error ResolverAlreadySet();
    error ResolverNotSet();
    error InvalidSettlement(uint256 toRecipient, uint256 toFunder, uint256 amount);
    error NoSurplus();
    error ModuleMismatch();

    // ----------------------------------------------------------------------------------------- funding
    function fund(uint256 agreementId) external payable;

    function refundCancelledAgreement(uint256 agreementId) external;

    // ----------------------------------------------------------------------------------------- milestones
    function submitMilestone(
        uint256 agreementId,
        uint256 milestoneId,
        bytes32 evidenceHash,
        string calldata evidenceURI
    ) external;

    function approveMilestone(uint256 agreementId, uint256 milestoneId) external;

    function rejectMilestone(uint256 agreementId, uint256 milestoneId, bytes32 reasonHash, string calldata reasonURI)
        external;

    function approveAfterReviewTimeout(uint256 agreementId, uint256 milestoneId) external;

    function reclaimExpiredMilestone(uint256 agreementId, uint256 milestoneId) external;

    // ----------------------------------------------------------------------------------------- withdrawals (never paused)
    function claim(uint256 agreementId) external returns (uint256 amount);

    function claimTo(uint256 agreementId, address payable to) external returns (uint256 amount);

    // ----------------------------------------------------------------------------------------- resolver hooks
    function markDisputed(uint256 agreementId, uint256 milestoneId, address opener) external returns (uint256 amount);

    function settleDispute(
        uint256 agreementId,
        uint256 milestoneId,
        uint256 toRecipient,
        uint256 toFunder,
        bool byTimeout
    ) external;

    // ----------------------------------------------------------------------------------------- admin
    function setDisputeResolver(address resolver) external;

    function sweepSurplus(address payable to) external returns (uint256 amount);

    // ----------------------------------------------------------------------------------------- views
    function registry() external view returns (IProjectRegistry);

    function disputeResolver() external view returns (address);

    function totalLiabilities() external view returns (uint256);

    function claimable(uint256 agreementId, address account) external view returns (uint256);

    function getMilestone(uint256 agreementId, uint256 milestoneId) external view returns (MilestoneView memory);

    function getAccount(uint256 agreementId)
        external
        view
        returns (uint256 funded, uint256 released, uint256 refunded, uint8 settledCount, bool cancelRefunded);

    function lockedOf(uint256 agreementId) external view returns (uint256);

    function surplus() external view returns (uint256);
}
