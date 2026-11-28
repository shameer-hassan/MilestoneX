/**
 * Sepolia live smoke run, DISPUTE scenario only (D4 live check, IDX-T25). Run 1 (scenario A + partial B) is recorded in
 * deployments/sepolia-smoke.json; this script appends a `disputeRun` section to that file (PUBLIC data only).
 *
 *   pnpm --filter @milestonex/contracts smoke:sepolia
 *
 * Secrets: the deployer key comes from the network config (root .env). Ephemeral funder(=approver)/recipient/arbitrator
 * keys are generated in memory only and never printed or written. Fees are read from the chain at run time:
 * fee = max(2 x baseFee + priority, 2 gwei), used for budgeting AND for every send. Leftovers are always swept back.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { network } from "hardhat";
import {
  createWalletClient,
  decodeEventLog,
  formatEther,
  http,
  keccak256,
  parseEther,
  stringToHex,
  type Abi,
  type Address,
  type Hash,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";

import { estimateWithMargin } from "./lib/gas.js";
import { DEPLOYMENTS_DIR, deploymentPath, type DeploymentFile } from "./lib/deployment-file.js";

const { viem, networkName } = await network.create();
if (networkName !== "sepolia") throw new Error("sepolia-smoke must run with --network sepolia");

const publicClient = await viem.getPublicClient();
const [deployerWallet] = await viem.getWalletClients();
const deployerAddr = deployerWallet.account.address;
const deployment = JSON.parse(await readFile(deploymentPath("sepolia"), "utf8")) as DeploymentFile;
const rpcUrl = process.env.SEPOLIA_RPC_URL;
if (!rpcUrl) throw new Error("SEPOLIA_RPC_URL missing");

const addr = (n: string): Address => deployment.contracts[n].address;
const abis: Record<string, Abi> = {};
for (const n of Object.keys(deployment.contracts)) abis[n] = deployment.contracts[n].abi;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function eventually<T>(read: () => Promise<T>, ok: (v: T) => boolean, label: string): Promise<T> {
  let last: T | undefined;
  for (let i = 0; i < 15; i++) {
    last = await read();
    if (ok(last)) return last;
    await sleep(2000);
  }
  throw new Error(`stale/mismatched read: ${label}`);
}

// ---- fee model (read from the chain now)
const head0 = await publicClient.getBlock();
const gasPriceNow = await publicClient.getGasPrice();
const baseFee = head0.baseFeePerGas ?? gasPriceNow;
let prio = 1_000_000n;
try {
  prio = await publicClient.estimateMaxPriorityFeePerGas();
} catch {
  /* keep default */
}
const FLOOR_FEE = 2_000_000_000n;
const fee = 2n * baseFee + prio > FLOOR_FEE ? 2n * baseFee + prio : FLOOR_FEE;
if (prio > fee) prio = fee;
console.log(`baseFee ${baseFee} wei, priority ${prio} wei, eth_gasPrice ${gasPriceNow} wei, fee used ${fee} wei`);
const feeOpts = { maxFeePerGas: fee, maxPriorityFeePerGas: prio } as const;
/** Expected effective price for the net-cost estimate (the fee used is only a cap; we are charged base + priority). */
const effPrice = baseFee + prio > gasPriceNow ? baseFee + prio : gasPriceNow;

// ---- gas: BUDGET figures only (used to pre-fund the ephemeral accounts). The gas LIMIT of every contract call is
// estimated with eth_estimateGas right before sending, plus a 50% margin (scripts/lib/gas.ts, fixes F-D4-01).
// Sepolia charges about 3x the local gas for state writes, so the unobserved budgets are 3x the local estimate.
const m = (g: bigint) => (g * 130n) / 100n;
const G = {
  create: m(1_050_000n), // observed 1 049 971 (1 milestone)
  accept: m(42_420n),
  fund: m(300_600n),
  submit: m(277_600n),
  reject: m(3n * 100_000n), // unobserved
  openDispute: m(3n * 250_000n), // unobserved
  disputeEvidence: m(3n * 80_000n), // unobserved
  resolve: m(600_000n), // Sepolia eth_estimateGas observed 593 045
  claim: m(61_500n),
  grant: m(133_617n),
  revoke: m(2n * 60_000n),
  transfer: 270_000n, // deployer -> ephemeral (observed 204 600)
};
const AMOUNT = parseEther("0.0005");
const need = {
  funder: AMOUNT + (G.create + G.fund + G.reject + G.disputeEvidence + G.claim) * fee,
  recipient: (G.accept + G.submit + G.openDispute + G.disputeEvidence + G.claim) * fee,
  arbitrator: G.resolve * fee,
};
const preFund = need.funder + need.recipient + need.arbitrator;
const deployerGas = (3n * G.transfer + G.grant + G.revoke) * fee;
const totalGasLimits =
  G.create + G.accept + G.fund + G.submit + G.reject + G.openDispute + 2n * G.disputeEvidence + G.resolve + 2n * G.claim +
  G.grant + G.revoke + 3n * G.transfer + 3n * 21_000n;
// The escrowed amount is returned to the parties and swept, so only gas is truly spent.
const expectedNet = (totalGasLimits * 100n * effPrice) / 130n; // limits carry a 30% margin; expect ~limit/1.3 used
const worstCase = preFund + deployerGas; // everything pre-funded + deployer gas at the cap fee (mostly recovered by sweep)
console.log(
  `budget: pre-fund ${formatEther(preFund)} ETH (funder ${formatEther(need.funder)}, recipient ${formatEther(need.recipient)}, arbitrator ${formatEther(need.arbitrator)}); ` +
    `deployer-side gas cap ${formatEther(deployerGas)}; expected net spend <= ${formatEther(expectedNet)} ETH (at ${effPrice} wei/gas)`,
);
const startBalance = await publicClient.getBalance({ address: deployerAddr });
console.log(`Deployer ${deployerAddr} balance ${formatEther(startBalance)} ETH`);
if (startBalance < parseEther("0.02")) throw new Error("deployer balance < 0.02 ETH, aborting");
if (expectedNet + AMOUNT > parseEther("0.006") || worstCase > parseEther("0.012"))
  throw new Error(`budget too high: expected ${formatEther(expectedNet + AMOUNT)} ETH, worst case ${formatEther(worstCase)} ETH`);

// ---- ephemeral accounts (keys stay in memory)
const mk = () => {
  const account = privateKeyToAccount(generatePrivateKey());
  const wallet = createWalletClient({ account, chain: sepolia, transport: http(rpcUrl) });
  return { account, wallet };
};
const funder = mk();
const recipient = mk();
const arbitrator = mk();
const ephemerals = { funder, recipient, arbitrator };
console.log(`funder/approver ${funder.account.address}`);
console.log(`recipient       ${recipient.account.address}`);
console.log(`arbitrator      ${arbitrator.account.address}`);

// ---- tx log
interface TxRecord {
  step: string;
  from: Address;
  to: Address;
  txHash: Hash;
  blockNumber: number;
  gasUsed: string;
  events: string[];
}
const txs: TxRecord[] = [];
const eventCounts: Record<string, number> = {};
const allAbis = Object.values(abis);

async function record(step: string, from: Address, hash: Hash): Promise<void> {
  const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
  if (receipt.status !== "success") throw new Error(`${step} reverted (${hash})`);
  const names: string[] = [];
  const ours = new Set(Object.keys(deployment.contracts).map((n) => addr(n).toLowerCase()));
  for (const log of receipt.logs) {
    if (!ours.has(log.address.toLowerCase())) continue;
    for (const abi of allAbis) {
      try {
        const d = decodeEventLog({ abi, data: log.data, topics: log.topics });
        names.push(String(d.eventName));
        break;
      } catch {
        /* try next ABI */
      }
    }
  }
  for (const n of names) eventCounts[n] = (eventCounts[n] ?? 0) + 1;
  txs.push({
    step,
    from,
    to: (receipt.to ?? "0x0000000000000000000000000000000000000000") as Address,
    txHash: hash,
    blockNumber: Number(receipt.blockNumber),
    gasUsed: receipt.gasUsed.toString(),
    events: names,
  });
  console.log(`  ${step}: ${hash} block ${receipt.blockNumber} [${names.join(", ")}]`);
}

/** Gas limit for a contract call: eth_estimateGas on the current state x margin, never a constant. */
async function gasFor(
  c: { address: Address; abi: Abi },
  functionName: string,
  args: readonly unknown[],
  account: { address: Address },
  value?: bigint,
): Promise<bigint> {
  return estimateWithMargin(publicClient, { address: c.address, abi: c.abi, functionName, args, account, ...(value !== undefined ? { value } : {}) });
}

const out: Record<string, unknown> = {};
let failure: unknown;

async function lifecycle(): Promise<void> {
  // 1. fund ephemerals
  for (const [k, v] of Object.entries(need) as ["funder" | "recipient" | "arbitrator", bigint][]) {
    const hash = await deployerWallet.sendTransaction({ to: ephemerals[k].account.address, value: v, gas: G.transfer, ...feeOpts });
    await record(`fund-ephemeral-${k}`, deployerAddr, hash);
  }

  // 2. grant ARBITRATOR_ROLE
  const governance = await viem.getContractAt("EscrowGovernance", addr("EscrowGovernance"), {
    client: { wallet: deployerWallet },
  });
  const role = await governance.read.ARBITRATOR_ROLE();
  await record(
    "grant-arbitrator-role",
    deployerAddr,
    await governance.write.grantRole([role, arbitrator.account.address], { gas: await gasFor(governance, "grantRole", [role, arbitrator.account.address], deployerWallet.account), ...feeOpts }),
  );
  await eventually(
    () => governance.read.isApprovedArbitrator([arbitrator.account.address]),
    (v) => v === true,
    "isApprovedArbitrator",
  );

  const regF = await viem.getContractAt("ProjectRegistry", addr("ProjectRegistry"), { client: { wallet: funder.wallet } });
  const regR = await viem.getContractAt("ProjectRegistry", addr("ProjectRegistry"), { client: { wallet: recipient.wallet } });
  const escF = await viem.getContractAt("MilestoneEscrow", addr("MilestoneEscrow"), { client: { wallet: funder.wallet } });
  const escR = await viem.getContractAt("MilestoneEscrow", addr("MilestoneEscrow"), { client: { wallet: recipient.wallet } });
  const resA = await viem.getContractAt("DisputeResolver", addr("DisputeResolver"), { client: { wallet: arbitrator.wallet } });
  const resF = await viem.getContractAt("DisputeResolver", addr("DisputeResolver"), { client: { wallet: funder.wallet } });
  const resR = await viem.getContractAt("DisputeResolver", addr("DisputeResolver"), { client: { wallet: recipient.wallet } });

  const manifest = (label: string) =>
    keccak256(stringToHex(JSON.stringify({ app: "milestonex-smoke", label, schema: 1 })));
  const REAL_URI = "ipfs://bafkreigzpqlsqhag4hnuhnj3w6wiugq5v2euuqghvbjsykd6k7wtm237aa";
  const REAL_HASH = "0x8ac1f1214f0ae137d111c65d0b97105d5645d6710ac3946a783962a87fa75ad9" as const;

  // 3. create / accept / fund
  const head = await publicClient.getBlock();
  const now = Number(head.timestamp);
  const params = {
    recipient: recipient.account.address,
    approver: funder.account.address,
    arbitrator: arbitrator.account.address,
    activationDeadline: BigInt(now + 3600),
    reviewWindow: 600,
    disputeWindow: 600,
    arbitrationWindow: 600,
    timeoutRecipientBps: 5000,
    metadataHash: manifest("D-metadata"),
  };
  const milestones = [{ amount: AMOUNT, dueDate: BigInt(now + 7200), specHash: manifest("D-spec-0") }];
  const sim = await publicClient.simulateContract({
    account: funder.account,
    address: addr("ProjectRegistry"),
    abi: abis.ProjectRegistry,
    functionName: "createAgreement",
    args: [params, milestones],
  });
  const [id, termsHash] = sim.result as [bigint, `0x${string}`];
  await record("D-createAgreement", funder.account.address, await regF.write.createAgreement([params, milestones], { gas: await gasFor(regF, "createAgreement", [params, milestones], funder.account), ...feeOpts }));
  await record("D-acceptAgreement", recipient.account.address, await regR.write.acceptAgreement([id, termsHash], { gas: await gasFor(regR, "acceptAgreement", [id, termsHash], recipient.account), ...feeOpts }));
  await record("D-fund", funder.account.address, await escF.write.fund([id], { value: AMOUNT, gas: await gasFor(escF, "fund", [id], funder.account, AMOUNT), ...feeOpts }));
  await eventually(() => regF.read.statusOf([id]), (v) => v === 4, "agreement Active");

  // 4. submit -> reject -> dispute -> evidence x2 -> resolve (60/40) -> claims
  await record("D-submit-m0", recipient.account.address, await escR.write.submitMilestone([id, 0n, REAL_HASH, REAL_URI], { gas: await gasFor(escR, "submitMilestone", [id, 0n, REAL_HASH, REAL_URI], recipient.account), ...feeOpts }));
  await record(
    "D-reject-m0",
    funder.account.address,
    await escF.write.rejectMilestone([id, 0n, manifest("D-reject-reason"), REAL_URI], { gas: await gasFor(escF, "rejectMilestone", [id, 0n, manifest("D-reject-reason"), REAL_URI], funder.account), ...feeOpts }),
  );
  await record(
    "D-openDispute",
    recipient.account.address,
    await resR.write.openDispute([id, 0n, manifest("D-dispute-reason"), REAL_URI], { gas: await gasFor(resR, "openDispute", [id, 0n, manifest("D-dispute-reason"), REAL_URI], recipient.account), ...feeOpts }),
  );
  const disputeId = await eventually(() => resF.read.disputeIdOf([id, 0n]), (v) => v > 0n, "disputeIdOf");
  await record(
    "D-disputeEvidence-recipient",
    recipient.account.address,
    await resR.write.submitDisputeEvidence([disputeId, REAL_HASH, REAL_URI], { gas: await gasFor(resR, "submitDisputeEvidence", [disputeId, REAL_HASH, REAL_URI], recipient.account), ...feeOpts }),
  );
  await record(
    "D-disputeEvidence-funder",
    funder.account.address,
    await resF.write.submitDisputeEvidence([disputeId, manifest("D-funder-evidence"), REAL_URI], { gas: await gasFor(resF, "submitDisputeEvidence", [disputeId, manifest("D-funder-evidence"), REAL_URI], funder.account), ...feeOpts }),
  );
  const recipientShare = (AMOUNT * 60n) / 100n;
  const funderShare = AMOUNT - recipientShare;
  await record(
    "D-resolveDispute",
    arbitrator.account.address,
    await resA.write.resolveDispute([disputeId, recipientShare, manifest("D-ruling"), REAL_URI], { gas: await gasFor(resA, "resolveDispute", [disputeId, recipientShare, manifest("D-ruling"), REAL_URI], arbitrator.account), ...feeOpts }),
  );
  await eventually(() => escR.read.claimable([id, recipient.account.address]), (v) => v === recipientShare, "recipient claimable");
  await record("D-claim-recipient", recipient.account.address, await escR.write.claim([id], { gas: await gasFor(escR, "claim", [id], recipient.account), ...feeOpts }));
  await eventually(() => escF.read.claimable([id, funder.account.address]), (v) => v === funderShare, "funder claimable");
  await record("D-claim-funder", funder.account.address, await escF.write.claim([id], { gas: await gasFor(escF, "claim", [id], funder.account), ...feeOpts }));
  const finalStatus = await eventually(() => regF.read.statusOf([id]), (v) => v === 5, "Completed");
  const dispute = await resF.read.getDispute([disputeId]);

  out.agreement = {
    agreementId: id.toString(),
    milestoneAmountsWei: [AMOUNT.toString()],
    expectedAgreementStatus: "Completed",
    observedAgreementStatusCode: finalStatus,
    expectedMilestoneStatuses: ["Resolved"],
    disputeId: disputeId.toString(),
    disputeOpenedBy: recipient.account.address,
    disputeEvidenceCount: dispute.evidenceCount,
    disputeSplit: { recipientWei: recipientShare.toString(), funderWei: funderShare.toString(), byTimeout: false },
    recipientClaimedWei: recipientShare.toString(),
    funderClaimedWei: funderShare.toString(),
    termsAcceptedBy: recipient.account.address,
  };

  // 5. revoke the ephemeral arbitrator role (cheap, keeps the live role set clean)
  await record(
    "revoke-arbitrator-role",
    deployerAddr,
    await governance.write.revokeRole([role, arbitrator.account.address], { gas: await gasFor(governance, "revokeRole", [role, arbitrator.account.address], deployerWallet.account), ...feeOpts }),
  );
}

try {
  await lifecycle();
} catch (e) {
  failure = e;
  console.error(`FAILED: ${e instanceof Error ? e.message : String(e)}`);
}

// ---- sweep leftovers back to the deployer (always; same fee as the rest of the run)
console.log("Sweeping ephemerals");
const sweeps: Record<string, string> = {};
for (const [label, eph] of Object.entries(ephemerals)) {
  try {
    const bal = await publicClient.getBalance({ address: eph.account.address });
    const cost = 21_000n * fee;
    if (bal <= cost) {
      sweeps[label] = "skipped (balance <= sweep cost)";
      continue;
    }
    const hash = await eph.wallet.sendTransaction({ to: deployerAddr, value: bal - cost, gas: 21_000n, ...feeOpts });
    await record(`sweep-${label}`, eph.account.address, hash);
    sweeps[label] = `swept ${formatEther(bal - cost)} ETH in ${hash}`;
  } catch (e) {
    sweeps[label] = `FAILED: ${(e instanceof Error ? e.message : String(e)).split("\n")[0]}`;
    console.error(`sweep ${label} failed: ${sweeps[label]}`);
  }
}

const endBalance = await publicClient.getBalance({ address: deployerAddr });
const spent = startBalance - endBalance;
const dust: Record<string, string> = {};
for (const [label, eph] of Object.entries(ephemerals))
  dust[label] = (await publicClient.getBalance({ address: eph.account.address })).toString();

const disputeRun = {
  ranAt: new Date().toISOString(),
  success: failure === undefined,
  fee: { baseFeeWei: baseFee.toString(), priorityWei: prio.toString(), ethGasPriceWei: gasPriceNow.toString(), feeUsedWei: fee.toString() },
  accounts: {
    deployerAdmin: { address: deployerAddr, roles: ["DEFAULT_ADMIN_ROLE", "ARBITRATOR_MANAGER_ROLE"] },
    funder: { address: funder.account.address, roles: ["funder", "approver"] },
    recipient: { address: recipient.account.address, roles: ["recipient"] },
    arbitrator: { address: arbitrator.account.address, roles: ["arbitrator", "ARBITRATOR_ROLE (revoked at end of run)"] },
  },
  ...out,
  transactions: txs,
  eventCounts,
  totalTransactions: txs.length,
  deployerBalanceBeforeWei: startBalance.toString(),
  deployerBalanceAfterWei: endBalance.toString(),
  totalEthSpent: formatEther(spent),
  sweep: sweeps,
  ephemeralDustWei: dust,
  ...(failure !== undefined ? { error: (failure instanceof Error ? failure.message : String(failure)).split("\n")[0] } : {}),
};
const target = path.join(DEPLOYMENTS_DIR, "sepolia-smoke.json");
const existing = JSON.parse(await readFile(target, "utf8")) as Record<string, unknown>;
await writeFile(target, `${JSON.stringify({ ...existing, disputeRun }, null, 2)}\n`);
console.log(`txs ${txs.length}, spent ${formatEther(spent)} ETH, events ${JSON.stringify(eventCounts)}`);
if (failure !== undefined) process.exitCode = 1;
