/**
 * Deploy + wire the four MilestoneX contracts and write deployments/<network>.json (ADR-026).
 *
 *   pnpm --filter @milestonex/contracts node          # terminal 1: local JSON-RPC node on 127.0.0.1:8545
 *   pnpm --filter @milestonex/contracts deploy:local  # terminal 2
 *   pnpm --filter @milestonex/contracts seed:local    # terminal 2: label demo accounts, grant ARBITRATOR_ROLE
 *
 * Sepolia (D6 Part A): pnpm --filter @milestonex/contracts exec hardhat run scripts/deploy.ts --network sepolia
 * Optional env: ADMIN_DELAY_SECONDS (default 0, or 86400 on sepolia; DEC-C08).
 * No secret is read here: the deployer account comes from the network config (configVariable / keystore).
 */
import type { Abi } from "viem";

import hre, { network } from "hardhat";

import { PRODUCTION_CONTRACTS, deployMilestoneX } from "./lib/deploy.js";
import { buildDeploymentFile, writeDeploymentFile } from "./lib/deployment-file.js";

const { viem, networkName } = await network.create();

const defaultDelay = networkName === "sepolia" ? 86_400 : 0;
const adminDelaySeconds = Number(process.env.ADMIN_DELAY_SECONDS ?? defaultDelay);

const result = await deployMilestoneX(viem, { adminDelaySeconds });

const abis: Record<string, Abi> = {};
for (const name of PRODUCTION_CONTRACTS) abis[name] = (await hre.artifacts.readArtifact(name)).abi as Abi;
const out = await writeDeploymentFile(buildDeploymentFile(networkName, result, abis));

console.log(`MilestoneX deployed on ${networkName} (chainId ${result.chainId}), deploy block ${result.deployBlock}`);
for (const [name, c] of Object.entries(result.contracts)) {
  console.log(`  ${name.padEnd(17)} ${c.address}  tx ${c.deploymentTxHash}`);
}
console.log(`  setEscrow tx ${result.wiring.setEscrowTxHash}`);
console.log(`  setDisputeResolver tx ${result.wiring.setDisputeResolverTxHash}`);
console.log(`Wrote ${out}`);
