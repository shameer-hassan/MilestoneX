import { describe, it } from "node:test";

import { parseEther } from "viem";

import {
  AMOUNTS,
  RULING,
  URI,
  activeAgreement,
  assertSolvency,
  load,
  openDispute,
  publicClient,
  submit,
  viem,
} from "../helpers/fixture.js";
import { assert } from "./helpers.js";

describe("ATK-03 arbitrator over-allocation and forged resolver (INV-08, INV-10, T-04, T-05)", () => {
  it("arbitrator cannot award more than the disputed milestone, nor reach another milestone's or agreement's funds", async () => {
    const fx = await load();
    const a = await activeAgreement(fx);
    const b = await activeAgreement(fx, { arbitrator: fx.arbitrator2.account.address }, [parseEther("5")]);
    await submit(fx, a.id, 0n); // 1 ETH at stake
    const did = await openDispute(fx, a.id, 0n, "funder");
    const lockedB = await fx.escrow.read.lockedOf([b.id]);
    const balance = await publicClient.getBalance({ address: fx.escrow.address });

    for (const amt of [AMOUNTS[0] + 1n, a.total, balance]) {
      await viem.assertions.revertWithCustomError(
        fx.resolver.write.resolveDispute([did, amt, RULING, URI], { account: fx.arbitrator.account }),
        fx.resolver,
        "RecipientAmountTooHigh",
      );
    }
    // the arbitrator of A has no authority over B's disputes
    await submit(fx, b.id, 0n);
    const didB = await openDispute(fx, b.id, 0n, "funder");
    await viem.assertions.revertWithCustomError(
      fx.resolver.write.resolveDispute([didB, 0n, RULING, URI], { account: fx.arbitrator.account }),
      fx.resolver,
      "NotArbitrator",
    );
    // the maximum legal award is exactly the milestone amount
    await fx.resolver.write.resolveDispute([did, AMOUNTS[0], RULING, URI], { account: fx.arbitrator.account });
    assert.equal(await fx.escrow.read.claimable([a.id, fx.recipient.account.address]), AMOUNTS[0]);
    assert.equal(await fx.escrow.read.lockedOf([a.id]), a.total - AMOUNTS[0]);
    assert.equal(await fx.escrow.read.lockedOf([b.id]), lockedB, "agreement B untouched");
    await assertSolvency(fx, [a.id, b.id]);
  });

  it("an EOA or a forged resolver contract calling settleDispute / markDisputed directly reverts CallerNotResolver", async () => {
    const fx = await load();
    const a = await activeAgreement(fx);
    await submit(fx, a.id, 0n);
    await openDispute(fx, a.id, 0n, "funder");
    const balance = await publicClient.getBalance({ address: fx.escrow.address });

    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.settleDispute([a.id, 0n, balance, 0n, false], { account: fx.outsider.account }),
      fx.escrow,
      "CallerNotResolver",
      [fx.outsider.account.address],
    );
    // a contract that perfectly mimics the real resolver's getters is still not the wired resolver
    const forged = await viem.deployContract("ForgedResolver", [fx.escrow.address, fx.registry.address, fx.governance.address]);
    await viem.assertions.revertWithCustomError(
      forged.write.forgeSettle([a.id, 0n, balance, 0n], { account: fx.outsider.account }),
      fx.escrow,
      "CallerNotResolver",
    );
    await viem.assertions.revertWithCustomError(
      forged.write.forgeMarkDisputed([a.id, 1n, fx.funder.account.address], { account: fx.outsider.account }),
      fx.escrow,
      "CallerNotResolver",
    );
    // registry lifecycle hooks: a forged escrow is rejected the same way
    const fake = await viem.deployContract("ForgedEscrow", [fx.registry.address, fx.governance.address]);
    await viem.assertions.revertWithCustomError(fake.write.forgeFunded([a.id], { account: fx.outsider.account }), fx.registry, "CallerNotEscrow");
    await viem.assertions.revertWithCustomError(fake.write.forgeCompleted([a.id], { account: fx.outsider.account }), fx.registry, "CallerNotEscrow");
    await assertSolvency(fx, [a.id]);
  });
});
