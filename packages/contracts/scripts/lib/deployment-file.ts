import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Abi, Address } from "viem";

import { PRODUCTION_CONTRACTS, type DeploymentResult } from "./deploy.js";

export const DEPLOYMENTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../deployments");

/** Schema of packages/contracts/deployments/<network>.json (ADR-026). Contains NO secrets. */
export interface DeploymentFile {
  schemaVersion: 1;
  network: string;
  chainId: number;
  deployedAt: string;
  deployer: Address;
  admin: Address;
  adminDelaySeconds: number;
  /** Block of the first deployment transaction (indexer start_block). */
  deployBlock: number;
  contracts: Record<string, { address: Address; deploymentTxHash: string; blockNumber: number; abi: Abi }>;
  wiring: { setEscrowTxHash: string; setDisputeResolverTxHash: string };
  /** Public addresses of labelled demo accounts (local seed only). NEVER private keys. */
  labels?: Record<string, Address>;
  seed?: { arbitratorRoleGrantTxHash: string };
}

export function deploymentPath(networkName: string, dir: string = DEPLOYMENTS_DIR): string {
  return path.join(dir, `${networkName}.json`);
}

export function buildDeploymentFile(
  networkName: string,
  result: DeploymentResult,
  abis: Record<string, Abi>,
): DeploymentFile {
  const contracts: DeploymentFile["contracts"] = {};
  for (const name of PRODUCTION_CONTRACTS) {
    const c = result.contracts[name];
    contracts[name] = {
      address: c.address,
      deploymentTxHash: c.deploymentTxHash,
      blockNumber: Number(c.blockNumber),
      abi: abis[name],
    };
  }
  return {
    schemaVersion: 1,
    network: networkName,
    chainId: result.chainId,
    deployedAt: new Date().toISOString(),
    deployer: result.deployer,
    admin: result.admin,
    adminDelaySeconds: result.adminDelaySeconds,
    deployBlock: Number(result.deployBlock),
    contracts,
    wiring: result.wiring,
  };
}

export async function writeDeploymentFile(file: DeploymentFile, dir: string = DEPLOYMENTS_DIR): Promise<string> {
  await mkdir(dir, { recursive: true });
  const out = deploymentPath(file.network, dir);
  await writeFile(out, JSON.stringify(file, null, 2) + "\n", "utf8");
  return out;
}

export async function readDeploymentFile(networkName: string, dir: string = DEPLOYMENTS_DIR): Promise<DeploymentFile> {
  return JSON.parse(await readFile(deploymentPath(networkName, dir), "utf8")) as DeploymentFile;
}
