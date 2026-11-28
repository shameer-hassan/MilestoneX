"use client";

import { useQuery } from "@tanstack/react-query";
import { AGREEMENTS_BY_PARTICIPANT, lcAddress } from "@/graphql/queries";
import { useAppChain } from "@/hooks/use-app-chain";
import { useIndexerQuery } from "@/hooks/use-indexer";
import { appChain } from "@/lib/chain";
import { qk } from "@/lib/query-keys";
import { scanAgreementCreated } from "@/lib/web3/logs";

export type ListedAgreement = {
  id: string;
  funder: string;
  recipient: string;
  approver: string;
  arbitrator: string;
};

export type AgreementList = {
  items: ListedAgreement[];
  /** "chain" = limited view from getLogs (indexer unavailable, AC-IDX-13). */
  source: "indexer" | "chain" | undefined;
  truncated: boolean;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  isFetching: boolean;
  refetch: () => void;
};

/** Agreements where the connected account is funder, recipient, approver or arbitrator (AC-WEB-07). */
export function useMyAgreements(): AgreementList {
  const { address, publicClient } = useAppChain();
  const lc = address ? lcAddress(address) : "";
  const idx = useIndexerQuery(AGREEMENTS_BY_PARTICIPANT, { address: lc, limit: 50, offset: 0 }, { enabled: !!address, account: address });
  const indexerDown = idx.isError && (idx.error as { unavailable?: boolean }).unavailable === true;
  const fb = useQuery({
    queryKey: qk.user(address, "agreements-fallback"),
    enabled: !!address && !!publicClient && indexerDown,
    queryFn: async () => {
      const scan = await scanAgreementCreated(publicClient!, appChain.id);
      const mine = scan.items
        .filter((l) => [l.funder, l.recipient, l.approver, l.arbitrator].includes(lc as never))
        .sort((a, b) => Number(BigInt(b.id) - BigInt(a.id)));
      return { items: mine.map((l) => ({ id: l.id, funder: l.funder, recipient: l.recipient, approver: l.approver, arbitrator: l.arbitrator })), truncated: scan.truncated };
    },
  });

  if (!address) return { items: [], source: undefined, truncated: false, isPending: false, isError: false, error: undefined, isFetching: false, refetch: () => {} };
  if (indexerDown) {
    return {
      items: fb.data?.items ?? [],
      source: "chain",
      truncated: fb.data?.truncated ?? false,
      isPending: fb.isPending,
      isError: fb.isError,
      error: fb.error,
      isFetching: fb.isFetching,
      refetch: () => void fb.refetch(),
    };
  }
  return {
    items: (idx.data?.Agreement ?? []).map((a) => ({ id: a.id, funder: a.funder, recipient: a.recipient, approver: a.approver, arbitrator: a.arbitrator })),
    source: idx.data ? "indexer" : undefined,
    truncated: false,
    isPending: idx.isPending,
    isError: idx.isError,
    error: idx.error,
    isFetching: idx.isFetching,
    refetch: () => void idx.refetch(),
  };
}
