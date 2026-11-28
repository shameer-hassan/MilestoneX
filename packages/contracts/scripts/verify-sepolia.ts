/**
 * Verify the four deployed contracts on Etherscan using deployments/sepolia.json (constructor args are
 * re-derived from the deployment wiring). No secret is read here: ETHERSCAN_API_KEY comes from hardhat config.
 *   pnpm --filter @milestonex/contracts verify:sepolia
 */
import { verifyContract } from "@nomicfoundation/hardhat-verify/verify";
import hre from "hardhat";

import { readDeploymentFile } from "./lib/deployment-file.js";

const f = await readDeploymentFile("sepolia");
const g = f.contracts.EscrowGovernance.address;
const r = f.contracts.ProjectRegistry.address;
const e = f.contracts.MilestoneEscrow.address;
const args: Record<string, unknown[]> = {
  EscrowGovernance: [f.adminDelaySeconds, f.admin],
  ProjectRegistry: [g],
  MilestoneEscrow: [g, r],
  DisputeResolver: [g, r, e],
};
for (const [name, c] of Object.entries(f.contracts)) {
  try {
    await verifyContract({ address: c.address, constructorArgs: args[name] as never, provider: "etherscan" }, hre);
    console.log(`verified ${name} ${c.address}`);
  } catch (err) {
    console.log(`FAILED ${name}: ${(err as Error).message.split("\n")[0]}`);
  }
}
