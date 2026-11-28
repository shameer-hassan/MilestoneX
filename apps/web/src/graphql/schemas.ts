// Zod schemas for every indexer response the web app consumes (AC-IDX-07).
// Hasura serialises Postgres `numeric` either as a JSON number or (when numerics are stringified) as a string, so
// every BigInt field accepts both and yields a bigint. Unsafe JSON numbers are rejected rather than silently rounded.
import { z } from "zod";

export const bigintField = z
  .union([
    z.string().regex(/^-?\d+$/, "expected a decimal integer string"),
    z.number().int().refine(Number.isSafeInteger, "unsafe integer; the indexer must send a string"),
  ])
  .transform((v) => BigInt(v));

const address = z.string().regex(/^0x[0-9a-f]{40}$/, "expected a lower-case 0x address");
const hash32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "expected a 0x bytes32");
const decimalId = z.string().regex(/^\d+$/);
const optBig = bigintField.nullable();

export const agreementStatus = z.enum(["Proposed", "Accepted", "Funded", "Active", "Completed", "Cancelled"]);
export const milestoneStatus = z.enum(["Pending", "Submitted", "Rejected", "Approved", "Disputed", "Resolved", "Refunded"]);
export const disputeStatus = z.enum(["Open", "Resolved"]);
export const cancelReason = z.enum(["FunderCancelled", "RecipientDeclined", "ActivationExpired"]);
export const creditReason = z.enum([
  "Approval", "ReviewTimeout", "DeadlineRefund", "CancellationRefund", "ArbitrationRuling", "ArbitrationTimeout",
]);
export const claimKind = z.enum(["Payment", "Refund"]);

export const agreementSummary = z.object({
  id: decimalId, funder: address, recipient: address, approver: address, arbitrator: address, status: agreementStatus,
  accepted: z.boolean(), funded: z.boolean(), totalAmount: bigintField, milestoneCount: z.number().int(),
  activationDeadline: bigintField, createdAt: bigintField, fundedAmount: bigintField, lockedAmount: bigintField,
  releasedToRecipient: bigintField, creditedToFunder: bigintField, paymentsClaimed: bigintField, refundsClaimed: bigintField,
  completedAt: optBig, cancelledAt: optBig, cancelReason: cancelReason.nullable(),
});

export const agreementFull = agreementSummary.extend({
  reviewWindow: z.number().int(), disputeWindow: z.number().int(), arbitrationWindow: z.number().int(),
  timeoutRecipientBps: z.number().int(), metadataHash: hash32, termsHash: hash32, createdBlock: bigintField, createdTxHash: hash32,
  acceptedAt: optBig, fundedAt: optBig, activatedAt: optBig, cancelledBy: address.nullable(),
});

const evidenceRow = z.object({
  id: z.string(), submitter: address, evidenceHash: hash32, evidenceURI: z.string(), submissionCount: z.number().int(),
  timestamp: bigintField, blockNumber: bigintField, txHash: hash32,
});
const rejectionRow = z.object({
  id: z.string(), approver: address, reasonHash: hash32, reasonURI: z.string(), timestamp: bigintField,
  blockNumber: bigintField, txHash: hash32,
});
export const milestoneFull = z.object({
  id: z.string(), milestoneId: z.number().int(), amount: bigintField, dueDate: bigintField, specHash: hash32,
  status: milestoneStatus, submissionCount: z.number().int(), lastActionAt: optBig, latestEvidenceHash: hash32.nullable(),
  latestEvidenceURI: z.string().nullable(), latestReasonHash: hash32.nullable(), latestReasonURI: z.string().nullable(),
  approvedAmount: optBig, autoApproved: z.boolean().nullable(), approvedBy: address.nullable(), refundedAmount: optBig,
  settledToRecipient: optBig, settledToFunder: optBig, settledByTimeout: z.boolean().nullable(),
  evidence: z.array(evidenceRow), rejections: z.array(rejectionRow),
});

const disputeEvidenceRow = z.object({
  id: z.string(), party: address, evidenceHash: hash32, evidenceURI: z.string(), sequence: z.number().int(),
  timestamp: bigintField, blockNumber: bigintField, txHash: hash32,
});
export const disputeBase = z.object({
  id: decimalId, openedBy: address, amount: bigintField, deadline: bigintField, reasonHash: hash32, reasonURI: z.string(),
  status: disputeStatus, openedAt: bigintField, evidenceCount: z.number().int(), resolvedAt: optBig,
  resolvedBy: address.nullable(), recipientAmount: optBig, funderAmount: optBig, byTimeout: z.boolean().nullable(),
  rulingHash: hash32.nullable(), rulingURI: z.string().nullable(),
  milestone: z.object({ id: z.string(), milestoneId: z.number().int() }),
});
export const disputeWithEvidence = disputeBase.extend({ evidence: z.array(disputeEvidenceRow) });
export const disputeWithAgreement = disputeBase.extend({
  agreement: z.object({
    id: decimalId, funder: address, recipient: address, approver: address, arbitrator: address, status: agreementStatus,
  }),
});

export const creditRow = z.object({
  id: z.string(), agreementLevel: z.boolean(), account: address, amount: bigintField, reason: creditReason,
  timestamp: bigintField, blockNumber: bigintField, txHash: hash32, milestone: z.object({ milestoneId: z.number().int() }).nullable(),
});
export const claimRow = z.object({
  id: z.string(), kind: claimKind, claimant: address, to: address, amount: bigintField, timestamp: bigintField,
  blockNumber: bigintField, txHash: hash32,
});
export const eventLogRow = z.object({
  id: z.string(), type: z.string(), actor: address.nullable(), txHash: hash32, blockNumber: bigintField,
  logIndex: z.number().int(), timestamp: bigintField, chainId: z.number().int(),
  agreement: z.object({ id: decimalId }).nullable(),
});
export const balanceRow = z.object({
  id: z.string(), account: address, claimableIndexed: bigintField,
  agreement: z.object({ id: decimalId, status: agreementStatus }),
});
export const protocolState = z.object({
  id: z.literal("protocol"), escrow: address.nullable(), disputeResolver: address.nullable(), paused: z.boolean(),
  pausedAt: optBig, pausedBy: address.nullable(), unpausedAt: optBig, unpausedBy: address.nullable(),
  surplusSweptTotal: bigintField, lastSurplusSweptTo: address.nullable(),
});
export const arbitratorRole = z.object({
  id: address, isActive: z.boolean(), grantedAt: optBig, grantedBy: address.nullable(), revokedAt: optBig, revokedBy: address.nullable(),
});
export const chainMetadata = z.object({
  chain_id: z.number().int(), start_block: z.number().int(), block_height: z.number().int(),
  latest_processed_block: z.number().int().nullable(), num_events_processed: z.number().int().nullable(),
  is_hyper_sync: z.boolean(), timestamp_caught_up_to_head_or_endblock: z.string().nullable(),
});

// ---- per-query response shapes (root fields exactly as returned by Hasura)
export const agreementsResponse = z.object({ Agreement: z.array(agreementSummary) });
export const agreementDetailResponse = z.object({
  Agreement_by_pk: agreementFull
    .extend({
      milestones: z.array(milestoneFull), disputes: z.array(disputeWithEvidence), credits: z.array(creditRow),
      claims: z.array(claimRow),
    })
    .nullable(),
});
export const eventsResponse = z.object({ EventLog: z.array(eventLogRow) });
export const disputesResponse = z.object({ Dispute: z.array(disputeWithAgreement) });
export const balancesResponse = z.object({ Balance: z.array(balanceRow) });
export const claimableResponse = z.object({ Balance_by_pk: balanceRow.nullable() });
export const protocolStateResponse = z.object({ ProtocolState_by_pk: protocolState.nullable() });
export const arbitratorsResponse = z.object({ ArbitratorRole: z.array(arbitratorRole) });
export const indexerStatusResponse = z.object({ chain_metadata: z.array(chainMetadata) });
