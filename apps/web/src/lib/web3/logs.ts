import { getAbiItem, type Abi, type AbiEvent, type Address, type Hex, type PublicClient } from "viem";
import { abis, getContracts } from "@/contracts";

/**
 * On-chain `getLogs` fallbacks for when the indexer is unavailable (AC-IDX-13, AC-WEB-07/09/14). Bounded: the scan
 * starts at the deployment block, runs in fixed-size chunks and gives up after MAX_CHUNKS (reported as `truncated`).
 */
type LogReader = Pick<PublicClient, "getLogs" | "getBlockNumber" | "getBlock">;

export const CHUNK = 20_000n;
export const MAX_CHUNKS = 60;

const eventItem = (contract: keyof typeof abis, name: string): AbiEvent =>
  getAbiItem({ abi: abis[contract] as Abi, name }) as AbiEvent;

export type ScanResult<T> = { items: T[]; truncated: boolean; fromBlock: bigint; toBlock: bigint };

async function scan<T>(
  client: LogReader,
  chainId: number,
  fetchRange: (from: bigint, to: bigint) => Promise<T[]>,
): Promise<ScanResult<T>> {
  const c = getContracts(chainId);
  const latest = await client.getBlockNumber({ cacheTime: 0 }); // viem caches the head for a few seconds: a scan right after a tx must see it
  let from = c.deployBlock;
  let truncated = false;
  const maxSpan = CHUNK * BigInt(MAX_CHUNKS);
  if (latest - from > maxSpan) {
    from = latest - maxSpan;
    truncated = true;
  }
  const ranges: Array<[bigint, bigint]> = [];
  for (let s = from; s <= latest; s += CHUNK) ranges.push([s, s + CHUNK - 1n > latest ? latest : s + CHUNK - 1n]);
  const items: T[] = [];
  // 4 concurrent requests keep public RPC limits happy.
  for (let i = 0; i < ranges.length; i += 4) {
    const batch = await Promise.all(ranges.slice(i, i + 4).map(([s, e]) => fetchRange(s, e)));
    for (const b of batch) items.push(...b);
  }
  return { items, truncated, fromBlock: from, toBlock: latest };
}

export type CreatedLog = {
  id: string;
  funder: Address;
  recipient: Address;
  approver: Address;
  arbitrator: Address;
  totalAmount: bigint;
  milestoneCount: number;
  activationDeadline: bigint;
  blockNumber: bigint;
};

/** Every AgreementCreated from the deployment block (filtering by participant is done by the caller). */
export function scanAgreementCreated(client: LogReader, chainId: number): Promise<ScanResult<CreatedLog>> {
  const c = getContracts(chainId);
  const event = eventItem("registry", "AgreementCreated");
  return scan(client, chainId, async (from, to) => {
    const logs = await client.getLogs({ address: c.registry, event, fromBlock: from, toBlock: to });
    return logs.map((l) => {
      const a = (l as unknown as { args: Record<string, unknown> }).args;
      return {
        id: String(a.agreementId),
        funder: (a.funder as string).toLowerCase() as Address,
        recipient: (a.recipient as string).toLowerCase() as Address,
        approver: (a.approver as string).toLowerCase() as Address,
        arbitrator: (a.arbitrator as string).toLowerCase() as Address,
        totalAmount: a.totalAmount as bigint,
        milestoneCount: Number(a.milestoneCount),
        activationDeadline: BigInt(a.activationDeadline as bigint),
        blockNumber: l.blockNumber ?? 0n,
      };
    });
  });
}

export type ChainEvent = {
  id: string;
  type: string;
  agreementId: string | null;
  actor: string | null;
  txHash: Hex;
  blockNumber: bigint;
  logIndex: number;
  timestamp: bigint;
  /** Decoded event arguments (used by the degraded agreement view to show evidence links without the indexer). */
  args?: Record<string, unknown>;
};

const AGREEMENT_EVENTS: Array<[keyof typeof abis, string]> = [
  ["registry", "AgreementCreated"], ["registry", "AgreementAccepted"], ["registry", "AgreementActivated"],
  ["registry", "AgreementCancelled"], ["registry", "AgreementCompleted"],
  ["escrow", "EscrowFunded"], ["escrow", "MilestoneSubmitted"], ["escrow", "MilestoneApproved"],
  ["escrow", "MilestoneRejected"], ["escrow", "MilestoneRefunded"], ["escrow", "MilestoneDisputed"],
  ["escrow", "MilestoneSettled"], ["escrow", "FundsCredited"], ["escrow", "PaymentClaimed"], ["escrow", "RefundClaimed"],
  ["resolver", "DisputeOpened"], ["resolver", "DisputeEvidenceSubmitted"], ["resolver", "DisputeResolved"],
];

const ACTOR_KEYS = ["funder", "recipient", "caller", "approver", "opener", "openedBy", "party", "resolvedBy", "account"];

async function withTimestamps(client: LogReader, events: ChainEvent[]): Promise<ChainEvent[]> {
  const blocks = [...new Set(events.map((e) => e.blockNumber))];
  const ts = new Map<bigint, bigint>();
  await Promise.all(
    blocks.map(async (n) => {
      try {
        ts.set(n, (await client.getBlock({ blockNumber: n })).timestamp);
      } catch {
        ts.set(n, 0n);
      }
    }),
  );
  return events.map((e) => ({ ...e, timestamp: ts.get(e.blockNumber) ?? 0n }));
}

function toChainEvents(contract: keyof typeof abis, name: string, logs: unknown[], filter: (args: Record<string, unknown>) => boolean): ChainEvent[] {
  const out: ChainEvent[] = [];
  for (const raw of logs) {
    const l = raw as { args: Record<string, unknown>; transactionHash: Hex; blockNumber: bigint; logIndex: number };
    if (!filter(l.args)) continue;
    const actorKey = ACTOR_KEYS.find((k) => typeof l.args[k] === "string");
    out.push({
      id: `${l.blockNumber}-${l.logIndex}`,
      type: name,
      agreementId: l.args.agreementId !== undefined ? String(l.args.agreementId) : null,
      actor: actorKey ? (l.args[actorKey] as string).toLowerCase() : null,
      txHash: l.transactionHash,
      blockNumber: l.blockNumber,
      logIndex: l.logIndex,
      timestamp: 0n,
      args: l.args,
    });
    void contract;
  }
  return out;
}

/** Scan all events of one agreement (timeline fallback). */
export async function scanAgreementEvents(client: LogReader, chainId: number, agreementId: bigint): Promise<ScanResult<ChainEvent>> {
  const c = getContracts(chainId);
  const res = await scan(client, chainId, async (from, to) => {
    const parts = await Promise.all(
      AGREEMENT_EVENTS.map(async ([contract, name]) => {
        const logs = await client.getLogs({ address: c[contract === "registry" ? "registry" : contract === "escrow" ? "escrow" : "resolver"], event: eventItem(contract, name), fromBlock: from, toBlock: to });
        return toChainEvents(contract, name, logs, (args) => args.agreementId === agreementId);
      }),
    );
    return parts.flat();
  });
  const sorted = res.items.sort((a, b) => (a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1));
  return { ...res, items: await withTimestamps(client, sorted) };
}

/** Scan every event involving `account` as an indexed/known actor (history fallback). */
export async function scanAccountEvents(client: LogReader, chainId: number, account: Address): Promise<ScanResult<ChainEvent>> {
  const c = getContracts(chainId);
  const lc = account.toLowerCase();
  const res = await scan(client, chainId, async (from, to) => {
    const parts = await Promise.all(
      AGREEMENT_EVENTS.map(async ([contract, name]) => {
        const logs = await client.getLogs({ address: c[contract === "registry" ? "registry" : contract === "escrow" ? "escrow" : "resolver"], event: eventItem(contract, name), fromBlock: from, toBlock: to });
        return toChainEvents(contract, name, logs, () => true);
      }),
    );
    return parts.flat();
  });
  // Keep every event of an agreement the account is a party to (events such as Activated / Completed / Settled carry no
  // address), plus any event that names the account directly.
  const involved = new Set<string>();
  for (const e of res.items) {
    if (e.type === "AgreementCreated" && ["funder", "recipient", "approver", "arbitrator"].some((k) => String(e.args?.[k]).toLowerCase() === lc)) {
      if (e.agreementId) involved.add(e.agreementId);
    }
  }
  res.items = res.items.filter(
    (e) => (e.agreementId !== null && involved.has(e.agreementId)) || Object.values(e.args ?? {}).some((v) => typeof v === "string" && v.toLowerCase() === lc),
  );
  const sorted = res.items.sort((a, b) => (a.blockNumber === b.blockNumber ? b.logIndex - a.logIndex : a.blockNumber < b.blockNumber ? 1 : -1));
  return { ...res, items: await withTimestamps(client, sorted) };
}

export type ArbitratorRoleRow = { id: Address; grantedAt: bigint };

/**
 * Approved-arbitrator list rebuilt from governance `RoleGranted`/`RoleRevoked` (role = ARBITRATOR_ROLE), used when the
 * indexer is unavailable (CONTRACT_DESIGN section 7, note (d)). Folded in chain order; only currently active rows remain.
 */
export async function scanArbitratorRoles(client: LogReader, chainId: number, roleId: Hex): Promise<ScanResult<ArbitratorRoleRow>> {
  const c = getContracts(chainId);
  const granted = eventItem("governance", "RoleGranted");
  const revoked = eventItem("governance", "RoleRevoked");
  const res = await scan(client, chainId, async (from, to) => {
    const [g, r] = await Promise.all([
      client.getLogs({ address: c.governance, event: granted, args: { role: roleId }, fromBlock: from, toBlock: to } as never),
      client.getLogs({ address: c.governance, event: revoked, args: { role: roleId }, fromBlock: from, toBlock: to } as never),
    ]);
    const map = (kind: "grant" | "revoke") => (logs: unknown[]) =>
      logs.map((raw) => {
        const l = raw as { args: { account: string }; blockNumber: bigint; logIndex: number };
        return { kind, account: l.args.account.toLowerCase() as Address, blockNumber: l.blockNumber, logIndex: l.logIndex };
      });
    return [...map("grant")(g), ...map("revoke")(r)];
  });
  const ordered = res.items.sort((a, b) => (a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1));
  const active = new Map<Address, bigint>();
  for (const e of ordered) {
    if (e.kind === "grant") active.set(e.account, e.blockNumber);
    else active.delete(e.account);
  }
  const blocks = [...new Set(active.values())];
  const ts = new Map<bigint, bigint>();
  await Promise.all(blocks.map(async (n) => {
    try { ts.set(n, (await client.getBlock({ blockNumber: n })).timestamp); } catch { ts.set(n, 0n); }
  }));
  const items = [...active.entries()].map(([id, bn]) => ({ id, grantedAt: ts.get(bn) ?? 0n })).sort((a, b) => (a.id < b.id ? -1 : 1));
  return { ...res, items };
}
