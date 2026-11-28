"use client";

import * as React from "react";
import Link from "next/link";
import { useQueries } from "@tanstack/react-query";
import { Gavel } from "lucide-react";
import { Banner } from "@/components/mx/banner";
import { Countdown } from "@/components/mx/countdown";
import { EmptyState } from "@/components/mx/empty-state";
import { EthAmount } from "@/components/mx/eth-amount";
import { ListSkeleton, PageHeader, StateBoundary } from "@/components/mx/state-boundary";
import { StatusPill } from "@/components/mx/status-pill";
import { ConnectPrompt } from "@/components/web3/connect-prompt";
import { DISPUTES_BY_PARTICIPANT, DISPUTES_FOR_ARBITRATOR, lcAddress } from "@/graphql/queries";
import { agreementQueryOptions, useChainNow, useProtocol } from "@/hooks/use-agreement";
import { useAppChain } from "@/hooks/use-app-chain";
import { useMyAgreements } from "@/hooks/use-dashboard";
import { useIndexerQuery } from "@/hooks/use-indexer";
import { rolesOf } from "@/lib/domain/availability";
import type { DisputeStatusName } from "@/lib/status";

type Row = {
  id: string;
  agreementId: string;
  milestoneId: number;
  status: DisputeStatusName;
  deadline: bigint;
  amount: bigint;
  roles: string[];
};

/** `/disputes`: disputes involving the account as funder, recipient or arbitrator (AC-WEB-13). */
export function DisputesPage() {
  const { address, connected, publicClient } = useAppChain();
  const lc = address ? lcAddress(address) : "";
  const protocol = useProtocol();
  const now = useChainNow(protocol.data?.blockTimestamp, protocol.dataUpdatedAt);

  const asParty = useIndexerQuery(DISPUTES_BY_PARTICIPANT, { address: lc, limit: 100, offset: 0 }, { enabled: connected, account: address });
  const asArb = useIndexerQuery(DISPUTES_FOR_ARBITRATOR, { arbitrator: lc, statuses: ["Open", "Resolved"], limit: 100, offset: 0 }, { enabled: connected, account: address });
  const indexerDown = (asParty.isError || asArb.isError) && [asParty.error, asArb.error].some((e) => (e as { unavailable?: boolean } | null)?.unavailable);

  // Degraded mode: derive disputes from on-chain snapshots of the agreements found by the chain scan.
  const list = useMyAgreements();
  const snaps = useQueries({ queries: indexerDown ? list.items.map((i) => agreementQueryOptions(publicClient, address, BigInt(i.id))) : [] });

  let rows: Row[] = [];
  if (!indexerDown) {
    const map = new Map<string, Row>();
    for (const d of [...(asParty.data?.Dispute ?? []), ...(asArb.data?.Dispute ?? [])]) {
      const roles = Object.entries(rolesOf(address, d.agreement)).filter(([, v]) => v).map(([k]) => k);
      map.set(d.id, {
        id: d.id, agreementId: d.agreement.id, milestoneId: d.milestone.milestoneId,
        status: d.status === "Open" ? "Open" : d.byTimeout ? "ResolvedByTimeout" : "Resolved",
        deadline: d.deadline, amount: d.amount, roles,
      });
    }
    rows = [...map.values()];
  } else {
    for (const q of snaps) {
      const s = q.data;
      if (!s) continue;
      for (const d of s.disputes) {
        rows.push({
          id: d.id.toString(), agreementId: s.agreement.id.toString(), milestoneId: d.milestoneId,
          status: d.status === "Open" ? "Open" : d.resolvedByTimeout ? "ResolvedByTimeout" : "Resolved",
          deadline: d.deadline, amount: d.amount,
          roles: Object.entries(rolesOf(address, s.agreement)).filter(([, v]) => v).map(([k]) => k),
        });
      }
    }
  }
  rows.sort((a, b) => (a.status === "Open" ? 0 : 1) - (b.status === "Open" ? 0 : 1) || Number(BigInt(b.id) - BigInt(a.id)));

  const pending = indexerDown ? list.isPending : asParty.isPending || asArb.isPending;
  const error = indexerDown ? list.error : (asParty.error ?? asArb.error);
  const isError = indexerDown ? list.isError : asParty.isError || asArb.isError;

  return (
    <div data-testid="disputes-page">
      <PageHeader eyebrow="Arbitration" title="Disputes" lead="Disputes where you are the funder, the recipient or the named arbitrator. Open disputes come first." />
      {!connected ? (
        <ConnectPrompt />
      ) : (
        <>
          {indexerDown ? <Banner tone="info" title="Limited view" className="mb-4">Built from direct chain reads because the activity index is unreachable.</Banner> : null}
          <StateBoundary
            isPending={pending}
            isError={isError}
            error={error}
            onRetry={() => { void asParty.refetch(); void asArb.refetch(); list.refetch(); }}
            isEmpty={rows.length === 0}
            loading={<ListSkeleton rows={2} />}
            empty={<EmptyState icon={Gavel} title="No disputes" description="A dispute starts when a funder challenges a submission or a recipient challenges a rejection, from the milestone card." />}
          >
            <ul className="grid gap-4" data-testid="dispute-list">
              {rows.map((r) => (
                <li key={r.id} className="relative rounded-2xl border border-border bg-card p-5 shadow-xs transition-shadow hover:shadow-md" data-testid="dispute-row" data-dispute-id={r.id}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display text-h3">
                        <Link href={`/disputes/${r.id}`} className="rounded-sm after:absolute after:inset-0 after:content-['']" data-testid={`open-dispute-${r.id}`}>Dispute #{r.id}</Link>
                      </h3>
                      <p className="text-body-sm text-muted-foreground">Agreement #{r.agreementId}, milestone {r.milestoneId + 1} {r.roles.length ? `· you: ${r.roles.join(", ")}` : ""}</p>
                    </div>
                    <StatusPill kind="dispute" status={r.status} />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
                    <span className="text-body-sm">At stake <EthAmount wei={r.amount} size="sm" maxDecimals={18} /></span>
                    {r.status === "Open" ? <Countdown label="Arbitrator deadline" target={r.deadline} now={now} /> : null}
                  </div>
                </li>
              ))}
            </ul>
          </StateBoundary>
        </>
      )}
    </div>
  );
}
