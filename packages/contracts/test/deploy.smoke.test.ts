import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import type { Abi } from "viem";

import hre, { network } from "hardhat";

import { PRODUCTION_CONTRACTS, deployMilestoneX } from "../scripts/lib/deploy.js";
import { buildDeploymentFile, readDeploymentFile, writeDeploymentFile } from "../scripts/lib/deployment-file.js";

/** Deploy smoke test on a fresh in-process network: deploy, wire, verify links, export the deployments JSON. */
describe("Deployment smoke (AC-DEP-01, local)", () => {
  it("deploys the 4 production contracts in order, wires them once and exports a secret-free JSON", async () => {
    const { viem } = await network.create();
    const result = await deployMilestoneX(viem);

    // order: each contract is deployed in a later (or same) block than the previous one
    const blocks = PRODUCTION_CONTRACTS.map((n) => result.contracts[n].blockNumber);
    for (let i = 1; i < blocks.length; i++) assert.ok(blocks[i] >= blocks[i - 1]);
    assert.equal(result.deployBlock, blocks[0]);

    const registry = await viem.getContractAt("ProjectRegistry", result.contracts.ProjectRegistry.address);
    const escrow = await viem.getContractAt("MilestoneEscrow", result.contracts.MilestoneEscrow.address);
    const resolver = await viem.getContractAt("DisputeResolver", result.contracts.DisputeResolver.address);
    assert.equal((await registry.read.escrow()).toLowerCase(), escrow.address.toLowerCase());
    assert.equal((await escrow.read.disputeResolver()).toLowerCase(), resolver.address.toLowerCase());
    assert.equal((await resolver.read.escrow()).toLowerCase(), escrow.address.toLowerCase());

    const abis: Record<string, Abi> = {};
    for (const n of PRODUCTION_CONTRACTS) abis[n] = (await hre.artifacts.readArtifact(n)).abi as Abi;
    const dir = await mkdtemp(path.join(os.tmpdir(), "milestonex-deploy-"));
    try {
      const out = await writeDeploymentFile(buildDeploymentFile("smoke", result, abis), dir);
      const file = await readDeploymentFile("smoke", dir);
      assert.equal(file.chainId, 31337);
      assert.deepEqual(Object.keys(file.contracts).sort(), [...PRODUCTION_CONTRACTS].sort());
      assert.ok(!("CompilerSmoke" in file.contracts) && !("ContractParty" in file.contracts));
      for (const n of PRODUCTION_CONTRACTS) {
        assert.match(file.contracts[n].deploymentTxHash, /^0x[0-9a-f]{64}$/);
        assert.ok(file.contracts[n].abi.length > 0);
      }
      const raw = await readFile(out, "utf8");
      assert.doesNotMatch(raw, /private|mnemonic|secret/i);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
