"use client";

import * as React from "react";
import Link from "next/link";
import { useQueries } from "@tanstack/react-query";
import { HandCoins } from "lucide-react";
import { EmptyState } from "@/components/mx/empty-state";
import { EthAmount } from "@/components/mx/eth-amount";
import { ListSkeleton, PageHeader, StateBoundary } from "@/components/mx/state-boundary";
import { ClaimControls } from "@/components/web3/claim-controls";
import { ConnectPrompt } from "@/components/web3/connect-prompt";
import { Banner } from "@/components/mx/banner";
import { useAppChain } from "@/hooks/use-app-chain";
import { useMyAgreements } from "@/hooks/use-dashboard";
import { useProtocol } from "@/hooks/use-agreement";
import { appChain } from "@/lib/chain";
import { qk } from "@/lib/query-keys";
import { fetchClaimable } from "@/lib/web3/snapshot";

/**
 * Pull withdrawals (AC-WEB-12). Candidate agreements come from the list (indexer or chain scan); the amounts always
 * come from `claimable(agreementId, account)` on-chain (XR-1). Never disabled by a pause (INV-14).
 */
export function ClaimPage() {
  const { address, connected, publicClient } = useAppChain();
  const list = useMyAgreements();
  const protocol = useProtocol();
  const candidates = list.items.filter((i) => address && (i.funder === address.toLowerCase() || i.recipient === address.toLowerCase()));

  const balances = useQueries({
    queries: candidates.map((c) => ({
      queryKey: qk.user(address, "claimable", c.id),
      enabled: !!publicClient && !!address,
      refetchInterval: 12_000,
      queryFn: () => fetchClaimable(publicClient!, appChain.id, BigInt(c.id), address!),
    })),
  });
  const rows = candidates.map((c, i) => ({ id: c.id, amount: balances[i]?.data ?? 0n, loading: !balances[i] || balances[i].isPending })).filter((r) => r.loading || r.amount > 0n);
  const loadingBalances = rows.some((r) => r.loading);
  const total = rows.reduce((s, r) => s + r.amount, 0n);

  return (
    <div data-testid="claim-page">
      <PageHeader eyebrow="Withdrawals" title="Claim funds" lead="Approved payments and refunds wait in the contract until you withdraw them. Withdrawals keep working even when the protocol is paused." />
      {!connected ? (
        <ConnectPrompt />
      ) : (
        <>
          {protocol.data?.paused ? (
            <Banner tone="success" title="Withdrawals are open" className="mb-4">
              <span data-testid="claim-while-paused">The protocol is paused, but claiming is never blocked.</span>
            </Banner>
          ) : null}
          <StateBoundary
            isPending={list.isPending}
            isError={list.isError}
            error={list.error}
            onRetry={list.refetch}
            isFetching={list.isFetching}
            isEmpty={rows.length === 0 && !loadingBalances}
            loading={<ListSkeleton rows={2} />}
            empty={
              <EmptyState icon={HandCoins} title="Nothing to claim" description="When a milestone is approved, or an agreement is cancelled or refunded, the credited amount shows up here." />
            }
          >
            <div className="mb-5 flex flex-wrap items-baseline gap-3 rounded-2xl border border-border bg-card p-5">
              <p className="text-body-sm text-muted-foreground">Total ready to claim</p>
              <p data-testid="claim-total"><EthAmount wei={total} size="lg" maxDecimals={6} /></p>
            </div>
            <ul className="grid gap-4" data-testid="claim-list">
              {rows.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5" data-testid="claim-row" data-agreement-id={r.id}>
                  <div>
                    <h3 className="font-display text-h3"><Link href={`/agreements/${r.id}`} className="underline-offset-4 hover:underline">Agreement #{r.id}</Link></h3>
                    <p className="text-body-sm text-muted-foreground">Claimable <span data-testid="claimable-amount"><EthAmount wei={r.amount} size="sm" maxDecimals={18} /></span></p>
                  </div>
                  {r.loading ? null : <ClaimControls agreementId={r.id} claimable={r.amount} />}
                </li>
              ))}
            </ul>
          </StateBoundary>
        </>
      )}
    </div>
  );
}
