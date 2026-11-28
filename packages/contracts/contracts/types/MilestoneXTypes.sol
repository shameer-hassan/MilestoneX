// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

/// @title MilestoneX shared types and protocol constants
/// @notice File-level enums, structs and constants shared by all MilestoneX modules and interfaces.
/// @dev See docs/CONTRACT_DESIGN.md §3 and docs/SRS.md §3, §5, §6. External ABI types are deliberately
///      "wide" (uint256 amounts) so that D3 storage-packing optimizations do not change the ABI.

// ---------------------------------------------------------------------------------------------
// Protocol constants (SRS BR-01, BR-05, BR-06)
// ---------------------------------------------------------------------------------------------

/// @dev Maximum number of milestones per agreement (bounds every loop).
uint256 constant MAX_MILESTONES = 20;
/// @dev Minimum review / dispute / arbitration window (demo-friendly; see DECISIONS).
uint32 constant MIN_WINDOW = 10 minutes;
/// @dev Maximum review / dispute / arbitration window.
uint32 constant MAX_WINDOW = 90 days;
/// @dev Basis-point denominator for the arbitration-timeout split.
uint16 constant BPS_DENOMINATOR = 10_000;
/// @dev Sentinel milestoneId used in FundsCredited for agreement-level credits (cancellation refund).
uint256 constant AGREEMENT_LEVEL = type(uint256).max;

// ---------------------------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------------------------

/// @notice Agreement lifecycle (ProjectRegistry). `Funded` = funded, awaiting acceptance.
enum AgreementStatus {
    None,
    Proposed,
    Accepted,
    Funded,
    Active,
    Completed,
    Cancelled
}

/// @notice Milestone lifecycle (MilestoneEscrow). `Pending` is the zero value (no init write needed).
///         Terminal states: Approved, Resolved, Refunded.
enum MilestoneStatus {
    Pending,
    Submitted,
    Rejected,
    Approved,
    Disputed,
    Resolved,
    Refunded
}

/// @notice Dispute lifecycle (DisputeResolver).
enum DisputeStatus {
    None,
    Open,
    Resolved
}

/// @notice Why an agreement was cancelled before activation.
enum CancelReason {
    FunderCancelled,
    RecipientDeclined,
    ActivationExpired
}

/// @notice The authorized cause of every claimable credit (INV-06).
enum CreditReason {
    Approval,
    ReviewTimeout,
    DeadlineRefund,
    CancellationRefund,
    ArbitrationRuling,
    ArbitrationTimeout
}

// ---------------------------------------------------------------------------------------------
// Input structs (calldata)
// ---------------------------------------------------------------------------------------------

/// @notice Agreement-level terms supplied by the funder at creation.
struct AgreementParams {
    address recipient;
    address approver;
    address arbitrator;
    uint64 activationDeadline;
    uint32 reviewWindow;
    uint32 disputeWindow;
    uint32 arbitrationWindow;
    uint16 timeoutRecipientBps;
    bytes32 metadataHash;
}

/// @notice One milestone's terms supplied at creation.
struct MilestoneInput {
    uint256 amount; // validated <= type(uint128).max
    uint64 dueDate;
    bytes32 specHash;
}

// ---------------------------------------------------------------------------------------------
// View structs (ABI-stable return types)
// ---------------------------------------------------------------------------------------------

/// @notice Full agreement view returned by IProjectRegistry.getAgreement.
struct AgreementView {
    address funder;
    address recipient;
    address approver;
    address arbitrator;
    AgreementStatus status;
    uint8 milestoneCount;
    uint16 timeoutRecipientBps;
    uint32 reviewWindow;
    uint32 disputeWindow;
    uint32 arbitrationWindow;
    uint64 activationDeadline;
    uint64 activatedAt;
    uint64 createdAt;
    uint256 totalAmount;
    bytes32 metadataHash;
    bytes32 termsHash;
}

/// @notice Milestone terms + escrow state returned by IMilestoneEscrow.getMilestone.
struct MilestoneView {
    uint256 amount;
    uint64 dueDate;
    MilestoneStatus status;
    uint64 lastActionAt; // submittedAt while Submitted, rejectedAt while Rejected
    uint32 submissionCount;
    bytes32 evidenceHash;
}

/// @notice Dispute record returned by IDisputeResolver.getDispute.
struct DisputeView {
    uint256 agreementId;
    uint256 milestoneId;
    address openedBy;
    DisputeStatus status;
    bool resolvedByTimeout;
    uint32 evidenceCount;
    uint64 openedAt;
    uint64 deadline;
    uint256 amount;
    uint256 recipientAmount;
}
