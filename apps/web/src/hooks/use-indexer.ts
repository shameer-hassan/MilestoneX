"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { IndexerError, indexerRequest } from "@/graphql/client";
import { INDEXER_STATUS, type TypedQuery } from "@/graphql/queries";
import { appChain } from "@/lib/chain";
import { qk } from "@/lib/query-keys";
import { clearAwaitedBlock, getAwaitedBlock, subscribeIndexSync } from "@/lib/web3/tx-store";

/** Typed indexer query. Passing `account` makes the cache entry per-account (AC-WEB-02). */
export function useIndexerQuery<V, R>(
  query: TypedQuery<V, R>,
  variables: V,
  opts: { enabled?: boolean; account?: string; refetchInterval?: number; staleTime?: number } = {},
) {
  const { enabled = true, account, refetchInterval, staleTime } = opts;
  return useQuery<R, IndexerError>({
    queryKey: account !== undefined ? qk.user(account, "indexer", query.name, variables) : qk.public("indexer", query.name, variables),
    enabled,
    staleTime,
    refetchInterval,
    // Indexer outages are expected (degraded mode): do not hammer; the UI falls back to chain reads.
    retry: (count, err) => !(err instanceof IndexerError && err.unavailable) && count < 1,
    queryFn: ({ signal }) => indexerRequest(query, variables, { signal }),
  });
}

export type IndexerHealth = {
  state: "unconfigured" | "loading" | "unavailable" | "ready";
  latestProcessed?: number;
  blockHeight?: number;
  /** Blocks the indexer is behind the chain head it reports. */
  lag?: number;
  /** True while a just-confirmed transaction has not been indexed yet. */
  awaitingTx: boolean;
};

/** Indexer progress from `chain_metadata` (AC-IDX-12). Polls faster while a transaction is waiting to be indexed. */
export function useIndexerHealth(): IndexerHealth {
  const awaited = React.useSyncExternalStore(subscribeIndexSync, getAwaitedBlock, () => undefined);
  const q = useIndexerQuery(INDEXER_STATUS, { chainId: appChain.id }, { refetchInterval: awaited !== undefined ? 3_000 : 30_000, staleTime: 2_000 });
  const row = q.data?.chain_metadata[0];
  const latest = row?.latest_processed_block ?? undefined;
  React.useEffect(() => {
    if (latest !== undefined) clearAwaitedBlock(BigInt(latest));
  }, [latest]);
  if (q.error instanceof IndexerError && q.error.kind === "not-configured") return { state: "unconfigured", awaitingTx: false };
  if (q.isError) return { state: "unavailable", awaitingTx: awaited !== undefined };
  if (!row) return { state: "loading", awaitingTx: awaited !== undefined };
  return {
    state: "ready",
    latestProcessed: latest,
    blockHeight: row.block_height,
    lag: latest === undefined ? undefined : Math.max(0, row.block_height - latest),
    awaitingTx: awaited !== undefined,
  };
}
