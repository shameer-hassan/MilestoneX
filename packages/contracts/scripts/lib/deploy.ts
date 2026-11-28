import type { HardhatViemHelpers, PublicClient, WalletClient } from "@nomicfoundation/hardhat-viem/types";
import type { Address, Hash } from "viem";

/** The four MilestoneX production contracts, in deployment order (CONTRACT_DESIGN §8). */
export const PRODUCTION_CONTRACTS = [
  "EscrowGovernance",
  "ProjectRegistry",
  "MilestoneEscrow",
  "DisputeResolver",
] as const;
export type ProductionContract = (typeof PRODUCTION_CONTRACTS)[number];

export interface DeployedContractRecord {
  address: Address;
  deploymentTxHash: Hash;
  blockNumber: bigint;
}

export interface DeploymentResult {
  chainId: number;
  deployer: Address;
  admin: Address;
  adminDelaySeconds: number;
  contracts: Record<ProductionContract, DeployedContractRecord>;
  wiring: { setEscrowTxHash: Hash; setDisputeResolverTxHash: Hash };
  deployBlock: bigint;
}

export interface DeployOptions {
  /** Default-admin transfer delay in seconds (0 locally, 86 400 on Sepolia; DEC-C08). */
  adminDelaySeconds?: number;
  /** Deployer wallet; becomes the initial DEFAULT_ADMIN_ROLE holder (defaults to the first wallet client). */
  deployer?: WalletClient;
}

/**
 * Deploys EscrowGovernance → ProjectRegistry → MilestoneEscrow → DisputeResolver, performs the one-time links
 * (registry.setEscrow, escrow.setDisputeResolver) and verifies them by reading them back.
 * Test helpers (CompilerSmoke, ContractParty, ForceEtherSender) are never deployed here.
 */
export async function deployMilestoneX(viem: HardhatViemHelpers, opts: DeployOptions = {}): Promise<DeploymentResult> {
  const publicClient: PublicClient = await viem.getPublicClient();
  const deployer = opts.deployer ?? (await viem.getWalletClients())[0];
  const admin = deployer.account.address;
  const adminDelaySeconds = opts.adminDelaySeconds ?? 0;
  const client = { wallet: deployer };

  async function record(hash: Hash, address: Address): Promise<DeployedContractRecord> {
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`deployment ${hash} failed`);
    return { address, deploymentTxHash: hash, blockNumber: receipt.blockNumber };
  }

  const gov = await viem.sendDeploymentTransaction("EscrowGovernance", [adminDelaySeconds, admin], { client });
  const governance = await record(gov.deploymentTransaction.hash, gov.contract.address);

  const reg = await viem.sendDeploymentTransaction("ProjectRegistry", [governance.address], { client });
  const registry = await record(reg.deploymentTransaction.hash, reg.contract.address);

  const esc = await viem.sendDeploymentTransaction("MilestoneEscrow", [governance.address, registry.address], {
    client,
  });
  const escrow = await record(esc.deploymentTransaction.hash, esc.contract.address);

  const res = await viem.sendDeploymentTransaction(
    "DisputeResolver",
    [governance.address, registry.address, escrow.address],
    { client },
  );
  const resolver = await record(res.deploymentTransaction.hash, res.contract.address);

  const registryC = await viem.getContractAt("ProjectRegistry", registry.address, { client });
  const escrowC = await viem.getContractAt("MilestoneEscrow", escrow.address, { client });

  const setEscrowTxHash = await registryC.write.setEscrow([escrow.address]);
  await publicClient.waitForTransactionReceipt({ hash: setEscrowTxHash });
  const setDisputeResolverTxHash = await escrowC.write.setDisputeResolver([resolver.address]);
  await publicClient.waitForTransactionReceipt({ hash: setDisputeResolverTxHash });

  // Verify the one-time links by reading them back. Public RPCs are load-balanced and a read right after a
  // receipt can hit a node that is one block behind, so retry briefly before declaring a mismatch.
  async function expectLink(read: () => Promise<string>, expected: string, label: string): Promise<void> {
    let actual = "";
    for (let attempt = 0; attempt < 10; attempt++) {
      actual = await read();
      if (actual.toLowerCase() === expected.toLowerCase()) return;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    throw new Error(`${label} mismatch after wiring (got ${actual})`);
  }
  await expectLink(() => registryC.read.escrow(), escrow.address, "registry.escrow()");
  await expectLink(() => escrowC.read.disputeResolver(), resolver.address, "escrow.disputeResolver()");

  return {
    chainId: await publicClient.getChainId(),
    deployer: deployer.account.address,
    admin,
    adminDelaySeconds,
    contracts: {
      EscrowGovernance: governance,
      ProjectRegistry: registry,
      MilestoneEscrow: escrow,
      DisputeResolver: resolver,
    },
    wiring: { setEscrowTxHash, setDisputeResolverTxHash },
    deployBlock: governance.blockNumber,
  };
}
