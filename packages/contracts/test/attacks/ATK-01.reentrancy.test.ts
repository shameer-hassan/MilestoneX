import { describe, it } from "node:test";

import { encodeFunctionData, type Address } from "viem";

import {
  AMOUNTS,
  EVIDENCE,
  REASON,
  REVIEW_WINDOW,
  URI,
  activeAgreement,
  assertSolvency,
  defaultTerms,
  load,

  time,
  viem,
  type Fixture,
} from "../helpers/fixture.js";
import {
  accountingGap,
  activeWithContractRecipient,
  asContract,
  assert,
  balanceOf,
  deployHarnessStack,
  sel,
} from "./helpers.js";

const GUARD = sel("ReentrancyGuardReentrantCall()");
const NOTHING = sel("NothingToClaim()");

async function claimer() {
  return viem.deployContract("ReentrantClaimer");
}

describe("ATK-01 reentrancy against claim (INV-12, T-02)", () => {
  it("same-function: receive() re-enters claim -> guard reverts; bubbled, the whole claim reverts and nothing moves", async () => {
    const fx = await load();
    const c = await claimer();
    const { id } = await activeWithContractRecipient(fx, c);
    const data = encodeFunctionData({ abi: fx.escrow.abi, functionName: "claim", args: [id] });
    await c.write.configure([fx.escrow.address, data, true], { account: fx.outsider.account });

    const escrowBefore = await balanceOf(fx.escrow.address);
    await viem.assertions.revertWithCustomError(asContract(fx, c, fx.escrow, "claim", [id]), fx.escrow, "ReentrancyGuardReentrantCall");
    assert.equal(await balanceOf(fx.escrow.address), escrowBefore);
    assert.equal(await fx.escrow.read.claimable([id, c.address]), AMOUNTS[0], "balance preserved after the failed claim");
    await assertSolvency(fx, [id]);
  });

  it("same-function, swallowed: the outer claim pays exactly once; the inner call saw the guard", async () => {
    const fx = await load();
    const c = await claimer();
    const { id } = await activeWithContractRecipient(fx, c);
    const data = encodeFunctionData({ abi: fx.escrow.abi, functionName: "claim", args: [id] });
    await c.write.configure([fx.escrow.address, data, false], { account: fx.outsider.account });

    await asContract(fx, c, fx.escrow, "claim", [id]);
    assert.equal(await balanceOf(c.address), AMOUNTS[0], "exactly one payout");
    assert.equal(await c.read.lastReentryOk(), false);
    assert.equal((await c.read.lastRevertData()).slice(0, 10), GUARD);
    await viem.assertions.revertWithCustomError(asContract(fx, c, fx.escrow, "claim", [id]), fx.escrow, "NothingToClaim");
    await assertSolvency(fx, [id]);
  });

  it("cross-function: receive() re-enters claimTo and approveAfterReviewTimeout -> guard blocks both", async () => {
    const fx = await load();
    const c = await claimer();
    const { id } = await activeWithContractRecipient(fx, c);
    // milestone 1 submitted and its review window elapsed, so approveAfterReviewTimeout would otherwise succeed
    await asContract(fx, c, fx.escrow, "submitMilestone", [id, 1n, EVIDENCE, URI]);
    await time.increase(REVIEW_WINDOW);

    for (const [fn, args] of [
      ["claimTo", [id, c.address]],
      ["approveAfterReviewTimeout", [id, 1n]],
      ["submitMilestone", [id, 2n, EVIDENCE, URI]],
    ] as const) {
      const data = encodeFunctionData({ abi: fx.escrow.abi, functionName: fn, args } as never);
      await c.write.configure([fx.escrow.address, data, true], { account: fx.outsider.account });
      await viem.assertions.revertWithCustomError(asContract(fx, c, fx.escrow, "claim", [id]), fx.escrow, "ReentrancyGuardReentrantCall");
    }
    // outside the callback the same auto-approval works: the revert really came from the guard
    await fx.escrow.write.approveAfterReviewTimeout([id, 1n], { account: fx.keeper.account });
    await assertSolvency(fx, [id]);
  });

  it("cross-contract: receive() re-enters via DisputeResolver.openDispute -> escrow.markDisputed is guarded", async () => {
    const fx = await load();
    const c = await claimer();
    const { id } = await activeWithContractRecipient(fx, c);
    await asContract(fx, c, fx.escrow, "submitMilestone", [id, 1n, EVIDENCE, URI]);
    await fx.escrow.write.rejectMilestone([id, 1n, REASON, URI], { account: fx.approver.account });
    const data = encodeFunctionData({ abi: fx.resolver.abi, functionName: "openDispute", args: [id, 1n, REASON, URI] });
    await c.write.configure([fx.resolver.address, data, true], { account: fx.outsider.account });

    await viem.assertions.revertWithCustomError(asContract(fx, c, fx.escrow, "claim", [id]), fx.escrow, "ReentrancyGuardReentrantCall");
    // the recipient may still dispute normally (outside a claim callback)
    await asContract(fx, c, fx.resolver, "openDispute", [id, 1n, REASON, URI]);
    assert.equal(await fx.resolver.read.disputeCount(), 1n);
  });

  it("read-only reentrancy: views observed inside the callback already show the claimed state (CEI)", async () => {
    const fx = await load();
    const c = await claimer();
    const { id } = await activeWithContractRecipient(fx, c);
    const liabilitiesBefore = await fx.escrow.read.totalLiabilities();
    await c.write.setProbe(
      [fx.escrow.address, encodeFunctionData({ abi: fx.escrow.abi, functionName: "claimable", args: [id, c.address] })],
      { account: fx.outsider.account },
    );
    await asContract(fx, c, fx.escrow, "claim", [id]);
    assert.equal(BigInt(await c.read.probeResult()), 0n, "claimable already zero during the ETH transfer");

    await c.write.setProbe(
      [fx.escrow.address, encodeFunctionData({ abi: fx.escrow.abi, functionName: "totalLiabilities", args: [] })],
      { account: fx.outsider.account },
    );
    await asContract(fx, c, fx.escrow, "submitMilestone", [id, 1n, EVIDENCE, URI]);
    await fx.escrow.write.approveMilestone([id, 1n], { account: fx.approver.account });
    await asContract(fx, c, fx.escrow, "claim", [id]);
    assert.equal(BigInt(await c.read.probeResult()), liabilitiesBefore - AMOUNTS[0] - AMOUNTS[1]);
  });
});

describe("ATK-01 mutation proof: CEI alone prevents a double payout (EscrowCEIHarness, test-only subclass)", () => {
  async function setup(fx: Fixture) {
    const s = await deployHarnessStack(fx);
    const c = await claimer();
    const mk = async (recipient: Address) => {
      const { params, milestones } = await defaultTerms(fx, { recipient });
      await s.registry.write.createAgreement([params, milestones], { account: fx.funder.account });
      const id = await s.registry.read.agreementCount();
      const { termsHash, totalAmount } = await s.registry.read.getAgreement([id]);
      return { id, termsHash, totalAmount };
    };
    // agreement A: the attacker contract is the recipient, milestone 0 (1 ETH) approved
    const A = await mk(c.address);
    await c.write.execute(
      [s.registry.address, 0n, encodeFunctionData({ abi: s.registry.abi, functionName: "acceptAgreement", args: [A.id, A.termsHash] })],
      { account: fx.outsider.account },
    );
    await s.escrow.write.fund([A.id], { account: fx.funder.account, value: A.totalAmount });
    await c.write.execute(
      [s.escrow.address, 0n, encodeFunctionData({ abi: s.escrow.abi, functionName: "submitMilestone", args: [A.id, 0n, EVIDENCE, URI] })],
      { account: fx.outsider.account },
    );
    await s.escrow.write.approveMilestone([A.id, 0n], { account: fx.approver.account });
    // agreement B: an honest agreement whose locked funds a double payout would steal
    const B = await mk(fx.recipient.account.address);
    await s.registry.write.acceptAgreement([B.id, B.termsHash], { account: fx.recipient.account });
    await s.escrow.write.fund([B.id], { account: fx.funder.account, value: B.totalAmount });
    const accounts = [fx.funder.account.address, fx.recipient.account.address, c.address];
    return { s, c, A, B, accounts };
  }

  it("guard removed, CEI kept (unguardedClaim): the re-entrant claim hits NothingToClaim; exactly one payout", async () => {
    const fx = await load();
    const { s, c, A, B, accounts } = await setup(fx);
    const reenter = encodeFunctionData({ abi: s.escrow.abi, functionName: "unguardedClaim", args: [A.id] });
    const call = encodeFunctionData({ abi: s.escrow.abi, functionName: "unguardedClaim", args: [A.id] });

    await c.write.configure([s.escrow.address, reenter, true], { account: fx.outsider.account });
    await viem.assertions.revertWithCustomError(
      c.write.execute([s.escrow.address, 0n, call], { account: fx.outsider.account }),
      s.escrow,
      "NothingToClaim",
    );

    await c.write.configure([s.escrow.address, reenter, false], { account: fx.outsider.account });
    await c.write.execute([s.escrow.address, 0n, call], { account: fx.outsider.account });
    assert.equal(await balanceOf(c.address), AMOUNTS[0], "single payout without the guard");
    assert.equal((await c.read.lastRevertData()).slice(0, 10), NOTHING);
    assert.equal(await accountingGap(s.escrow, [A.id, B.id], accounts), 0n, "accounting consistent");
    assert.equal(await balanceOf(s.escrow.address), await s.escrow.read.totalLiabilities());
  });

  it("positive control (vulnerableClaim, CEI violated): the same attack DOES double-pay and the invariant check detects it", async () => {
    const fx = await load();
    const { s, c, A, B, accounts } = await setup(fx);
    const reenter = encodeFunctionData({ abi: s.escrow.abi, functionName: "vulnerableClaim", args: [A.id] });
    await c.write.configure([s.escrow.address, reenter, false], { account: fx.outsider.account });
    await c.write.execute([s.escrow.address, 0n, reenter], { account: fx.outsider.account });

    assert.equal(await balanceOf(c.address), 2n * AMOUNTS[0], "mutant pays twice: the test has teeth");
    // liabilities were reduced twice for one credit: B's locked funds are now under-collateralised
    assert.equal(await accountingGap(s.escrow, [A.id, B.id], accounts), AMOUNTS[0], "INV-04 violation detected");
  });

  it("production escrow (guard + CEI) on the same scenario: inner call reverts with the guard first", async () => {
    const fx = await load();
    const c = await claimer();
    const { id } = await activeWithContractRecipient(fx, c);
    const other = await activeAgreement(fx);
    const data = encodeFunctionData({ abi: fx.escrow.abi, functionName: "claim", args: [id] });
    await c.write.configure([fx.escrow.address, data, false], { account: fx.outsider.account });
    await asContract(fx, c, fx.escrow, "claim", [id]);
    assert.equal(await balanceOf(c.address), AMOUNTS[0]);
    assert.equal((await c.read.lastRevertData()).slice(0, 10), GUARD, "guard is the first line of defence");
    await assertSolvency(fx, [id, other.id]);
  });
});
