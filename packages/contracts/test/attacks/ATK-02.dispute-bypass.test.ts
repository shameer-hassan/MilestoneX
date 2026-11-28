import { describe, it } from "node:test";

import {
  AMOUNTS,
  ARBITRATION_WINDOW,
  DISPUTE_WINDOW,
  EVIDENCE,
  MilestoneStatus,
  REASON,
  REVIEW_WINDOW,
  RULING,
  URI,
  ZERO_HASH,
  activeAgreement,
  assertSolvency,
  lastTimestamp,
  load,
  milestone,
  openDispute,
  reject,
  submit,
  time,
  viem,
} from "../helpers/fixture.js";
import { assert } from "./helpers.js";

describe("ATK-02 dispute bypass: a Disputed milestone can only be settled by the resolver (INV-09, T-03)", () => {
  it("after a recipient dispute, reclaim / approve / auto-approve / reject / resubmit / re-dispute all revert", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    await reject(fx, c.id, 0n);
    await openDispute(fx, c.id, 0n, "recipient");
    // move past the due date, the review window and the dispute window: every timeout path would now be "ripe"
    await time.increaseTo(c.milestones[0].dueDate + DISPUTE_WINDOW + REVIEW_WINDOW);

    const bad = "InvalidMilestoneStatus";
    const e = fx.escrow;
    await viem.assertions.revertWithCustomError(e.write.reclaimExpiredMilestone([c.id, 0n], { account: fx.funder.account }), e, bad);
    await viem.assertions.revertWithCustomError(e.write.approveMilestone([c.id, 0n], { account: fx.approver.account }), e, bad);
    await viem.assertions.revertWithCustomError(e.write.approveAfterReviewTimeout([c.id, 0n], { account: fx.keeper.account }), e, bad);
    await viem.assertions.revertWithCustomError(e.write.rejectMilestone([c.id, 0n, REASON, URI], { account: fx.approver.account }), e, bad);
    await viem.assertions.revertWithCustomError(e.write.submitMilestone([c.id, 0n, EVIDENCE, URI], { account: fx.recipient.account }), e, bad);
    await viem.assertions.revertWithCustomError(fx.resolver.write.openDispute([c.id, 0n, REASON, URI], { account: fx.funder.account }), e, bad);
    assert.equal((await milestone(fx, c.id, 0n)).status, MilestoneStatus.Disputed);

    // only the timeout split (deadline passed) or the arbitrator can settle it
    await fx.resolver.write.resolveByTimeout([1n], { account: fx.keeper.account });
    assert.equal((await milestone(fx, c.id, 0n)).status, MilestoneStatus.Resolved);
    await assertSolvency(fx, [c.id]);
  });

  it("dispute windows are enforced: funder at t+RW, recipient at rejectedAt+DW, wrong party, outsider", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    const t = await lastTimestamp();
    await viem.assertions.revertWithCustomError(
      fx.resolver.write.openDispute([c.id, 0n, REASON, URI], { account: fx.recipient.account }), fx.escrow, "NotFunder");
    await viem.assertions.revertWithCustomError(
      fx.resolver.write.openDispute([c.id, 0n, REASON, URI], { account: fx.outsider.account }), fx.resolver, "NotDisputeParty");
    await time.setNextBlockTimestamp(t + REVIEW_WINDOW);
    await viem.assertions.revertWithCustomError(
      fx.resolver.write.openDispute([c.id, 0n, REASON, URI], { account: fx.funder.account }), fx.escrow, "ReviewWindowClosed");

    await submit(fx, c.id, 1n);
    await reject(fx, c.id, 1n);
    const r = await lastTimestamp();
    await viem.assertions.revertWithCustomError(
      fx.resolver.write.openDispute([c.id, 1n, REASON, URI], { account: fx.funder.account }), fx.escrow, "NotRecipient");
    await time.setNextBlockTimestamp(r + DISPUTE_WINDOW);
    await viem.assertions.revertWithCustomError(
      fx.resolver.write.openDispute([c.id, 1n, REASON, URI], { account: fx.recipient.account }), fx.escrow, "DisputeWindowClosed");
  });
});

describe("Invalid dispute resolution (INV-08, INV-10)", () => {
  async function disputed() {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 1n);
    const did = await openDispute(fx, c.id, 1n, "funder");
    return { fx, c, did };
  }

  it("only the named, still-approved arbitrator may rule, before the deadline, with a non-empty ruling", async () => {
    const { fx, c, did } = await disputed();
    const r = fx.resolver;
    for (const who of [fx.funder, fx.recipient, fx.approver, fx.admin, fx.outsider, fx.arbitrator2]) {
      await viem.assertions.revertWithCustomError(r.write.resolveDispute([did, 0n, RULING, URI], { account: who.account }), r, "NotArbitrator");
    }
    await viem.assertions.revertWithCustomError(r.write.resolveDispute([did, 0n, ZERO_HASH, URI], { account: fx.arbitrator.account }), r, "EmptyCommitment");
    await viem.assertions.revertWithCustomError(r.write.resolveDispute([99n, 0n, RULING, URI], { account: fx.arbitrator.account }), r, "DisputeNotFound");
    await viem.assertions.revertWithCustomError(r.write.resolveByTimeout([did], { account: fx.keeper.account }), r, "ArbitrationWindowOpen");

    const { deadline } = await r.read.getDispute([did]);
    await time.setNextBlockTimestamp(deadline);
    await viem.assertions.revertWithCustomError(r.write.resolveDispute([did, 0n, RULING, URI], { account: fx.arbitrator.account }), r, "ArbitrationWindowClosed");
    await r.write.resolveByTimeout([did], { account: fx.keeper.account });
    await viem.assertions.revertWithCustomError(r.write.resolveDispute([did, 0n, RULING, URI], { account: fx.arbitrator.account }), r, "DisputeNotOpen");
    await viem.assertions.revertWithCustomError(r.write.resolveByTimeout([did], { account: fx.keeper.account }), r, "DisputeNotOpen");
    await assertSolvency(fx, [c.id]);
  });

  it("revoked arbitrator (MilestoneX-specific): ruling reverts; the pre-agreed timeout split is the fallback", async () => {
    const { fx, c, did } = await disputed();
    await fx.governance.write.revokeRole([await fx.governance.read.ARBITRATOR_ROLE(), fx.arbitrator.account.address], {
      account: fx.admin.account,
    });
    await viem.assertions.revertWithCustomError(
      fx.resolver.write.resolveDispute([did, AMOUNTS[1], RULING, URI], { account: fx.arbitrator.account }),
      fx.resolver,
      "ArbitratorNoLongerApproved",
    );
    await time.increase(ARBITRATION_WINDOW);
    await fx.resolver.write.resolveByTimeout([did], { account: fx.outsider.account });
    const toRecipient = (AMOUNTS[1] * 5000n) / 10_000n;
    assert.equal(await fx.escrow.read.claimable([c.id, fx.recipient.account.address]), toRecipient);
    assert.equal(await fx.escrow.read.claimable([c.id, fx.funder.account.address]), AMOUNTS[1] - toRecipient);
    await assertSolvency(fx, [c.id]);
  });
});
