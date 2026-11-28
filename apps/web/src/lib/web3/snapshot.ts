import type { Abi, Address, Hex, PublicClient } from "viem";
import { abis, getContracts } from "@/contracts";
import { agreementStatusName, milestoneStatusName, type AgreementStatusOrNone } from "@/lib/domain/enums";
import { computeTermsHash } from "@/lib/domain/terms-hash";
import type { MilestoneStatusName } from "@/lib/status";
import { humanizeError } from "@/lib/web3/errors";

/**
 * Direct contract reads (XR-1: the chain is truth). Everything here works without the indexer (AC-IDX-13 degraded
 * mode). Reads are pinned to one block so the snapshot is internally consistent.
 */
type Reader = Pick<PublicClient, "readContract" | "getBlock">;

export type ProtocolSnapshot = {
  paused: boolean;
  /** 0 if never paused; uint64 max while paused. */
  timeoutsEnabledAt: bigint;
  blockNumber: bigint;
  /** Latest block timestamp (unix seconds). Countdowns use this, not the browser clock. */
  blockTimestamp: bigint;
};

export async function fetchProtocolSnapshot(client: Reader, chainId: number): Promise<ProtocolSnapshot> {
  const c = getContracts(chainId);
  const block = await client.getBlock({ blockTag: "latest" });
  const [paused, timeoutsEnabledAt] = await Promise.all([
    client.readContract({ address: c.governance, abi: abis.governance as Abi, functionName: "paused", blockNumber: block.number }) as Promise<boolean>,
    client.readContract({ address: c.governance, abi: abis.governance as Abi, functionName: "timeoutsEnabledAt", blockNumber: block.number }) as Promise<bigint>,
  ]);
  return { paused, timeoutsEnabledAt, blockNumber: block.number, blockTimestamp: block.timestamp };
}

export type AgreementOnChain = {
  id: bigint;
  funder: Address;
  recipient: Address;
  approver: Address;
  arbitrator: Address;
  status: AgreementStatusOrNone;
  milestoneCount: number;
  timeoutRecipientBps: number;
  reviewWindow: number;
  disputeWindow: number;
  arbitrationWindow: number;
  activationDeadline: bigint;
  activatedAt: bigint;
  createdAt: bigint;
  totalAmount: bigint;
  metadataHash: Hex;
  termsHash: Hex;
};
export type AccountOnChain = { funded: bigint; released: bigint; refunded: bigint; settledCount: number; cancelRefunded: boolean; locked: bigint };
export type MilestoneOnChain = {
  id: number;
  amount: bigint;
  dueDate: bigint;
  status: MilestoneStatusName;
  lastActionAt: bigint;
  submissionCount: number;
  evidenceHash: Hex;
  specHash: Hex;
  disputeId: bigint;
};
export type DisputeOnChain = {
  id: bigint;
  agreementId: bigint;
  milestoneId: number;
  openedBy: Address;
  status: "None" | "Open" | "Resolved";
  resolvedByTimeout: boolean;
  evidenceCount: number;
  openedAt: bigint;
  deadline: bigint;
  amount: bigint;
  recipientAmount: bigint;
};

export type AgreementSnapshot = {
  protocol: ProtocolSnapshot;
  agreement: AgreementOnChain;
  account: AccountOnChain;
  milestones: MilestoneOnChain[];
  disputes: DisputeOnChain[];
  /** claimable(agreement, viewer) when a viewer is given. */
  claimable: bigint;
  isApprovedArbitrator: boolean;
  /** Terms hash recomputed from the on-chain terms; must equal `agreement.termsHash` (AC-WEB-10). */
  recomputedTermsHash: Hex;
  termsHashMatches: boolean;
};

/** Returns null when the agreement does not exist (AC-WEB-09 not-found state). */
export async function fetchAgreementSnapshot(
  client: Reader,
  chainId: number,
  id: bigint,
  viewer?: Address,
): Promise<AgreementSnapshot | null> {
  const c = getContracts(chainId);
  const protocol = await fetchProtocolSnapshot(client, chainId);
  const blockNumber = protocol.blockNumber;
  const read = <T>(address: Address, abi: Abi, functionName: string, args: readonly unknown[] = []) =>
    client.readContract({ address, abi, functionName, args, blockNumber }) as Promise<T>;

  let a: Record<string, unknown>;
  try {
    a = await read<Record<string, unknown>>(c.registry, abis.registry as Abi, "getAgreement", [id]);
  } catch (e) {
    if (humanizeError(e).errorName === "AgreementNotFound") return null;
    throw e;
  }
  const agreement: AgreementOnChain = {
    id,
    funder: a.funder as Address,
    recipient: a.recipient as Address,
    approver: a.approver as Address,
    arbitrator: a.arbitrator as Address,
    status: agreementStatusName(Number(a.status)),
    milestoneCount: Number(a.milestoneCount),
    timeoutRecipientBps: Number(a.timeoutRecipientBps),
    reviewWindow: Number(a.reviewWindow),
    disputeWindow: Number(a.disputeWindow),
    arbitrationWindow: Number(a.arbitrationWindow),
    activationDeadline: BigInt(a.activationDeadline as bigint),
    activatedAt: BigInt(a.activatedAt as bigint),
    createdAt: BigInt(a.createdAt as bigint),
    totalAmount: BigInt(a.totalAmount as bigint),
    metadataHash: a.metadataHash as Hex,
    termsHash: a.termsHash as Hex,
  };

  const [acct, locked, claimable, approvedArb] = await Promise.all([
    read<readonly [bigint, bigint, bigint, number, boolean]>(c.escrow, abis.escrow as Abi, "getAccount", [id]),
    read<bigint>(c.escrow, abis.escrow as Abi, "lockedOf", [id]),
    viewer ? read<bigint>(c.escrow, abis.escrow as Abi, "claimable", [id, viewer]) : Promise.resolve(0n),
    viewer ? read<boolean>(c.governance, abis.governance as Abi, "isApprovedArbitrator", [viewer]) : Promise.resolve(false),
  ]);
  const account: AccountOnChain = {
    funded: acct[0], released: acct[1], refunded: acct[2], settledCount: Number(acct[3]), cancelRefunded: acct[4], locked,
  };

  const indexes = Array.from({ length: agreement.milestoneCount }, (_, i) => i);
  const milestones = await Promise.all(
    indexes.map(async (i): Promise<MilestoneOnChain> => {
      const [m, specHash, disputeId] = await Promise.all([
        read<Record<string, unknown>>(c.escrow, abis.escrow as Abi, "getMilestone", [id, BigInt(i)]),
        read<Hex>(c.registry, abis.registry as Abi, "getMilestoneSpecHash", [id, BigInt(i)]),
        read<bigint>(c.resolver, abis.resolver as Abi, "disputeIdOf", [id, BigInt(i)]),
      ]);
      return {
        id: i,
        amount: BigInt(m.amount as bigint),
        dueDate: BigInt(m.dueDate as bigint),
        status: milestoneStatusName(Number(m.status)),
        lastActionAt: BigInt(m.lastActionAt as bigint),
        submissionCount: Number(m.submissionCount),
        evidenceHash: m.evidenceHash as Hex,
        specHash,
        disputeId,
      };
    }),
  );

  const disputes = await Promise.all(
    milestones
      .filter((m) => m.disputeId > 0n)
      .map(async (m): Promise<DisputeOnChain> => {
        const d = await read<Record<string, unknown>>(c.resolver, abis.resolver as Abi, "getDispute", [m.disputeId]);
        return mapDispute(m.disputeId, d);
      }),
  );

  const recomputedTermsHash = computeTermsHash({
    chainId,
    registry: c.registry,
    agreementId: id,
    funder: agreement.funder,
    params: {
      recipient: agreement.recipient,
      approver: agreement.approver,
      arbitrator: agreement.arbitrator,
      activationDeadline: agreement.activationDeadline,
      reviewWindow: agreement.reviewWindow,
      disputeWindow: agreement.disputeWindow,
      arbitrationWindow: agreement.arbitrationWindow,
      timeoutRecipientBps: agreement.timeoutRecipientBps,
      metadataHash: agreement.metadataHash,
    },
    milestones: milestones.map((m) => ({ amount: m.amount, dueDate: m.dueDate, specHash: m.specHash })),
  });

  return {
    protocol, agreement, account, milestones, disputes, claimable, isApprovedArbitrator: approvedArb,
    recomputedTermsHash,
    termsHashMatches: recomputedTermsHash.toLowerCase() === agreement.termsHash.toLowerCase(),
  };
}

export function mapDispute(id: bigint, d: Record<string, unknown>): DisputeOnChain {
  const idx = Number(d.status);
  return {
    id,
    agreementId: BigInt(d.agreementId as bigint),
    milestoneId: Number(d.milestoneId),
    openedBy: d.openedBy as Address,
    status: (["None", "Open", "Resolved"] as const)[idx] ?? "None",
    resolvedByTimeout: Boolean(d.resolvedByTimeout),
    evidenceCount: Number(d.evidenceCount),
    openedAt: BigInt(d.openedAt as bigint),
    deadline: BigInt(d.deadline as bigint),
    amount: BigInt(d.amount as bigint),
    recipientAmount: BigInt(d.recipientAmount as bigint),
  };
}

export async function fetchDispute(client: Reader, chainId: number, disputeId: bigint): Promise<DisputeOnChain | null> {
  const c = getContracts(chainId);
  try {
    const d = (await client.readContract({ address: c.resolver, abi: abis.resolver as Abi, functionName: "getDispute", args: [disputeId] })) as Record<string, unknown>;
    return mapDispute(disputeId, d);
  } catch (e) {
    if (humanizeError(e).errorName === "DisputeNotFound") return null;
    throw e;
  }
}

/** Number of agreements and disputes (for fallback scans / next-id hints). */
export async function fetchCounts(client: Reader, chainId: number) {
  const c = getContracts(chainId);
  const [agreements, disputes] = await Promise.all([
    client.readContract({ address: c.registry, abi: abis.registry as Abi, functionName: "agreementCount" }) as Promise<bigint>,
    client.readContract({ address: c.resolver, abi: abis.resolver as Abi, functionName: "disputeCount" }) as Promise<bigint>,
  ]);
  return { agreements, disputes };
}

/** Total claimable across agreements for the claim page fallback (bounded scan). */
export async function fetchClaimable(client: Reader, chainId: number, id: bigint, account: Address): Promise<bigint> {
  const c = getContracts(chainId);
  return (await client.readContract({ address: c.escrow, abi: abis.escrow as Abi, functionName: "claimable", args: [id, account] })) as bigint;
}
