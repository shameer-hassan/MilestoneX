import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import {
  createPublicClient, createWalletClient, decodeErrorResult, defineChain, http, parseEther, parseEventLogs, zeroHash,
  type Address, type Hex, type TransactionReceipt,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { abis, allErrorsAbi, getContracts } from "../../src/contracts";

/** Local chain helpers for the E2E suite. Only the public Hardhat development keys appear here. */
export const RPC_URL = "http://127.0.0.1:8545";
export const CHAIN_ID = 31337;
const chain = defineChain({
  id: CHAIN_ID, name: "Hardhat Local", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});

// Public Hardhat dev keys, accounts 0..5 (well-known, printed by `hardhat node`). Not secrets.
const KEYS = {
  admin: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  funder: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  recipient: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  approver: "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  arbitrator: "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a",
  outsider: "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba",
} as const satisfies Record<string, Hex>;
export type Role = keyof typeof KEYS;
export const ROLES = Object.keys(KEYS) as Role[];
export const account = (r: Role) => privateKeyToAccount(KEYS[r]);
export const addressOf = (r: Role): Address => account(r).address;
export const privateKeyOf = (r: Role): Hex => KEYS[r];

export const contracts = getContracts(CHAIN_ID);
export const publicClient = createPublicClient({ chain, transport: http(RPC_URL) });
const walletFor = (r: Role) => createWalletClient({ account: account(r), chain, transport: http(RPC_URL) });

export async function rpc<T = unknown>(method: string, params: unknown[] = []): Promise<T> {
  const res = await fetch(RPC_URL, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body = (await res.json()) as { result?: T; error?: { message: string; code: number; data?: unknown } };
  if (body.error) throw Object.assign(new Error(body.error.message), { code: body.error.code, data: body.error.data });
  return body.result as T;
}

// ---- snapshots (fresh chain state per spec, AC-E2E-01)
const STATE_FILE = join(__dirname, "..", ".state.json");
export const saveBaseSnapshot = (id: string) => writeFileSync(STATE_FILE, JSON.stringify({ id }));
const readBaseSnapshot = () => (existsSync(STATE_FILE) ? (JSON.parse(readFileSync(STATE_FILE, "utf8")) as { id: string }).id : undefined);
export async function resetChain() {
  const id = readBaseSnapshot();
  if (!id) throw new Error("E2E base snapshot missing: global setup did not run");
  await rpc("evm_setAutomine", [true]);
  const ok = await rpc<boolean>("evm_revert", [id]);
  if (!ok) throw new Error("evm_revert failed");
  saveBaseSnapshot(await rpc<string>("evm_snapshot"));
}

// ---- time (chain time only moves when a test says so)
export const latest = () => publicClient.getBlock();
export async function now(): Promise<bigint> {
  return (await latest()).timestamp;
}
/** Mine one block exactly at `ts`. */
export async function setTime(ts: bigint | number) {
  await rpc("evm_setNextBlockTimestamp", [Number(ts)]);
  await rpc("evm_mine");
}
export async function increaseTime(seconds: number) {
  await rpc("evm_increaseTime", [seconds]);
  await rpc("evm_mine");
}

// ---- contract writes from scripts
export type ContractName = "registry" | "escrow" | "resolver" | "governance";
export async function send(role: Role, contract: ContractName, functionName: string, args: unknown[] = [], value?: bigint): Promise<TransactionReceipt> {
  const hash = await walletFor(role).writeContract({ address: contracts[contract], abi: abis[contract], functionName, args, value } as never);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`${functionName} reverted on chain`);
  return receipt;
}

/** Queue a transaction without waiting for it to be mined (automine must be off). High tip so it is ordered first. */
export async function sendNoWait(role: Role, contract: ContractName, functionName: string, args: unknown[] = [], value?: bigint): Promise<Hex> {
  return walletFor(role).writeContract({
    address: contracts[contract], abi: abis[contract], functionName, args, value,
    maxPriorityFeePerGas: 5_000_000_000n, maxFeePerGas: 10_000_000_000n, gas: 3_000_000n,
  } as never);
}

/** Name of the custom error a call would revert with, or undefined when it would succeed. */
export async function revertName(role: Role, contract: ContractName, functionName: string, args: unknown[] = [], value?: bigint): Promise<string | undefined> {
  try {
    await publicClient.simulateContract({ account: account(role), address: contracts[contract], abi: abis[contract], functionName, args, value } as never);
    return undefined;
  } catch (e) {
    return errorNameOf(e);
  }
}
export function errorNameOf(e: unknown): string {
  let cur = e as { data?: unknown; cause?: unknown; message?: string } | undefined;
  for (let i = 0; cur && i < 8; i++) {
    const data = typeof cur.data === "string" ? cur.data : (cur.data as { data?: string } | undefined)?.data;
    if (typeof data === "string" && data.startsWith("0x") && data.length >= 10) {
      try {
        return decodeErrorResult({ abi: allErrorsAbi, data: data as Hex }).errorName;
      } catch { /* keep walking */ }
    }
    cur = cur.cause as typeof cur;
  }
  return (e as Error).message ?? "unknown error";
}

export const ETH = parseEther;
export const balanceOf = (a: Address) => publicClient.getBalance({ address: a });
export const totalLiabilities = () =>
  publicClient.readContract({ address: contracts.escrow, abi: abis.escrow, functionName: "totalLiabilities" }) as Promise<bigint>;

// ---- agreement fixtures
export type MilestoneSpec = { amount: bigint; dueIn: number; specHash?: Hex };
export type AgreementSpec = {
  activationIn?: number; reviewWindow?: number; disputeWindow?: number; arbitrationWindow?: number;
  timeoutBps?: number; milestones?: MilestoneSpec[]; metadataHash?: Hex;
};
export const DAY = 86_400;

/** createAgreement as the funder. Returns the new agreement id. */
export async function createAgreement(spec: AgreementSpec = {}): Promise<bigint> {
  const t = await now();
  const ms = spec.milestones ?? [{ amount: ETH("1"), dueIn: 30 * DAY }, { amount: ETH("0.5"), dueIn: 60 * DAY }];
  const receipt = await send("funder", "registry", "createAgreement", [
    {
      recipient: addressOf("recipient"), approver: addressOf("approver"), arbitrator: addressOf("arbitrator"),
      activationDeadline: t + BigInt(spec.activationIn ?? 7 * DAY),
      reviewWindow: spec.reviewWindow ?? DAY, disputeWindow: spec.disputeWindow ?? DAY, arbitrationWindow: spec.arbitrationWindow ?? DAY,
      timeoutRecipientBps: spec.timeoutBps ?? 5000, metadataHash: spec.metadataHash ?? zeroHash,
    },
    ms.map((m) => ({ amount: m.amount, dueDate: t + BigInt(m.dueIn), specHash: m.specHash ?? zeroHash })),
  ]);
  const logs = parseEventLogs({ abi: abis.registry, eventName: "AgreementCreated", logs: receipt.logs });
  return (logs[0] as unknown as { args: { agreementId: bigint } }).args.agreementId;
}

export async function getAgreement(id: bigint) {
  return (await publicClient.readContract({ address: contracts.registry, abi: abis.registry, functionName: "getAgreement", args: [id] })) as unknown as {
    totalAmount: bigint; termsHash: Hex; status: number; activationDeadline: bigint; reviewWindow: number; disputeWindow: number; arbitrationWindow: number;
  };
}
export const termsHash = async (id: bigint) => (await getAgreement(id)).termsHash;
export async function getMilestone(id: bigint, mid: number) {
  return (await publicClient.readContract({ address: contracts.escrow, abi: abis.escrow, functionName: "getMilestone", args: [id, BigInt(mid)] })) as unknown as {
    amount: bigint; dueDate: bigint; status: number; lastActionAt: bigint; submissionCount: number; evidenceHash: Hex;
  };
}
export async function claimable(id: bigint, role: Role) {
  return (await publicClient.readContract({ address: contracts.escrow, abi: abis.escrow, functionName: "claimable", args: [id, addressOf(role)] })) as bigint;
}

/** Accepted (recipient) agreement. */
export async function acceptAgreement(id: bigint) {
  await send("recipient", "registry", "acceptAgreement", [id, await termsHash(id)]);
}
export async function fundAgreement(id: bigint) {
  await send("funder", "escrow", "fund", [id], (await getAgreement(id)).totalAmount);
}
/** Create, accept (recipient) and fund (funder): an Active agreement. */
export async function createActiveAgreement(spec: AgreementSpec = {}): Promise<bigint> {
  const id = await createAgreement(spec);
  await acceptAgreement(id);
  await fundAgreement(id);
  return id;
}

export const FAKE_URI = "ipfs://QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG";
export const FAKE_HASH = ("0x" + "ab".repeat(32)) as Hex;
export const submit = (id: bigint, mid: number) => send("recipient", "escrow", "submitMilestone", [id, BigInt(mid), FAKE_HASH, FAKE_URI]);

export const AGREEMENT_STATUS = ["None", "Proposed", "Accepted", "Funded", "Active", "Completed", "Cancelled"] as const;
export const MILESTONE_STATUS = ["Pending", "Submitted", "Rejected", "Approved", "Disputed", "Resolved", "Refunded"] as const;
export const agreementStatus = async (id: bigint) => AGREEMENT_STATUS[(await getAgreement(id)).status];
export const milestoneStatus = async (id: bigint, mid: number) => MILESTONE_STATUS[(await getMilestone(id, mid)).status];

export async function getDispute(id: bigint) {
  return (await publicClient.readContract({ address: contracts.resolver, abi: abis.resolver, functionName: "getDispute", args: [id] })) as unknown as {
    agreementId: bigint; milestoneId: bigint; status: number; resolvedByTimeout: boolean; deadline: bigint; amount: bigint; recipientAmount: bigint;
  };
}
export const FAKE_REASON = ("0x" + "cd".repeat(32)) as Hex;
