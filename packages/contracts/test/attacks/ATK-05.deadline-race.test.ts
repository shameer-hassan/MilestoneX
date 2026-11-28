import { describe, it } from "node:test";

import {
  MilestoneStatus,
  REASON,
  REVIEW_WINDOW,
  URI,
  activeAgreement,
  assertSolvency,
  lastTimestamp,
  load,
  milestone,
  publicClient,
  submit,
  time,
  viem,
  type Fixture,
} from "../helpers/fixture.js";
import { assert, mine, setAutomine } from "./helpers.js";

/** Sends reject (approver) and auto-approve (keeper) into ONE block at `ts`, ordered by priority fee. */
async function raceInOneBlock(fx: Fixture, id: bigint, ts: bigint, rejectFirst: boolean) {
  const hi = { maxFeePerGas: 100_000_000_000n, maxPriorityFeePerGas: 3_000_000_000n, gas: 400_000n };
  const lo = { maxFeePerGas: 100_000_000_000n, maxPriorityFeePerGas: 1_000_000_000n, gas: 400_000n };
  await setAutomine(false);
  try {
    await time.setNextBlockTimestamp(ts);
    const rej = await fx.escrow.write.rejectMilestone([id, 0n, REASON, URI], {
      account: fx.approver.account,
      ...(rejectFirst ? hi : lo),
    });
    const auto = await fx.escrow.write.approveAfterReviewTimeout([id, 0n], {
      account: fx.keeper.account,
      ...(rejectFirst ? lo : hi),
    });
    await mine();
    const r = await publicClient.getTransactionReceipt({ hash: rej });
    const a = await publicClient.getTransactionReceipt({ hash: auto });
    assert.equal(r.blockNumber, a.blockNumber, "both transactions in the same block");
    assert.equal(r.transactionIndex < a.transactionIndex, rejectFirst, "ordering as intended");
    return { reject: r.status, autoApprove: a.status };
  } finally {
    await setAutomine(true);
  }
}

describe("ATK-05 deadline race at submittedAt + reviewWindow (MilestoneX-specific, INV-11, T-08)", () => {
  it("adjacent blocks: at t+RW-1 only reject works; at t+RW only auto-approve works (dispute closes too)", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    await submit(fx, c.id, 1n);
    const t0 = (await milestone(fx, c.id, 0n)).lastActionAt;
    const t1 = (await milestone(fx, c.id, 1n)).lastActionAt;

    await time.setNextBlockTimestamp(t0 + REVIEW_WINDOW - 1n);
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.approveAfterReviewTimeout([c.id, 0n], { account: fx.keeper.account }),
      fx.escrow,
      "ReviewWindowOpen",
    );
    await fx.escrow.write.rejectMilestone([c.id, 0n, REASON, URI], { account: fx.approver.account });
    assert.equal(await lastTimestamp(), t0 + REVIEW_WINDOW - 1n);

    await time.setNextBlockTimestamp(t1 + REVIEW_WINDOW);
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.rejectMilestone([c.id, 1n, REASON, URI], { account: fx.approver.account }),
      fx.escrow,
      "ReviewWindowClosed",
    );
    await viem.assertions.revertWithCustomError(
      fx.resolver.write.openDispute([c.id, 1n, REASON, URI], { account: fx.funder.account }),
      fx.escrow,
      "ReviewWindowClosed",
    );
    await fx.escrow.write.approveAfterReviewTimeout([c.id, 1n], { account: fx.keeper.account });
    assert.equal((await milestone(fx, c.id, 1n)).status, MilestoneStatus.Approved);
    await assertSolvency(fx, [c.id]);
  });

  it("same block at t+RW: whatever the ordering, the rejection fails and auto-approval settles exactly once", async () => {
    for (const rejectFirst of [true, false]) {
      const fx = await load();
      const c = await activeAgreement(fx);
      await submit(fx, c.id, 0n);
      const t = (await milestone(fx, c.id, 0n)).lastActionAt;
      const res = await raceInOneBlock(fx, c.id, t + REVIEW_WINDOW, rejectFirst);
      assert.deepEqual(res, { reject: "reverted", autoApprove: "success" });
      assert.equal((await milestone(fx, c.id, 0n)).status, MilestoneStatus.Approved);
      const [, released, , settled] = await fx.escrow.read.getAccount([c.id]);
      assert.equal(settled, 1);
      assert.equal(released, c.milestones[0].amount);
      await assertSolvency(fx, [c.id]);
    }
  });

  it("same block at t+RW-1: the rejection wins whatever the ordering; auto-approval fails", async () => {
    for (const rejectFirst of [true, false]) {
      const fx = await load();
      const c = await activeAgreement(fx);
      await submit(fx, c.id, 0n);
      const t = (await milestone(fx, c.id, 0n)).lastActionAt;
      const res = await raceInOneBlock(fx, c.id, t + REVIEW_WINDOW - 1n, rejectFirst);
      assert.deepEqual(res, { reject: "success", autoApprove: "reverted" });
      assert.equal((await milestone(fx, c.id, 0n)).status, MilestoneStatus.Rejected);
      await assertSolvency(fx, [c.id]);
    }
  });
});
