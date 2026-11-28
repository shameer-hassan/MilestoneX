import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseEther } from "viem";

import {
  AgreementStatus,
  DAY,
  MAX_WINDOW,
  MIN_WINDOW,
  ZERO,
  ZERO_HASH,
  activeAgreement,
  atNextTx,
  createAgreement,
  defaultTerms,
  h,
  lastTimestamp,
  load,
  viem,
  type Fixture,
  type ParamsOverrides,
} from "./helpers/fixture.js";

async function expectCreateRevert(
  fx: Fixture,
  over: ParamsOverrides,
  error: string,
  args?: readonly unknown[],
  amounts?: readonly bigint[],
  mutate?: (m: { amount: bigint; dueDate: bigint; specHash: `0x${string}` }[]) => void,
) {
  const { params, milestones } = await defaultTerms(fx, over, amounts);
  mutate?.(milestones);
  const p = fx.registry.write.createAgreement([params, milestones], { account: fx.funder.account });
  if (args) await viem.assertions.revertWithCustomErrorWithArgs(p, fx.registry, error as never, args as never);
  else await viem.assertions.revertWithCustomError(p, fx.registry, error as never);
}

describe("ProjectRegistry — agreement creation (AC-AGR-01)", () => {
  it("creates an agreement, stores immutable terms and emits AgreementCreated + MilestoneDefined", async () => {
    const fx = await load();
    const { params, milestones } = await defaultTerms(fx);
    const tx = fx.registry.write.createAgreement([params, milestones], { account: fx.funder.account });
    await viem.assertions.emit(tx, fx.registry, "AgreementCreated");
    const id = await fx.registry.read.agreementCount();
    assert.equal(id, 1n);
    const a = await fx.registry.read.getAgreement([id]);
    assert.equal(a.funder.toLowerCase(), fx.funder.account.address.toLowerCase());
    assert.equal(a.recipient.toLowerCase(), fx.recipient.account.address.toLowerCase());
    assert.equal(a.status, AgreementStatus.Proposed);
    assert.equal(a.milestoneCount, 3);
    assert.equal(a.totalAmount, parseEther("6")); // INV-03: Σ milestone amounts
    assert.notEqual(a.termsHash, ZERO_HASH);
    const [amount, due] = await fx.registry.read.getMilestoneTerms([id, 2n]);
    assert.equal(amount, parseEther("3"));
    assert.equal(due, milestones[2].dueDate);
    assert.equal(await fx.registry.read.getMilestoneSpecHash([id, 1n]), h("milestone-spec-1"));
  });

  it("emits MilestoneDefined with per-milestone amount and due date (indexer contract)", async () => {
    const fx = await load();
    const { params, milestones } = await defaultTerms(fx);
    await viem.assertions.emitWithArgs(
      fx.registry.write.createAgreement([params, milestones], { account: fx.funder.account }),
      fx.registry,
      "MilestoneDefined",
      [1n, 0n, milestones[0].amount, milestones[0].dueDate, milestones[0].specHash],
    );
  });

  it("accepts exactly 20 milestones and allows approver == funder", async () => {
    const fx = await load();
    const amounts = Array.from({ length: 20 }, () => parseEther("0.01"));
    const c = await createAgreement(fx, { approver: fx.funder.account.address }, amounts);
    assert.equal(c.total, parseEther("0.2"));
  });

  it("returns distinct, domain-separated terms hashes for identical terms", async () => {
    const fx = await load();
    const a = await createAgreement(fx);
    const b = await createAgreement(fx);
    assert.notEqual(a.termsHash, b.termsHash);
  });

  it("exposes protocol limits", async () => {
    const fx = await load();
    const [maxMs, minW, maxW, bps] = await fx.registry.read.protocolLimits();
    assert.deepEqual([maxMs, minW, maxW, bps], [20n, 600, 7_776_000, 10_000]);
  });
});

describe("ProjectRegistry — invalid terms (AC-AGR-02)", () => {
  it("rejects zero milestones and more than 20", async () => {
    const fx = await load();
    await expectCreateRevert(fx, {}, "InvalidMilestoneCount", [0n], []);
    await expectCreateRevert(fx, {}, "InvalidMilestoneCount", [21n], Array(21).fill(1n));
  });

  it("rejects a zero amount and an amount above uint128", async () => {
    const fx = await load();
    await expectCreateRevert(fx, {}, "InvalidMilestoneAmount", [1n], [1n, 0n]);
    await expectCreateRevert(fx, {}, "InvalidMilestoneAmount", [0n], [2n ** 128n]);
  });

  it("rejects due dates at or before the activation deadline", async () => {
    const fx = await load();
    await expectCreateRevert(fx, {}, "InvalidDueDate", [1n], undefined, (ms) => {
      ms[1].dueDate = 0n;
    });
    const deadline = (await lastTimestamp()) + 7n * DAY;
    await expectCreateRevert(fx, { activationDeadline: deadline }, "InvalidDueDate", [0n], undefined, (ms) => {
      ms[0].dueDate = deadline; // equal is invalid
    });
  });

  it("rejects an activation deadline in the past or now", async () => {
    const fx = await load();
    const now = await lastTimestamp();
    await expectCreateRevert(fx, { activationDeadline: now - 1n }, "InvalidActivationDeadline");
    await atNextTx(now + 100n);
    await expectCreateRevert(fx, { activationDeadline: now + 100n }, "InvalidActivationDeadline");
  });

  it("enforces window bounds [10 min, 90 days] inclusive", async () => {
    const fx = await load();
    await expectCreateRevert(fx, { reviewWindow: Number(MIN_WINDOW - 1n) }, "InvalidWindow");
    await expectCreateRevert(fx, { disputeWindow: Number(MAX_WINDOW + 1n) }, "InvalidWindow");
    await expectCreateRevert(fx, { arbitrationWindow: 0 }, "InvalidWindow");
    await createAgreement(fx, {
      reviewWindow: Number(MIN_WINDOW),
      disputeWindow: Number(MAX_WINDOW),
      arbitrationWindow: Number(MIN_WINDOW),
    });
  });

  it("rejects bps above 10 000 and accepts exactly 10 000", async () => {
    const fx = await load();
    await expectCreateRevert(fx, { timeoutRecipientBps: 10_001 }, "InvalidBps", [10_001n]);
    await createAgreement(fx, { timeoutRecipientBps: 10_000 });
  });

  it("rejects zero, duplicate or conflicting participants (BR-03)", async () => {
    const fx = await load();
    const f = fx.funder.account.address;
    const r = fx.recipient.account.address;
    const ap = fx.approver.account.address;
    const cases: ParamsOverrides[] = [
      { recipient: ZERO },
      { approver: ZERO },
      { recipient: f }, // funder == recipient
      { approver: r }, // approver == recipient (self-approval)
      { arbitrator: f },
      { arbitrator: r },
      { arbitrator: ap },
    ];
    for (const over of cases) await expectCreateRevert(fx, over, "InvalidParticipants");
    // zero arbitrator is caught by the participant check before the arbitrator registry
    await expectCreateRevert(fx, { arbitrator: ZERO }, "InvalidParticipants");
  });

  it("rejects an arbitrator without ARBITRATOR_ROLE", async () => {
    const fx = await load();
    await expectCreateRevert(fx, { arbitrator: fx.outsider.account.address }, "ArbitratorNotApproved", [
      fx.outsider.account.address,
    ]);
  });

  it("has no separate declared total, so the total always equals the milestone sum; funding a different sum reverts", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.fund([c.id], { account: fx.funder.account, value: c.total - 1n }),
      fx.escrow,
      "IncorrectFundingAmount",
      [c.total, c.total - 1n],
    );
  });
});

describe("ProjectRegistry — acceptance (AC-AGR-03)", () => {
  it("recipient accepts with the correct terms hash: Proposed → Accepted", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    await viem.assertions.emitWithArgs(
      fx.registry.write.acceptAgreement([c.id, c.termsHash], { account: fx.recipient.account }),
      fx.registry,
      "AgreementAccepted",
      [c.id, fx.recipient.account.address],
    );
    assert.equal(await fx.registry.read.statusOf([c.id]), AgreementStatus.Accepted);
  });

  it("accepting a funded agreement activates it (Funded → Active)", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    await fx.escrow.write.fund([c.id], { account: fx.funder.account, value: c.total });
    assert.equal(await fx.registry.read.statusOf([c.id]), AgreementStatus.Funded);
    await viem.assertions.emit(
      fx.registry.write.acceptAgreement([c.id, c.termsHash], { account: fx.recipient.account }),
      fx.registry,
      "AgreementActivated",
    );
    assert.equal(await fx.registry.read.statusOf([c.id]), AgreementStatus.Active);
  });

  it("rejects wrong caller, wrong hash, double accept, late accept and unknown id", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    for (const w of [fx.funder, fx.approver, fx.arbitrator, fx.outsider]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        fx.registry.write.acceptAgreement([c.id, c.termsHash], { account: w.account }),
        fx.registry,
        "NotAgreementParty",
        [w.account.address],
      );
    }
    const other = await createAgreement(fx);
    await viem.assertions.revertWithCustomError(
      fx.registry.write.acceptAgreement([c.id, other.termsHash], { account: fx.recipient.account }),
      fx.registry,
      "TermsHashMismatch",
    );
    await fx.registry.write.acceptAgreement([c.id, c.termsHash], { account: fx.recipient.account });
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.registry.write.acceptAgreement([c.id, c.termsHash], { account: fx.recipient.account }),
      fx.registry,
      "InvalidAgreementStatus",
      [c.id, AgreementStatus.Accepted],
    );
    const late = await createAgreement(fx);
    const a = await fx.registry.read.getAgreement([late.id]);
    await atNextTx(a.activationDeadline + 1n);
    await viem.assertions.revertWithCustomError(
      fx.registry.write.acceptAgreement([late.id, late.termsHash], { account: fx.recipient.account }),
      fx.registry,
      "ActivationDeadlinePassed",
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.registry.write.acceptAgreement([99n, late.termsHash], { account: fx.recipient.account }),
      fx.registry,
      "AgreementNotFound",
      [99n],
    );
  });

  it("accepting exactly at the activation deadline is allowed", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    const a = await fx.registry.read.getAgreement([c.id]);
    await atNextTx(a.activationDeadline);
    await fx.registry.write.acceptAgreement([c.id, c.termsHash], { account: fx.recipient.account });
  });
});

describe("ProjectRegistry — cancellation and expiry (AC-AGR-04, AC-AGR-05)", () => {
  it("funder cancels and recipient declines in Proposed, Accepted and Funded", async () => {
    const fx = await load();
    // Proposed: funder cancels
    const p = await createAgreement(fx);
    await viem.assertions.emitWithArgs(
      fx.registry.write.cancelAgreement([p.id], { account: fx.funder.account }),
      fx.registry,
      "AgreementCancelled",
      [p.id, fx.funder.account.address, 0],
    );
    // Accepted: recipient declines
    const acc = await createAgreement(fx);
    await fx.registry.write.acceptAgreement([acc.id, acc.termsHash], { account: fx.recipient.account });
    await viem.assertions.emitWithArgs(
      fx.registry.write.cancelAgreement([acc.id], { account: fx.recipient.account }),
      fx.registry,
      "AgreementCancelled",
      [acc.id, fx.recipient.account.address, 1],
    );
    // Funded: funder cancels
    const fd = await createAgreement(fx);
    await fx.escrow.write.fund([fd.id], { account: fx.funder.account, value: fd.total });
    await fx.registry.write.cancelAgreement([fd.id], { account: fx.funder.account });
    for (const id of [p.id, acc.id, fd.id]) {
      assert.equal(await fx.registry.read.statusOf([id]), AgreementStatus.Cancelled);
    }
  });

  it("outsiders cannot cancel; Active and Cancelled agreements cannot be cancelled", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    for (const w of [fx.approver, fx.arbitrator, fx.outsider, fx.admin]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        fx.registry.write.cancelAgreement([c.id], { account: w.account }),
        fx.registry,
        "NotAgreementParty",
        [w.account.address],
      );
    }
    const active = await activeAgreement(fx);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.registry.write.cancelAgreement([active.id], { account: fx.funder.account }),
      fx.registry,
      "InvalidAgreementStatus",
      [active.id, AgreementStatus.Active],
    );
    await fx.registry.write.cancelAgreement([c.id], { account: fx.funder.account });
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.registry.write.cancelAgreement([c.id], { account: fx.recipient.account }),
      fx.registry,
      "InvalidAgreementStatus",
      [c.id, AgreementStatus.Cancelled],
    );
  });

  it("anyone expires a non-activated agreement strictly after the activation deadline", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    const a = await fx.registry.read.getAgreement([c.id]);
    await atNextTx(a.activationDeadline);
    await viem.assertions.revertWithCustomError(
      fx.registry.write.expireAgreement([c.id], { account: fx.outsider.account }),
      fx.registry,
      "ActivationDeadlineNotReached",
    );
    await atNextTx(a.activationDeadline + 1n);
    await viem.assertions.emitWithArgs(
      fx.registry.write.expireAgreement([c.id], { account: fx.outsider.account }),
      fx.registry,
      "AgreementCancelled",
      [c.id, fx.outsider.account.address, 2],
    );
  });

  it("an Active agreement cannot be expired", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    const a = await fx.registry.read.getAgreement([c.id]);
    await atNextTx(a.activationDeadline + 1n);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.registry.write.expireAgreement([c.id], { account: fx.outsider.account }),
      fx.registry,
      "InvalidAgreementStatus",
      [c.id, AgreementStatus.Active],
    );
  });
});
