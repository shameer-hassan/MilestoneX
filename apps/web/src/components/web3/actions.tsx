"use client";

import * as React from "react";
import { formatEther } from "viem";
import { Banner } from "@/components/mx/banner";
import { EthAmount } from "@/components/mx/eth-amount";
import { FormField } from "@/components/mx/form-field";
import { HashChip } from "@/components/mx/hash-chip";
import { Input } from "@/components/ui/input";
import { TxDialog } from "@/components/web3/tx-dialog";
import { useDocumentFields } from "@/components/web3/document-fields";
import { parseEthAmount } from "@/lib/domain/create-schema";
import type { AvailableAction } from "@/lib/domain/availability";
import { amountToPercent, percentOfAmount, rulingSplit, timeoutSplit } from "@/lib/domain/split";
import type { AgreementSnapshot } from "@/lib/web3/snapshot";
import type { TxRequest } from "@/hooks/use-tx";

type Common = { snap: AgreementSnapshot; action: AvailableAction; indexerTermsHash?: string };

const reasonOf = (a: AvailableAction) => (a.enabled ? undefined : (a.reason ?? "Not available right now."));

function AcceptAction({ snap, action, indexerTermsHash }: Common) {
  const [reviewed, setReviewed] = React.useState(false);
  const id = snap.agreement.id;
  const indexerMismatch = !!indexerTermsHash && indexerTermsHash.toLowerCase() !== snap.agreement.termsHash.toLowerCase();
  const chainMismatch = !snap.termsHashMatches;
  return (
    <TxDialog
      testId="action-accept"
      label={action.label}
      title={`Accept agreement #${id}`}
      description="Your acceptance is bound to the exact terms hash below. If any term changed, the contract rejects it."
      disabledReason={reasonOf(action)}
      canSubmit={reviewed && !chainMismatch}
      buildRequest={async (): Promise<TxRequest> => ({
        contract: "registry", functionName: "acceptAgreement", args: [id, snap.agreement.termsHash],
        label: `Accept agreement #${id}`, agreementId: id.toString(),
      })}
    >
      <div className="grid gap-2 rounded-lg bg-secondary p-3 text-body-sm">
        <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-muted-foreground">Total</span><EthAmount wei={snap.agreement.totalAmount} maxDecimals={6} /></div>
        <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-muted-foreground">Milestones</span><span>{snap.agreement.milestoneCount}</span></div>
        <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-muted-foreground">Terms hash</span><HashChip value={snap.agreement.termsHash} /></div>
      </div>
      {chainMismatch ? (
        <Banner tone="danger" title="Terms hash mismatch">
          The hash recomputed from the on-chain terms does not equal the stored hash. Do not accept this agreement.
        </Banner>
      ) : (
        <p className="text-body-sm text-success" data-testid="terms-hash-ok">The terms hash was recomputed from the on-chain terms and matches.</p>
      )}
      {indexerMismatch ? (
        <Banner tone="warning" title="The indexer shows different terms">
          The activity index reports another terms hash. The chain value above is the one you are accepting.
        </Banner>
      ) : null}
      <label className="flex min-h-11 cursor-pointer items-start gap-3 text-body-sm">
        <input type="checkbox" className="mt-1 size-4 accent-[var(--mx-brown)]" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} data-testid="action-accept-reviewed" />
        <span>I have reviewed the terms, parties, amounts and deadlines of this agreement.</span>
      </label>
    </TxDialog>
  );
}

function FundAction({ snap, action }: Common) {
  const id = snap.agreement.id;
  // The amount is read from the chain, never from user input (AC-WEB-10, WEB-T42).
  const total = snap.agreement.totalAmount;
  return (
    <TxDialog
      testId="action-fund"
      label={action.label}
      title={`Fund agreement #${id}`}
      description="You deposit the full amount into the escrow contract. It is released only by the agreement rules."
      disabledReason={reasonOf(action)}
      buildRequest={async (): Promise<TxRequest> => ({
        contract: "escrow", functionName: "fund", args: [id], value: total,
        label: `Fund agreement #${id}`, agreementId: id.toString(),
      })}
    >
      <div className="rounded-lg bg-secondary p-4 text-center">
        <p className="text-body-sm text-muted-foreground">Exact amount to deposit</p>
        <p data-testid="fund-amount"><EthAmount wei={total} size="lg" maxDecimals={18} /></p>
        <p className="mt-1 text-caption text-muted-foreground">Read from the contract. It cannot be edited.</p>
      </div>
    </TxDialog>
  );
}

function SimpleAction({ testId, action, title, description, confirmLabel, variant, request, snap }: {
  testId: string; action: AvailableAction; title: string; description: string; confirmLabel?: string;
  variant?: "default" | "destructive" | "outline"; request: TxRequest; snap?: AgreementSnapshot;
}) {
  void snap;
  return (
    <TxDialog
      testId={testId}
      label={action.label}
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      variant={variant}
      disabledReason={reasonOf(action)}
      buildRequest={async () => request}
    />
  );
}

/** Submit / resubmit evidence, reject with reason, open dispute: all follow upload -> hash -> transaction. */
function DocumentAction({ snap, action, kind, contract, functionName, argsFor, title, description, notelabelprop, variant, extra }: Common & {
  kind: "evidence" | "reason" | "dispute-evidence" | "ruling";
  contract: "escrow" | "resolver";
  functionName: string;
  argsFor: (hash: `0x${string}`, uri: string) => unknown[];
  title: string; description: string; notelabelprop: string;
  variant?: "default" | "destructive" | "outline";
  extra?: { canSubmit?: boolean; children?: React.ReactNode; confirmLabel?: string; label?: string };
}) {
  const id = snap.agreement.id.toString();
  const mid = action.milestoneId;
  const testId = action.disputeId !== undefined ? `action-${action.id}-${action.disputeId}` : mid !== undefined ? `action-${action.id}-${mid}` : `action-${action.id}`;
  const doc = useDocumentFields({ kind, agreementId: id, milestoneId: mid?.toString(), notelabelprop, testId });
  return (
    <TxDialog
      testId={testId}
      label={action.label}
      title={title}
      description={description}
      variant={variant}
      confirmLabel={extra?.confirmLabel}
      disabledReason={reasonOf(action)}
      canSubmit={doc.valid && (extra?.canSubmit ?? true)}
      buildRequest={async (): Promise<TxRequest> => {
        const up = await doc.upload(); // nonce -> wallet signature -> pin -> local hash check
        return { contract, functionName, args: argsFor(up.hash, up.uri), label: `${action.label}, agreement #${id}`, agreementId: id };
      }}
      onConfirmed={() => doc.reset()}
    >
      {extra?.children}
      {doc.fields}
    </TxDialog>
  );
}

function RulingAction({ snap, action }: Common) {
  const d = snap.disputes.find((x) => x.id === action.disputeId);
  const amount = d?.amount ?? 0n;
  const [recipient, setRecipient] = React.useState<bigint>(amount / 2n);
  const [typed, setTyped] = React.useState<string | undefined>();
  const split = rulingSplit(amount, recipient);
  const typedParsed = typed !== undefined ? parseEthAmount(typed) : undefined;
  const typedError = typed !== undefined && (typedParsed === undefined || typedParsed > amount) ? `Enter an amount from 0 to ${formatEther(amount)} ETH` : undefined;
  const timeout = timeoutSplit(amount, snap.agreement.timeoutRecipientBps);
  return (
    <DocumentAction
      snap={snap}
      action={action}
      kind="ruling"
      contract="resolver"
      functionName="resolveDispute"
      argsFor={(hash, uri) => [action.disputeId, split.recipient, hash, uri]}
      title={`Rule on dispute #${action.disputeId}`}
      description="Decide how the disputed amount is split. Your written ruling is stored on IPFS and its hash is recorded on-chain."
      notelabelprop="Ruling (reasoning)"
      extra={{
        canSubmit: split.valid && !typedError,
        confirmLabel: "Submit ruling",
        children: (
          <div className="grid gap-4 rounded-xl border border-border bg-secondary/60 p-4" data-testid="ruling-form">
            <label className="grid gap-2 text-body-sm font-medium">
              <span>Share to recipient: {amountToPercent(amount, split.recipient)}%</span>
              <input
                type="range" min={0} max={100} step={1}
                value={amountToPercent(amount, split.recipient)}
                onChange={(e) => { setTyped(undefined); setRecipient(percentOfAmount(amount, Number(e.target.value))); }}
                className="h-11 w-full accent-[var(--mx-brown)]" data-testid="ruling-slider"
              />
            </label>
            <FormField label="Exact recipient amount (ETH)" error={typedError}>
              {(p) => (
                <Input {...p} inputMode="decimal" data-testid="ruling-amount"
                  value={typed ?? formatEther(split.recipient)}
                  onChange={(e) => { setTyped(e.target.value); const w = parseEthAmount(e.target.value); if (w !== undefined && w <= amount) setRecipient(w); }} />
              )}
            </FormField>
            <dl className="grid grid-cols-2 gap-3 text-body-sm">
              <div><dt className="text-muted-foreground">Recipient receives</dt><dd data-testid="ruling-recipient"><EthAmount wei={split.recipient} maxDecimals={18} /></dd></div>
              <div><dt className="text-muted-foreground">Funder receives</dt><dd data-testid="ruling-funder"><EthAmount wei={split.funder} maxDecimals={18} /></dd></div>
            </dl>
            <p className="text-caption text-muted-foreground">
              If you do not rule before the deadline, anyone can apply the agreed timeout split: {formatEther(timeout.recipient)} ETH to the recipient.
            </p>
          </div>
        ),
      }}
    />
  );
}

export function TimeoutSplitInfo({ amount, bps }: { amount: bigint; bps: number }) {
  const s = timeoutSplit(amount, bps);
  return (
    <p className="text-body-sm" data-testid="timeout-split">
      Agreed timeout split: <strong>{bps / 100}%</strong> to the recipient (<EthAmount wei={s.recipient} size="sm" maxDecimals={18} />) and the remainder (<EthAmount wei={s.funder} size="sm" maxDecimals={18} />) to the funder.
    </p>
  );
}

/** One component per action id. The contracts enforce every rule again; this only mirrors them (AC-WEB-16). */
export function ActionControl({ snap, action, indexerTermsHash }: Common) {
  const id = snap.agreement.id;
  const idStr = id.toString();
  const mid = action.milestoneId;
  const common = { snap, action, indexerTermsHash };
  const ms = (name: string, args: unknown[]): TxRequest => ({ contract: "escrow", functionName: name, args, label: `${action.label}, agreement #${idStr}`, agreementId: idStr });
  switch (action.id) {
    case "accept": return <AcceptAction {...common} />;
    case "fund": return <FundAction {...common} />;
    case "cancel":
      return <SimpleAction testId="action-cancel" action={action} snap={snap} variant="outline" title={`Cancel agreement #${idStr}`} description="The agreement is cancelled for everyone. If it was funded, the deposit becomes refundable to the funder."
        confirmLabel="Cancel agreement" request={{ contract: "registry", functionName: "cancelAgreement", args: [id], label: `Cancel agreement #${idStr}`, agreementId: idStr }} />;
    case "decline":
      return <SimpleAction testId="action-decline" action={action} snap={snap} variant="outline" title={`Decline agreement #${idStr}`} description="The agreement is cancelled. Any deposit becomes refundable to the funder."
        confirmLabel="Decline agreement" request={{ contract: "registry", functionName: "cancelAgreement", args: [id], label: `Decline agreement #${idStr}`, agreementId: idStr }} />;
    case "expire":
      return <SimpleAction testId="action-expire" action={action} snap={snap} variant="outline" title={`Expire agreement #${idStr}`} description="The activation deadline passed without both sides completing. Anyone can close it."
        request={{ contract: "registry", functionName: "expireAgreement", args: [id], label: `Expire agreement #${idStr}`, agreementId: idStr }} />;
    case "refundCancelled":
      return <SimpleAction testId="action-refund" action={action} snap={snap} title={`Refund deposit, agreement #${idStr}`} description="Credits the deposit back to the funder, who can then claim it."
        request={ms("refundCancelledAgreement", [id])} />;
    case "approve":
      return <SimpleAction testId={`action-approve-${mid}`} action={action} snap={snap} title={`Approve milestone ${(mid ?? 0) + 1}`} description="You confirm the delivered work. The amount becomes claimable by the recipient."
        request={ms("approveMilestone", [id, BigInt(mid ?? 0)])} />;
    case "autoApprove":
      return <SimpleAction testId={`action-autoApprove-${mid}`} action={action} snap={snap} variant="outline" title={`Release milestone ${(mid ?? 0) + 1}`} description="The review window passed without a decision. Approval now happens automatically and the recipient can claim."
        request={ms("approveAfterReviewTimeout", [id, BigInt(mid ?? 0)])} />;
    case "reclaim":
      return <SimpleAction testId={`action-reclaim-${mid}`} action={action} snap={snap} variant="outline" title={`Reclaim milestone ${(mid ?? 0) + 1}`} description="The due date passed without an accepted delivery. The milestone amount is credited back to you."
        request={ms("reclaimExpiredMilestone", [id, BigInt(mid ?? 0)])} />;
    case "submit":
    case "resubmit":
      return <DocumentAction {...common} kind="evidence" contract="escrow" functionName="submitMilestone"
        argsFor={(hash, uri) => [id, BigInt(mid ?? 0), hash, uri]} title={`${action.label}, milestone ${(mid ?? 0) + 1}`}
        description="Upload proof of delivery. The file goes to public IPFS; only its hash and link are recorded on-chain." notelabelprop="Describe the delivered work" />;
    case "reject":
      return <DocumentAction {...common} variant="destructive" kind="reason" contract="escrow" functionName="rejectMilestone"
        argsFor={(hash, uri) => [id, BigInt(mid ?? 0), hash, uri]} title={`Reject milestone ${(mid ?? 0) + 1}`}
        description="Explain what is missing. The recipient can resubmit before the due date or open a dispute." notelabelprop="Reason for rejection" />;
    case "dispute":
      return <DocumentAction {...common} variant="destructive" kind="evidence" contract="resolver" functionName="openDispute"
        argsFor={(hash, uri) => [id, BigInt(mid ?? 0), hash, uri]} title={`Open a dispute, milestone ${(mid ?? 0) + 1}`}
        description="The named arbitrator will decide how the milestone amount is split. State your case; it becomes public."
        notelabelprop="Your statement" />;
    case "addEvidence":
      return <DocumentAction {...common} kind="dispute-evidence" contract="resolver" functionName="submitDisputeEvidence"
        argsFor={(hash, uri) => [action.disputeId, hash, uri]} title={`Add evidence to dispute #${action.disputeId}`}
        description="Evidence is public and visible to the arbitrator." notelabelprop="Evidence description" />;
    case "resolve": return <RulingAction {...common} />;
    case "resolveByTimeout":
      return <SimpleAction testId={`action-resolveByTimeout-${action.disputeId}`} action={action} snap={snap} variant="outline" title={`Apply timeout split, dispute #${action.disputeId}`}
        description="The arbitrator did not rule in time. The pre-agreed split is applied."
        request={{ contract: "resolver", functionName: "resolveByTimeout", args: [action.disputeId], label: `Apply timeout split, dispute #${action.disputeId}`, agreementId: idStr }} />;
    case "claim": return null; // rendered by <ClaimControls/>
    default: return null;
  }
}

