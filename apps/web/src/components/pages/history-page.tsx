"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, History as HistoryIcon, Loader2 } from "lucide-react";
import { cn } from "cn";
import { Banner } from "@/components/mx/banner";
import { EmptyState } from "@/components/mx/empty-state";
import { FormField } from "@/components/mx/form-field";
import { ListSkeleton, PageHeader, StateBoundary } from "@/components/mx/state-boundary";
import { ConnectPrompt } from "@/components/web3/connect-prompt";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EVENTS_BY_ACTOR, lcAddress } from "@/graphql/queries";
import { useAppChain } from "@/hooks/use-app-chain";
import { useIndexerQuery } from "@/hooks/use-indexer";
import { appChain, explorerTxUrl } from "@/lib/chain";
import { EthAmount } from "@/components/mx/eth-amount";
import { eventAmount, eventMeta, HISTORY_FILTER_TYPES } from "@/lib/events";
import { shortenHex } from "@/lib/format";
import { qk } from "@/lib/query-keys";
import { formatTimestamp } from "@/lib/time";
import { getLocalTxVersion, readLocalTxs, subscribeLocalTxs, type LocalTx } from "@/lib/web3/tx-store";
import { scanAccountEvents } from "@/lib/web3/logs";

const PAGE_SIZE = 20;

type Row = { id: string; type: string; agreementId: string | null; txHash: string; blockNumber: bigint; timestamp: bigint; amount?: bigint };

/** `/history` (AC-WEB-14): indexed events of the account, with local pending transactions on top. */
export function HistoryPage() {
  const { address, connected, publicClient } = useAppChain();
  const lc = address ? lcAddress(address) : "";
  const [typeFilter, setTypeFilter] = React.useState("");
  const [agreementFilter, setAgreementFilter] = React.useState("");
  const [page, setPage] = React.useState(0);

  const q = useIndexerQuery(EVENTS_BY_ACTOR, { actor: lc, limit: 200, offset: 0 }, { enabled: connected, account: address, refetchInterval: 15_000 });
  const indexerDown = q.isError && (q.error as { unavailable?: boolean }).unavailable === true;
  const fb = useQuery({
    queryKey: qk.user(address, "history-fallback"),
    enabled: connected && !!publicClient && indexerDown,
    queryFn: () => scanAccountEvents(publicClient!, appChain.id, address!),
  });

  const version = React.useSyncExternalStore(subscribeLocalTxs, getLocalTxVersion, () => 0);
  const local: LocalTx[] = React.useMemo(() => (address ? readLocalTxs(appChain.id, address) : []), [address, version]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows: Row[] = indexerDown
    ? (fb.data?.items ?? []).map((e) => ({ id: e.id, type: e.type, agreementId: e.agreementId, txHash: e.txHash, blockNumber: e.blockNumber, timestamp: e.timestamp, amount: eventAmount(e.args) }))
    : (q.data?.EventLog ?? []).map((e) => ({ id: e.id, type: e.type, agreementId: e.agreement?.id ?? null, txHash: e.txHash, blockNumber: e.blockNumber, timestamp: e.timestamp }));

  const filtered = rows.filter((r) => (!typeFilter || r.type === typeFilter) && (!agreementFilter.trim() || r.agreementId === agreementFilter.trim()));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const slice = filtered.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const indexed = new Set(rows.map((r) => r.txHash.toLowerCase()));
  const pending = local.filter((t) => t.status !== "failed" && !indexed.has(t.hash.toLowerCase()) && (!typeFilter && !agreementFilter.trim()));
  const pendingShown = pending.slice(0, 5);

  return (
    <div data-testid="history-page">
      <PageHeader eyebrow="Activity" title="Transaction history" lead="Everything that happened on your agreements, taken from the chain events." />
      {!connected ? (
        <ConnectPrompt description="Connect a wallet to see its activity." />
      ) : (
        <>
          {indexerDown ? (
            <Banner tone="info" title="Limited view" className="mb-4">
              <span data-testid="history-limited">The activity index is unreachable. Showing chain logs found by scanning{fb.data?.truncated ? " (older events may be missing)" : ""}.</span>
            </Banner>
          ) : null}
          <div className="mb-5 grid gap-4 rounded-2xl border border-border bg-card p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <FormField label="Event type">
              {(p) => (
                <select {...p} value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(0); }} data-testid="filter-type"
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-body-sm">
                  <option value="">All events</option>
                  {HISTORY_FILTER_TYPES.map((t) => <option key={t} value={t}>{eventMeta(t).label}</option>)}
                </select>
              )}
            </FormField>
            <FormField label="Agreement number">
              {(p) => <Input {...p} value={agreementFilter} inputMode="numeric" onChange={(e) => { setAgreementFilter(e.target.value.replace(/\D/g, "")); setPage(0); }} placeholder="Any" data-testid="filter-agreement" />}
            </FormField>
            <Button variant="ghost" onClick={() => { setTypeFilter(""); setAgreementFilter(""); setPage(0); }}>Clear filters</Button>
          </div>

          {pendingShown.length > 0 ? (
            <ul className="mb-4 grid gap-2" aria-label="Pending transactions" data-testid="pending-list">
              {pendingShown.map((t) => (
                <li key={t.hash} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-info-border bg-info-soft px-4 py-3 text-body-sm text-info" data-testid="pending-row">
                  <span className="flex items-center gap-2 font-medium"><Loader2 className="size-4 animate-spin" aria-hidden /> {t.label}</span>
                  <span className="rounded-full border border-info-border bg-card px-2 py-0.5 text-caption font-medium" data-testid="pending-badge">{t.status === "pending" ? "Pending" : "Indexing"}</span>
                  <code className="font-mono text-caption" title={t.hash}>{shortenHex(t.hash, 8, 6)}</code>
                </li>
              ))}
            </ul>
          ) : null}

          <StateBoundary
            isPending={indexerDown ? fb.isPending : q.isPending}
            isError={indexerDown ? fb.isError : q.isError}
            error={indexerDown ? fb.error : q.error}
            onRetry={() => void (indexerDown ? fb.refetch() : q.refetch())}
            isFetching={q.isFetching || fb.isFetching}
            isEmpty={filtered.length === 0}
            loading={<ListSkeleton rows={4} />}
            empty={<EmptyState icon={HistoryIcon} title={rows.length ? "No events match these filters" : "No activity yet"} description={rows.length ? "Clear the filters to see everything." : "Events appear here once you create, fund or act on an agreement."} />}
          >
            <div className="overflow-hidden rounded-2xl border border-border bg-card" data-testid="history-table">
              <table className="w-full text-body-sm max-md:block">
                <thead className="bg-secondary text-left text-muted-foreground max-md:hidden">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">Event</th>
                    <th scope="col" className="px-4 py-3 font-medium">Agreement</th>
                    <th scope="col" className="px-4 py-3 font-medium">Amount</th>
                    <th scope="col" className="px-4 py-3 font-medium">Time</th>
                    <th scope="col" className="px-4 py-3 font-medium">Block</th>
                    <th scope="col" className="px-4 py-3 font-medium">Transaction</th>
                  </tr>
                </thead>
                <tbody className="max-md:block">
                  {slice.map((r) => {
                    const m = eventMeta(r.type);
                    const url = explorerTxUrl(r.txHash);
                    const Icon = m.icon;
                    return (
                      <tr key={r.id} className="border-t border-border first:border-0 max-md:flex max-md:flex-wrap max-md:items-center max-md:justify-between max-md:gap-x-4 max-md:gap-y-1 max-md:px-4 max-md:py-3" data-testid="history-row" data-type={r.type}>
                        <td className="px-4 py-3 max-md:p-0"><span className="inline-flex items-center gap-2 font-medium"><Icon className="size-4 text-muted-foreground" aria-hidden />{m.label}</span></td>
                        <td className="px-4 py-3 max-md:p-0">{r.agreementId ? <Link href={`/agreements/${r.agreementId}`} className="underline underline-offset-4">#{r.agreementId}</Link> : <span className="text-muted-foreground">General</span>}</td>
                        <td className="px-4 py-3 max-md:p-0 max-md:empty:hidden" data-testid="history-amount">{r.amount !== undefined ? <EthAmount wei={r.amount} /> : <span className="text-muted-foreground" aria-label="No amount">-</span>}</td>
                        <td className="px-4 py-3 text-muted-foreground max-md:p-0">{r.timestamp > 0n ? formatTimestamp(r.timestamp) : "Time unavailable"}</td>
                        <td className="px-4 py-3 tabular-nums text-muted-foreground max-md:p-0">Block {r.blockNumber.toString()}</td>
                        <td className="px-4 py-3 max-md:p-0">
                          {url ? (
                            <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-mono text-caption underline underline-offset-4">{shortenHex(r.txHash, 8, 6)}<ExternalLink className="size-3" aria-hidden /><span className="sr-only">(opens explorer in a new tab)</span></a>
                          ) : (
                            <code className="font-mono text-caption" title={r.txHash}>{shortenHex(r.txHash, 8, 6)}</code>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <nav className="mt-4 flex items-center justify-between gap-3" aria-label="Pagination">
              <Button variant="outline" onClick={() => setPage(Math.max(0, current - 1))} disabled={current === 0} data-testid="page-prev">Newer</Button>
              <p className={cn("text-body-sm text-muted-foreground")} aria-live="polite">Page {current + 1} of {pages} · {filtered.length} events</p>
              <Button variant="outline" onClick={() => setPage(Math.min(pages - 1, current + 1))} disabled={current >= pages - 1} data-testid="page-next">Older</Button>
            </nav>
          </StateBoundary>
        </>
      )}
    </div>
  );
}
