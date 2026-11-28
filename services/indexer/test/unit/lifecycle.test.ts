import { beforeEach, describe, expect, it } from "vitest";
import * as L from "../../src/lib/logic.js";
import type { Agreement, Balance, Claim, Credit, Dispute, DisputeEvidence, Evidence, EventLog, Inconsistency, Milestone, ProtocolState } from "../../src/lib/types.js";
import { APPROVER, ARBITRATOR, ETH, FUNDER, H, KEEPER, MAX, MemDb, RECIPIENT, ev, resetClock } from "./helpers.js";

let db: MemDb;
beforeEach(() => { db = new MemDb(); resetClock(); });

async function create(d: MemDb, id = 1n, amounts = [1n * ETH, 2n * ETH, 3n * ETH], block = 10, t = 1000) {
  await L.onAgreementCreated(ev("AgreementCreated", {
    agreementId: id, funder: FUNDER, recipient: RECIPIENT, approver: APPROVER, arbitrator: ARBITRATOR,
    totalAmount: amounts.reduce((a, b) => a + b, 0n), milestoneCount: amounts.length, activationDeadline: 5000n,
    reviewWindow: 600, disputeWindow: 600, arbitrationWindow: 1200, timeoutRecipientBps: 5000,
    metadataHash: H(0xaa), termsHash: H(0xbb),
  }, block, t), d.ctx);
  for (let i = 0; i < amounts.length; i++) {
    await L.onMilestoneDefined(ev("MilestoneDefined", { agreementId: id, milestoneId: BigInt(i), amount: amounts[i], dueDate: 9000n + BigInt(i), specHash: H(0x10 + i) }, block, t), d.ctx);
  }
}
const A = (id = "1") => db.get<Agreement>("Agreement", id);
const M = (a: string, m: number) => db.get<Milestone>("Milestone", `${a}-${m}`);

async function acceptAndFund(d: MemDb, id = 1n, total = 6n * ETH) {
  await L.onAgreementAccepted(ev("AgreementAccepted", { agreementId: id, recipient: RECIPIENT }, 11, 1100), d.ctx);
  await L.onEscrowFunded(ev("EscrowFunded", { agreementId: id, funder: FUNDER, amount: total }, 12, 1200), d.ctx);
  await L.onAgreementActivated(ev("AgreementActivated", { agreementId: id, activatedAt: 1200n }, 12, 1200), d.ctx);
}
const submit = (d: MemDb, m: bigint, n: number, hash: number, block = 13, t = 1300) =>
  L.onMilestoneSubmitted(ev("MilestoneSubmitted", { agreementId: 1n, milestoneId: m, recipient: RECIPIENT, evidenceHash: H(hash), evidenceURI: `ipfs://cid${n}`, submissionCount: n }, block, t), d.ctx);

describe("registry events (IDX-T03..T07)", () => {
  it("creates an agreement with 3 milestones, lower-cased addresses and BigInt amounts", async () => {
    await create(db);
    expect(A()).toMatchObject({ status: "Proposed", funder: FUNDER.toLowerCase(), recipient: RECIPIENT.toLowerCase(), totalAmount: 6n * ETH, milestoneCount: 3, metadataHash: H(0xaa), termsHash: H(0xbb), timeoutRecipientBps: 5000, createdBlock: 10n });
    expect(db.all<Milestone>("Milestone")).toHaveLength(3);
    expect(M("1", 2)).toMatchObject({ amount: 3n * ETH, status: "Pending", specHash: H(0x12), dueDate: 9002n });
  });
  it("accept/fund/activate in both orders", async () => {
    await create(db, 1n); await create(db, 2n);
    await acceptAndFund(db, 1n);
    expect(A("1")).toMatchObject({ status: "Active", accepted: true, funded: true, fundedAmount: 6n * ETH, lockedAmount: 6n * ETH, activatedAt: 1200n, acceptedAt: 1100n });
    await L.onEscrowFunded(ev("EscrowFunded", { agreementId: 2n, funder: FUNDER, amount: 6n * ETH }), db.ctx);
    expect(A("2").status).toBe("Funded");
    await L.onAgreementAccepted(ev("AgreementAccepted", { agreementId: 2n, recipient: RECIPIENT }), db.ctx);
    expect(A("2").status).toBe("Funded");
    await L.onAgreementActivated(ev("AgreementActivated", { agreementId: 2n, activatedAt: 1300n }), db.ctx);
    expect(A("2").status).toBe("Active");
  });
  it("accept without funding is Accepted", async () => {
    await create(db);
    await L.onAgreementAccepted(ev("AgreementAccepted", { agreementId: 1n, recipient: RECIPIENT }), db.ctx);
    expect(A().status).toBe("Accepted");
  });
  it.each([[0, "FunderCancelled"], [1, "RecipientDeclined"], [2, "ActivationExpired"]])("cancel reason %i -> %s", async (r, name) => {
    await create(db);
    await L.onAgreementCancelled(ev("AgreementCancelled", { agreementId: 1n, caller: FUNDER, reason: r }, 20, 2000), db.ctx);
    expect(A()).toMatchObject({ status: "Cancelled", cancelReason: name, cancelledBy: FUNDER.toLowerCase(), cancelledAt: 2000n });
  });
  it("completion", async () => {
    await create(db);
    await L.onAgreementCompleted(ev("AgreementCompleted", { agreementId: 1n }, 30, 3000), db.ctx);
    expect(A()).toMatchObject({ status: "Completed", completedAt: 3000n });
  });
  it("EscrowSet and DisputeResolverSet store addresses in ProtocolState", async () => {
    await L.onEscrowSet(ev("EscrowSet", { escrow: "0xABc0000000000000000000000000000000000001" }), db.ctx);
    await L.onDisputeResolverSet(ev("DisputeResolverSet", { resolver: "0xABc0000000000000000000000000000000000002" }), db.ctx);
    expect(db.get<ProtocolState>("ProtocolState", "protocol")).toMatchObject({ escrow: "0xabc0000000000000000000000000000000000001", disputeResolver: "0xabc0000000000000000000000000000000000002" });
  });
  it("unknown agreement throws (no silent skip)", async () => {
    await expect(L.onAgreementAccepted(ev("AgreementAccepted", { agreementId: 99n, recipient: RECIPIENT }), db.ctx)).rejects.toThrow(/unknown agreement 99/);
    await expect(L.onMilestoneDefined(ev("MilestoneDefined", { agreementId: 99n, milestoneId: 0n, amount: 1n, dueDate: 1n, specHash: H(1) }), db.ctx)).rejects.toThrow();
  });
});

describe("escrow lifecycle (IDX-T08..T16)", () => {
  it("create -> accept -> fund -> submit -> approve -> credit -> claim returns balance to zero", async () => {
    await create(db); await acceptAndFund(db);
    await submit(db, 0n, 1, 0xe1);
    expect(M("1", 0)).toMatchObject({ status: "Submitted", submissionCount: 1, lastActionAt: 1300n, latestEvidenceHash: H(0xe1), latestEvidenceURI: "ipfs://cid1" });
    await L.onMilestoneApproved(ev("MilestoneApproved", { agreementId: 1n, milestoneId: 0n, caller: APPROVER, amount: ETH, autoApproved: false }, 14, 1400), db.ctx);
    await L.onFundsCredited(ev("FundsCredited", { agreementId: 1n, milestoneId: 0n, account: RECIPIENT, amount: ETH, reason: 0 }, 14, 1400), db.ctx);
    expect(M("1", 0)).toMatchObject({ status: "Approved", autoApproved: false, approvedBy: APPROVER.toLowerCase(), approvedAmount: ETH });
    expect(A()).toMatchObject({ releasedToRecipient: ETH, lockedAmount: 5n * ETH });
    const bal = `1-${RECIPIENT.toLowerCase()}`;
    expect(db.get<Balance>("Balance", bal).claimableIndexed).toBe(ETH);
    await L.onPaymentClaimed(ev("PaymentClaimed", { agreementId: 1n, recipient: RECIPIENT, to: RECIPIENT, amount: ETH }, 15, 1500), db.ctx);
    expect(db.get<Balance>("Balance", bal).claimableIndexed).toBe(0n);
    expect(db.all<Claim>("Claim")[0]).toMatchObject({ kind: "Payment", amount: ETH });
    expect(A().paymentsClaimed).toBe(ETH);
    expect(db.all<Inconsistency>("Inconsistency")).toHaveLength(0);
  });
  it("auto-approval by keeper is flagged", async () => {
    await create(db); await acceptAndFund(db);
    await submit(db, 1n, 1, 1);
    await L.onMilestoneApproved(ev("MilestoneApproved", { agreementId: 1n, milestoneId: 1n, caller: KEEPER, amount: 2n * ETH, autoApproved: true }), db.ctx);
    await L.onFundsCredited(ev("FundsCredited", { agreementId: 1n, milestoneId: 1n, account: RECIPIENT, amount: 2n * ETH, reason: 1 }), db.ctx);
    expect(M("1", 1)).toMatchObject({ autoApproved: true, approvedBy: KEEPER.toLowerCase() });
    expect(db.all<Credit>("Credit")[0].reason).toBe("ReviewTimeout");
  });
  it("resubmission increments submissionCount and keeps all evidence rows", async () => {
    await create(db); await acceptAndFund(db);
    await submit(db, 0n, 1, 0xa1, 20, 2000);
    await L.onMilestoneRejected(ev("MilestoneRejected", { agreementId: 1n, milestoneId: 0n, approver: APPROVER, reasonHash: H(0xf1), reasonURI: "ipfs://reason1" }, 21, 2100), db.ctx);
    expect(M("1", 0)).toMatchObject({ status: "Rejected", latestReasonHash: H(0xf1), latestReasonURI: "ipfs://reason1" });
    await submit(db, 0n, 2, 0xa2, 22, 2200);
    expect(M("1", 0)).toMatchObject({ status: "Submitted", submissionCount: 2, latestEvidenceURI: "ipfs://cid2", latestEvidenceHash: H(0xa2) });
    expect(db.all<Evidence>("Evidence").map((x) => x.evidenceURI).sort()).toEqual(["ipfs://cid1", "ipfs://cid2"]);
    expect(db.all("Rejection")).toHaveLength(1);
    expect(db.all<Inconsistency>("Inconsistency")).toHaveLength(0);
  });
  it("deadline refund of a pending milestone", async () => {
    await create(db); await acceptAndFund(db);
    await L.onMilestoneRefunded(ev("MilestoneRefunded", { agreementId: 1n, milestoneId: 2n, funder: FUNDER, amount: 3n * ETH }), db.ctx);
    await L.onFundsCredited(ev("FundsCredited", { agreementId: 1n, milestoneId: 2n, account: FUNDER, amount: 3n * ETH, reason: 2 }), db.ctx);
    expect(M("1", 2)).toMatchObject({ status: "Refunded", refundedAmount: 3n * ETH });
    expect(A()).toMatchObject({ creditedToFunder: 3n * ETH, lockedAmount: 3n * ETH });
    await L.onRefundClaimed(ev("RefundClaimed", { agreementId: 1n, funder: FUNDER, to: FUNDER, amount: 3n * ETH }), db.ctx);
    expect(db.get<Balance>("Balance", `1-${FUNDER.toLowerCase()}`).claimableIndexed).toBe(0n);
    expect(A().refundsClaimed).toBe(3n * ETH);
  });
  it("cancellation refund uses the agreement-level sentinel", async () => {
    await create(db);
    await L.onEscrowFunded(ev("EscrowFunded", { agreementId: 1n, funder: FUNDER, amount: 6n * ETH }), db.ctx);
    await L.onAgreementCancelled(ev("AgreementCancelled", { agreementId: 1n, caller: RECIPIENT, reason: 1 }), db.ctx);
    await L.onFundsCredited(ev("FundsCredited", { agreementId: 1n, milestoneId: MAX, account: FUNDER, amount: 6n * ETH, reason: 3 }), db.ctx);
    expect(db.all<Credit>("Credit")[0]).toMatchObject({ agreementLevel: true, milestone_id: undefined, reason: "CancellationRefund", amount: 6n * ETH });
    expect(A().lockedAmount).toBe(0n);
    await L.onRefundClaimed(ev("RefundClaimed", { agreementId: 1n, funder: FUNDER, to: FUNDER, amount: 6n * ETH }), db.ctx);
    expect(db.get<Balance>("Balance", `1-${FUNDER.toLowerCase()}`).claimableIndexed).toBe(0n);
  });
  it("out-of-order approval is logged as an inconsistency", async () => {
    await create(db); await acceptAndFund(db);
    await L.onMilestoneApproved(ev("MilestoneApproved", { agreementId: 1n, milestoneId: 0n, caller: APPROVER, amount: ETH, autoApproved: false }), db.ctx);
    const inc = db.all<Inconsistency>("Inconsistency");
    expect(inc).toHaveLength(1);
    expect(inc[0].kind).toBe("milestone-out-of-order");
  });
  it("claim larger than credited yields a negative-balance inconsistency", async () => {
    await create(db);
    await L.onPaymentClaimed(ev("PaymentClaimed", { agreementId: 1n, recipient: RECIPIENT, to: RECIPIENT, amount: 5n }), db.ctx);
    expect(db.all<Inconsistency>("Inconsistency")[0].kind).toBe("negative-balance");
  });
});

describe("disputes (IDX-T18..T20)", () => {
  async function toDispute() {
    await create(db); await acceptAndFund(db);
    await submit(db, 0n, 1, 1, 20, 2000);
    await L.onMilestoneRejected(ev("MilestoneRejected", { agreementId: 1n, milestoneId: 0n, approver: APPROVER, reasonHash: H(2), reasonURI: "ipfs://r" }, 21, 2100), db.ctx);
    await L.onMilestoneDisputed(ev("MilestoneDisputed", { agreementId: 1n, milestoneId: 0n, opener: RECIPIENT }, 22, 2200), db.ctx);
    await L.onDisputeOpened(ev("DisputeOpened", { disputeId: 7n, agreementId: 1n, milestoneId: 0n, openedBy: RECIPIENT, amount: ETH, deadline: 9999n, reasonHash: H(3), reasonURI: "ipfs://dr" }, 22, 2200), db.ctx);
  }
  it("open -> evidence (ordered) -> resolve by arbitrator", async () => {
    await toDispute();
    expect(M("1", 0).status).toBe("Disputed");
    expect(db.get<Dispute>("Dispute", "7")).toMatchObject({ status: "Open", amount: ETH, deadline: 9999n, reasonURI: "ipfs://dr", openedBy: RECIPIENT.toLowerCase(), evidenceCount: 0 });
    for (const [i, who] of [RECIPIENT, FUNDER, RECIPIENT].entries()) {
      await L.onDisputeEvidenceSubmitted(ev("DisputeEvidenceSubmitted", { disputeId: 7n, agreementId: 1n, milestoneId: 0n, party: who, evidenceHash: H(0x50 + i), evidenceURI: `ipfs://de${i}` }, 23 + i, 2300 + i), db.ctx);
    }
    const de = db.all<DisputeEvidence>("DisputeEvidence").sort((a, b) => a.sequence - b.sequence);
    expect(de.map((x) => x.evidenceURI)).toEqual(["ipfs://de0", "ipfs://de1", "ipfs://de2"]);
    expect(de.map((x) => x.sequence)).toEqual([1, 2, 3]);
    expect(db.get<Dispute>("Dispute", "7").evidenceCount).toBe(3);
    await L.onDisputeResolved(ev("DisputeResolved", { disputeId: 7n, agreementId: 1n, milestoneId: 0n, resolvedBy: ARBITRATOR, recipientAmount: ETH / 4n, funderAmount: (ETH * 3n) / 4n, byTimeout: false, rulingHash: H(0x70), rulingURI: "ipfs://ruling" }, 30, 3000), db.ctx);
    await L.onMilestoneSettled(ev("MilestoneSettled", { agreementId: 1n, milestoneId: 0n, toRecipient: ETH / 4n, toFunder: (ETH * 3n) / 4n, byTimeout: false }, 30, 3000), db.ctx);
    expect(db.get<Dispute>("Dispute", "7")).toMatchObject({ status: "Resolved", byTimeout: false, recipientAmount: ETH / 4n, funderAmount: (ETH * 3n) / 4n, rulingURI: "ipfs://ruling", rulingHash: H(0x70), resolvedBy: ARBITRATOR.toLowerCase() });
    expect(M("1", 0)).toMatchObject({ status: "Resolved", settledToRecipient: ETH / 4n, settledToFunder: (ETH * 3n) / 4n, settledByTimeout: false });
    expect(db.all<Inconsistency>("Inconsistency")).toHaveLength(0);
  });
  it("timeout resolution is flagged byTimeout", async () => {
    await toDispute();
    await L.onDisputeResolved(ev("DisputeResolved", { disputeId: 7n, agreementId: 1n, milestoneId: 0n, resolvedBy: KEEPER, recipientAmount: ETH / 2n, funderAmount: ETH / 2n, byTimeout: true, rulingHash: H(0), rulingURI: "" }), db.ctx);
    await L.onMilestoneSettled(ev("MilestoneSettled", { agreementId: 1n, milestoneId: 0n, toRecipient: ETH / 2n, toFunder: ETH / 2n, byTimeout: true }), db.ctx);
    expect(db.get<Dispute>("Dispute", "7").byTimeout).toBe(true);
    expect(M("1", 0).settledByTimeout).toBe(true);
  });
  it("dispute opened from a Submitted milestone is allowed (no inconsistency)", async () => {
    await create(db); await acceptAndFund(db);
    await submit(db, 0n, 1, 1);
    await L.onMilestoneDisputed(ev("MilestoneDisputed", { agreementId: 1n, milestoneId: 0n, opener: FUNDER }), db.ctx);
    expect(db.all("Inconsistency")).toHaveLength(0);
  });
  it("evidence or resolution for an unknown dispute is logged, not dropped silently", async () => {
    await create(db);
    await L.onDisputeEvidenceSubmitted(ev("DisputeEvidenceSubmitted", { disputeId: 42n, agreementId: 1n, milestoneId: 0n, party: FUNDER, evidenceHash: H(1), evidenceURI: "ipfs://x" }), db.ctx);
    await L.onDisputeResolved(ev("DisputeResolved", { disputeId: 42n, agreementId: 1n, milestoneId: 0n, resolvedBy: ARBITRATOR, recipientAmount: 0n, funderAmount: 0n, byTimeout: false, rulingHash: H(1), rulingURI: "" }), db.ctx);
    expect(db.all<Inconsistency>("Inconsistency").map((i) => i.kind).sort()).toEqual(["evidence-unknown-dispute", "resolve-unknown-dispute"]);
  });
});

describe("governance (IDX-T21, T22)", () => {
  it("grant/revoke arbitrator and pauser; other roles ignored", async () => {
    await L.onRoleGranted(ev("RoleGranted", { role: L.ARBITRATOR_ROLE, account: ARBITRATOR, sender: FUNDER }, 5, 500), db.ctx);
    await L.onRoleGranted(ev("RoleGranted", { role: L.PAUSER_ROLE, account: KEEPER, sender: FUNDER }, 5, 500), db.ctx);
    await L.onRoleGranted(ev("RoleGranted", { role: H(0), account: KEEPER, sender: FUNDER }, 5, 500), db.ctx);
    expect(db.all("ArbitratorRole")).toHaveLength(1);
    expect(db.all("PauserRole")).toHaveLength(1);
    expect(db.get("ArbitratorRole", ARBITRATOR.toLowerCase())).toMatchObject({ isActive: true });
    await L.onRoleRevoked(ev("RoleRevoked", { role: L.ARBITRATOR_ROLE, account: ARBITRATOR, sender: FUNDER }, 6, 600), db.ctx);
    await L.onRoleRevoked(ev("RoleRevoked", { role: L.PAUSER_ROLE, account: KEEPER, sender: FUNDER }, 6, 600), db.ctx);
    expect(db.get("ArbitratorRole", ARBITRATOR.toLowerCase())).toMatchObject({ isActive: false, revokedAt: 600n, grantedAt: 500n });
    expect(db.get("PauserRole", KEEPER.toLowerCase())).toMatchObject({ isActive: false });
    await L.onRoleGranted(ev("RoleGranted", { role: L.ARBITRATOR_ROLE, account: ARBITRATOR, sender: FUNDER }, 7, 700), db.ctx);
    expect(db.get("ArbitratorRole", ARBITRATOR.toLowerCase())).toMatchObject({ isActive: true, revokedAt: undefined });
  });
  it("pause then unpause rows; surplus swept accumulates", async () => {
    await L.onPaused(ev("Paused", { account: KEEPER }, 8, 800), db.ctx);
    expect(db.get<ProtocolState>("ProtocolState", "protocol")).toMatchObject({ paused: true, pausedAt: 800n, pausedBy: KEEPER.toLowerCase() });
    await L.onUnpaused(ev("Unpaused", { account: FUNDER }, 9, 900), db.ctx);
    expect(db.get<ProtocolState>("ProtocolState", "protocol")).toMatchObject({ paused: false, unpausedAt: 900n, pausedAt: 800n });
    await L.onSurplusSwept(ev("SurplusSwept", { to: FUNDER, amount: 5n }), db.ctx);
    await L.onSurplusSwept(ev("SurplusSwept", { to: FUNDER, amount: 7n }), db.ctx);
    expect(db.get<ProtocolState>("ProtocolState", "protocol").surplusSweptTotal).toBe(12n);
  });
});

describe("event log and idempotency (IDX-T26)", () => {
  async function runAll(d: MemDb) {
    resetClock();
    await create(d); await acceptAndFund(d);
    await submit(d, 0n, 1, 1, 20, 2000);
    await L.onMilestoneApproved(ev("MilestoneApproved", { agreementId: 1n, milestoneId: 0n, caller: APPROVER, amount: ETH, autoApproved: false }, 21, 2100), d.ctx);
    await L.onFundsCredited(ev("FundsCredited", { agreementId: 1n, milestoneId: 0n, account: RECIPIENT, amount: ETH, reason: 0 }, 21, 2100), d.ctx);
    await L.onPaymentClaimed(ev("PaymentClaimed", { agreementId: 1n, recipient: RECIPIENT, to: RECIPIENT, amount: ETH }, 22, 2200), d.ctx);
  }
  it("replaying the same stream into a fresh DB gives an identical snapshot", async () => {
    const d1 = new MemDb(); const d2 = new MemDb();
    await runAll(d1); await runAll(d2);
    expect(d1.snapshot()).toBe(d2.snapshot());
    expect(d1.snapshot().length).toBeGreaterThan(100);
  });
  it("event log ids are chainId_block_logIndex and carry tx hash, actor and agreement", async () => {
    await create(db);
    const logs = db.all<EventLog>("EventLog");
    expect(logs.length).toBe(4);
    const first = logs.find((l) => l.type === "AgreementCreated")!;
    expect(first.id).toMatch(/^11155111_10_\d+$/);
    expect(first).toMatchObject({ agreement_id: "1", actor: FUNDER.toLowerCase(), blockNumber: 10n, timestamp: 1000n, chainId: 11155111 });
    expect(first.txHash).toMatch(/^0x/);
  });
});
