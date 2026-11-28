"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Gavel, ScrollText, SearchX } from "lucide-react";
import { cn } from "cn";
import { Banner } from "@/components/mx/banner";
import { Countdown } from "@/components/mx/countdown";
import { AddressChip } from "@/components/mx/address-chip";
import { EmptyState } from "@/components/mx/empty-state";
import { EthAmount } from "@/components/mx/eth-amount";
import { EvidenceItem, parseAgreementNote, useVerifiedDocument } from "@/components/mx/evidence-item";
import { HashChip } from "@/components/mx/hash-chip";
import { FundsBar, LifecycleTrack, MilestoneTrack } from "@/components/mx/progress-visuals";
import { ErrorState } from "@/components/mx/state-boundary";
import { StatusPill } from "@/components/mx/status-pill";
import { Timeline, type TimelineEvent } from "@/components/mx/timeline";
import { ActionControl } from "@/components/web3/actions";
import { ClaimControls } from "@/components/web3/claim-controls";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toActionContext, useAgreementSnapshot, useChainNow } from "@/hooks/use-agreement";
import { useAppChain } from "@/hooks/use-app-chain";
import { useIndexerQuery } from "@/hooks/use-indexer";
import { AGREEMENT_DETAIL, EVENTS_BY_AGREEMENT } from "@/graphql/queries";
import { IndexerError } from "@/graphql/client";
import { appChain } from "@/lib/chain";
import { availableActions, actionsFor, rolesOf, type AvailableAction } from "@/lib/domain/availability";
import { LEVEL1_EXPLANATION, APPROVER_IS_FUNDER_WARNING, APPROVER_OTHER_NOTE } from "@/lib/domain/copy";
import { readDocUri } from "@/lib/doc-store";
import { cidFromUri } from "@/lib/ipfs/verify";
import { qk } from "@/lib/query-keys";
import { formatTimestamp, formatWindow } from "@/lib/time";
import { scanAgreementEvents, type ChainEvent } from "@/lib/web3/logs";
import type { AgreementSnapshot, MilestoneOnChain } from "@/lib/web3/snapshot";
import type { z } from "zod";
import type * as S from "@/graphql/schemas";

type Detail = NonNullable<z.output<typeof S.agreementDetailResponse>["Agreement_by_pk"]>;
const ZERO_HASH = `0x${"0".repeat(64)}`;

export function AgreementSkeleton() {
  return (
    <div className="grid gap-6" role="status" aria-busy="true" aria-label="Loading agreement" data-testid="loading-skeleton">
      <Skeleton className="h-10 w-72" />
      <Skeleton className="h-28 w-full rounded-2xl" />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="grid gap-4"><Skeleton className="h-56 rounded-2xl" /><Skeleton className="h-56 rounded-2xl" /></div>
        <div className="grid gap-4"><Skeleton className="h-40 rounded-2xl" /><Skeleton className="h-48 rounded-2xl" /></div>
      </div>
    </div>
  );
}

function Section({ title, icon: Icon, children, className, testId }: { title: string; icon?: React.ComponentType<{ className?: string }>; children: React.ReactNode; className?: string; testId?: string }) {
  return (
    <section className={cn("rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6", className)} data-testid={testId}>
      <h2 className="mb-4 flex items-center gap-2 font-display text-h3">
        {Icon ? <Icon className="size-5 text-muted-foreground" aria-hidden /> : null}
        {title}
      </h2>
      {children}
    </section>
  );
}

function Party({ role, address, you, note }: { role: string; address: string; you: boolean; note?: string }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2.5 last:border-0 last:pb-0 first:pt-0">
      <div>
        <p className="text-body-sm font-medium">{role}</p>
        {note ? <p className="max-w-xs text-caption text-muted-foreground">{note}</p> : null}
      </div>
      <AddressChip address={address} isYou={you} />
    </li>
  );
}

type FallbackDocs = {
  evidence: Array<{ id: string; submissionCount: number; evidenceURI: string; evidenceHash: string; submitter: string; timestamp: bigint }>;
  rejections: Array<{ id: string; reasonURI: string; reasonHash: string; approver: string; timestamp: bigint }>;
  rulings: Array<{ disputeId: string; rulingURI: string; rulingHash: string; resolvedBy: string; resolvedAt: bigint }>;
};

/** Evidence, rejection and ruling links for one milestone, rebuilt from chain events when the indexer is unavailable. */
function fallbackDocs(events: ChainEvent[] | undefined, milestoneId: number): FallbackDocs {
  const out: FallbackDocs = { evidence: [], rejections: [], rulings: [] };
  for (const e of events ?? []) {
    const a = e.args;
    if (!a || Number(a.milestoneId) !== milestoneId) continue;
    if (e.type === "MilestoneSubmitted") {
      out.evidence.push({ id: e.id, submissionCount: Number(a.submissionCount), evidenceURI: String(a.evidenceURI), evidenceHash: String(a.evidenceHash), submitter: String(a.recipient), timestamp: e.timestamp });
    } else if (e.type === "MilestoneRejected") {
      out.rejections.push({ id: e.id, reasonURI: String(a.reasonURI), reasonHash: String(a.reasonHash), approver: String(a.approver), timestamp: e.timestamp });
    } else if (e.type === "DisputeResolved") {
      out.rulings.push({ disputeId: String(a.disputeId), rulingURI: String(a.rulingURI), rulingHash: String(a.rulingHash), resolvedBy: String(a.resolvedBy), resolvedAt: e.timestamp });
    }
  }
  return out;
}

function MilestoneCard({
  m, snap, detail, now, actions, title, you, chainEvents,
}: {
  m: MilestoneOnChain; snap: AgreementSnapshot; detail?: Detail; now: bigint | undefined; actions: AvailableAction[]; title: string; you: string | undefined; chainEvents?: ChainEvent[];
}) {
  const a = snap.agreement;
  const im = detail?.milestones.find((x) => x.milestoneId === m.id);
  const reviewEnd = m.lastActionAt + BigInt(a.reviewWindow);
  const disputeEnd = m.lastActionAt + BigInt(a.disputeWindow);
  const own = actionsFor(actions, "milestone", m.id);
  const fb = !detail ? fallbackDocs(chainEvents, m.id) : undefined;
  const evidence = im?.evidence ?? fb?.evidence ?? [];
  const rejections = im?.rejections ?? fb?.rejections ?? [];
  const dispute = snap.disputes.find((d) => d.milestoneId === m.id);
  const idxDispute = detail?.disputes.find((d) => d.milestone.milestoneId === m.id);
  return (
    <article className="rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-6" data-testid={`milestone-card-${m.id}`} data-status={m.status}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-caption font-medium tracking-wide text-muted-foreground uppercase">Milestone {m.id + 1}</p>
          <h3 className="font-display text-h3 break-words">{title}</h3>
        </div>
        <div className="flex items-center gap-3">
          <EthAmount wei={m.amount} maxDecimals={6} />
          <StatusPill kind="milestone" status={m.status} />
        </div>
      </div>

      <div className="mt-3 grid gap-1.5">
        {m.status === "Pending" || m.status === "Rejected" || m.status === "Submitted" ? <Countdown label="Due" target={m.dueDate} now={now} /> : null}
        {m.status === "Submitted" ? <Countdown label="Review window closes" target={reviewEnd} now={now} testId={`review-end-${m.id}`} /> : null}
        {m.status === "Rejected" ? <Countdown label="Dispute window closes" target={disputeEnd} now={now} /> : null}
        {m.status === "Submitted" && now !== undefined && now >= reviewEnd ? (
          <p className="text-body-sm text-muted-foreground">The review window has closed. Anyone can now release this milestone.</p>
        ) : m.status === "Submitted" ? (
          <p className="text-body-sm text-muted-foreground">After the window closes, anyone can release the funds to the recipient.</p>
        ) : null}
      </div>

      {m.status === "Submitted" || m.status === "Pending" || m.status === "Rejected" ? (
        <p className="mt-4 rounded-lg bg-secondary px-3 py-2 text-caption text-muted-foreground" data-testid="level1-note">{LEVEL1_EXPLANATION}</p>
      ) : null}

      {m.submissionCount > 0 || evidence.length > 0 ? (
        <div className="mt-5 grid gap-3" data-testid={`evidence-list-${m.id}`}>
          <h4 className="font-sans text-body font-semibold">Evidence</h4>
          {evidence.length > 0 ? (
            evidence.map((e) => (
              <EvidenceItem key={e.id} title={`Submission ${e.submissionCount}`} uri={e.evidenceURI} hash={e.evidenceHash} submitter={e.submitter} timestamp={e.timestamp} />
            ))
          ) : m.evidenceHash !== ZERO_HASH ? (
            <div className="rounded-xl border border-border p-4 text-body-sm">
              <p className="mb-2 text-muted-foreground">Latest committed hash (the document link comes from the activity index, which is not available).</p>
              <HashChip value={m.evidenceHash} />
            </div>
          ) : null}
          {rejections.map((r) => (
            <EvidenceItem key={r.id} title="Rejection reason" uri={r.reasonURI} hash={r.reasonHash} submitter={r.approver} timestamp={r.timestamp} />
          ))}
        </div>
      ) : null}

      {dispute ? (
        <div className="mt-5 rounded-xl border border-danger-border bg-danger-soft p-4 text-body-sm text-danger">
          <p className="flex items-center gap-2 font-medium"><Gavel className="size-4" aria-hidden /> Dispute #{dispute.id.toString()}: {dispute.status}{dispute.resolvedByTimeout ? " (by timeout)" : ""}</p>
          {dispute.status === "Resolved" ? (
            <p className="mt-1 text-foreground">Recipient received <EthAmount wei={dispute.recipientAmount} size="sm" maxDecimals={18} />, funder received <EthAmount wei={dispute.amount - dispute.recipientAmount} size="sm" maxDecimals={18} />.</p>
          ) : null}
          {idxDispute && idxDispute.status === "Resolved" && idxDispute.rulingURI && idxDispute.rulingHash ? (
            <div className="mt-3 text-foreground"><EvidenceItem title="Arbitrator ruling" uri={idxDispute.rulingURI} hash={idxDispute.rulingHash} submitter={idxDispute.resolvedBy ?? undefined} timestamp={idxDispute.resolvedAt ?? undefined} testId="ruling-document" /></div>
          ) : null}
          {!idxDispute && fb && dispute.status === "Resolved" && fb.rulings.find((r) => r.disputeId === dispute.id.toString() && r.rulingURI) ? (
            (() => {
              const r = fb.rulings.find((x) => x.disputeId === dispute.id.toString())!;
              return <div className="mt-3 text-foreground"><EvidenceItem title="Arbitrator ruling" uri={r.rulingURI} hash={r.rulingHash} submitter={r.resolvedBy} timestamp={r.resolvedAt} testId="ruling-document" /></div>;
            })()
          ) : null}
          <Link href={`/disputes/${dispute.id}`} className="mt-2 inline-block font-medium underline underline-offset-4" data-testid={`dispute-link-${m.id}`}>Open dispute page</Link>
        </div>
      ) : null}

      {own.filter((x) => x.scope === "milestone").length > 0 ? (
        <div className="mt-5 flex flex-wrap items-start gap-3 border-t border-border pt-4" data-testid={`milestone-actions-${m.id}`}>
          {own.filter((x) => x.scope === "milestone").map((x) => (
            <ActionControl key={`${x.id}-${m.id}`} snap={snap} action={x} />
          ))}
        </div>
      ) : you ? null : (
        <p className="mt-5 border-t border-border pt-4 text-body-sm text-muted-foreground">Connect your wallet to act on this milestone.</p>
      )}
    </article>
  );
}

export function AgreementPage({ id }: { id: string }) {
  const valid = /^\d{1,30}$/.test(id) && BigInt(id) > 0n;
  const searchParams = useSearchParams();
  const { address, publicClient } = useAppChain();
  const snapQ = useAgreementSnapshot(valid ? BigInt(id) : undefined);
  const snap = snapQ.data;
  const now = useChainNow(snap?.protocol.blockTimestamp, snapQ.dataUpdatedAt);

  const detailQ = useIndexerQuery(AGREEMENT_DETAIL, { id }, { enabled: valid, refetchInterval: 15_000 });
  const eventsQ = useIndexerQuery(EVENTS_BY_AGREEMENT, { agreementId: id, limit: 200, offset: 0 }, { enabled: valid, refetchInterval: 15_000 });
  const indexerDown = (detailQ.isError && detailQ.error instanceof IndexerError && detailQ.error.unavailable) || (eventsQ.isError && eventsQ.error instanceof IndexerError && eventsQ.error.unavailable);
  const fallbackEvents = useQuery({
    queryKey: qk.public("agreement-events-fallback", id),
    enabled: valid && !!publicClient && indexerDown && !!snap,
    queryFn: () => scanAgreementEvents(publicClient!, appChain.id, BigInt(id)),
  });
  const detail = detailQ.data?.Agreement_by_pk ?? undefined;

  // Off-chain description (metadata document): link from `?doc=` or this browser's memory; always hash-verified.
  const metadataHash = snap?.agreement.metadataHash;
  const hasMetadata = !!metadataHash && metadataHash !== ZERO_HASH;
  const docParam = searchParams.get("doc");
  const docUri = docParam && /^[A-Za-z0-9]+$/.test(docParam) ? `ipfs://${docParam}` : hasMetadata ? readDocUri(metadataHash!) : undefined;
  const docQ = useVerifiedDocument(hasMetadata ? docUri : undefined, hasMetadata ? metadataHash : undefined);
  const note = docQ.data?.status === "verified" ? parseAgreementNote(docQ.data.manifest?.note) : { milestones: [] as string[] };

  if (!valid) return <NotFound id={id} />;
  if (snapQ.isPending) return <AgreementSkeleton />;
  if (snapQ.isError) return <ErrorState title="Could not read this agreement from the chain" error={snapQ.error} onRetry={() => void snapQ.refetch()} retrying={snapQ.isFetching} />;
  if (!snap || now === undefined) return <NotFound id={id} />;

  const a = snap.agreement;
  const ctx = toActionContext(snap, address, now);
  const actions = availableActions(ctx);
  const roles = rolesOf(address, a);
  const agreementActions = actions.filter((x) => x.scope === "agreement");
  const disputeActions = actions.filter((x) => x.scope === "dispute");
  const approverIsFunder = a.approver.toLowerCase() === a.funder.toLowerCase();
  const indexerBehind = detail && detail.status !== a.status;
  const events: TimelineEvent[] =
    !indexerDown && eventsQ.data
      ? eventsQ.data.EventLog.map((e) => ({ id: e.id, type: e.type, actor: e.actor, txHash: e.txHash, blockNumber: e.blockNumber, timestamp: e.timestamp }))
      : (fallbackEvents.data?.items ?? []).map((e) => ({ id: e.id, type: e.type, actor: e.actor, txHash: e.txHash, blockNumber: e.blockNumber, timestamp: e.timestamp }));
  const title = note.title ?? `Agreement #${id}`;
  const accepted = a.status === "Accepted" || a.status === "Active" || a.status === "Completed";

  return (
    <div data-testid="agreement-page" data-status={a.status}>
      <Link href="/dashboard" className="mb-4 inline-flex min-h-11 items-center gap-1.5 text-body-sm text-muted-foreground underline-offset-4 hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> Dashboard
      </Link>

      <header className="mb-6">
        <p className="text-caption font-medium tracking-wide text-muted-foreground uppercase">Agreement #{id}</p>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-h2 break-words sm:text-h1" data-testid="agreement-title">{title}</h1>
          <StatusPill kind="agreement" status={a.status} />
        </div>
        {note.description ? <p className="mt-2 max-w-2xl text-lead text-muted-foreground">{note.description}</p> : null}
        <div className="mt-4 max-w-2xl"><LifecycleTrack status={a.status} accepted={accepted} funded={snap.account.funded > 0n} /></div>
        {roles.funder || roles.recipient || roles.approver || roles.arbitrator ? (
          <p className="mt-3 text-body-sm text-muted-foreground" data-testid="your-roles">
            You are the {(["funder", "recipient", "approver", "arbitrator"] as const).filter((r) => roles[r]).join(" and ")} on this agreement.
          </p>
        ) : null}
      </header>

      {indexerBehind ? (
        <Banner tone="info" title="Activity index is behind" className="mb-4">
          <span data-testid="indexer-disagrees">The index shows “{detail?.status}”. This page shows the chain value: {a.status}.</span>
        </Banner>
      ) : null}
      {indexerDown ? (
        <Banner tone="info" title="Limited view" className="mb-4">
          <span data-testid="agreement-limited-view">The activity index is unreachable. Terms, balances, actions, evidence links and the activity list are read directly from the chain.</span>
        </Banner>
      ) : null}
      {!snap.termsHashMatches ? (
        <Banner tone="danger" title="Terms hash mismatch" className="mb-4">The hash recomputed from the on-chain terms does not equal the stored hash.</Banner>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
          <Section title="Funds" icon={ScrollText} testId="funds-summary">
            <FundsBar funded={snap.account.funded} released={snap.account.released} refunded={snap.account.refunded} locked={snap.account.locked} />
            <div className="mt-4"><MilestoneTrack milestones={snap.milestones} /></div>
          </Section>

          <div className="grid grid-cols-[minmax(0,1fr)] gap-4" data-testid="milestones">
            <h2 className="font-display text-h3">Milestones</h2>
            {snap.milestones.map((m) => (
              <MilestoneCard key={m.id} m={m} snap={snap} detail={detail} now={now} actions={actions} you={address} chainEvents={indexerDown ? fallbackEvents.data?.items : undefined}
                title={note.milestones[m.id] || `Milestone ${m.id + 1}`} />
            ))}
          </div>

          <Section title="Activity" testId="activity">
            {events.length > 0 ? (
              <Timeline events={events} you={address} />
            ) : eventsQ.isPending && !indexerDown ? (
              <div className="grid gap-3"><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
            ) : (
              <EmptyState title="No activity to show yet" description="Events appear here once the activity index has processed them." />
            )}
          </Section>
        </div>

        <aside className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6 lg:sticky lg:top-24">
          <section
            className="z-30 rounded-2xl border border-border bg-card p-5 shadow-lg max-lg:sticky max-lg:bottom-3 sm:p-6"
            data-testid="action-panel"
            aria-label="Actions for this agreement"
          >
            <h2 className="mb-3 font-display text-h4">Your actions</h2>
            <div className="flex flex-wrap items-start gap-3">
              {agreementActions.map((x) => <ActionControl key={x.id} snap={snap} action={x} indexerTermsHash={detail?.termsHash} />)}
              {snap.claimable > 0n ? <ClaimControls agreementId={id} claimable={snap.claimable} /> : null}
              {disputeActions.map((x) => <ActionControl key={`${x.id}-${x.disputeId}`} snap={snap} action={x} />)}
            </div>
            {agreementActions.length === 0 && snap.claimable === 0n && disputeActions.length === 0 ? (
              <p className="text-body-sm text-muted-foreground" data-testid="no-actions">
                {address ? "Nothing needs your action on this agreement right now." : "Connect your wallet to see what you can do here."}
              </p>
            ) : null}
            <p className="mt-3 text-caption text-muted-foreground">Buttons mirror the rules for convenience. The contracts check every action again.</p>
          </section>

          <Section title="Parties" testId="parties">
            <ul>
              <Party role="Funder" address={a.funder} you={roles.funder} />
              <Party role="Recipient" address={a.recipient} you={roles.recipient} />
              <Party role="Approver" address={a.approver} you={roles.approver} note={approverIsFunder ? "Same as the funder" : undefined} />
              <Party role="Arbitrator" address={a.arbitrator} you={roles.arbitrator} />
            </ul>
            <p className="mt-4 rounded-lg bg-secondary p-3 text-caption text-muted-foreground" data-testid="level1-parties">
              {approverIsFunder ? APPROVER_IS_FUNDER_WARNING : APPROVER_OTHER_NOTE} {LEVEL1_EXPLANATION}
            </p>
          </Section>

          <Section title="Terms" testId="terms">
            <dl className="grid gap-3 text-body-sm">
              <div className="flex flex-wrap items-center justify-between gap-2"><dt className="text-muted-foreground">Total</dt><dd><EthAmount wei={a.totalAmount} maxDecimals={18} /></dd></div>
              <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">Activation deadline</dt><dd>{formatTimestamp(a.activationDeadline)}</dd></div>
              <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">Review window</dt><dd>{formatWindow(a.reviewWindow)}</dd></div>
              <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">Dispute window</dt><dd>{formatWindow(a.disputeWindow)}</dd></div>
              <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">Arbitration window</dt><dd>{formatWindow(a.arbitrationWindow)}</dd></div>
              <div className="flex flex-wrap items-center justify-between gap-2"><dt className="text-muted-foreground">Created</dt><dd>{formatTimestamp(a.createdAt)}</dd></div>
              <div className="flex flex-wrap items-center justify-between gap-2"><dt className="text-muted-foreground">Terms hash</dt><dd data-testid="terms-hash"><HashChip value={a.termsHash} /></dd></div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-muted-foreground">Description hash</dt>
                <dd>{hasMetadata ? <HashChip value={a.metadataHash} /> : <span className="text-muted-foreground">None</span>}</dd>
              </div>
            </dl>
            <p className="mt-3 text-body-sm" data-testid="timeout-split-terms">
              If an arbitrator does not rule in time, a disputed amount is split <strong>{a.timeoutRecipientBps / 100}%</strong> to the recipient and <strong>{(10_000 - a.timeoutRecipientBps) / 100}%</strong> to the funder.
            </p>
            {hasMetadata && docUri && cidFromUri(docUri) ? (
              <div className="mt-4"><EvidenceItem title="Agreement description" uri={docUri} hash={a.metadataHash} /></div>
            ) : hasMetadata ? (
              <p className="mt-4 text-caption text-muted-foreground">The description document link is not stored on-chain. Open the link the funder shared (it carries the document id) to see and verify it.</p>
            ) : null}
          </Section>
        </aside>
      </div>
    </div>
  );
}

export function NotFound({ id }: { id: string }) {
  return (
    <div data-testid="not-found">
      <EmptyState icon={SearchX} title={`Agreement #${id} does not exist`} description="Check the link. Agreement numbers start at 1 and are assigned when an agreement is created.">
        <Link href="/dashboard" className={buttonVariants()}>Back to dashboard</Link>
      </EmptyState>
    </div>
  );
}
