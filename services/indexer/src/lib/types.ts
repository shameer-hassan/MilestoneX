// Structural types used by the handler logic. They mirror schema.graphql so the logic can be
// unit-tested without the Envio runtime (which does not run natively on Windows) and is
// assignable from Envio's generated context in the thin src/handlers/* wrappers.

export type AgreementStatus = "Proposed" | "Accepted" | "Funded" | "Active" | "Completed" | "Cancelled";
export type MilestoneStatus = "Pending" | "Submitted" | "Rejected" | "Approved" | "Disputed" | "Resolved" | "Refunded";
export type DisputeStatus = "Open" | "Resolved";
export type CancelReason = "FunderCancelled" | "RecipientDeclined" | "ActivationExpired";
export type CreditReason = "Approval" | "ReviewTimeout" | "DeadlineRefund" | "CancellationRefund" | "ArbitrationRuling" | "ArbitrationTimeout";
export type ClaimKind = "Payment" | "Refund";

export type Agreement = {
  id: string; funder: string; recipient: string; approver: string; arbitrator: string;
  status: AgreementStatus; accepted: boolean; funded: boolean; totalAmount: bigint; milestoneCount: number;
  activationDeadline: bigint; reviewWindow: number; disputeWindow: number; arbitrationWindow: number;
  timeoutRecipientBps: number; metadataHash: string; termsHash: string;
  createdAt: bigint; createdBlock: bigint; createdTxHash: string;
  acceptedAt?: bigint; fundedAt?: bigint; fundedAmount: bigint; activatedAt?: bigint;
  cancelledAt?: bigint; cancelledBy?: string; cancelReason?: CancelReason; completedAt?: bigint;
  releasedToRecipient: bigint; creditedToFunder: bigint; lockedAmount: bigint;
  paymentsClaimed: bigint; refundsClaimed: bigint;
};
export type Milestone = {
  id: string; agreement_id: string; milestoneId: number; amount: bigint; dueDate: bigint; specHash: string;
  status: MilestoneStatus; submissionCount: number; lastActionAt?: bigint;
  latestEvidenceHash?: string; latestEvidenceURI?: string; latestReasonHash?: string; latestReasonURI?: string;
  approvedAmount?: bigint; autoApproved?: boolean; approvedBy?: string; refundedAmount?: bigint;
  settledToRecipient?: bigint; settledToFunder?: bigint; settledByTimeout?: boolean;
};
export type Evidence = {
  id: string; agreement_id: string; milestone_id: string; submitter: string; evidenceHash: string; evidenceURI: string;
  submissionCount: number; timestamp: bigint; blockNumber: bigint; txHash: string;
};
export type Rejection = {
  id: string; agreement_id: string; milestone_id: string; approver: string; reasonHash: string; reasonURI: string;
  timestamp: bigint; blockNumber: bigint; txHash: string;
};
export type Dispute = {
  id: string; agreement_id: string; milestone_id: string; openedBy: string; amount: bigint; deadline: bigint;
  reasonHash: string; reasonURI: string; status: DisputeStatus; openedAt: bigint; evidenceCount: number;
  resolvedAt?: bigint; resolvedBy?: string; recipientAmount?: bigint; funderAmount?: bigint; byTimeout?: boolean;
  rulingHash?: string; rulingURI?: string;
};
export type DisputeEvidence = {
  id: string; dispute_id: string; agreement_id: string; milestone_id: string; party: string; evidenceHash: string;
  evidenceURI: string; sequence: number; timestamp: bigint; blockNumber: bigint; txHash: string;
};
export type Credit = {
  id: string; agreement_id: string; milestone_id?: string; agreementLevel: boolean; account: string; amount: bigint;
  reason: CreditReason; timestamp: bigint; blockNumber: bigint; txHash: string;
};
export type Claim = {
  id: string; agreement_id: string; kind: ClaimKind; claimant: string; to: string; amount: bigint;
  timestamp: bigint; blockNumber: bigint; txHash: string;
};
export type Balance = { id: string; agreement_id: string; account: string; claimableIndexed: bigint };
export type ArbitratorRole = { id: string; isActive: boolean; grantedAt?: bigint; grantedBy?: string; revokedAt?: bigint; revokedBy?: string };
export type PauserRole = { id: string; isActive: boolean; grantedAt?: bigint; revokedAt?: bigint };
export type ProtocolState = {
  id: string; escrow?: string; disputeResolver?: string; paused: boolean; pausedAt?: bigint; pausedBy?: string;
  unpausedAt?: bigint; unpausedBy?: string; surplusSweptTotal: bigint; lastSurplusSweptTo?: string;
};
export type EventLog = {
  id: string; type: string; agreement_id?: string; actor?: string; txHash: string; blockNumber: bigint;
  logIndex: number; timestamp: bigint; chainId: number;
};
export type Inconsistency = { id: string; kind: string; message: string; agreementId?: string; blockNumber: bigint; txHash: string };

export interface Store<T extends { id: string }> {
  get(id: string): Promise<T | undefined>;
  set(entity: T): void;
}

export type Ctx = {
  Agreement: Store<Agreement>; Milestone: Store<Milestone>; Evidence: Store<Evidence>; Rejection: Store<Rejection>;
  Dispute: Store<Dispute>; DisputeEvidence: Store<DisputeEvidence>; Credit: Store<Credit>; Claim: Store<Claim>;
  Balance: Store<Balance>; ArbitratorRole: Store<ArbitratorRole>; PauserRole: Store<PauserRole>;
  ProtocolState: Store<ProtocolState>; EventLog: Store<EventLog>; Inconsistency: Store<Inconsistency>;
};

/** Minimal event shape shared by Envio's generated events. Integers may arrive as bigint or number. */
export type Ev<P> = {
  params: P; chainId: number; logIndex: number; srcAddress: string;
  block: { number: number | bigint; timestamp: number | bigint };
  transaction: { hash: string };
};
type N = bigint | number;
export type Params = {
  AgreementCreated: { agreementId: bigint; funder: string; recipient: string; approver: string; arbitrator: string; totalAmount: bigint; milestoneCount: N; activationDeadline: N; reviewWindow: N; disputeWindow: N; arbitrationWindow: N; timeoutRecipientBps: N; metadataHash: string; termsHash: string };
  MilestoneDefined: { agreementId: bigint; milestoneId: bigint; amount: bigint; dueDate: N; specHash: string };
  AgreementAccepted: { agreementId: bigint; recipient: string };
  AgreementActivated: { agreementId: bigint; activatedAt: N };
  AgreementCancelled: { agreementId: bigint; caller: string; reason: N };
  AgreementCompleted: { agreementId: bigint };
  EscrowSet: { escrow: string };
  EscrowFunded: { agreementId: bigint; funder: string; amount: bigint };
  MilestoneSubmitted: { agreementId: bigint; milestoneId: bigint; recipient: string; evidenceHash: string; evidenceURI: string; submissionCount: N };
  MilestoneApproved: { agreementId: bigint; milestoneId: bigint; caller: string; amount: bigint; autoApproved: boolean };
  MilestoneRejected: { agreementId: bigint; milestoneId: bigint; approver: string; reasonHash: string; reasonURI: string };
  MilestoneRefunded: { agreementId: bigint; milestoneId: bigint; funder: string; amount: bigint };
  MilestoneDisputed: { agreementId: bigint; milestoneId: bigint; opener: string };
  MilestoneSettled: { agreementId: bigint; milestoneId: bigint; toRecipient: bigint; toFunder: bigint; byTimeout: boolean };
  FundsCredited: { agreementId: bigint; milestoneId: bigint; account: string; amount: bigint; reason: N };
  PaymentClaimed: { agreementId: bigint; recipient: string; to: string; amount: bigint };
  RefundClaimed: { agreementId: bigint; funder: string; to: string; amount: bigint };
  DisputeResolverSet: { resolver: string };
  SurplusSwept: { to: string; amount: bigint };
  DisputeOpened: { disputeId: bigint; agreementId: bigint; milestoneId: bigint; openedBy: string; amount: bigint; deadline: N; reasonHash: string; reasonURI: string };
  DisputeEvidenceSubmitted: { disputeId: bigint; agreementId: bigint; milestoneId: bigint; party: string; evidenceHash: string; evidenceURI: string };
  DisputeResolved: { disputeId: bigint; agreementId: bigint; milestoneId: bigint; resolvedBy: string; recipientAmount: bigint; funderAmount: bigint; byTimeout: boolean; rulingHash: string; rulingURI: string };
  RoleGranted: { role: string; account: string; sender: string };
  RoleRevoked: { role: string; account: string; sender: string };
  Paused: { account: string };
  Unpaused: { account: string };
};
