import { describe, it } from "node:test";

import {
  ARBITRATION_WINDOW,
  activeAgreement,
  assertSolvency,
  defaultTerms,
  load,
  milestone,
  networkHelpers,
  openDispute,
  submit,
  time,
  viem,
} from "../helpers/fixture.js";
import { assert } from "./helpers.js";

const U128_MAX = 2n ** 128n - 1n;

describe("OPT-1 packing bounds (uint128 amounts, uint64 timestamps) — no truncation, no new overflow", () => {
  it("a total above uint128 is refused (only unfundable agreements); a single uint128-max milestone is accepted", async () => {
    const fx = await load();
    const half = 2n ** 127n;
    const { params, milestones } = await defaultTerms(fx, {}, [half, half]);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.registry.write.createAgreement([params, milestones], { account: fx.funder.account }),
      fx.registry,
      "InvalidMilestoneAmount",
      [1n],
    );
    const ok = await defaultTerms(fx, {}, [half - 1n, half]); // sum == U128_MAX exactly
    await fx.registry.write.createAgreement([ok.params, ok.milestones], { account: fx.funder.account });
    const v = await fx.registry.read.getAgreement([await fx.registry.read.agreementCount()]);
    assert.equal(v.totalAmount, U128_MAX);
  });

  it("uint128-max milestone: fund, dispute and 3333-bps timeout split are exact (widened multiplication)", async () => {
    const fx = await load();
    await networkHelpers.setBalance(fx.funder.account.address, U128_MAX + 10n ** 21n);
    const c = await activeAgreement(fx, { timeoutRecipientBps: 3333 }, [U128_MAX]);
    const [funded] = await fx.escrow.read.getAccount([c.id]);
    assert.equal(funded, U128_MAX);
    await submit(fx, c.id, 0n);
    const m = await milestone(fx, c.id, 0n);
    assert.equal(BigInt(m.lastActionAt), BigInt(await time.latest()), "uint64 timestamp stored exactly");
    const did = await openDispute(fx, c.id, 0n, "funder");
    await time.increase(ARBITRATION_WINDOW);
    await fx.resolver.write.resolveByTimeout([did], { account: fx.keeper.account });
    const toRecipient = (U128_MAX * 3333n) / 10_000n;
    assert.equal(await fx.escrow.read.claimable([c.id, fx.recipient.account.address]), toRecipient);
    assert.equal(await fx.escrow.read.claimable([c.id, fx.funder.account.address]), U128_MAX - toRecipient);
    const d = await fx.resolver.read.getDispute([did]);
    assert.equal(d.amount, U128_MAX);
    assert.equal(d.recipientAmount, toRecipient);
    const [, released, refunded, settled] = await fx.escrow.read.getAccount([c.id]);
    assert.equal(released + refunded, U128_MAX);
    assert.equal(settled, 1);
    await fx.escrow.write.claim([c.id], { account: fx.funder.account });
    await fx.escrow.write.claim([c.id], { account: fx.recipient.account });
    await assertSolvency(fx, [c.id]);
  });
});
