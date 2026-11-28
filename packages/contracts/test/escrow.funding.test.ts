import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  AGREEMENT_LEVEL,
  AgreementStatus,
  CreditReason,
  assertSolvency,
  atNextTx,
  createAgreement,
  load,
  publicClient,
  viem,
} from "./helpers/fixture.js";

describe("MilestoneEscrow — funding (AC-ESC-01)", () => {
  it("funds before acceptance (Proposed → Funded) with the exact total", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    await viem.assertions.balancesHaveChanged(
      fx.escrow.write.fund([c.id], { account: fx.funder.account, value: c.total }),
      [{ address: fx.escrow.address, amount: c.total }],
    );
    assert.equal(await fx.registry.read.statusOf([c.id]), AgreementStatus.Funded);
    assert.equal(await fx.escrow.read.totalLiabilities(), c.total);
    await assertSolvency(fx, [c.id]);
  });

  it("funds after acceptance (Accepted → Active) and emits EscrowFunded + AgreementActivated", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    await fx.registry.write.acceptAgreement([c.id, c.termsHash], { account: fx.recipient.account });
    const tx = fx.escrow.write.fund([c.id], { account: fx.funder.account, value: c.total });
    await viem.assertions.emitWithArgs(tx, fx.escrow, "EscrowFunded", [c.id, fx.funder.account.address, c.total]);
    assert.equal(await fx.registry.read.statusOf([c.id]), AgreementStatus.Active);
  });

  it("rejects under-funding, over-funding and zero value", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    for (const value of [c.total - 1n, c.total + 1n, 0n]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        fx.escrow.write.fund([c.id], { account: fx.funder.account, value }),
        fx.escrow,
        "IncorrectFundingAmount",
        [c.total, value],
      );
    }
  });

  it("rejects double funding, wrong caller, funding after the deadline, and funding a cancelled agreement", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    for (const w of [fx.recipient, fx.approver, fx.arbitrator, fx.outsider, fx.admin]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        fx.escrow.write.fund([c.id], { account: w.account, value: c.total }),
        fx.escrow,
        "NotFunder",
        [w.account.address],
      );
    }
    await fx.escrow.write.fund([c.id], { account: fx.funder.account, value: c.total });
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.fund([c.id], { account: fx.funder.account, value: c.total }),
      fx.escrow,
      "AlreadyFunded",
      [c.id],
    );

    const late = await createAgreement(fx);
    const cancelled = await createAgreement(fx);
    await fx.registry.write.cancelAgreement([cancelled.id], { account: fx.funder.account });
    const a = await fx.registry.read.getAgreement([late.id]);
    await atNextTx(a.activationDeadline + 1n);
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.fund([late.id], { account: fx.funder.account, value: late.total }),
      fx.escrow,
      "ActivationDeadlinePassed",
    );

    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.fund([cancelled.id], { account: fx.funder.account, value: cancelled.total }),
      fx.escrow,
      "InvalidAgreementStatus",
      [cancelled.id, AgreementStatus.Cancelled],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.fund([77n], { account: fx.funder.account, value: 1n }),
      fx.registry,
      "AgreementNotFound",
      [77n],
    );
  });

  it("rejects plain ETH transfers to the escrow and to the other modules (INV-15)", async () => {
    const fx = await load();
    for (const target of [fx.escrow.address, fx.registry.address, fx.resolver.address, fx.governance.address]) {
      await assert.rejects(fx.funder.sendTransaction({ to: target, value: 1n }));
    }
    assert.equal(await publicClient.getBalance({ address: fx.escrow.address }), 0n);
  });
});

describe("MilestoneEscrow — cancellation refund (AC-ESC-02)", () => {
  it("credits the full deposit of a cancelled funded agreement to the funder exactly once", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    await fx.escrow.write.fund([c.id], { account: fx.funder.account, value: c.total });
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.refundCancelledAgreement([c.id], { account: fx.outsider.account }),
      fx.escrow,
      "NotCancelled",
      [c.id],
    );
    await fx.registry.write.cancelAgreement([c.id], { account: fx.recipient.account }); // recipient declines
    await viem.assertions.emitWithArgs(
      fx.escrow.write.refundCancelledAgreement([c.id], { account: fx.outsider.account }),
      fx.escrow,
      "FundsCredited",
      [c.id, AGREEMENT_LEVEL, fx.funder.account.address, c.total, CreditReason.CancellationRefund],
    );
    assert.equal(await fx.escrow.read.claimable([c.id, fx.funder.account.address]), c.total);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.refundCancelledAgreement([c.id], { account: fx.funder.account }),
      fx.escrow,
      "AlreadyRefunded",
      [c.id],
    );
    await assertSolvency(fx, [c.id]);
    await viem.assertions.balancesHaveChanged(fx.escrow.write.claim([c.id], { account: fx.funder.account }), [
      { address: fx.escrow.address, amount: -c.total },
    ]);
    assert.equal(await fx.escrow.read.totalLiabilities(), 0n);
  });

  it("refunds a funded agreement expired after the activation deadline (never accepted)", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    await fx.escrow.write.fund([c.id], { account: fx.funder.account, value: c.total });
    const a = await fx.registry.read.getAgreement([c.id]);
    await atNextTx(a.activationDeadline + 1n);
    await fx.registry.write.expireAgreement([c.id], { account: fx.outsider.account });
    await fx.escrow.write.refundCancelledAgreement([c.id], { account: fx.outsider.account });
    await viem.assertions.emitWithArgs(
      fx.escrow.write.claim([c.id], { account: fx.funder.account }),
      fx.escrow,
      "RefundClaimed",
      [c.id, fx.funder.account.address, fx.funder.account.address, c.total],
    );
  });

  it("reverts NothingToRefund for an unfunded cancelled agreement", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    await fx.registry.write.cancelAgreement([c.id], { account: fx.funder.account });
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.refundCancelledAgreement([c.id], { account: fx.funder.account }),
      fx.escrow,
      "NothingToRefund",
      [c.id],
    );
  });
});
