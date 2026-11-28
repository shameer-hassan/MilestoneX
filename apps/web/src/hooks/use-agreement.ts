"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { appChain, isLocalChain } from "@/lib/chain";
import { qk } from "@/lib/query-keys";
import { fetchAgreementSnapshot, fetchProtocolSnapshot, type AgreementSnapshot, type ProtocolSnapshot } from "@/lib/web3/snapshot";
import { useAppChain } from "@/hooks/use-app-chain";
import type { ActionContext } from "@/lib/domain/availability";

export const CHAIN_POLL_MS = 12_000;

/** Pause / grace / block time. Always read on-chain: auto-expiry emits no event (AC-WEB-17). */
export function useProtocol() {
  const { publicClient } = useAppChain();
  return useQuery<ProtocolSnapshot>({
    queryKey: qk.public("protocol"),
    enabled: !!publicClient,
    refetchInterval: CHAIN_POLL_MS,
    queryFn: () => fetchProtocolSnapshot(publicClient!, appChain.id),
  });
}

type Reader = Parameters<typeof fetchAgreementSnapshot>[0];

/** Shared query options so the dashboard (useQueries) and the detail page hit the same cache entry. */
export function agreementQueryOptions(client: Reader | undefined, address: `0x${string}` | undefined, id: bigint | undefined) {
  return {
    queryKey: qk.user(address, "agreement", id?.toString()),
    enabled: !!client && id !== undefined,
    refetchInterval: CHAIN_POLL_MS,
    queryFn: (): Promise<AgreementSnapshot | null> => fetchAgreementSnapshot(client!, appChain.id, id!, address),
  };
}

/** Full on-chain snapshot of one agreement (XR-1). `data === null` means "not found". */
export function useAgreementSnapshot(id: bigint | undefined) {
  const { publicClient, address } = useAppChain();
  return useQuery<AgreementSnapshot | null>(agreementQueryOptions(publicClient, address, id));
}

/**
 * "Now" for countdowns: the latest block timestamp, advanced by the browser clock between refreshes on a live network.
 * On the local dev chain time only moves when blocks are mined (E2E advances it explicitly), so no drift is added.
 */
export function useChainNow(blockTimestamp: bigint | undefined, fetchedAt: number | undefined): bigint | undefined {
  // `0` until mounted: the browser clock must not be read while prerendering.
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => {
    if (isLocalChain) return;
    const t = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (blockTimestamp === undefined) return undefined;
  if (isLocalChain || fetchedAt === undefined || tick === 0) return blockTimestamp;
  return blockTimestamp + BigInt(Math.max(0, Math.floor((tick - fetchedAt) / 1000)));
}

/** Build the availability context from a snapshot. */
export function toActionContext(snap: AgreementSnapshot, account: string | undefined, now: bigint): ActionContext {
  return {
    account,
    now,
    paused: snap.protocol.paused,
    timeoutsEnabledAt: snap.protocol.timeoutsEnabledAt,
    agreement: {
      status: snap.agreement.status,
      funder: snap.agreement.funder,
      recipient: snap.agreement.recipient,
      approver: snap.agreement.approver,
      arbitrator: snap.agreement.arbitrator,
      activationDeadline: snap.agreement.activationDeadline,
      reviewWindow: BigInt(snap.agreement.reviewWindow),
      disputeWindow: BigInt(snap.agreement.disputeWindow),
      arbitrationWindow: BigInt(snap.agreement.arbitrationWindow),
      funded: snap.account.funded > 0n,
      cancelRefunded: snap.account.cancelRefunded,
    },
    milestones: snap.milestones.map((m) => ({ id: m.id, status: m.status, dueDate: m.dueDate, lastActionAt: m.lastActionAt })),
    disputes: snap.disputes
      .filter((d) => d.status !== "None")
      .map((d) => ({ id: d.id, milestoneId: d.milestoneId, status: d.status as "Open" | "Resolved", deadline: d.deadline })),
    claimable: snap.claimable,
    isApprovedArbitrator: snap.isApprovedArbitrator,
  };
}
