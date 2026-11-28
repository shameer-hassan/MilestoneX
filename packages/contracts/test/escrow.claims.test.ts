import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { encodeFunctionData } from "viem";

import {
  AMOUNTS,
  EVIDENCE,
  URI,
  ZERO,
  assertSolvency,
  createAgreement,
  defaultTerms,
  load,
  openDispute,
  publicClient,
  submit,
  viem,
  activeAgreement,
  type Fixture,
} from "./helpers/fixture.js";

/** Active agreement whose recipient is a ContractParty contract (configurable ETH-receive behaviour). */
async function agreementWithContractRecipient(fx: Fixture) {
  const party = await viem.deployContract("ContractParty");
  const { params, milestones } = await defaultTerms(fx, { recipient: party.address });
  await fx.registry.write.createAgreement([params, milestones], { account: fx.funder.account });
  const id = await fx.registry.read.agreementCount();
  const { termsHash, totalAmount } = await fx.registry.read.getAgreement([id]);
  const call = (data: `0x${string}`, target: `0x${string}`) =>
    party.write.execute([target, 0n, data], { account: fx.outsider.account });
  await call(
    encodeFunctionData({ abi: fx.registry.abi, functionName: "acceptAgreement", args: [id, termsHash] }),
    fx.registry.address,
  );
  await fx.escrow.write.fund([id], { account: fx.funder.account, value: totalAmount });
  await call(
    encodeFunctionData({ abi: fx.escrow.abi, functionName: "submitMilestone", args: [id, 0n, EVIDENCE, URI] }),
    fx.escrow.address,
  );
  await fx.escrow.write.approveMilestone([id, 0n], { account: fx.approver.account });
  return { party, id, call };
}

describe("MilestoneEscrow — claims (AC-ESC-03)", () => {
  it("recipient claims the approved payment; a second claim reverts NothingToClaim", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    await fx.escrow.write.approveMilestone([c.id, 0n], { account: fx.approver.account });
    const amount = AMOUNTS[0];
    await viem.assertions.balancesHaveChanged(fx.escrow.write.claim([c.id], { account: fx.recipient.account }), [
      { address: fx.escrow.address, amount: -amount },
    ]);
    assert.equal(await fx.escrow.read.claimable([c.id, fx.recipient.account.address]), 0n);
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.claim([c.id], { account: fx.recipient.account }),
      fx.escrow,
      "NothingToClaim",
    );
    await assertSolvency(fx, [c.id]);
  });

  it("emits PaymentClaimed for the recipient and supports claimTo another address", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 1n);
    await fx.escrow.write.approveMilestone([c.id, 1n], { account: fx.approver.account });
    const to = fx.keeper.account.address;
    const before = await publicClient.getBalance({ address: to });
    await viem.assertions.emitWithArgs(
      fx.escrow.write.claimTo([c.id, to], { account: fx.recipient.account }),
      fx.escrow,
      "PaymentClaimed",
      [c.id, fx.recipient.account.address, to, AMOUNTS[1]],
    );
    assert.equal((await publicClient.getBalance({ address: to })) - before, AMOUNTS[1]);
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.claimTo([c.id, ZERO], { account: fx.recipient.account }),
      fx.escrow,
      "ZeroAddress",
    );
  });

  it("parties with nothing credited (approver, outsider) cannot withdraw anything", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    for (const w of [fx.approver, fx.outsider, fx.funder, fx.recipient]) {
      await viem.assertions.revertWithCustomError(
        fx.escrow.write.claim([c.id], { account: w.account }),
        fx.escrow,
        "NothingToClaim",
      );
    }
  });

  it("a recipient contract that rejects ETH cannot block the funder; it redirects with claimTo (INV-16)", async () => {
    const fx = await load();
    const { party, id, call } = await agreementWithContractRecipient(fx);
    await party.write.setMode([1, ZERO, "0x"]); // Reject
    // funder side of the same agreement still works (dispute on milestone 1 → split)
    await call(
      encodeFunctionData({ abi: fx.escrow.abi, functionName: "submitMilestone", args: [id, 1n, EVIDENCE, URI] }),
      fx.escrow.address,
    );
    const did = await openDispute(fx, id, 1n, "funder");
    await fx.resolver.write.resolveDispute([did, AMOUNTS[1] / 2n, EVIDENCE, URI], { account: fx.arbitrator.account });
    await fx.escrow.write.claim([id], { account: fx.funder.account });

    const owed = await fx.escrow.read.claimable([id, party.address]);
    assert.equal(owed, AMOUNTS[0] + AMOUNTS[1] / 2n);
    await assert.rejects(
      call(encodeFunctionData({ abi: fx.escrow.abi, functionName: "claim", args: [id] }), fx.escrow.address),
    );
    assert.equal(await fx.escrow.read.claimable([id, party.address]), owed, "balance preserved after failed claim");
    const to = fx.keeper.account.address;
    const before = await publicClient.getBalance({ address: to });
    await call(
      encodeFunctionData({ abi: fx.escrow.abi, functionName: "claimTo", args: [id, to] }),
      fx.escrow.address,
    );
    assert.equal((await publicClient.getBalance({ address: to })) - before, owed);
    await assertSolvency(fx, [id], [party.address]);
  });

  it("a re-entrant claim reverts as a whole and pays nothing (INV-12)", async () => {
    const fx = await load();
    const { party, id, call } = await agreementWithContractRecipient(fx);
    const reenter = encodeFunctionData({ abi: fx.escrow.abi, functionName: "claim", args: [id] });
    await party.write.setMode([2, fx.escrow.address, reenter]); // Reenter
    const escrowBefore = await publicClient.getBalance({ address: fx.escrow.address });
    await assert.rejects(call(reenter, fx.escrow.address), /ReentrancyGuardReentrantCall|reverted/);
    assert.equal(await publicClient.getBalance({ address: fx.escrow.address }), escrowBefore);
    assert.equal(await fx.escrow.read.claimable([id, party.address]), AMOUNTS[0]);
    await party.write.setMode([0, ZERO, "0x"]); // Accept
    await call(reenter, fx.escrow.address);
    assert.equal(await fx.escrow.read.claimable([id, party.address]), 0n);
  });

  it("balances are isolated per agreement", async () => {
    const fx = await load();
    const a = await activeAgreement(fx);
    const b = await createAgreement(fx);
    await submit(fx, a.id, 0n);
    await fx.escrow.write.approveMilestone([a.id, 0n], { account: fx.approver.account });
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.claim([b.id], { account: fx.recipient.account }),
      fx.escrow,
      "NothingToClaim",
    );
  });
});
