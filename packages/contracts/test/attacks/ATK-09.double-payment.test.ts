import { describe, it } from "node:test";

import {
  AMOUNTS,
  ARBITRATION_WINDOW,
  DISPUTE_WINDOW,
  REVIEW_WINDOW,
  RULING,
  URI,
  activeAgreement,
  assertSolvency,
  createAgreement,
  load,
  openDispute,
  reject,
  submit,
  time,
  viem,
} from "../helpers/fixture.js";
import { assert } from "./helpers.js";

const BAD = "InvalidMilestoneStatus";

describe("ATK-09 double payment / double settlement (INV-05, INV-17)", () => {
  it("every second settlement path reverts; totals settle to exactly the funded amount", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    const e = fx.escrow;
    // m0: approve, then approve again / auto-approve / reclaim / dispute
    await submit(fx, c.id, 0n);
    await e.write.approveMilestone([c.id, 0n], { account: fx.approver.account });
    await viem.assertions.revertWithCustomError(e.write.approveMilestone([c.id, 0n], { account: fx.approver.account }), e, BAD);
    await time.increase(REVIEW_WINDOW);
    await viem.assertions.revertWithCustomError(e.write.approveAfterReviewTimeout([c.id, 0n], { account: fx.keeper.account }), e, BAD);
    await viem.assertions.revertWithCustomError(fx.resolver.write.openDispute([c.id, 0n, RULING, URI], { account: fx.funder.account }), e, BAD);
    // m1: resolve, then resolveByTimeout / resolve again
    await submit(fx, c.id, 1n);
    const did = await openDispute(fx, c.id, 1n, "funder");
    await fx.resolver.write.resolveDispute([did, 1n, RULING, URI], { account: fx.arbitrator.account });
    await time.increase(ARBITRATION_WINDOW);
    await viem.assertions.revertWithCustomError(fx.resolver.write.resolveByTimeout([did], { account: fx.keeper.account }), fx.resolver, "DisputeNotOpen");
    // m2: reclaim after due date, then reclaim again / approve
    await time.increaseTo(c.milestones[2].dueDate + 1n);
    await e.write.reclaimExpiredMilestone([c.id, 2n], { account: fx.funder.account });
    await viem.assertions.revertWithCustomError(e.write.reclaimExpiredMilestone([c.id, 2n], { account: fx.funder.account }), e, "AgreementNotActive");

    const [funded, released, refunded, settled] = await e.read.getAccount([c.id]);
    assert.equal(settled, 3);
    assert.equal(released + refunded, funded, "each wei credited exactly once");
    assert.equal(released, AMOUNTS[0] + 1n);
    // claims are one-shot
    await e.write.claim([c.id], { account: fx.recipient.account });
    await viem.assertions.revertWithCustomError(e.write.claim([c.id], { account: fx.recipient.account }), e, "NothingToClaim");
    await e.write.claim([c.id], { account: fx.funder.account });
    await viem.assertions.revertWithCustomError(e.write.claim([c.id], { account: fx.funder.account }), e, "NothingToClaim");
    await assertSolvency(fx, [c.id]);
  });

  it("funding twice reverts AlreadyFunded", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    await fx.escrow.write.fund([c.id], { account: fx.funder.account, value: c.total });
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.fund([c.id], { account: fx.funder.account, value: c.total }), fx.escrow, "AlreadyFunded");
  });
});

describe("Invalid refund allocation (INV-06, INV-17)", () => {
  it("cancellation refund: only Cancelled + funded, only once, always to the funder whoever triggers it", async () => {
    const fx = await load();
    const e = fx.escrow;
    const active = await activeAgreement(fx);
    await viem.assertions.revertWithCustomError(e.write.refundCancelledAgreement([active.id], { account: fx.funder.account }), e, "NotCancelled");
    const unfunded = await createAgreement(fx);
    await fx.registry.write.cancelAgreement([unfunded.id], { account: fx.funder.account });
    await viem.assertions.revertWithCustomError(e.write.refundCancelledAgreement([unfunded.id], { account: fx.funder.account }), e, "NothingToRefund");

    const c = await createAgreement(fx);
    await e.write.fund([c.id], { account: fx.funder.account, value: c.total });
    await fx.registry.write.cancelAgreement([c.id], { account: fx.recipient.account }); // recipient declines
    await e.write.refundCancelledAgreement([c.id], { account: fx.recipient.account }); // triggered by the recipient...
    assert.equal(await e.read.claimable([c.id, fx.funder.account.address]), c.total, "...but credited to the funder");
    assert.equal(await e.read.claimable([c.id, fx.recipient.account.address]), 0n);
    await viem.assertions.revertWithCustomError(e.write.refundCancelledAgreement([c.id], { account: fx.outsider.account }), e, "AlreadyRefunded");
    await assertSolvency(fx, [active.id, c.id]);
  });

  it("deadline reclaim: funder only, after the due date, never on Submitted, and not inside an open dispute window", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    const e = fx.escrow;
    await viem.assertions.revertWithCustomError(e.write.reclaimExpiredMilestone([c.id, 0n], { account: fx.funder.account }), e, "DeadlineNotReached");
    await submit(fx, c.id, 0n);
    await submit(fx, c.id, 1n);
    await reject(fx, c.id, 1n);
    await time.increaseTo(c.milestones[1].dueDate + 1n);
    await viem.assertions.revertWithCustomError(e.write.reclaimExpiredMilestone([c.id, 0n], { account: fx.funder.account }), e, BAD);
    await viem.assertions.revertWithCustomError(e.write.reclaimExpiredMilestone([c.id, 2n], { account: fx.recipient.account }), e, "NotFunder");
    // a rejection shortly before the due date: the recipient's dispute window outlives the due date
    const c2 = await activeAgreement(fx);
    await time.increaseTo(c2.milestones[0].dueDate - 120n);
    await submit(fx, c2.id, 0n);
    await reject(fx, c2.id, 0n);
    await time.increaseTo(c2.milestones[0].dueDate + 1n);
    await viem.assertions.revertWithCustomError(e.write.reclaimExpiredMilestone([c2.id, 0n], { account: fx.funder.account }), e, "DisputeWindowOpen");
    await time.increase(DISPUTE_WINDOW);
    await e.write.reclaimExpiredMilestone([c2.id, 0n], { account: fx.funder.account });
    assert.equal(await e.read.claimable([c2.id, fx.funder.account.address]), AMOUNTS[0]);
    await assertSolvency(fx, [c.id, c2.id]);
  });
});
