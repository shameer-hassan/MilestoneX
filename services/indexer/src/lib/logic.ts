// Deterministic, idempotent event-handler logic (AC-IDX-02..06, -08).
// Rules: event data only (no RPC, no wall clock); ids derive from event coordinates or contract ids;
// every field is assigned from the event or computed from previously indexed event data, so replaying
// the same event stream yields identical entities. Hashes and URIs are stored exactly as emitted.
import type {
  Agreement, AgreementStatus, CancelReason, Ctx, CreditReason, Ev, Milestone, MilestoneStatus, Params,
} from "./types.js";

export const AGREEMENT_LEVEL = (1n << 256n) - 1n; // type(uint256).max sentinel in FundsCredited
// keccak256("ARBITRATOR_ROLE") / keccak256("PAUSER_ROLE") (verified against viem in test/unit/roles.test.ts)
export const ARBITRATOR_ROLE = "0x16ceee8289685dd2a02b9c8ae81d2df373176ce53519e6284e2a2950d6546ffa";
export const PAUSER_ROLE = "0x65d7a28e3265b37a6474929f336521b332c1681b933f6cb9f3376673440d862a";
export const PROTOCOL_ID = "protocol";

const CANCEL_REASONS: CancelReason[] = ["FunderCancelled", "RecipientDeclined", "ActivationExpired"];
const CREDIT_REASONS: CreditReason[] = ["Approval", "ReviewTimeout", "DeadlineRefund", "CancellationRefund", "ArbitrationRuling", "ArbitrationTimeout"];

const lc = (s: string) => s.toLowerCase();
const big = (n: bigint | number) => BigInt(n);
const num = (n: bigint | number) => Number(n);
const mKey = (a: bigint, m: bigint) => `${a}-${m}`;

type Anyev = Ev<unknown>;
const eventId = (e: Anyev) => `${e.chainId}_${e.block.number}_${e.logIndex}`;
const ts = (e: Anyev) => big(e.block.timestamp);
const blk = (e: Anyev) => big(e.block.number);

function enumValue<T extends string>(list: T[], idx: bigint | number, what: string): T {
  const v = list[Number(idx)];
  if (v === undefined) throw new Error(`unknown ${what} enum value ${idx}`);
  return v;
}

async function logEvent(ctx: Ctx, e: Anyev, type: string, agreementId: bigint | undefined, actor: string | undefined) {
  ctx.EventLog.set({
    id: eventId(e), type, agreement_id: agreementId === undefined ? undefined : agreementId.toString(),
    actor: actor === undefined ? undefined : lc(actor), txHash: e.transaction.hash, blockNumber: blk(e),
    logIndex: e.logIndex, timestamp: ts(e), chainId: e.chainId,
  });
}

function emptyProtocol() {
  return { id: PROTOCOL_ID, paused: false, surplusSweptTotal: 0n };
}

async function protocol(ctx: Ctx) {
  return (await ctx.ProtocolState.get(PROTOCOL_ID)) ?? emptyProtocol();
}

async function inconsistency(ctx: Ctx, e: Anyev, kind: string, message: string, agreementId?: bigint) {
  ctx.Inconsistency.set({
    id: `${eventId(e)}_${kind}`, kind, message, agreementId: agreementId?.toString(),
    blockNumber: blk(e), txHash: e.transaction.hash,
  });
}

async function requireAgreement(ctx: Ctx, id: bigint, evName: string): Promise<Agreement> {
  const a = await ctx.Agreement.get(id.toString());
  if (!a) throw new Error(`${evName}: unknown agreement ${id} (event arrived before AgreementCreated)`);
  return a;
}

async function requireMilestone(ctx: Ctx, a: bigint, m: bigint, evName: string): Promise<Milestone> {
  const x = await ctx.Milestone.get(mKey(a, m));
  if (!x) throw new Error(`${evName}: unknown milestone ${a}-${m} (event arrived before MilestoneDefined)`);
  return x;
}

/** Records an inconsistency (and still applies the transition) when the previous status is not allowed. */
async function transition(
  ctx: Ctx, e: Anyev, m: Milestone, allowed: MilestoneStatus[], next: MilestoneStatus, evName: string,
): Promise<Milestone> {
  if (!allowed.includes(m.status)) {
    await inconsistency(ctx, e, "milestone-out-of-order", `${evName}: milestone ${m.id} was ${m.status}, expected one of ${allowed.join("/")}`, BigInt(m.agreement_id));
  }
  return { ...m, status: next };
}

function relock(a: Agreement): Agreement {
  return { ...a, lockedAmount: a.fundedAmount - a.releasedToRecipient - a.creditedToFunder };
}

// ---------------------------------------------------------------- ProjectRegistry

export async function onAgreementCreated(e: Ev<Params["AgreementCreated"]>, ctx: Ctx) {
  const p = e.params;
  ctx.Agreement.set({
    id: p.agreementId.toString(), funder: lc(p.funder), recipient: lc(p.recipient), approver: lc(p.approver),
    arbitrator: lc(p.arbitrator), status: "Proposed", accepted: false, funded: false, totalAmount: p.totalAmount,
    milestoneCount: num(p.milestoneCount), activationDeadline: big(p.activationDeadline),
    reviewWindow: num(p.reviewWindow), disputeWindow: num(p.disputeWindow), arbitrationWindow: num(p.arbitrationWindow),
    timeoutRecipientBps: num(p.timeoutRecipientBps), metadataHash: p.metadataHash, termsHash: p.termsHash,
    createdAt: ts(e), createdBlock: blk(e), createdTxHash: e.transaction.hash, fundedAmount: 0n,
    releasedToRecipient: 0n, creditedToFunder: 0n, lockedAmount: 0n, paymentsClaimed: 0n, refundsClaimed: 0n,
  });
  await logEvent(ctx, e, "AgreementCreated", p.agreementId, p.funder);
}

export async function onMilestoneDefined(e: Ev<Params["MilestoneDefined"]>, ctx: Ctx) {
  const p = e.params;
  await requireAgreement(ctx, p.agreementId, "MilestoneDefined");
  ctx.Milestone.set({
    id: mKey(p.agreementId, p.milestoneId), agreement_id: p.agreementId.toString(), milestoneId: num(p.milestoneId),
    amount: p.amount, dueDate: big(p.dueDate), specHash: p.specHash, status: "Pending", submissionCount: 0,
  });
  await logEvent(ctx, e, "MilestoneDefined", p.agreementId, undefined);
}

export async function onAgreementAccepted(e: Ev<Params["AgreementAccepted"]>, ctx: Ctx) {
  const a = await requireAgreement(ctx, e.params.agreementId, "AgreementAccepted");
  const status: AgreementStatus = a.status === "Proposed" ? "Accepted" : a.status; // Funded stays Funded until Activated
  ctx.Agreement.set({ ...a, accepted: true, acceptedAt: ts(e), status });
  await logEvent(ctx, e, "AgreementAccepted", e.params.agreementId, e.params.recipient);
}

export async function onAgreementActivated(e: Ev<Params["AgreementActivated"]>, ctx: Ctx) {
  const a = await requireAgreement(ctx, e.params.agreementId, "AgreementActivated");
  ctx.Agreement.set({ ...a, status: "Active", activatedAt: big(e.params.activatedAt) });
  await logEvent(ctx, e, "AgreementActivated", e.params.agreementId, undefined);
}

export async function onAgreementCancelled(e: Ev<Params["AgreementCancelled"]>, ctx: Ctx) {
  const p = e.params;
  const a = await requireAgreement(ctx, p.agreementId, "AgreementCancelled");
  ctx.Agreement.set({
    ...a, status: "Cancelled", cancelledAt: ts(e), cancelledBy: lc(p.caller),
    cancelReason: enumValue(CANCEL_REASONS, p.reason, "CancelReason"),
  });
  await logEvent(ctx, e, "AgreementCancelled", p.agreementId, p.caller);
}

export async function onAgreementCompleted(e: Ev<Params["AgreementCompleted"]>, ctx: Ctx) {
  const a = await requireAgreement(ctx, e.params.agreementId, "AgreementCompleted");
  ctx.Agreement.set({ ...a, status: "Completed", completedAt: ts(e) });
  await logEvent(ctx, e, "AgreementCompleted", e.params.agreementId, undefined);
}

export async function onEscrowSet(e: Ev<Params["EscrowSet"]>, ctx: Ctx) {
  ctx.ProtocolState.set({ ...(await protocol(ctx)), escrow: lc(e.params.escrow) });
  await logEvent(ctx, e, "EscrowSet", undefined, undefined);
}

// ---------------------------------------------------------------- MilestoneEscrow

export async function onEscrowFunded(e: Ev<Params["EscrowFunded"]>, ctx: Ctx) {
  const p = e.params;
  const a = await requireAgreement(ctx, p.agreementId, "EscrowFunded");
  // Proposed -> Funded; Accepted stays until the AgreementActivated event that follows in the same tx.
  const status: AgreementStatus = a.status === "Proposed" ? "Funded" : a.status;
  ctx.Agreement.set(relock({ ...a, funded: true, fundedAt: ts(e), fundedAmount: p.amount, status }));
  await logEvent(ctx, e, "EscrowFunded", p.agreementId, p.funder);
}

export async function onMilestoneSubmitted(e: Ev<Params["MilestoneSubmitted"]>, ctx: Ctx) {
  const p = e.params;
  const m0 = await requireMilestone(ctx, p.agreementId, p.milestoneId, "MilestoneSubmitted");
  const m = await transition(ctx, e, m0, ["Pending", "Rejected"], "Submitted", "MilestoneSubmitted");
  ctx.Milestone.set({
    ...m, submissionCount: num(p.submissionCount), lastActionAt: ts(e),
    latestEvidenceHash: p.evidenceHash, latestEvidenceURI: p.evidenceURI,
  });
  ctx.Evidence.set({
    id: eventId(e), agreement_id: p.agreementId.toString(), milestone_id: m.id, submitter: lc(p.recipient),
    evidenceHash: p.evidenceHash, evidenceURI: p.evidenceURI, submissionCount: num(p.submissionCount),
    timestamp: ts(e), blockNumber: blk(e), txHash: e.transaction.hash,
  });
  await logEvent(ctx, e, "MilestoneSubmitted", p.agreementId, p.recipient);
}

export async function onMilestoneApproved(e: Ev<Params["MilestoneApproved"]>, ctx: Ctx) {
  const p = e.params;
  const m0 = await requireMilestone(ctx, p.agreementId, p.milestoneId, "MilestoneApproved");
  const m = await transition(ctx, e, m0, ["Submitted"], "Approved", "MilestoneApproved");
  ctx.Milestone.set({ ...m, approvedAmount: p.amount, autoApproved: p.autoApproved, approvedBy: lc(p.caller), lastActionAt: ts(e) });
  await logEvent(ctx, e, "MilestoneApproved", p.agreementId, p.caller);
}

export async function onMilestoneRejected(e: Ev<Params["MilestoneRejected"]>, ctx: Ctx) {
  const p = e.params;
  const m0 = await requireMilestone(ctx, p.agreementId, p.milestoneId, "MilestoneRejected");
  const m = await transition(ctx, e, m0, ["Submitted"], "Rejected", "MilestoneRejected");
  ctx.Milestone.set({ ...m, latestReasonHash: p.reasonHash, latestReasonURI: p.reasonURI, lastActionAt: ts(e) });
  ctx.Rejection.set({
    id: eventId(e), agreement_id: p.agreementId.toString(), milestone_id: m.id, approver: lc(p.approver),
    reasonHash: p.reasonHash, reasonURI: p.reasonURI, timestamp: ts(e), blockNumber: blk(e), txHash: e.transaction.hash,
  });
  await logEvent(ctx, e, "MilestoneRejected", p.agreementId, p.approver);
}

export async function onMilestoneRefunded(e: Ev<Params["MilestoneRefunded"]>, ctx: Ctx) {
  const p = e.params;
  const m0 = await requireMilestone(ctx, p.agreementId, p.milestoneId, "MilestoneRefunded");
  const m = await transition(ctx, e, m0, ["Pending", "Rejected"], "Refunded", "MilestoneRefunded");
  ctx.Milestone.set({ ...m, refundedAmount: p.amount, lastActionAt: ts(e) });
  await logEvent(ctx, e, "MilestoneRefunded", p.agreementId, p.funder);
}

export async function onMilestoneDisputed(e: Ev<Params["MilestoneDisputed"]>, ctx: Ctx) {
  const p = e.params;
  const m0 = await requireMilestone(ctx, p.agreementId, p.milestoneId, "MilestoneDisputed");
  const m = await transition(ctx, e, m0, ["Submitted", "Rejected"], "Disputed", "MilestoneDisputed");
  ctx.Milestone.set({ ...m, lastActionAt: ts(e) });
  await logEvent(ctx, e, "MilestoneDisputed", p.agreementId, p.opener);
}

export async function onMilestoneSettled(e: Ev<Params["MilestoneSettled"]>, ctx: Ctx) {
  const p = e.params;
  const m0 = await requireMilestone(ctx, p.agreementId, p.milestoneId, "MilestoneSettled");
  const m = await transition(ctx, e, m0, ["Disputed"], "Resolved", "MilestoneSettled");
  ctx.Milestone.set({
    ...m, settledToRecipient: p.toRecipient, settledToFunder: p.toFunder, settledByTimeout: p.byTimeout, lastActionAt: ts(e),
  });
  await logEvent(ctx, e, "MilestoneSettled", p.agreementId, undefined);
}

async function addBalance(ctx: Ctx, e: Anyev, agreementId: bigint, account: string, delta: bigint) {
  const id = `${agreementId}-${lc(account)}`;
  const cur = await ctx.Balance.get(id);
  const next = (cur?.claimableIndexed ?? 0n) + delta;
  ctx.Balance.set({ id, agreement_id: agreementId.toString(), account: lc(account), claimableIndexed: next });
  if (next < 0n) await inconsistency(ctx, e, "negative-balance", `claimableIndexed for ${id} is ${next}`, agreementId);
}

export async function onFundsCredited(e: Ev<Params["FundsCredited"]>, ctx: Ctx) {
  const p = e.params;
  const a = await requireAgreement(ctx, p.agreementId, "FundsCredited");
  const agreementLevel = p.milestoneId === AGREEMENT_LEVEL;
  ctx.Credit.set({
    id: eventId(e), agreement_id: a.id, milestone_id: agreementLevel ? undefined : mKey(p.agreementId, p.milestoneId),
    agreementLevel, account: lc(p.account), amount: p.amount, reason: enumValue(CREDIT_REASONS, p.reason, "CreditReason"),
    timestamp: ts(e), blockNumber: blk(e), txHash: e.transaction.hash,
  });
  const toRecipient = lc(p.account) === a.recipient;
  ctx.Agreement.set(relock({
    ...a,
    releasedToRecipient: a.releasedToRecipient + (toRecipient ? p.amount : 0n),
    creditedToFunder: a.creditedToFunder + (toRecipient ? 0n : p.amount),
  }));
  await addBalance(ctx, e, p.agreementId, p.account, p.amount);
  await logEvent(ctx, e, "FundsCredited", p.agreementId, p.account);
}

export async function onPaymentClaimed(e: Ev<Params["PaymentClaimed"]>, ctx: Ctx) {
  const p = e.params;
  const a = await requireAgreement(ctx, p.agreementId, "PaymentClaimed");
  ctx.Claim.set({
    id: eventId(e), agreement_id: a.id, kind: "Payment", claimant: lc(p.recipient), to: lc(p.to), amount: p.amount,
    timestamp: ts(e), blockNumber: blk(e), txHash: e.transaction.hash,
  });
  ctx.Agreement.set({ ...a, paymentsClaimed: a.paymentsClaimed + p.amount });
  await addBalance(ctx, e, p.agreementId, p.recipient, -p.amount);
  await logEvent(ctx, e, "PaymentClaimed", p.agreementId, p.recipient);
}

export async function onRefundClaimed(e: Ev<Params["RefundClaimed"]>, ctx: Ctx) {
  const p = e.params;
  const a = await requireAgreement(ctx, p.agreementId, "RefundClaimed");
  ctx.Claim.set({
    id: eventId(e), agreement_id: a.id, kind: "Refund", claimant: lc(p.funder), to: lc(p.to), amount: p.amount,
    timestamp: ts(e), blockNumber: blk(e), txHash: e.transaction.hash,
  });
  ctx.Agreement.set({ ...a, refundsClaimed: a.refundsClaimed + p.amount });
  await addBalance(ctx, e, p.agreementId, p.funder, -p.amount);
  await logEvent(ctx, e, "RefundClaimed", p.agreementId, p.funder);
}

export async function onDisputeResolverSet(e: Ev<Params["DisputeResolverSet"]>, ctx: Ctx) {
  ctx.ProtocolState.set({ ...(await protocol(ctx)), disputeResolver: lc(e.params.resolver) });
  await logEvent(ctx, e, "DisputeResolverSet", undefined, undefined);
}

export async function onSurplusSwept(e: Ev<Params["SurplusSwept"]>, ctx: Ctx) {
  const ps = await protocol(ctx);
  ctx.ProtocolState.set({ ...ps, surplusSweptTotal: ps.surplusSweptTotal + e.params.amount, lastSurplusSweptTo: lc(e.params.to) });
  await logEvent(ctx, e, "SurplusSwept", undefined, e.params.to);
}

// ---------------------------------------------------------------- DisputeResolver

export async function onDisputeOpened(e: Ev<Params["DisputeOpened"]>, ctx: Ctx) {
  const p = e.params;
  await requireAgreement(ctx, p.agreementId, "DisputeOpened");
  ctx.Dispute.set({
    id: p.disputeId.toString(), agreement_id: p.agreementId.toString(), milestone_id: mKey(p.agreementId, p.milestoneId),
    openedBy: lc(p.openedBy), amount: p.amount, deadline: big(p.deadline), reasonHash: p.reasonHash, reasonURI: p.reasonURI,
    status: "Open", openedAt: ts(e), evidenceCount: 0,
  });
  await logEvent(ctx, e, "DisputeOpened", p.agreementId, p.openedBy);
}

export async function onDisputeEvidenceSubmitted(e: Ev<Params["DisputeEvidenceSubmitted"]>, ctx: Ctx) {
  const p = e.params;
  const d = await ctx.Dispute.get(p.disputeId.toString());
  if (!d) {
    await inconsistency(ctx, e, "evidence-unknown-dispute", `DisputeEvidenceSubmitted for unknown dispute ${p.disputeId}`, p.agreementId);
    return;
  }
  const sequence = d.evidenceCount + 1;
  ctx.Dispute.set({ ...d, evidenceCount: sequence });
  ctx.DisputeEvidence.set({
    id: eventId(e), dispute_id: d.id, agreement_id: p.agreementId.toString(), milestone_id: mKey(p.agreementId, p.milestoneId),
    party: lc(p.party), evidenceHash: p.evidenceHash, evidenceURI: p.evidenceURI, sequence, timestamp: ts(e),
    blockNumber: blk(e), txHash: e.transaction.hash,
  });
  await logEvent(ctx, e, "DisputeEvidenceSubmitted", p.agreementId, p.party);
}

export async function onDisputeResolved(e: Ev<Params["DisputeResolved"]>, ctx: Ctx) {
  const p = e.params;
  const d = await ctx.Dispute.get(p.disputeId.toString());
  if (!d) {
    await inconsistency(ctx, e, "resolve-unknown-dispute", `DisputeResolved for unknown dispute ${p.disputeId}`, p.agreementId);
    return;
  }
  ctx.Dispute.set({
    ...d, status: "Resolved", resolvedAt: ts(e), resolvedBy: lc(p.resolvedBy), recipientAmount: p.recipientAmount,
    funderAmount: p.funderAmount, byTimeout: p.byTimeout, rulingHash: p.rulingHash, rulingURI: p.rulingURI,
  });
  await logEvent(ctx, e, "DisputeResolved", p.agreementId, p.resolvedBy);
}

// ---------------------------------------------------------------- EscrowGovernance

export async function onRoleGranted(e: Ev<Params["RoleGranted"]>, ctx: Ctx) {
  const p = e.params;
  const role = lc(p.role);
  const id = lc(p.account);
  if (role === ARBITRATOR_ROLE) {
    const cur = await ctx.ArbitratorRole.get(id);
    ctx.ArbitratorRole.set({ ...(cur ?? { id }), id, isActive: true, grantedAt: ts(e), grantedBy: lc(p.sender), revokedAt: undefined, revokedBy: undefined });
    await logEvent(ctx, e, "ArbitratorGranted", undefined, p.account);
  } else if (role === PAUSER_ROLE) {
    ctx.PauserRole.set({ id, isActive: true, grantedAt: ts(e), revokedAt: undefined });
    await logEvent(ctx, e, "PauserGranted", undefined, p.account);
  }
}

export async function onRoleRevoked(e: Ev<Params["RoleRevoked"]>, ctx: Ctx) {
  const p = e.params;
  const role = lc(p.role);
  const id = lc(p.account);
  if (role === ARBITRATOR_ROLE) {
    const cur = await ctx.ArbitratorRole.get(id);
    ctx.ArbitratorRole.set({ ...(cur ?? { id }), id, isActive: false, revokedAt: ts(e), revokedBy: lc(p.sender) });
    await logEvent(ctx, e, "ArbitratorRevoked", undefined, p.account);
  } else if (role === PAUSER_ROLE) {
    const cur = await ctx.PauserRole.get(id);
    ctx.PauserRole.set({ ...(cur ?? { id }), id, isActive: false, revokedAt: ts(e) });
    await logEvent(ctx, e, "PauserRevoked", undefined, p.account);
  }
}

export async function onPaused(e: Ev<Params["Paused"]>, ctx: Ctx) {
  ctx.ProtocolState.set({ ...(await protocol(ctx)), paused: true, pausedAt: ts(e), pausedBy: lc(e.params.account) });
  await logEvent(ctx, e, "Paused", undefined, e.params.account);
}

export async function onUnpaused(e: Ev<Params["Unpaused"]>, ctx: Ctx) {
  ctx.ProtocolState.set({ ...(await protocol(ctx)), paused: false, unpausedAt: ts(e), unpausedBy: lc(e.params.account) });
  await logEvent(ctx, e, "Unpaused", undefined, e.params.account);
}
