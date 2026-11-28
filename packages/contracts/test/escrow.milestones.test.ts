import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  AgreementStatus,
  CreditReason,
  DISPUTE_WINDOW,
  EVIDENCE,
  MilestoneStatus,
  REASON,
  REVIEW_WINDOW,
  URI,
  ZERO_HASH,
  activeAgreement,
  assertSolvency,
  atNextTx,
  createAgreement,
  h,
  lastTimestamp,
  load,
  milestone,
  reject,
  submit,
  viem,
} from "./helpers/fixture.js";

describe("MilestoneEscrow — submission (AC-MS-01)", () => {
  it("recipient submits evidence: Pending → Submitted, commitment stored, URI emitted", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await viem.assertions.emitWithArgs(submit(fx, c.id, 0n), fx.escrow, "MilestoneSubmitted", [
      c.id,
      0n,
      fx.recipient.account.address,
      EVIDENCE,
      URI,
      1,
    ]);
    const m = await milestone(fx, c.id, 0n);
    assert.equal(m.status, MilestoneStatus.Submitted);
    assert.equal(m.evidenceHash, EVIDENCE);
    assert.equal(m.submissionCount, 1);
  });

  it("rejects wrong callers, empty evidence, wrong state, bad index and non-Active agreements", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    for (const w of [fx.funder, fx.approver, fx.arbitrator, fx.outsider]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        fx.escrow.write.submitMilestone([c.id, 0n, EVIDENCE, URI], { account: w.account }),
        fx.escrow,
        "NotRecipient",
        [w.account.address],
      );
    }
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.submitMilestone([c.id, 0n, ZERO_HASH, URI], { account: fx.recipient.account }),
      fx.escrow,
      "EmptyCommitment",
    );
    await viem.assertions.revertWithCustomErrorWithArgs(submit(fx, c.id, 3n), fx.escrow, "InvalidMilestoneId", [
      c.id,
      3n,
    ]);
    await submit(fx, c.id, 0n);
    await viem.assertions.revertWithCustomErrorWithArgs(submit(fx, c.id, 0n), fx.escrow, "InvalidMilestoneStatus", [
      c.id,
      0n,
      MilestoneStatus.Submitted,
    ]);
    const proposed = await createAgreement(fx);
    await viem.assertions.revertWithCustomErrorWithArgs(
      submit(fx, proposed.id, 0n),
      fx.escrow,
      "AgreementNotActive",
      [proposed.id, AgreementStatus.Proposed],
    );
  });

  it("allows submission exactly at the due date and rejects it one second later", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    const due = c.milestones[0].dueDate;
    await atNextTx(due);
    await submit(fx, c.id, 0n);
    await atNextTx(c.milestones[1].dueDate + 1n);
    await viem.assertions.revertWithCustomErrorWithArgs(submit(fx, c.id, 1n), fx.escrow, "DeadlinePassed", [
      c.milestones[1].dueDate,
    ]);
  });
});

describe("MilestoneEscrow — approval (AC-MS-02)", () => {
  it("approver approves: amount credited to the recipient with reason Approval", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 1n);
    const tx = fx.escrow.write.approveMilestone([c.id, 1n], { account: fx.approver.account });
    await viem.assertions.emitWithArgs(tx, fx.escrow, "MilestoneApproved", [
      c.id,
      1n,
      fx.approver.account.address,
      c.milestones[1].amount,
      false,
    ]);
    assert.equal(await fx.escrow.read.claimable([c.id, fx.recipient.account.address]), c.milestones[1].amount);
    assert.equal((await milestone(fx, c.id, 1n)).status, MilestoneStatus.Approved);
    await assertSolvency(fx, [c.id]);
  });

  it("emits FundsCredited(Approval) for the recipient", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    await viem.assertions.emitWithArgs(
      fx.escrow.write.approveMilestone([c.id, 0n], { account: fx.approver.account }),
      fx.escrow,
      "FundsCredited",
      [c.id, 0n, fx.recipient.account.address, c.milestones[0].amount, CreditReason.Approval],
    );
  });

  it("rejects unauthorized approval (recipient, funder-not-approver, arbitrator, admin, outsider)", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    for (const w of [fx.recipient, fx.funder, fx.arbitrator, fx.admin, fx.outsider]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        fx.escrow.write.approveMilestone([c.id, 0n], { account: w.account }),
        fx.escrow,
        "NotApprover",
        [w.account.address],
      );
    }
  });

  it("prevents duplicate payment: approve twice and approve-then-timeout revert (INV-05)", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    await fx.escrow.write.approveMilestone([c.id, 0n], { account: fx.approver.account });
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.approveMilestone([c.id, 0n], { account: fx.approver.account }),
      fx.escrow,
      "InvalidMilestoneStatus",
      [c.id, 0n, MilestoneStatus.Approved],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.approveAfterReviewTimeout([c.id, 0n], { account: fx.keeper.account }),
      fx.escrow,
      "InvalidMilestoneStatus",
      [c.id, 0n, MilestoneStatus.Approved],
    );
    assert.equal(await fx.escrow.read.claimable([c.id, fx.recipient.account.address]), c.milestones[0].amount);
  });
});

describe("MilestoneEscrow — rejection and resubmission (AC-MS-03)", () => {
  it("approver rejects inside the window; recipient resubmits; approver approves", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    await viem.assertions.emitWithArgs(reject(fx, c.id, 0n), fx.escrow, "MilestoneRejected", [
      c.id,
      0n,
      fx.approver.account.address,
      REASON,
      URI,
    ]);
    assert.equal((await milestone(fx, c.id, 0n)).status, MilestoneStatus.Rejected);
    const second = h("evidence-v2");
    await submit(fx, c.id, 0n, second);
    const m = await milestone(fx, c.id, 0n);
    assert.equal(m.status, MilestoneStatus.Submitted);
    assert.equal(m.submissionCount, 2);
    assert.equal(m.evidenceHash, second);
    await fx.escrow.write.approveMilestone([c.id, 0n], { account: fx.approver.account });
  });

  it("reject requires the approver, a reason hash, and now < submittedAt + reviewWindow", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    const t = (await milestone(fx, c.id, 0n)).lastActionAt;
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.rejectMilestone([c.id, 0n, REASON, URI], { account: fx.funder.account }),
      fx.escrow,
      "NotApprover",
      [fx.funder.account.address],
    );
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.rejectMilestone([c.id, 0n, ZERO_HASH, URI], { account: fx.approver.account }),
      fx.escrow,
      "EmptyCommitment",
    );
    await atNextTx(t + REVIEW_WINDOW);
    await viem.assertions.revertWithCustomErrorWithArgs(reject(fx, c.id, 0n), fx.escrow, "ReviewWindowClosed", [
      t + REVIEW_WINDOW,
    ]);
  });

  it("reject at t + RW − 1 succeeds (boundary)", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    const t = (await milestone(fx, c.id, 0n)).lastActionAt;
    await atNextTx(t + REVIEW_WINDOW - 1n);
    await reject(fx, c.id, 0n);
  });
});

describe("MilestoneEscrow — review-timeout auto-approval (AC-MS-04)", () => {
  it("reverts at t + RW − 1 and succeeds at exactly t + RW for anyone", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    const t = (await milestone(fx, c.id, 0n)).lastActionAt;
    await atNextTx(t + REVIEW_WINDOW - 1n);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.approveAfterReviewTimeout([c.id, 0n], { account: fx.keeper.account }),
      fx.escrow,
      "ReviewWindowOpen",
      [t + REVIEW_WINDOW],
    );
    await atNextTx(t + REVIEW_WINDOW);
    const tx = fx.escrow.write.approveAfterReviewTimeout([c.id, 0n], { account: fx.keeper.account });
    await viem.assertions.emitWithArgs(tx, fx.escrow, "MilestoneApproved", [
      c.id,
      0n,
      fx.keeper.account.address,
      c.milestones[0].amount,
      true,
    ]);
    assert.equal(await fx.escrow.read.claimable([c.id, fx.recipient.account.address]), c.milestones[0].amount);
  });

  it("the approver may still approve manually after the window", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    await atNextTx((await lastTimestamp()) + REVIEW_WINDOW * 5n);
    await fx.escrow.write.approveMilestone([c.id, 0n], { account: fx.approver.account });
  });
});

describe("MilestoneEscrow — due-date reclaim (AC-MS-05)", () => {
  it("funder reclaims a Pending milestone only strictly after its due date", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    const due = c.milestones[0].dueDate;
    await atNextTx(due);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.reclaimExpiredMilestone([c.id, 0n], { account: fx.funder.account }),
      fx.escrow,
      "DeadlineNotReached",
      [due],
    );
    await atNextTx(due + 1n);
    await viem.assertions.emitWithArgs(
      fx.escrow.write.reclaimExpiredMilestone([c.id, 0n], { account: fx.funder.account }),
      fx.escrow,
      "FundsCredited",
      [c.id, 0n, fx.funder.account.address, c.milestones[0].amount, CreditReason.DeadlineRefund],
    );
    assert.equal((await milestone(fx, c.id, 0n)).status, MilestoneStatus.Refunded);
    await assertSolvency(fx, [c.id]);
  });

  it("a Rejected milestone is reclaimable only after both the due date and the dispute window", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    const due = c.milestones[0].dueDate;
    await atNextTx(due - 3600n);
    await submit(fx, c.id, 0n);
    await reject(fx, c.id, 0n);
    const rejectedAt = (await milestone(fx, c.id, 0n)).lastActionAt;
    await atNextTx(due + 1n);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.reclaimExpiredMilestone([c.id, 0n], { account: fx.funder.account }),
      fx.escrow,
      "DisputeWindowOpen",
      [rejectedAt + DISPUTE_WINDOW],
    );
    await atNextTx(rejectedAt + DISPUTE_WINDOW);
    await fx.escrow.write.reclaimExpiredMilestone([c.id, 0n], { account: fx.funder.account });
  });

  it("only the funder may reclaim; Submitted milestones cannot be reclaimed", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await atNextTx(c.milestones[0].dueDate);
    await submit(fx, c.id, 0n);
    await atNextTx(c.milestones[0].dueDate + 1n);
    for (const w of [fx.recipient, fx.approver, fx.outsider]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        fx.escrow.write.reclaimExpiredMilestone([c.id, 1n], { account: w.account }),
        fx.escrow,
        "NotFunder",
        [w.account.address],
      );
    }
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.reclaimExpiredMilestone([c.id, 0n], { account: fx.funder.account }),
      fx.escrow,
      "InvalidMilestoneStatus",
      [c.id, 0n, MilestoneStatus.Submitted],
    );
  });

  it("the last terminal milestone completes the agreement (A8)", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await atNextTx(c.milestones[2].dueDate + 1n);
    for (const mid of [0n, 1n]) {
      await fx.escrow.write.reclaimExpiredMilestone([c.id, mid], { account: fx.funder.account });
    }
    await viem.assertions.emitWithArgs(
      fx.escrow.write.reclaimExpiredMilestone([c.id, 2n], { account: fx.funder.account }),
      fx.registry,
      "AgreementCompleted",
      [c.id],
    );
    assert.equal(await fx.registry.read.statusOf([c.id]), AgreementStatus.Completed);
    const [funded, released, refunded, settled] = await fx.escrow.read.getAccount([c.id]);
    assert.equal(released + refunded, funded);
    assert.equal(settled, 3);
  });
});
