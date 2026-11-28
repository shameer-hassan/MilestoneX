import { describe, it } from "node:test";

import { AMOUNTS, EVIDENCE, REASON, RULING, URI, activeAgreement, assertSolvency, load, viem } from "../helpers/fixture.js";
import { activeWithContractRecipient, asContract, assert, balanceOf } from "./helpers.js";

describe("ATK-06 reverting recipient cannot block anyone (INV-16, T-09)", () => {
  it("funder and other agreements are unaffected; the recipient keeps its balance and can redirect with claimTo", async () => {
    const fx = await load();
    const rr = await viem.deployContract("RejectingReceiver");
    const { id } = await activeWithContractRecipient(fx, rr); // m0 approved: 1 ETH credited to rr
    const other = await activeAgreement(fx);
    await asContract(fx, rr, fx.escrow, "submitMilestone", [id, 1n, EVIDENCE, URI]);
    await fx.resolver.write.openDispute([id, 1n, REASON, URI], { account: fx.funder.account });
    const did = await fx.resolver.read.disputeCount();
    await fx.resolver.write.resolveDispute([did, AMOUNTS[1] / 4n, RULING, URI], { account: fx.arbitrator.account });

    const rrCredit = AMOUNTS[0] + AMOUNTS[1] / 4n;
    // OZ 5.6.1 Address.sendValue bubbles the receiver's revert data (here EtherRejected) on failure
    await viem.assertions.revertWithCustomError(asContract(fx, rr, fx.escrow, "claim", [id]), rr, "EtherRejected");
    assert.equal(await fx.escrow.read.claimable([id, rr.address]), rrCredit, "failed claim reverted atomically");

    await fx.escrow.write.claim([id], { account: fx.funder.account }); // the funder's refund still works
    assert.equal(await fx.escrow.read.claimable([id, fx.funder.account.address]), 0n);

    const to = fx.keeper.account.address;
    const before = await balanceOf(to);
    await asContract(fx, rr, fx.escrow, "claimTo", [id, to]);
    assert.equal((await balanceOf(to)) - before, rrCredit);
    await assertSolvency(fx, [id, other.id]);
  });
});
