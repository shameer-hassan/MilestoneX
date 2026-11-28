"use client";

import * as React from "react";
import Link from "next/link";
import { useQueries } from "@tanstack/react-query";
import { ArrowUpRight, FilePlus2, Inbox } from "lucide-react";
import { Banner } from "@/components/mx/banner";
import { EmptyState } from "@/components/mx/empty-state";
import { EthAmount } from "@/components/mx/eth-amount";
import { MilestoneTrack } from "@/components/mx/progress-visuals";
import { ListSkeleton, PageHeader, StateBoundary } from "@/components/mx/state-boundary";
import { StatusPill } from "@/components/mx/status-pill";
import { ClaimControls } from "@/components/web3/claim-controls";
import { ConnectPrompt } from "@/components/web3/connect-prompt";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { agreementQueryOptions, toActionContext, useChainNow, useProtocol } from "@/hooks/use-agreement";
import { useAppChain } from "@/hooks/use-app-chain";
import { useMyAgreements, type ListedAgreement } from "@/hooks/use-dashboard";
import { deriveBadges, sortByUrgency, type AgreementBadge } from "@/lib/domain/badges";
import { rolesOf } from "@/lib/domain/availability";
import type { AgreementSnapshot } from "@/lib/web3/snapshot";
import { cn } from "cn";

type RoleTab = "all" | "funder" | "recipient" | "approver" | "arbitrator";
const TABS: Array<{ value: RoleTab; label: string }> = [
  { value: "all", label: "All" },
  { value: "funder", label: "As funder" },
  { value: "recipient", label: "As recipient" },
  { value: "approver", label: "As approver" },
  { value: "arbitrator", label: "As arbitrator" },
];

const BADGE_TONE: Record<AgreementBadge["tone"], string> = {
  warning: "border-warning-border bg-warning-soft text-warning",
  info: "border-info-border bg-info-soft text-info",
  success: "border-success-border bg-success-soft text-success",
  danger: "border-danger-border bg-danger-soft text-danger",
};

function RoleChips({ roles }: { roles: ReturnType<typeof rolesOf> }) {
  const names = (["funder", "recipient", "approver", "arbitrator"] as const).filter((r) => roles[r]);
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Your roles">
      {names.map((r) => (
        <li key={r} className="rounded-full bg-secondary px-2 py-0.5 text-caption font-medium capitalize text-secondary-foreground">
          {r}
        </li>
      ))}
    </ul>
  );
}

function AgreementCard({ item, snap, loading, account, now }: { item: ListedAgreement; snap: AgreementSnapshot | null | undefined; loading: boolean; account: string; now: bigint | undefined }) {
  const roles = rolesOf(account, item);
  const badges = snap && now !== undefined ? deriveBadges(toActionContext(snap, account, now)) : [];
  return (
    <li className="group relative rounded-2xl border border-border bg-card p-5 shadow-sm transition-shadow hover:shadow-md" data-testid="agreement-card" data-agreement-id={item.id}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-h3">
            <Link href={`/agreements/${item.id}`} className="rounded-sm after:absolute after:inset-0 after:content-['']" data-testid={`open-agreement-${item.id}`}>
              Agreement #{item.id}
            </Link>
          </h3>
          <div className="mt-1.5"><RoleChips roles={roles} /></div>
        </div>
        <div className="flex items-center gap-3">
          {snap ? <StatusPill kind="agreement" status={snap.agreement.status} /> : loading ? <Skeleton className="h-7 w-24 rounded-full" /> : null}
          <ArrowUpRight className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden />
        </div>
      </div>

      {snap ? (
        <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_1.2fr] sm:items-end">
          <div>
            <p className="text-body-sm text-muted-foreground">Total in escrow terms</p>
            <EthAmount wei={snap.agreement.totalAmount} size="lg" maxDecimals={6} />
          </div>
          <MilestoneTrack milestones={snap.milestones} />
        </div>
      ) : loading ? (
        <div className="mt-4 grid gap-2"><Skeleton className="h-8 w-40" /><Skeleton className="h-3 w-full" /></div>
      ) : null}

      {badges.length > 0 ? (
        <ul className="mt-4 flex flex-wrap gap-2" aria-label="What needs attention">
          {badges.map((b) => (
            <li key={b.key} data-testid="agreement-badge" className={cn("rounded-full border px-2.5 py-1 text-body-sm font-medium", BADGE_TONE[b.tone])}>
              {b.actionRequired ? <span className="sr-only">Action required: </span> : null}
              {b.label}
            </li>
          ))}
        </ul>
      ) : null}

      {snap && snap.claimable > 0n ? (
        <div className="relative z-10 mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-success-soft p-3">
          <p className="text-body-sm font-medium text-success">
            Claimable: <EthAmount wei={snap.claimable} size="sm" maxDecimals={6} />
          </p>
          <ClaimControls agreementId={item.id} claimable={snap.claimable} size="sm" />
        </div>
      ) : null}
    </li>
  );
}

export function DashboardPage() {
  const { address, connected } = useAppChain();
  const list = useMyAgreements();
  const protocol = useProtocol();
  const [tab, setTab] = React.useState<RoleTab>("all");
  const { publicClient } = useAppChain();

  const queries = useQueries({
    queries: list.items.slice(0, 50).map((i) => agreementQueryOptions(publicClient, address, BigInt(i.id))),
  });
  const now = useChainNow(protocol.data?.blockTimestamp, protocol.dataUpdatedAt);

  const rows = list.items.slice(0, 50).map((item, i) => {
    const q = queries[i];
    const snap = q?.data;
    const badges = snap && now !== undefined && address ? deriveBadges(toActionContext(snap, address, now)) : [];
    return { id: item.id, item, snap, loading: !q || q.isPending, badges };
  });
  const sorted = now !== undefined ? sortByUrgency(rows, now) : rows;
  const filtered = sorted.filter((r) => tab === "all" || (address ? rolesOf(address, r.item)[tab] : false));
  const counts = (t: RoleTab) => rows.filter((r) => t === "all" || (address ? rolesOf(address, r.item)[t] : false)).length;

  return (
    <div data-testid="dashboard">
      <PageHeader
        eyebrow="Your workspace"
        title="Dashboard"
        lead="Every agreement you take part in, with what needs your attention first."
        actions={
          <Link href="/agreements/new" className={buttonVariants({ size: "lg" })} data-testid="create-agreement-cta">
            <FilePlus2 aria-hidden /> Create agreement
          </Link>
        }
      />
      {!connected ? (
        <ConnectPrompt />
      ) : (
        <>
          {list.source === "chain" ? (
            <Banner tone="info" title="Limited view" className="mb-4">
              <span data-testid="limited-view">
                Showing agreements found by scanning the chain because the activity index is unreachable.
                {list.truncated ? " Older agreements may be missing." : ""}
              </span>
            </Banner>
          ) : null}
          <Tabs value={tab} onValueChange={(v) => setTab(v as RoleTab)}>
            <TabsList className="mb-5 h-auto w-full flex-wrap justify-start sm:w-auto" aria-label="Filter by role">
              {TABS.map((t) => (
                <TabsTrigger key={t.value} value={t.value} className="min-h-11 px-3" data-testid={`tab-${t.value}`}>
                  {t.label}
                  <span className="ml-1.5 rounded-full bg-card px-1.5 text-caption tabular-nums">{counts(t.value)}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <StateBoundary
            isPending={list.isPending}
            isError={list.isError}
            error={list.error}
            onRetry={list.refetch}
            isFetching={list.isFetching}
            isEmpty={filtered.length === 0}
            loading={<ListSkeleton rows={3} />}
            empty={
              <EmptyState
                icon={Inbox}
                title={tab === "all" ? "No agreements yet" : "Nothing in this role"}
                description={tab === "all" ? "Create your first milestone agreement, or ask a counterparty for the link to theirs." : "Agreements where you hold this role will appear here."}
              >
                <Link href="/agreements/new" className={buttonVariants()} data-testid="empty-create">
                  <FilePlus2 aria-hidden /> Create agreement
                </Link>
              </EmptyState>
            }
          >
            <ul className="grid gap-4 lg:grid-cols-2" data-testid="agreement-list">
              {filtered.map((r) => (
                <AgreementCard key={r.id} item={r.item} snap={r.snap} loading={r.loading} account={address!} now={now} />
              ))}
            </ul>
          </StateBoundary>
        </>
      )}
    </div>
  );
}
