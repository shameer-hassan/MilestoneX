"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { AddressChip } from "@/components/mx/address-chip";
import { Banner } from "@/components/mx/banner";
import { ClientOnly } from "@/components/mx/client-only";
import { Countdown } from "@/components/mx/countdown";
import { EmptyState } from "@/components/mx/empty-state";
import { FormField } from "@/components/mx/form-field";
import { ListSkeleton, PageHeader } from "@/components/mx/state-boundary";
import { ConnectPrompt } from "@/components/web3/connect-prompt";
import { TxDialog } from "@/components/web3/tx-dialog";
import { Input } from "@/components/ui/input";
import { useAdminRoles, useApprovedArbitrators, usePauseTimes, type ArbitratorRow } from "@/hooks/use-admin";
import { useChainNow, useProtocol } from "@/hooks/use-agreement";
import { useAppChain } from "@/hooks/use-app-chain";
import { useIndexerHealth } from "@/hooks/use-indexer";
import { ARBITRATOR_ROLE, MAX_PAUSE_DURATION, REVOKE_WARNING, pauseView, validateArbitratorInput } from "@/lib/domain/admin";
import { formatTimestamp } from "@/lib/time";

/**
 * Governance admin portal (D6). No contract change: it calls the existing `grantRole`/`revokeRole`/`pause`/`unpause`.
 * Who may write is decided by on-chain `hasRole` reads only (XR-1); the contract still enforces every role.
 */
export function AdminPage() {
  return (
    <ClientOnly fallback={<ListSkeleton rows={2} />}>
      <AdminBody />
    </ClientOnly>
  );
}

function AdminBody() {
  const { connected } = useAppChain();
  const roles = useAdminRoles();
  return (
    <div data-testid="admin-page" data-access={roles.hasAny ? "admin" : "read-only"}>
      <PageHeader
        eyebrow="Governance"
        title="Admin"
        lead="Approve or remove arbitrators and use the emergency pause. Permissions come from your wallet's on-chain roles; the contract enforces them on every transaction."
      />
      <Banner tone="success" title="Signed in" className="mb-6">
        <span data-testid="admin-signed-in">Signed in. To make changes, connect the wallet that holds the admin role (Account 1).</span>
      </Banner>
      {!connected ? (
        <div className="mb-6">
          <ConnectPrompt description="Connect a wallet to see whether it holds a governance role. The approved arbitrator list below is public." />
        </div>
      ) : roles.isPending ? (
        <ListSkeleton rows={2} />
      ) : !roles.hasAny ? (
        <Banner tone="info" title="Read-only view" className="mb-6">
          <span data-testid="admin-readonly">
            Only the platform admin can manage arbitrators: wallets holding the arbitrator manager role approve and remove arbitrators, and the pauser role controls the emergency pause.
            Your connected wallet holds neither role. Ask the platform admin to approve an arbitrator address.
          </span>
        </Banner>
      ) : null}
      <div className="grid gap-8">
        <ArbitratorsSection canManage={roles.canManageArbitrators} />
        {roles.canPause ? <PauseSection /> : null}
      </div>
    </div>
  );
}

function ArbitratorsSection({ canManage }: { canManage: boolean }) {
  const { address } = useAppChain();
  const list = useApprovedArbitrators();
  const health = useIndexerHealth();
  const params = useSearchParams();
  const [input, setInput] = React.useState(() => params.get("approve") ?? "");
  const approvedIds = list.rows.filter((r) => r.onChain !== false).map((r) => r.id);
  const v = validateArbitratorInput(input, { approved: approvedIds, connected: address });

  return (
    <section aria-labelledby="arb-h" className="grid gap-4" data-testid="admin-arbitrators">
      <h2 id="arb-h" className="font-display text-h3">Approved arbitrators</h2>
      {list.limitedView ? (
        <Banner tone="info" title="Limited view">
          <span data-testid="admin-limited-view">
            The activity index is unreachable, so this list is rebuilt from chain events{list.truncated ? " (older history was not scanned)" : ""}. Each entry is still checked on-chain.
          </span>
        </Banner>
      ) : null}
      {health.awaitingTx ? (
        <Banner tone="info" title="Indexing your change">
          <span data-testid="admin-list-lag">
            Your transaction is confirmed on-chain. The list comes from the index and may take a few seconds to catch up; the on-chain check next to each address is always current.
          </span>
        </Banner>
      ) : null}

      {canManage ? (
        <div className="grid gap-3 rounded-2xl border border-border bg-card p-5" data-testid="admin-approve-form">
          <FormField
            label="Approve arbitrator"
            hint="The address can then be named as arbitrator in new agreements."
            error={v.status === "invalid" ? v.message : undefined}
          >
            {(p) => (
              <Input
                {...p}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="0x…"
                autoComplete="off"
                spellCheck={false}
                className="font-mono"
                data-testid="admin-approve-input"
              />
            )}
          </FormField>
          {v.status === "valid" && v.alreadyApproved ? (
            <Banner tone="warning" title="Already approved">
              <span data-testid="admin-already-approved">This address already holds the arbitrator role.</span>
            </Banner>
          ) : null}
          {v.status === "valid" && v.isSelf ? (
            <Banner tone="warning" title="This is your own wallet">
              <span data-testid="admin-self-warning">
                You are approving the wallet you are connected with. That is allowed, but an arbitrator is meant to be an independent party.
              </span>
            </Banner>
          ) : null}
          <div>
            <TxDialog
              testId="admin-approve"
              label="Approve arbitrator"
              title="Approve arbitrator"
              description="Grants the arbitrator role on-chain."
              canSubmit={v.status === "valid" && !v.alreadyApproved}
              disabledReason={v.status !== "valid" ? "Enter a valid address first." : v.alreadyApproved ? "This address is already approved." : undefined}
              successMessage="Arbitrator approved"
              buildRequest={async () => {
                if (v.status !== "valid") throw new Error("Enter a valid address");
                return { contract: "governance", functionName: "grantRole", args: [ARBITRATOR_ROLE, v.address], label: "Approve arbitrator" };
              }}
            >
              {v.status === "valid" ? <code className="break-all font-mono text-body-sm" data-testid="admin-approve-address">{v.address}</code> : null}
            </TxDialog>
          </div>
        </div>
      ) : null}

      {list.isPending ? (
        <ListSkeleton rows={2} />
      ) : list.isError ? (
        <Banner tone="warning" title="Could not load the list">
          <span data-testid="admin-list-error">Neither the index nor the chain scan answered. Reload to try again.</span>
        </Banner>
      ) : list.rows.length === 0 ? (
        <EmptyState icon={ShieldAlert} title="No approved arbitrators" description="Nobody holds the arbitrator role yet." />
      ) : (
        <ul className="grid gap-3" data-testid="admin-arbitrator-list">
          {list.rows.map((r) => (
            <ArbitratorItem key={r.id} row={r} canManage={canManage} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ArbitratorItem({ row, canManage }: { row: ArbitratorRow; canManage: boolean }) {
  const state = row.onChain === undefined ? "checking" : row.onChain ? "approved" : "not-approved";
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4" data-testid="admin-arbitrator-row" data-address={row.id}>
      <div className="grid gap-1">
        <AddressChip address={row.id} />
        <p className="text-caption text-muted-foreground">{row.grantedAt ? `Approved ${formatTimestamp(row.grantedAt)}` : "Approval date unknown"}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center gap-1.5 text-body-sm" data-testid={`admin-verify-${row.id}`} data-state={state}>
          <ShieldCheck className="size-4" aria-hidden />
          {state === "checking" ? "Checking on-chain…" : state === "approved" ? "Verified on-chain" : "Not approved on-chain (list is behind)"}
        </span>
        {canManage && state !== "not-approved" ? (
          <TxDialog
            testId={`admin-remove-${row.id}`}
            label="Remove"
            variant="outline"
            title="Remove arbitrator?"
            description={REVOKE_WARNING}
            confirmLabel="Remove arbitrator"
            disabledReason={state === "checking" ? "Checking on-chain status…" : undefined}
            successMessage="Arbitrator removed"
            buildRequest={async () => ({ contract: "governance", functionName: "revokeRole", args: [ARBITRATOR_ROLE, row.id], label: "Remove arbitrator" })}
          >
            <code className="break-all font-mono text-body-sm">{row.id}</code>
          </TxDialog>
        ) : null}
      </div>
    </li>
  );
}

function PauseSection() {
  const protocol = useProtocol();
  const times = usePauseTimes();
  const now = useChainNow(protocol.data?.blockTimestamp, protocol.dataUpdatedAt);
  const view =
    protocol.data && times.data
      ? pauseView({ paused: protocol.data.paused, pausedAt: times.data.pausedAt, effectiveUnpauseTime: times.data.effectiveUnpauseTime, now })
      : undefined;
  const days = Number(MAX_PAUSE_DURATION / 86_400n);
  return (
    <section aria-labelledby="pause-h" className="grid gap-4 rounded-2xl border border-border bg-card p-5" data-testid="admin-pause">
      <h2 id="pause-h" className="font-display text-h3">Protocol pause</h2>
      <p className="text-body-sm text-muted-foreground">
        A pause stops new activity but never blocks withdrawals. It lifts automatically after {days} days. After it ends there is a one-day cooldown before the next pause and a one-day grace period before timeout actions resume.
      </p>
      {!view ? (
        <ListSkeleton rows={1} />
      ) : (
        <>
          <p className="text-body font-medium" data-testid="admin-pause-state" data-paused={view.paused ? "true" : "false"}>
            {view.paused ? "The protocol is paused." : "The protocol is running normally."}
          </p>
          {view.paused && view.expiresAt ? <Countdown label="Pause lifts automatically at" target={view.expiresAt} now={now} testId="admin-pause-expiry" /> : null}
          {view.cooldownUntil ? <Countdown label="Next pause allowed from" target={view.cooldownUntil} now={now} testId="admin-pause-cooldown" /> : null}
          <div className="flex flex-wrap items-start gap-3">
            <TxDialog
              testId="admin-pause-btn"
              label="Pause protocol"
              variant="destructive"
              title="Pause the protocol?"
              description={`Every action except claims stops until you unpause or ${days} days pass. Use it only for emergencies.`}
              confirmLabel="Pause protocol"
              disabledReason={view.canPauseNow ? undefined : view.paused ? "The protocol is already paused." : `Cooldown active until ${formatTimestamp(view.cooldownUntil ?? 0n)}.`}
              successMessage="Protocol paused"
              buildRequest={async () => ({ contract: "governance", functionName: "pause", label: "Pause protocol" })}
            />
            <TxDialog
              testId="admin-unpause-btn"
              label="Unpause protocol"
              variant="outline"
              title="Unpause the protocol?"
              description="Normal actions resume now. Timeout actions stay blocked for a one-day grace period."
              confirmLabel="Unpause protocol"
              disabledReason={view.canUnpauseNow ? undefined : "The protocol is not paused."}
              successMessage="Protocol unpaused"
              buildRequest={async () => ({ contract: "governance", functionName: "unpause", label: "Unpause protocol" })}
            />
          </div>
        </>
      )}
    </section>
  );
}
