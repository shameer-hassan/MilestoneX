import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { decodeEventLog, parseEther, type Abi, type Address } from "viem";

// Indexer handler logic (the pure functions the Envio handlers delegate to) and its in-memory store.
import * as L from "../../../services/indexer/src/lib/logic.js";
import type {
  Agreement, ArbitratorRole, Balance, Claim, Credit, Dispute, DisputeEvidence, Evidence, EventLog, Inconsistency,
  Milestone, PauserRole, ProtocolState, Rejection,
} from "../../../services/indexer/src/lib/types.js";
import { MemDb } from "../../../services/indexer/test/unit/helpers.js";
import DisputeResolverAbi from "../../../services/indexer/abis/DisputeResolver.json" with { type: "json" };
import EscrowGovernanceAbi from "../../../services/indexer/abis/EscrowGovernance.json" with { type: "json" };
import MilestoneEscrowAbi from "../../../services/indexer/abis/MilestoneEscrow.json" with { type: "json" };
import ProjectRegistryAbi from "../../../services/indexer/abis/ProjectRegistry.json" with { type: "json" };

import {
  DAY, REVIEW_WINDOW, RULING, URI, atNextTx, createAgreement, h, load, milestone, openDispute, publicClient, reject,
  submit, time, type Fixture,
} from "./helpers/fixture.js";

/**
 * AC-IDX-04 / IDX-T17 — reconciliation against a real Hardhat run.
 * Runs the real contracts through a scripted multi-agreement scenario, decodes every emitted log with the indexer ABIs,
 * feeds them (in block/log order) through the same pure functions the Envio handlers call, then compares the resulting
 * store with on-chain truth read through view functions. Any mismatch fails the test.
 */

const AGREEMENT_STATUS = ["None", "Proposed", "Accepted", "Funded", "Active", "Completed", "Cancelled"];
const MILESTONE_STATUS = ["Pending", "Submitted", "Rejected", "Approved", "Disputed", "Resolved", "Refunded"];
const DISPUTE_STATUS = ["None", "Open", "Resolved"];
const lc = (a: string) => a.toLowerCase();

let checks = 0;
function eq<T>(actual: T, expected: T, msg: string) {
  checks++;
  assert.deepEqual(actual, expected, `RECONCILIATION MISMATCH: ${msg}`);
}

type Handler = (e: never, ctx: never) => Promise<void>;
const HANDLERS = {
  AgreementCreated: L.onAgreementCreated, MilestoneDefined: L.onMilestoneDefined, AgreementAccepted: L.onAgreementAccepted,
  AgreementActivated: L.onAgreementActivated, AgreementCancelled: L.onAgreementCancelled, AgreementCompleted: L.onAgreementCompleted,
  EscrowSet: L.onEscrowSet, EscrowFunded: L.onEscrowFunded, MilestoneSubmitted: L.onMilestoneSubmitted,
  MilestoneApproved: L.onMilestoneApproved, MilestoneRejected: L.onMilestoneRejected, MilestoneRefunded: L.onMilestoneRefunded,
  MilestoneDisputed: L.onMilestoneDisputed, MilestoneSettled: L.onMilestoneSettled, FundsCredited: L.onFundsCredited,
  PaymentClaimed: L.onPaymentClaimed, RefundClaimed: L.onRefundClaimed, DisputeResolverSet: L.onDisputeResolverSet,
  SurplusSwept: L.onSurplusSwept, DisputeOpened: L.onDisputeOpened, DisputeEvidenceSubmitted: L.onDisputeEvidenceSubmitted,
  DisputeResolved: L.onDisputeResolved, RoleGranted: L.onRoleGranted, RoleRevoked: L.onRoleRevoked,
  Paused: L.onPaused, Unpaused: L.onUnpaused,
} as unknown as Record<string, Handler>;
// OpenZeppelin events the indexer does not subscribe to (config.yaml lists only the handled set).
const IGNORED = new Set([
  "RoleAdminChanged", "DefaultAdminTransferScheduled", "DefaultAdminTransferCanceled",
  "DefaultAdminDelayChangeScheduled", "DefaultAdminDelayChangeCanceled",
]);

async function replayAllLogs(fx: Fixture, db: MemDb) {
  const abis = new Map<string, Abi>([
    [lc(fx.governance.address), EscrowGovernanceAbi as Abi],
    [lc(fx.registry.address), ProjectRegistryAbi as Abi],
    [lc(fx.escrow.address), MilestoneEscrowAbi as Abi],
    [lc(fx.resolver.address), DisputeResolverAbi as Abi],
  ]);
  const logs = await publicClient.getLogs({ address: [...abis.keys()] as Address[], fromBlock: 0n, toBlock: "latest" });
  // The replay order must be the on-chain (block, logIndex) order.
  for (let i = 1; i < logs.length; i++) {
    const p = logs[i - 1];
    const c = logs[i];
    assert.ok(c.blockNumber > p.blockNumber || (c.blockNumber === p.blockNumber && c.logIndex > p.logIndex), "logs not ordered");
  }
  const chainId = await publicClient.getChainId();
  const stamps = new Map<bigint, bigint>();
  const counts: Record<string, number> = {};
  for (const log of logs) {
    if (!stamps.has(log.blockNumber)) stamps.set(log.blockNumber, (await publicClient.getBlock({ blockNumber: log.blockNumber })).timestamp);
    const dec = decodeEventLog({ abi: abis.get(lc(log.address))!, data: log.data, topics: log.topics });
    const name = String(dec.eventName);
    if (IGNORED.has(name)) continue;
    const handler = HANDLERS[name];
    assert.ok(handler, `no indexer handler for emitted event ${name}`);
    counts[name] = (counts[name] ?? 0) + 1;
    const role = (dec.args as { role?: string } | undefined)?.role;
    if (role !== undefined && lc(role) !== L.ARBITRATOR_ROLE && lc(role) !== L.PAUSER_ROLE) counts.unloggedOtherRoles = (counts.unloggedOtherRoles ?? 0) + 1;
    await handler(
      {
        params: dec.args, chainId, logIndex: log.logIndex, srcAddress: log.address,
        block: { number: log.blockNumber, timestamp: stamps.get(log.blockNumber)! }, transaction: { hash: log.transactionHash },
      } as never,
      db.ctx as never,
    );
  }
  return { counts, total: logs.length };
}

describe("AC-IDX-04 / IDX-T17 — indexer store reconciles with a real Hardhat run", () => {
  it("replays every emitted log and matches on-chain truth", { timeout: 110_000 }, async () => {
    const fx = await load();
    const { admin, funder, recipient, approver, arbitrator, outsider, arbitrator2, keeper } = fx;
    const w = (x: { account: unknown }) => ({ account: x.account as never });
    const gov = fx.governance;
    const ids: bigint[] = [];

    // ---- governance: pause/unpause, role grants/revocations
    await gov.write.pause(w(admin));
    await gov.write.unpause(w(admin));
    const arbRole = await gov.read.ARBITRATOR_ROLE();
    const pauserRole = await gov.read.PAUSER_ROLE();
    await gov.write.grantRole([arbRole, outsider.account.address], w(admin));
    await gov.write.revokeRole([arbRole, arbitrator2.account.address], w(admin));
    await gov.write.grantRole([pauserRole, keeper.account.address], w(admin));
    await gov.write.revokeRole([pauserRole, keeper.account.address], w(admin));

    // ---- Agreement 1: manual approve, auto-approve (time travel), reject -> dispute -> evidence -> ruling, claims
    const a1 = await createAgreement(fx);
    ids.push(a1.id);
    await fx.registry.write.acceptAgreement([a1.id, a1.termsHash], w(recipient));
    await fx.escrow.write.fund([a1.id], { ...w(funder), value: a1.total });
    await submit(fx, a1.id, 0n, h("a1m0-ev"));
    await fx.escrow.write.approveMilestone([a1.id, 0n], w(approver));
    await submit(fx, a1.id, 1n, h("a1m1-ev"));
    await atNextTx((await milestone(fx, a1.id, 1n)).lastActionAt + REVIEW_WINDOW);
    await fx.escrow.write.approveAfterReviewTimeout([a1.id, 1n], w(keeper));
    await fx.escrow.write.claim([a1.id], w(recipient));
    await submit(fx, a1.id, 2n, h("a1m2-ev"));
    await reject(fx, a1.id, 2n);
    const d1 = await openDispute(fx, a1.id, 2n, "recipient");
    await fx.resolver.write.submitDisputeEvidence([d1, h("d1-recipient"), "ipfs://d1-r"], w(recipient));
    await fx.resolver.write.submitDisputeEvidence([d1, h("d1-funder"), "ipfs://d1-f"], w(funder));
    await fx.resolver.write.submitDisputeEvidence([d1, h("d1-recipient-2"), "ipfs://d1-r2"], w(recipient));
    await fx.resolver.write.resolveDispute([d1, (a1.milestones[2].amount * 4n) / 10n, RULING, URI], w(arbitrator));
    await fx.escrow.write.claim([a1.id], w(recipient));
    await fx.escrow.write.claimTo([a1.id, outsider.account.address], w(funder));

    // ---- Agreement 2: reject, resubmit, funder disputes the Submitted milestone -> timeout split; m1 reclaimed after its due date
    const a2 = await createAgreement(fx, {}, [parseEther("1.5"), parseEther("0.5")]);
    ids.push(a2.id);
    await fx.registry.write.acceptAgreement([a2.id, a2.termsHash], w(recipient));
    await fx.escrow.write.fund([a2.id], { ...w(funder), value: a2.total });
    await submit(fx, a2.id, 0n, h("a2m0-ev1"));
    await reject(fx, a2.id, 0n);
    await submit(fx, a2.id, 0n, h("a2m0-ev2"));
    const d2 = await openDispute(fx, a2.id, 0n, "funder");
    await fx.resolver.write.submitDisputeEvidence([d2, h("d2-funder"), "ipfs://d2-f"], w(funder));
    await atNextTx((await fx.resolver.read.getDispute([d2])).deadline);
    await fx.resolver.write.resolveByTimeout([d2], w(keeper));
    await atNextTx(a2.milestones[1].dueDate + 1n);
    await fx.escrow.write.reclaimExpiredMilestone([a2.id, 1n], w(funder));
    await fx.escrow.write.claim([a2.id], w(recipient));
    await fx.escrow.write.claim([a2.id], w(funder));

    // ---- Agreement 3: funded, declined by the recipient -> cancellation refund -> claimed
    const a3 = await createAgreement(fx);
    ids.push(a3.id);
    await fx.escrow.write.fund([a3.id], { ...w(funder), value: a3.total });
    await fx.registry.write.cancelAgreement([a3.id], w(recipient));
    await fx.escrow.write.refundCancelledAgreement([a3.id], w(outsider));
    await fx.escrow.write.claim([a3.id], w(funder));

    // ---- Agreement 4: unfunded, cancelled by the funder. Agreement 5: unfunded, expires after the activation deadline.
    const a4 = await createAgreement(fx);
    ids.push(a4.id);
    await fx.registry.write.cancelAgreement([a4.id], w(funder));
    const a5 = await createAgreement(fx);
    ids.push(a5.id);
    await atNextTx((await fx.registry.read.getAgreement([a5.id])).activationDeadline + 1n);
    await fx.registry.write.expireAgreement([a5.id], w(outsider));

    // ---- Agreement 6: accepted + funded, left Active with a Submitted milestone (live, non-terminal state)
    const a6 = await createAgreement(fx, {}, [parseEther("0.25"), parseEther("0.75")]);
    ids.push(a6.id);
    await fx.registry.write.acceptAgreement([a6.id, a6.termsHash], w(recipient));
    await fx.escrow.write.fund([a6.id], { ...w(funder), value: a6.total });
    await submit(fx, a6.id, 0n, h("a6m0-ev"));

    // leave the protocol paused at the end (the re-pause cooldown has elapsed)
    await atNextTx(BigInt(await time.latest()) + 2n * DAY);
    await gov.write.pause(w(admin));

    // ------------------------------------------------------------------ replay through the indexer logic
    const db = new MemDb();
    const { counts, total } = await replayAllLogs(fx, db);
    console.log(`replayed ${total} logs; handled events: ${JSON.stringify(counts)}`);
    for (const must of [
      "AgreementCreated", "MilestoneDefined", "AgreementAccepted", "AgreementActivated", "AgreementCancelled",
      "AgreementCompleted", "EscrowFunded", "MilestoneSubmitted", "MilestoneApproved", "MilestoneRejected",
      "MilestoneRefunded", "MilestoneDisputed", "MilestoneSettled", "FundsCredited", "PaymentClaimed", "RefundClaimed",
      "DisputeOpened", "DisputeEvidenceSubmitted", "DisputeResolved", "RoleGranted", "RoleRevoked", "Paused",
      "Unpaused", "EscrowSet", "DisputeResolverSet",
    ]) {
      assert.ok((counts[must] ?? 0) > 0, `scenario did not emit ${must}`);
    }
    const disputes = db.all<Dispute>("Dispute");
    assert.ok(disputes.some((d) => d.byTimeout === true) && disputes.some((d) => d.byTimeout === false), "need a timeout and a ruling dispute");
    assert.ok(db.all<Milestone>("Milestone").some((m) => m.autoApproved === true), "need an auto-approved milestone");
    eq(db.all<Inconsistency>("Inconsistency").map((i) => i.message), [], "indexer logged inconsistencies");

    // ------------------------------------------------------------------ reconciliation against view functions
    eq(BigInt(db.all<Agreement>("Agreement").length), await fx.registry.read.agreementCount(), "registry agreementCount");

    for (const id of ids) {
      const a = await fx.registry.read.getAgreement([id]);
      const ia = db.get<Agreement>("Agreement", id.toString());
      const tag = `agreement ${id}`;
      eq(ia.status, AGREEMENT_STATUS[await fx.registry.read.statusOf([id])], `${tag} status (statusOf)`);
      eq(ia.status, AGREEMENT_STATUS[a.status], `${tag} status (getAgreement)`);
      for (const k of ["funder", "recipient", "approver", "arbitrator"] as const) eq(ia[k], lc(a[k]), `${tag} ${k}`);
      eq(ia.totalAmount, a.totalAmount, `${tag} totalAmount`);
      eq(ia.milestoneCount, a.milestoneCount, `${tag} milestoneCount`);
      eq(ia.metadataHash, a.metadataHash, `${tag} metadataHash`);
      eq(ia.termsHash, a.termsHash, `${tag} termsHash`);
      eq(ia.activationDeadline, a.activationDeadline, `${tag} activationDeadline`);
      eq(
        [ia.reviewWindow, ia.disputeWindow, ia.arbitrationWindow, ia.timeoutRecipientBps],
        [a.reviewWindow, a.disputeWindow, a.arbitrationWindow, a.timeoutRecipientBps],
        `${tag} windows/bps`,
      );
      eq(ia.createdAt, a.createdAt, `${tag} createdAt`);
      eq(ia.activatedAt ?? 0n, a.activatedAt, `${tag} activatedAt`);

      const [funded, released, refunded] = await fx.escrow.read.getAccount([id]);
      eq(ia.fundedAmount, funded, `${tag} fundedAmount`);
      eq(ia.releasedToRecipient, released, `${tag} releasedToRecipient`);
      eq(ia.creditedToFunder, refunded, `${tag} creditedToFunder`);
      eq(ia.lockedAmount, await fx.escrow.read.lockedOf([id]), `${tag} lockedAmount`);

      // claimable balances per party; claims = credits - still claimable
      let stillClaimable = 0n;
      for (const acct of new Set([a.funder, a.recipient, a.approver, a.arbitrator].map(lc))) {
        const onchain = await fx.escrow.read.claimable([id, acct as Address]);
        const bal = db.tables.Balance.get(`${id}-${acct}`) as Balance | undefined;
        eq(bal?.claimableIndexed ?? 0n, onchain, `${tag} claimable(${acct})`);
        stillClaimable += onchain;
      }
      const claimed = ia.paymentsClaimed + ia.refundsClaimed;
      eq(claimed, released + refunded - stillClaimable, `${tag} claimed == credited - claimable`);
      eq(db.all<Claim>("Claim").filter((c) => c.agreement_id === ia.id).reduce((s, c) => s + c.amount, 0n), claimed, `${tag} sum of Claim rows`);
      eq(db.all<Credit>("Credit").filter((c) => c.agreement_id === ia.id).reduce((s, c) => s + c.amount, 0n), released + refunded, `${tag} sum of Credit rows`);

      for (let m = 0; m < a.milestoneCount; m++) {
        const om = await fx.escrow.read.getMilestone([id, BigInt(m)]);
        const im = db.get<Milestone>("Milestone", `${id}-${m}`);
        const mt = `${tag} milestone ${m}`;
        eq(im.status, MILESTONE_STATUS[om.status], `${mt} status`);
        eq(im.amount, om.amount, `${mt} amount`);
        eq(im.dueDate, om.dueDate, `${mt} dueDate`);
        eq(im.submissionCount, om.submissionCount, `${mt} submissionCount`);
        eq(im.specHash, await fx.registry.read.getMilestoneSpecHash([id, BigInt(m)]), `${mt} specHash`);
        if (om.submissionCount > 0) eq(im.latestEvidenceHash, om.evidenceHash, `${mt} latest evidenceHash`);
        eq(db.all<Evidence>("Evidence").filter((e) => e.milestone_id === im.id).length, om.submissionCount, `${mt} evidence row count`);
        if (im.status === "Approved") eq(im.approvedAmount, om.amount, `${mt} approvedAmount`);
        if (im.status === "Refunded") eq(im.refundedAmount, om.amount, `${mt} refundedAmount`);
        if (im.status === "Resolved") eq((im.settledToRecipient ?? 0n) + (im.settledToFunder ?? 0n), om.amount, `${mt} settlement sums to amount`);
        if (im.status === "Rejected") {
          eq(db.all<Rejection>("Rejection").filter((r) => r.milestone_id === im.id).length > 0, true, `${mt} has rejection rows`);
        }
      }
    }

    const disputeCount = await fx.resolver.read.disputeCount();
    eq(BigInt(disputes.length), disputeCount, "dispute count");
    for (let i = 1n; i <= disputeCount; i++) {
      const od = await fx.resolver.read.getDispute([i]);
      const idp = db.get<Dispute>("Dispute", i.toString());
      const dt = `dispute ${i}`;
      eq(idp.status, DISPUTE_STATUS[od.status], `${dt} status`);
      eq(idp.agreement_id, od.agreementId.toString(), `${dt} agreement`);
      eq(idp.milestone_id, `${od.agreementId}-${od.milestoneId}`, `${dt} milestone`);
      eq(idp.openedBy, lc(od.openedBy), `${dt} openedBy`);
      eq(idp.amount, od.amount, `${dt} amount`);
      eq(idp.deadline, od.deadline, `${dt} deadline`);
      eq(idp.openedAt, od.openedAt, `${dt} openedAt`);
      eq(idp.evidenceCount, od.evidenceCount, `${dt} evidenceCount`);
      eq(
        db.all<DisputeEvidence>("DisputeEvidence").filter((e) => e.dispute_id === idp.id).map((e) => e.sequence),
        Array.from({ length: od.evidenceCount }, (_, k) => k + 1),
        `${dt} evidence sequence`,
      );
      eq(idp.byTimeout ?? false, od.resolvedByTimeout, `${dt} byTimeout`);
      eq(idp.recipientAmount ?? 0n, od.recipientAmount, `${dt} recipientAmount`);
      eq((idp.recipientAmount ?? 0n) + (idp.funderAmount ?? 0n), od.status === 2 ? od.amount : 0n, `${dt} split sums to amount`);
    }

    // global solvency: Sigma(indexed locked + indexed claimable) == totalLiabilities
    const liabilities = await fx.escrow.read.totalLiabilities();
    const indexedLocked = db.all<Agreement>("Agreement").reduce((s, a) => s + a.lockedAmount, 0n);
    const indexedClaimable = db.all<Balance>("Balance").reduce((s, b) => s + b.claimableIndexed, 0n);
    eq(indexedLocked + indexedClaimable, liabilities, "sum of indexed locked + claimable == totalLiabilities");
    eq(db.all<Balance>("Balance").filter((b) => b.claimableIndexed < 0n).length, 0, "no negative balances");

    // roles and protocol state
    const accounts: Address[] = [arbitrator, arbitrator2, outsider, keeper, admin, funder].map((x) => x.account.address);
    for (const acct of accounts) {
      const ar = db.tables.ArbitratorRole.get(lc(acct)) as ArbitratorRole | undefined;
      eq(ar?.isActive ?? false, await gov.read.hasRole([arbRole, acct]), `ARBITRATOR_ROLE holder ${acct}`);
      eq(ar?.isActive ?? false, await gov.read.isApprovedArbitrator([acct]), `isApprovedArbitrator ${acct}`);
      const pr = db.tables.PauserRole.get(lc(acct)) as PauserRole | undefined;
      eq(pr?.isActive ?? false, await gov.read.hasRole([pauserRole, acct]), `PAUSER_ROLE holder ${acct}`);
    }
    const ps = db.get<ProtocolState>("ProtocolState", "protocol");
    eq(ps.paused, await gov.read.paused(), "protocol paused");
    eq(ps.paused, true, "protocol paused (scenario end state)");
    eq(ps.escrow, lc(fx.escrow.address), "ProtocolState.escrow");
    eq(ps.disputeResolver, lc(fx.resolver.address), "ProtocolState.disputeResolver");
    eq(ps.surplusSweptTotal, 0n, "no surplus swept");
    eq(db.all<EventLog>("EventLog").length, Object.entries(counts).reduce((s, [k, n]) => s + (k === "unloggedOtherRoles" ? -n : n), 0), "EventLog rows == handled logs (minus roles the indexer does not track)");

    console.log(`reconciliation assertions executed: ${checks}`);
    assert.ok(checks >= 100, "expected at least 100 reconciliation assertions");
  });
});
