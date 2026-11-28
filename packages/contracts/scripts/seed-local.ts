/**
 * Local demo seed (ADR-027). Labels Hardhat dev accounts by role, grants ARBITRATOR_ROLE to the arbitrator and
 * writes the labels (PUBLIC ADDRESSES ONLY, never private keys) into deployments/<network>.json.
 *
 *   pnpm --filter @milestonex/contracts seed:local     (after deploy:local)
 *
 * Mapping of the Hardhat default accounts: #0 admin/deployer, #1 funder, #2 recipient, #3 approver,
 * #4 arbitrator, #5 outsider (a non-party for negative demos).
 */
import { network } from "hardhat";

import { readDeploymentFile, writeDeploymentFile } from "./lib/deployment-file.js";

const { viem, networkName } = await network.create();
if (networkName === "sepolia") throw new Error("seed-local is for local networks only");

const deployment = await readDeploymentFile(networkName);
const [admin, funder, recipient, approver, arbitrator, outsider] = await viem.getWalletClients();
const publicClient = await viem.getPublicClient();

const governance = await viem.getContractAt("EscrowGovernance", deployment.contracts.EscrowGovernance.address, {
  client: { wallet: admin },
});
const role = await governance.read.ARBITRATOR_ROLE();
const hash = await governance.write.grantRole([role, arbitrator.account.address]);
await publicClient.waitForTransactionReceipt({ hash });
if (!(await governance.read.isApprovedArbitrator([arbitrator.account.address]))) {
  throw new Error("ARBITRATOR_ROLE grant not visible after seeding");
}

const labels = {
  admin: admin.account.address,
  funder: funder.account.address,
  recipient: recipient.account.address,
  approver: approver.account.address,
  arbitrator: arbitrator.account.address,
  outsider: outsider.account.address,
};
await writeDeploymentFile({ ...deployment, labels, seed: { arbitratorRoleGrantTxHash: hash } });

console.log(`Seeded ${networkName}: ARBITRATOR_ROLE granted to ${labels.arbitrator} (tx ${hash})`);
for (const [label, address] of Object.entries(labels)) console.log(`  ${label.padEnd(10)} ${address}`);
