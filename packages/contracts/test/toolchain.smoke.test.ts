import assert from "node:assert/strict";
import { describe, it } from "node:test";

import hre, { network } from "hardhat";

/**
 * D1 toolchain smoke tests (no protocol logic yet — real contracts arrive in D2).
 * 1. The shared types + interfaces compile and produce artifacts whose ABIs expose the
 *    events the Envio indexer depends on (docs/CONTRACT_DESIGN.md §7).
 * 2. viem can deploy and call a contract that uses EIP-1153 transient storage (evmVersion prague).
 */
describe("D1 toolchain smoke", async function () {
  const { viem } = await network.create();

  const expectedEvents: Record<string, string[]> = {
    IProjectRegistry: [
      "AgreementCreated",
      "MilestoneDefined",
      "AgreementAccepted",
      "AgreementActivated",
      "AgreementCancelled",
      "AgreementCompleted",
    ],
    IMilestoneEscrow: [
      "EscrowFunded",
      "MilestoneSubmitted",
      "MilestoneApproved",
      "MilestoneRejected",
      "MilestoneRefunded",
      "MilestoneDisputed",
      "MilestoneSettled",
      "FundsCredited",
      "PaymentClaimed",
      "RefundClaimed",
    ],
    IDisputeResolver: ["DisputeOpened", "DisputeEvidenceSubmitted", "DisputeResolved"],
  };

  for (const [name, events] of Object.entries(expectedEvents)) {
    it(`${name} artifact exposes the indexer events`, async function () {
      const artifact = await hre.artifacts.readArtifact(name);
      const abiEvents = new Set(
        artifact.abi.filter((item) => item.type === "event").map((item) => (item as { name: string }).name),
      );
      for (const event of events) {
        assert.ok(abiEvents.has(event), `${name} is missing event ${event}`);
      }
    });
  }

  it("IEscrowGovernance artifact compiles and extends IAccessControl", async function () {
    const artifact = await hre.artifacts.readArtifact("IEscrowGovernance");
    const fns = artifact.abi.filter((item) => item.type === "function").map((item) => (item as { name: string }).name);
    for (const fn of ["hasRole", "paused", "timeoutsEnabledAt", "isApprovedArbitrator"]) {
      assert.ok(fns.includes(fn), `IEscrowGovernance is missing ${fn}`);
    }
  });

  it("deploys CompilerSmoke via viem and exercises the transient reentrancy guard", async function () {
    const smoke = await viem.deployContract("CompilerSmoke");
    const [caller] = await viem.getWalletClients();

    await viem.assertions.emitWithArgs(smoke.write.guardedIncrement(), smoke, "Incremented", [
      caller.account.address,
      1n,
    ]);
    assert.equal(await smoke.read.counter(), 1n);
  });

  it("timeout split floors for the recipient and conserves the amount", async function () {
    const smoke = await viem.deployContract("CompilerSmoke");
    const [toRecipient, toFunder] = await smoke.read.timeoutSplit([1001n, 5000]);
    assert.equal(toRecipient, 500n);
    assert.equal(toFunder, 501n);
    await viem.assertions.revertWithCustomErrorWithArgs(smoke.read.timeoutSplit([1n, 10_001]), smoke, "BpsTooHigh", [
      10_001n,
    ]);
  });
});
