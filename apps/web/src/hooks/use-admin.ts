"use client";

import { useQuery } from "@tanstack/react-query";
import type { Abi, Address } from "viem";
import { abis, getContracts } from "@/contracts";
import { APPROVED_ARBITRATORS } from "@/graphql/queries";
import { useAppChain } from "@/hooks/use-app-chain";
import { useIndexerQuery } from "@/hooks/use-indexer";
import { appChain } from "@/lib/chain";
import { ARBITRATOR_MANAGER_ROLE, ARBITRATOR_ROLE, PAUSER_ROLE, adminAccess, type AdminAccess } from "@/lib/domain/admin";
import { qk } from "@/lib/query-keys";
import { scanArbitratorRoles } from "@/lib/web3/logs";

const POLL_MS = 12_000;

/** Governance roles of the connected wallet, read ON-CHAIN (`hasRole`, XR-1). Never derived from indexer data. */
export function useAdminRoles(): AdminAccess & { isPending: boolean; isError: boolean } {
  const { address, publicClient, connected } = useAppChain();
  const q = useQuery({
    queryKey: qk.user(address, "admin-roles"),
    enabled: !!publicClient && connected && !!address,
    refetchInterval: POLL_MS,
    queryFn: async () => {
      const gov = getContracts(appChain.id).governance;
      const has = (role: `0x${string}`) =>
        publicClient!.readContract({ address: gov, abi: abis.governance as Abi, functionName: "hasRole", args: [role, address!] }) as Promise<boolean>;
      const [manager, pauser] = await Promise.all([has(ARBITRATOR_MANAGER_ROLE), has(PAUSER_ROLE)]);
      return { manager, pauser };
    },
  });
  return { ...adminAccess({ manager: connected ? q.data?.manager : undefined, pauser: connected ? q.data?.pauser : undefined }), isPending: connected && q.isPending, isError: q.isError };
}

export type ArbitratorRow = { id: Address; grantedAt: bigint | null; onChain: boolean | undefined };

/** Active arbitrators: indexer first, `RoleGranted/RoleRevoked` chain scan as fallback; each row verified on-chain. */
export function useApprovedArbitrators() {
  const { publicClient } = useAppChain();
  const idx = useIndexerQuery(APPROVED_ARBITRATORS, { limit: 100, offset: 0 });
  const scanQ = useQuery({
    queryKey: qk.public("admin", "arbitrator-scan"),
    enabled: !!publicClient && idx.isError,
    queryFn: () => scanArbitratorRoles(publicClient!, appChain.id, ARBITRATOR_ROLE),
  });
  const base: Array<{ id: Address; grantedAt: bigint | null }> | undefined = idx.data
    ? idx.data.ArbitratorRole.map((r) => ({ id: r.id.toLowerCase() as Address, grantedAt: r.grantedAt }))
    : scanQ.data?.items;
  const ids = (base ?? []).map((b) => b.id);
  const verify = useQuery({
    queryKey: qk.public("admin", "arbitrator-verify", ids.join(",")),
    enabled: !!publicClient && ids.length > 0,
    refetchInterval: POLL_MS,
    queryFn: async () => {
      const gov = getContracts(appChain.id).governance;
      const res = await Promise.all(
        ids.map((a) => publicClient!.readContract({ address: gov, abi: abis.governance as Abi, functionName: "isApprovedArbitrator", args: [a] }) as Promise<boolean>),
      );
      return Object.fromEntries(ids.map((a, i) => [a, res[i]])) as Record<string, boolean>;
    },
  });
  const rows: ArbitratorRow[] = (base ?? []).map((b) => ({ ...b, onChain: verify.data?.[b.id] }));
  const usingFallback = idx.isError;
  return {
    rows,
    isPending: base === undefined && (idx.isPending || (usingFallback && scanQ.isPending)),
    isError: idx.isError && scanQ.isError,
    limitedView: usingFallback,
    truncated: usingFallback && !!scanQ.data?.truncated,
    refetch: () => { void idx.refetch(); void scanQ.refetch(); },
  };
}

/** Pause facts the UI needs beyond `useProtocol`: when the pause started and when the last one ended. */
export function usePauseTimes() {
  const { publicClient } = useAppChain();
  return useQuery({
    queryKey: qk.public("admin", "pause-times"),
    enabled: !!publicClient,
    refetchInterval: POLL_MS,
    queryFn: async () => {
      const gov = getContracts(appChain.id).governance;
      const read = <T,>(fn: string) => publicClient!.readContract({ address: gov, abi: abis.governance as Abi, functionName: fn }) as Promise<T>;
      const [pausedAt, effectiveUnpauseTime] = await Promise.all([read<bigint>("pausedAt"), read<bigint>("effectiveUnpauseTime")]);
      return { pausedAt, effectiveUnpauseTime };
    },
  });
}
