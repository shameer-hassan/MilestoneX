"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Gavel, Info } from "lucide-react";
import { Banner } from "@/components/mx/banner";
import { Countdown } from "@/components/mx/countdown";
import { EmptyState } from "@/components/mx/empty-state";
import { EthAmount } from "@/components/mx/eth-amount";
import { EvidenceItem } from "@/components/mx/evidence-item";
import { ErrorState } from "@/components/mx/state-boundary";
import { StatusPill } from "@/components/mx/status-pill";
import { ActionControl, TimeoutSplitInfo } from "@/components/web3/actions";
import { AgreementSkeleton } from "@/components/pages/agreement-page";
import { buttonVariants } from "@/components/ui/button";
import { AGREEMENT_DETAIL } from "@/graphql/queries";
import { toActionContext, useAgreementSnapshot, useChainNow } from "@/hooks/use-agreement";
import { useAppChain } from "@/hooks/use-app-chain";
import { useIndexerQuery } from "@/hooks/use-indexer";
import { appChain } from "@/lib/chain";
import { availableActions, rolesOf } from "@/lib/domain/availability";
import { timeoutSplit } from "@/lib/domain/split";
import { qk } from "@/lib/query-keys";
import { fetchDispute } from "@/lib/web3/snapshot";

/** `/disputes/[id]` (AC-WEB-13): documents, evidence timeline and the role-specific actions. */
export function DisputeDetailPage({ id }: { id: string }) {
  const valid = /^\d{1,30}$/.test(id) && BigInt(id) > 0n;
  const { address, publicClient } = useAppChain();
  const disputeQ = useQuery({
    queryKey: qk.public("dispute", id),
    enabled: valid && !!publicClient,
    refetchInterval: 12_000,
    queryFn: () => fetchDispute(publicClient!, appChain.id, BigInt(id)),
  });
  const dispute = disputeQ.data;
  const snapQ = useAgreementSnapshot(dispute ? dispute.agreementId : undefined);
  const snap = snapQ.data;
  const detailQ = useIndexerQuery(AGREEMENT_DETAIL, { id: dispute?.agreementId.toString() ?? "0" }, { enabled: !!dispute, refetchInterval: 15_000 });
  const idx = detailQ.data?.Agreement_by_pk?.disputes.find((d) => d.id === id);
  const now = useChainNow(snap?.protocol.blockTimestamp, snapQ.dataUpdatedAt);

  if (!valid || (disputeQ.isSuccess && !dispute)) {
    return (
      <div data-testid="not-found">
        <EmptyState icon={Gavel} title={`Dispute #${id} does not exist`} description="Check the link, or open your disputes list.">
          <Link href="/disputes" className={buttonVariants()}>All disputes</Link>
        </EmptyState>
      </div>
    );
  }
  if (disputeQ.isPending || (dispute && snapQ.isPending)) return <AgreementSkeleton />;
  if (disputeQ.isError) return <ErrorState error={disputeQ.error} onRetry={() => void disputeQ.refetch()} retrying={disputeQ.isFetching} />;
  if (snapQ.isError) return <ErrorState error={snapQ.error} onRetry={() => void snapQ.refetch()} retrying={snapQ.isFetching} />;
  if (!dispute || !snap || now === undefined) return null;

  const a = snap.agreement;
  const roles = rolesOf(address, a);
  const actions = availableActions(toActionContext(snap, address, now)).filter((x) => x.scope === "dispute" && x.disputeId === dispute.id);
  const status = dispute.status === "Open" ? "Open" : dispute.resolvedByTimeout ? "ResolvedByTimeout" : "Resolved";
  const open = dispute.status === "Open";
  const revokedArbitrator = roles.arbitrator && !snap.isApprovedArbitrator && open;
  const timeout = timeoutSplit(dispute.amount, a.timeoutRecipientBps);
  const evidence = idx?.evidence ?? [];

  return (
    <div data-testid="dispute-page" data-status={status}>
      <Link href="/disputes" className="mb-4 inline-flex min-h-11 items-center gap-1.5 text-body-sm text-muted-foreground underline-offset-4 hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> Disputes
      </Link>
      <header className="mb-6">
        <p className="text-caption font-medium tracking-wide text-muted-foreground uppercase">Dispute #{id}</p>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-h2 sm:text-h1">Milestone {dispute.milestoneId + 1} of agreement #{a.id.toString()}</h1>
          <StatusPill kind="dispute" status={status} />
        </div>
        <p className="mt-2 text-body-sm text-muted-foreground">
          <Link href={`/agreements/${a.id}`} className="underline underline-offset-4">View agreement</Link>
          {roles.arbitrator ? " · You are the named arbitrator" : roles.funder ? " · You are the funder" : roles.recipient ? " · You are the recipient" : ""}
        </p>
      </header>

      {revokedArbitrator ? (
        <Banner tone="warning" title="You no longer hold the arbitrator role" className="mb-4">
          <span data-testid="arbitrator-revoked">You were named arbitrator, but the role was revoked, so you cannot rule. After the deadline anyone can apply the agreed timeout split.</span>
        </Banner>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
          <section className="rounded-2xl border border-border bg-card p-5 sm:p-6" data-testid="dispute-summary">
            <h2 className="mb-4 font-display text-h3">At stake</h2>
            <p><EthAmount wei={dispute.amount} size="lg" maxDecimals={18} /></p>
            {open ? <div className="mt-3"><Countdown label="Arbitrator can rule until" target={dispute.deadline} now={now} testId="dispute-deadline" /></div> : null}
            {dispute.status === "Resolved" ? (
              <dl className="mt-4 grid grid-cols-2 gap-4 text-body-sm" data-testid="dispute-result">
                <div><dt className="text-muted-foreground">Recipient received</dt><dd><EthAmount wei={dispute.recipientAmount} maxDecimals={18} /></dd></div>
                <div><dt className="text-muted-foreground">Funder received</dt><dd><EthAmount wei={dispute.amount - dispute.recipientAmount} maxDecimals={18} /></dd></div>
              </dl>
            ) : null}
            <div className="mt-4 rounded-lg bg-secondary p-3">
              <TimeoutSplitInfo amount={dispute.amount} bps={a.timeoutRecipientBps} />
              <p className="mt-1 text-caption text-muted-foreground">This split is fixed in the agreement. It applies only if the arbitrator does not rule before the deadline; rounding goes down for the recipient ({timeout.recipient.toString()} wei).</p>
            </div>
          </section>

          <section className="grid gap-3" data-testid="dispute-docs">
            <h2 className="font-display text-h3">Statements and evidence</h2>
            {idx ? (
              <>
                <EvidenceItem title="Dispute statement" uri={idx.reasonURI} hash={idx.reasonHash} submitter={idx.openedBy} timestamp={idx.openedAt} testId="dispute-reason" />
                {evidence.map((e) => (
                  <EvidenceItem key={e.id} title={`Evidence ${e.sequence + 1}`} uri={e.evidenceURI} hash={e.evidenceHash} submitter={e.party} timestamp={e.timestamp} />
                ))}
                {idx.status === "Resolved" && idx.rulingURI && idx.rulingHash ? (
                  <EvidenceItem title="Arbitrator ruling" uri={idx.rulingURI} hash={idx.rulingHash} submitter={idx.resolvedBy ?? undefined} timestamp={idx.resolvedAt ?? undefined} testId="dispute-ruling" />
                ) : null}
                {idx.status === "Resolved" && idx.byTimeout ? <p className="text-body-sm text-muted-foreground">Resolved by timeout. No ruling document exists.</p> : null}
              </>
            ) : (
              <div className="rounded-xl border border-border bg-card p-4 text-body-sm text-muted-foreground">
                <Info className="mr-2 inline size-4" aria-hidden />
                Documents come from the activity index, which has not reported this dispute yet. {dispute.evidenceCount} evidence item{dispute.evidenceCount === 1 ? "" : "s"} recorded on-chain.
              </div>
            )}
          </section>
        </div>

        <aside className="lg:sticky lg:top-24">
          <section className="rounded-2xl border border-border bg-card p-5 shadow-lg sm:p-6" data-testid="dispute-actions">
            <h2 className="mb-3 font-display text-h4">Your actions</h2>
            <div className="flex flex-wrap items-start gap-3">
              {actions.map((x) => <ActionControl key={x.id} snap={snap} action={x} />)}
            </div>
            {actions.length === 0 ? (
              <p className="text-body-sm text-muted-foreground" data-testid="no-dispute-actions">
                {!open ? "This dispute is resolved." : address ? "No actions are available to you on this dispute." : "Connect your wallet to see your actions."}
              </p>
            ) : null}
            <p className="mt-3 text-caption text-muted-foreground">Only the named arbitrator can rule. Anyone can apply the timeout split once the deadline has passed.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
