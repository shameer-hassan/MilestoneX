import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseEther } from "viem";

import {
  ARBITRATION_WINDOW,
  CreditReason,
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
  atNextTx,
  load,
  milestone,
  openDispute,
  reject,
  submit,
  viem,
  type Fixture,
} from "./helpers/fixture.js";

async function disputedByFunder(fx: Fixture, amounts?: readonly bigint[], bps?: number) {
  const c = await activeAgreement(fx, bps === undefined ? {} : { timeoutRecipientBps: bps }, amounts);
  await submit(fx, c.id, 0n);
  const did = await openDispute(fx, c.id, 0n, "funder");
  return { c, did };
}

describe("DisputeResolver — opening disputes (AC-DSP-01)", () => {
  it("funder disputes a Submitted milestone inside the review window", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    const tx = fx.resolver.write.openDispute([c.id, 0n, REASON, URI], { account: fx.funder.account });
    await viem.assertions.emit(tx, fx.resolver, "DisputeOpened");
    const did = await fx.resolver.read.disputeCount();
    assert.equal(await fx.resolver.read.disputeIdOf([c.id, 0n]), did);
    const d = await fx.resolver.read.getDispute([did]);
    assert.equal(d.amount, c.milestones[0].amount);
    assert.equal(d.deadline, d.openedAt + ARBITRATION_WINDOW);
    assert.equal((await milestone(fx, c.id, 0n)).status, MilestoneStatus.Disputed);
  });

  it("recipient disputes a Rejected milestone inside the dispute window", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    await reject(fx, c.id, 0n);
    await viem.assertions.emit(
      fx.resolver.write.openDispute([c.id, 0n, REASON, URI], { account: fx.recipient.account }),
      fx.escrow,
      "MilestoneDisputed",
    );
  });

  it("enforces window boundaries for both dispute paths", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    const submittedAt = (await milestone(fx, c.id, 0n)).lastActionAt;
    await atNextTx(submittedAt + REVIEW_WINDOW);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.resolver.write.openDispute([c.id, 0n, REASON, URI], { account: fx.funder.account }),
      fx.escrow,
      "ReviewWindowClosed",
      [submittedAt + REVIEW_WINDOW],
    );
    await submit(fx, c.id, 1n);
    await reject(fx, c.id, 1n);
    const rejectedAt = (await milestone(fx, c.id, 1n)).lastActionAt;
    await atNextTx(rejectedAt + DISPUTE_WINDOW);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.resolver.write.openDispute([c.id, 1n, REASON, URI], { account: fx.recipient.account }),
      fx.escrow,
      "DisputeWindowClosed",
      [rejectedAt + DISPUTE_WINDOW],
    );
  });

  it("rejects the wrong party per state, outsiders, empty reasons and disputes on Pending milestones", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.resolver.write.openDispute([c.id, 0n, REASON, URI], { account: fx.recipient.account }),
      fx.escrow,
      "NotFunder",
      [fx.recipient.account.address],
    );
    for (const w of [fx.approver, fx.arbitrator, fx.outsider]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        fx.resolver.write.openDispute([c.id, 0n, REASON, URI], { account: w.account }),
        fx.resolver,
        "NotDisputeParty",
        [w.account.address],
      );
    }
    await viem.assertions.revertWithCustomError(
      fx.resolver.write.openDispute([c.id, 0n, ZERO_HASH, URI], { account: fx.funder.account }),
      fx.resolver,
      "EmptyCommitment",
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.resolver.write.openDispute([c.id, 1n, REASON, URI], { account: fx.funder.account }),
      fx.escrow,
      "InvalidMilestoneStatus",
      [c.id, 1n, MilestoneStatus.Pending],
    );
    await submit(fx, c.id, 2n);
    await reject(fx, c.id, 2n);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.resolver.write.openDispute([c.id, 2n, REASON, URI], { account: fx.funder.account }),
      fx.escrow,
      "NotRecipient",
      [fx.funder.account.address],
    );
  });

  it("a Disputed milestone cannot bypass dispute resolution (INV-09)", async () => {
    const fx = await load();
    const { c } = await disputedByFunder(fx);
    const disputed = [c.id, 0n, MilestoneStatus.Disputed] as const;
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.approveMilestone([c.id, 0n], { account: fx.approver.account }),
      fx.escrow,
      "InvalidMilestoneStatus",
      [...disputed],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.rejectMilestone([c.id, 0n, REASON, URI], { account: fx.approver.account }),
      fx.escrow,
      "InvalidMilestoneStatus",
      [...disputed],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(submit(fx, c.id, 0n), fx.escrow, "InvalidMilestoneStatus", [
      ...disputed,
    ]);
    await atNextTx(c.milestones[0].dueDate + 1n);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.approveAfterReviewTimeout([c.id, 0n], { account: fx.keeper.account }),
      fx.escrow,
      "InvalidMilestoneStatus",
      [...disputed],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.reclaimExpiredMilestone([c.id, 0n], { account: fx.funder.account }),
      fx.escrow,
      "InvalidMilestoneStatus",
      [...disputed],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.resolver.write.openDispute([c.id, 0n, REASON, URI], { account: fx.funder.account }),
      fx.escrow,
      "InvalidMilestoneStatus",
      [...disputed],
    );
  });
});

describe("DisputeResolver — evidence (AC-DSP-02)", () => {
  it("parties add evidence; outsiders, empty hashes and closed disputes revert", async () => {
    const fx = await load();
    const { c, did } = await disputedByFunder(fx);
    await viem.assertions.emitWithArgs(
      fx.resolver.write.submitDisputeEvidence([did, EVIDENCE, URI], { account: fx.recipient.account }),
      fx.resolver,
      "DisputeEvidenceSubmitted",
      [did, c.id, 0n, fx.recipient.account.address, EVIDENCE, URI],
    );
    await fx.resolver.write.submitDisputeEvidence([did, EVIDENCE, URI], { account: fx.funder.account });
    assert.equal((await fx.resolver.read.getDispute([did])).evidenceCount, 2);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.resolver.write.submitDisputeEvidence([did, EVIDENCE, URI], { account: fx.outsider.account }),
      fx.resolver,
      "NotDisputeParty",
      [fx.outsider.account.address],
    );
    await viem.assertions.revertWithCustomError(
      fx.resolver.write.submitDisputeEvidence([did, ZERO_HASH, URI], { account: fx.funder.account }),
      fx.resolver,
      "EmptyCommitment",
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.resolver.write.submitDisputeEvidence([99n, EVIDENCE, URI], { account: fx.funder.account }),
      fx.resolver,
      "DisputeNotFound",
      [99n],
    );
    await fx.resolver.write.resolveDispute([did, 0n, RULING, URI], { account: fx.arbitrator.account });
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.resolver.write.submitDisputeEvidence([did, EVIDENCE, URI], { account: fx.funder.account }),
      fx.resolver,
      "DisputeNotOpen",
      [did],
    );
  });
});

describe("DisputeResolver — arbitrator ruling (AC-DSP-03)", () => {
  for (const [label, share] of [
    ["pays the recipient in full", 1n],
    ["refunds the funder in full", 0n],
    ["splits 30/70", 3n],
  ] as const) {
    it(`arbitrator ${label}`, async () => {
      const fx = await load();
      const { c, did } = await disputedByFunder(fx);
      const amount = c.milestones[0].amount;
      const toRecipient = share === 1n ? amount : share === 0n ? 0n : (amount * 3n) / 10n;
      const toFunder = amount - toRecipient;
      const tx = fx.resolver.write.resolveDispute([did, toRecipient, RULING, URI], { account: fx.arbitrator.account });
      await viem.assertions.emitWithArgs(tx, fx.escrow, "MilestoneSettled", [c.id, 0n, toRecipient, toFunder, false]);
      assert.equal(await fx.escrow.read.claimable([c.id, fx.recipient.account.address]), toRecipient);
      assert.equal(await fx.escrow.read.claimable([c.id, fx.funder.account.address]), toFunder);
      assert.equal((await milestone(fx, c.id, 0n)).status, MilestoneStatus.Resolved);
      const d = await fx.resolver.read.getDispute([did]);
      assert.equal(d.recipientAmount, toRecipient);
      await assertSolvency(fx, [c.id]);
    });
  }

  it("emits FundsCredited(ArbitrationRuling) for both sides of a split", async () => {
    const fx = await load();
    const { c, did } = await disputedByFunder(fx);
    const half = c.milestones[0].amount / 2n;
    const tx = fx.resolver.write.resolveDispute([did, half, RULING, URI], { account: fx.arbitrator.account });
    await viem.assertions.emitWithArgs(tx, fx.escrow, "FundsCredited", [
      c.id,
      0n,
      fx.funder.account.address,
      c.milestones[0].amount - half,
      CreditReason.ArbitrationRuling,
    ]);
  });

  it("rejects over-allocation, unauthorized arbitrators, empty rulings, late rulings and double resolution", async () => {
    const fx = await load();
    const { c, did } = await disputedByFunder(fx);
    const amount = c.milestones[0].amount;
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.resolver.write.resolveDispute([did, amount + 1n, RULING, URI], { account: fx.arbitrator.account }),
      fx.resolver,
      "RecipientAmountTooHigh",
      [amount + 1n, amount],
    );
    // another APPROVED arbitrator who is not named in this agreement, and the parties themselves
    for (const w of [fx.arbitrator2, fx.funder, fx.recipient, fx.approver, fx.admin, fx.outsider]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        fx.resolver.write.resolveDispute([did, 0n, RULING, URI], { account: w.account }),
        fx.resolver,
        "NotArbitrator",
        [w.account.address],
      );
    }
    await viem.assertions.revertWithCustomError(
      fx.resolver.write.resolveDispute([did, 0n, ZERO_HASH, URI], { account: fx.arbitrator.account }),
      fx.resolver,
      "EmptyCommitment",
    );
    const d = await fx.resolver.read.getDispute([did]);
    await atNextTx(d.deadline);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.resolver.write.resolveDispute([did, 0n, RULING, URI], { account: fx.arbitrator.account }),
      fx.resolver,
      "ArbitrationWindowClosed",
      [d.deadline],
    );
    await fx.resolver.write.resolveByTimeout([did], { account: fx.keeper.account });
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.resolver.write.resolveByTimeout([did], { account: fx.keeper.account }),
      fx.resolver,
      "DisputeNotOpen",
      [did],
    );
  });

  it("a ruling at deadline − 1 succeeds (boundary)", async () => {
    const fx = await load();
    const { did } = await disputedByFunder(fx);
    const d = await fx.resolver.read.getDispute([did]);
    await atNextTx(d.deadline - 1n);
    await fx.resolver.write.resolveDispute([did, 0n, RULING, URI], { account: fx.arbitrator.account });
  });
});

describe("DisputeResolver — timeout split and revoked arbitrator (AC-DSP-04)", () => {
  it("anyone applies the agreed split after the deadline; floor to the recipient, remainder to the funder", async () => {
    const fx = await load();
    const odd = parseEther("1") + 1n; // odd wei to exercise rounding
    const { c, did } = await disputedByFunder(fx, [odd, parseEther("1")], 3333);
    const d = await fx.resolver.read.getDispute([did]);
    await atNextTx(d.deadline - 1n);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.resolver.write.resolveByTimeout([did], { account: fx.keeper.account }),
      fx.resolver,
      "ArbitrationWindowOpen",
      [d.deadline],
    );
    await atNextTx(d.deadline);
    const toRecipient = (odd * 3333n) / 10_000n;
    await viem.assertions.emitWithArgs(
      fx.resolver.write.resolveByTimeout([did], { account: fx.keeper.account }),
      fx.escrow,
      "MilestoneSettled",
      [c.id, 0n, toRecipient, odd - toRecipient, true],
    );
    assert.equal(await fx.escrow.read.claimable([c.id, fx.recipient.account.address]), toRecipient);
    assert.equal(await fx.escrow.read.claimable([c.id, fx.funder.account.address]), odd - toRecipient);
    assert.equal((await fx.resolver.read.getDispute([did])).resolvedByTimeout, true);
    await assertSolvency(fx, [c.id]);
  });

  it("bps 0 and 10 000 give everything to the funder / recipient", async () => {
    for (const [bps, recipientGetsAll] of [
      [0, false],
      [10_000, true],
    ] as const) {
      const fx = await load();
      const { c, did } = await disputedByFunder(fx, undefined, bps);
      await atNextTx((await fx.resolver.read.getDispute([did])).deadline);
      await fx.resolver.write.resolveByTimeout([did], { account: fx.keeper.account });
      const amount = c.milestones[0].amount;
      assert.equal(await fx.escrow.read.claimable([c.id, fx.recipient.account.address]), recipientGetsAll ? amount : 0n);
      assert.equal(await fx.escrow.read.claimable([c.id, fx.funder.account.address]), recipientGetsAll ? 0n : amount);
    }
  });

  it("a revoked arbitrator can no longer rule; the dispute falls back to the timeout split", async () => {
    const fx = await load();
    const { c, did } = await disputedByFunder(fx);
    const role = await fx.governance.read.ARBITRATOR_ROLE();
    await fx.governance.write.revokeRole([role, fx.arbitrator.account.address], { account: fx.admin.account });
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.resolver.write.resolveDispute([did, 0n, RULING, URI], { account: fx.arbitrator.account }),
      fx.resolver,
      "ArbitratorNoLongerApproved",
      [fx.arbitrator.account.address],
    );
    await atNextTx((await fx.resolver.read.getDispute([did])).deadline);
    await fx.resolver.write.resolveByTimeout([did], { account: fx.recipient.account });
    const half = c.milestones[0].amount / 2n;
    assert.equal(await fx.escrow.read.claimable([c.id, fx.recipient.account.address]), half);
  });
});
