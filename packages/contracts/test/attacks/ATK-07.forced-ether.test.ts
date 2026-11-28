import { describe, it } from "node:test";

import { parseEther } from "viem";

import { AMOUNTS, activeAgreement, assertSolvency, load, submit, viem } from "../helpers/fixture.js";
import { assert, balanceOf } from "./helpers.js";

describe("ATK-07 forced / unexpected ETH (INV-15, T-10)", () => {
  it("plain transfers to every module revert", async () => {
    const fx = await load();
    for (const c of [fx.escrow, fx.registry, fx.resolver, fx.governance]) {
      await assert.rejects(fx.outsider.sendTransaction({ to: c.address, value: 1n }));
    }
  });

  it("SELFDESTRUCT-forced ETH only creates surplus; flows continue; sweep takes exactly the surplus, once", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    const forced = parseEther("0.7");
    await viem.deployContract("ForceEtherSender", [fx.escrow.address], { value: forced });
    const L = await fx.escrow.read.totalLiabilities();
    assert.equal(await balanceOf(fx.escrow.address), L + forced);
    assert.equal(await fx.escrow.read.surplus(), forced);

    await submit(fx, c.id, 0n);
    await fx.escrow.write.approveMilestone([c.id, 0n], { account: fx.approver.account });
    await fx.escrow.write.claim([c.id], { account: fx.recipient.account });
    assert.equal(await fx.escrow.read.surplus(), forced, "surplus is never credited to anyone");

    const to = fx.keeper.account.address;
    const before = await balanceOf(to);
    await fx.escrow.write.sweepSurplus([to], { account: fx.admin.account });
    assert.equal((await balanceOf(to)) - before, forced);
    await viem.assertions.revertWithCustomError(fx.escrow.write.sweepSurplus([to], { account: fx.admin.account }), fx.escrow, "NoSurplus");
    assert.equal(await balanceOf(fx.escrow.address), await fx.escrow.read.totalLiabilities());
    assert.equal(await fx.escrow.read.totalLiabilities(), L - AMOUNTS[0]);
    await assertSolvency(fx, [c.id]);
  });
});
