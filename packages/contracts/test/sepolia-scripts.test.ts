import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import type { Hex } from "viem";

import { artifacts, network } from "hardhat";

import { deployMilestoneX } from "../scripts/lib/deploy.js";
import { GAS_MARGIN_PERCENT, estimateWithMargin, withGasMargin } from "../scripts/lib/gas.js";
import { maskImmutables, runtimeCodeMatches, type ImmutableRefs } from "../scripts/lib/onchain-check.js";

describe("Sepolia script safety (D6, F-D4-01)", () => {
  it("withGasMargin adds the safety margin and rounds up", () => {
    assert.equal(GAS_MARGIN_PERCENT, 150n);
    assert.equal(withGasMargin(593_045n), 889_568n); // the D4 resolveDispute estimate now gets ~890k, not 520k
    assert.equal(withGasMargin(1n), 2n);
  });

  it("estimateWithMargin uses eth_estimateGas on the live state and always exceeds the estimate", async () => {
    const { viem } = await network.create();
    const d = await deployMilestoneX(viem);
    const client = await viem.getPublicClient();
    const [w] = await viem.getWalletClients();
    const gov = await viem.getContractAt("EscrowGovernance", d.contracts.EscrowGovernance.address);
    const role = await gov.read.ARBITRATOR_ROLE();
    const call = { address: gov.address, abi: gov.abi, functionName: "grantRole", args: [role, w.account.address], account: w.account };
    const raw = await client.estimateContractGas(call as never);
    const limit = await estimateWithMargin(client as never, call as never);
    assert.ok(limit > raw && limit === withGasMargin(raw));
    const hash = await gov.write.grantRole([role, w.account.address], { gas: limit });
    assert.equal((await client.waitForTransactionReceipt({ hash })).status, "success");
  });

  it("estimateWithMargin rejects a zero estimate", async () => {
    await assert.rejects(
      estimateWithMargin(
        { estimateContractGas: async () => 0n },
        { address: "0x0000000000000000000000000000000000000001", abi: [], functionName: "x", args: [], account: "0x0000000000000000000000000000000000000002" },
      ),
    );
  });

  it("sepolia-smoke.ts sends no hard-coded gas limit on contract calls and estimates every one", async () => {
    const src = await readFile(new URL("../scripts/sepolia-smoke.ts", import.meta.url), "utf8");
    assert.ok(!/gas:\s*G\.(?!transfer)\w+/.test(src), "found gas: G.<const> on a contract call");
    const writes = (src.match(/\.write\.\w+\(/g) ?? []).length;
    const estimated = (src.match(/gas: await gasFor\(/g) ?? []).length;
    assert.ok(writes > 0 && writes === estimated, `${writes} contract writes, ${estimated} estimated`);
    assert.ok(src.includes("estimateWithMargin"));
  });

  it("runtimeCodeMatches ignores immutable slots only", async () => {
    const { viem } = await network.create();
    const d = await deployMilestoneX(viem);
    const client = await viem.getPublicClient();
    const art = await artifacts.readArtifact("MilestoneEscrow");
    const refs = (art as unknown as { immutableReferences: ImmutableRefs }).immutableReferences;
    const onchain = (await client.getCode({ address: d.contracts.MilestoneEscrow.address })) as Hex;
    assert.ok(runtimeCodeMatches(onchain, art.deployedBytecode as Hex, refs));
    assert.notEqual(maskImmutables(onchain, undefined), maskImmutables(art.deployedBytecode as Hex, undefined));
    const tampered = (onchain.slice(0, 100) + (onchain[100] === "0" ? "1" : "0") + onchain.slice(101)) as Hex;
    assert.ok(!runtimeCodeMatches(tampered, art.deployedBytecode as Hex, refs));
  });
});
