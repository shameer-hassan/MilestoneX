import { describe, it } from "node:test";

import {
  AgreementStatus,
  EVIDENCE,
  MilestoneStatus,
  REASON,
  RULING,
  URI,
  activeAgreement,
  atNextTx,
  createAgreement,
  load,
  openDispute,
  reject,
  submit,
  viem,
  type Created,
  type Fixture,
} from "./helpers/fixture.js";

type MsName = keyof typeof MilestoneStatus;

/** Drive milestone 0 of a fresh Active agreement into `target`. Milestone 1 keeps the agreement Active. */
async function reach(fx: Fixture, target: MsName): Promise<Created> {
  const c = await activeAgreement(fx);
  switch (target) {
    case "Pending":
      break;
    case "Submitted":
      await submit(fx, c.id, 0n);
      break;
    case "Rejected":
      await submit(fx, c.id, 0n);
      await reject(fx, c.id, 0n);
      break;
    case "Approved":
      await submit(fx, c.id, 0n);
      await fx.escrow.write.approveMilestone([c.id, 0n], { account: fx.approver.account });
      break;
    case "Disputed":
      await submit(fx, c.id, 0n);
      await openDispute(fx, c.id, 0n, "funder");
      break;
    case "Resolved": {
      await submit(fx, c.id, 0n);
      const did = await openDispute(fx, c.id, 0n, "funder");
      await fx.resolver.write.resolveDispute([did, 0n, RULING, URI], { account: fx.arbitrator.account });
      break;
    }
    case "Refunded":
      await atNextTx(c.milestones[0].dueDate + 1n);
      await fx.escrow.write.reclaimExpiredMilestone([c.id, 0n], { account: fx.funder.account });
      break;
  }
  return c;
}

/**
 * Invalid milestone transitions (INV-11, SRS §6): each (state, action) pair NOT listed in the transition table must
 * revert with InvalidMilestoneStatus. Status checks run before window checks, so time does not matter here.
 */
const actions: Record<string, { invalidFrom: MsName[]; call: (fx: Fixture, c: Created) => Promise<`0x${string}`> }> = {
  submitMilestone: {
    invalidFrom: ["Submitted", "Approved", "Disputed", "Resolved", "Refunded"],
    call: (fx, c) => fx.escrow.write.submitMilestone([c.id, 0n, EVIDENCE, URI], { account: fx.recipient.account }),
  },
  approveMilestone: {
    invalidFrom: ["Pending", "Rejected", "Approved", "Disputed", "Resolved", "Refunded"],
    call: (fx, c) => fx.escrow.write.approveMilestone([c.id, 0n], { account: fx.approver.account }),
  },
  rejectMilestone: {
    invalidFrom: ["Pending", "Rejected", "Approved", "Disputed", "Resolved", "Refunded"],
    call: (fx, c) => fx.escrow.write.rejectMilestone([c.id, 0n, REASON, URI], { account: fx.approver.account }),
  },
  approveAfterReviewTimeout: {
    invalidFrom: ["Pending", "Rejected", "Approved", "Disputed", "Resolved", "Refunded"],
    call: (fx, c) => fx.escrow.write.approveAfterReviewTimeout([c.id, 0n], { account: fx.outsider.account }),
  },
  reclaimExpiredMilestone: {
    invalidFrom: ["Submitted", "Approved", "Disputed", "Resolved", "Refunded"],
    call: (fx, c) => fx.escrow.write.reclaimExpiredMilestone([c.id, 0n], { account: fx.funder.account }),
  },
  "openDispute(funder)": {
    invalidFrom: ["Pending", "Approved", "Disputed", "Resolved", "Refunded"],
    call: (fx, c) => fx.resolver.write.openDispute([c.id, 0n, REASON, URI], { account: fx.funder.account }),
  },
  "openDispute(recipient)": {
    invalidFrom: ["Pending", "Approved", "Disputed", "Resolved", "Refunded"],
    call: (fx, c) => fx.resolver.write.openDispute([c.id, 0n, REASON, URI], { account: fx.recipient.account }),
  },
};

describe("Invalid milestone transitions — table-driven matrix (INV-11)", () => {
  for (const state of Object.keys(MilestoneStatus) as MsName[]) {
    const invalid = Object.entries(actions).filter(([, a]) => a.invalidFrom.includes(state));
    if (invalid.length === 0) continue;
    it(`from ${state}: ${invalid.map(([n]) => n).join(", ")} revert`, async () => {
      const fx = await load();
      const c = await reach(fx, state);
      for (const [, a] of invalid) {
        await viem.assertions.revertWithCustomErrorWithArgs(a.call(fx, c), fx.escrow, "InvalidMilestoneStatus", [
          c.id,
          0n,
          MilestoneStatus[state],
        ]);
      }
    });
  }
});

describe("Invalid agreement transitions — table-driven matrix (INV-11, SRS §5)", () => {
  it("each agreement status rejects the actions not allowed from it", async () => {
    const fx = await load();
    // Accepted
    const accepted = await createAgreement(fx);
    await fx.registry.write.acceptAgreement([accepted.id, accepted.termsHash], { account: fx.recipient.account });
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.registry.write.acceptAgreement([accepted.id, accepted.termsHash], { account: fx.recipient.account }),
      fx.registry,
      "InvalidAgreementStatus",
      [accepted.id, AgreementStatus.Accepted],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      submit(fx, accepted.id, 0n),
      fx.escrow,
      "AgreementNotActive",
      [accepted.id, AgreementStatus.Accepted],
    );
    // Funded
    const funded = await createAgreement(fx);
    await fx.escrow.write.fund([funded.id], { account: fx.funder.account, value: funded.total });
    await viem.assertions.revertWithCustomErrorWithArgs(
      submit(fx, funded.id, 0n),
      fx.escrow,
      "AgreementNotActive",
      [funded.id, AgreementStatus.Funded],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.refundCancelledAgreement([funded.id], { account: fx.funder.account }),
      fx.escrow,
      "NotCancelled",
      [funded.id],
    );
    // Active
    const active = await activeAgreement(fx);
    for (const call of [
      () => fx.registry.write.cancelAgreement([active.id], { account: fx.funder.account }),
      () => fx.registry.write.acceptAgreement([active.id, active.termsHash], { account: fx.recipient.account }),
    ]) {
      await viem.assertions.revertWithCustomErrorWithArgs(call(), fx.registry, "InvalidAgreementStatus", [
        active.id,
        AgreementStatus.Active,
      ]);
    }
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.fund([active.id], { account: fx.funder.account, value: active.total }),
      fx.escrow,
      "AlreadyFunded",
      [active.id],
    );
    // Cancelled
    const cancelled = await createAgreement(fx);
    await fx.registry.write.cancelAgreement([cancelled.id], { account: fx.funder.account });
    for (const call of [
      () => fx.registry.write.acceptAgreement([cancelled.id, cancelled.termsHash], { account: fx.recipient.account }),
      () => fx.registry.write.cancelAgreement([cancelled.id], { account: fx.recipient.account }),
    ]) {
      await viem.assertions.revertWithCustomErrorWithArgs(call(), fx.registry, "InvalidAgreementStatus", [
        cancelled.id,
        AgreementStatus.Cancelled,
      ]);
    }
    // Completed (single-milestone agreement)
    const one = await activeAgreement(fx, {}, [10n ** 18n]);
    await submit(fx, one.id, 0n);
    await fx.escrow.write.approveMilestone([one.id, 0n], { account: fx.approver.account });
    await viem.assertions.revertWithCustomErrorWithArgs(
      submit(fx, one.id, 0n),
      fx.escrow,
      "AgreementNotActive",
      [one.id, AgreementStatus.Completed],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.registry.write.cancelAgreement([one.id], { account: fx.funder.account }),
      fx.registry,
      "InvalidAgreementStatus",
      [one.id, AgreementStatus.Completed],
    );
  });
});
