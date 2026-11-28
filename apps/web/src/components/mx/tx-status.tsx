import { AlertTriangle, CheckCircle2, Clock, ExternalLink, Loader2, PenLine, Repeat2, ShieldAlert, Timer, UserRoundX, XCircle } from "lucide-react";
import { cn } from "cn";
import { shortenHex } from "@/lib/format";

export const TX_STATES = ["idle", "awaiting-signature", "pending", "confirmed", "rejected", "reverted"] as const;
/** Extra lifecycle phases of the shared write hook (AC-WEB-04). */
export const EXTRA_TX_STATES = ["preparing", "simulating", "failed-simulation", "replaced", "timeout", "account-changed"] as const;
export const ALL_TX_STATES = [...TX_STATES, ...EXTRA_TX_STATES] as const;
export type TxState = (typeof ALL_TX_STATES)[number];

const COPY: Record<TxState, { title: string; body: string }> = {
  idle: { title: "Ready", body: "Review the details, then confirm in your wallet." },
  "awaiting-signature": { title: "Waiting for your wallet", body: "Confirm the transaction in your wallet to continue." },
  pending: { title: "Transaction pending", body: "Submitted to the network. This usually takes a few seconds." },
  confirmed: { title: "Transaction confirmed", body: "The transaction was included in a block." },
  rejected: { title: "Request cancelled", body: "You declined the request in your wallet. Nothing was sent." },
  reverted: { title: "Transaction failed", body: "The transaction was mined but the contract rejected it. No funds moved." },
  preparing: { title: "Preparing", body: "Getting everything ready. Your wallet may ask you to sign a free message first." },
  simulating: { title: "Checking the transaction", body: "Running a free simulation so problems show up before you pay any gas." },
  "failed-simulation": { title: "Cannot send this transaction", body: "The check failed before your wallet opened. Nothing was sent and no gas was spent." },
  replaced: { title: "Transaction replaced", body: "The transaction was replaced or cancelled from your wallet." },
  timeout: { title: "Still waiting", body: "The network is slow to answer. The transaction may still succeed: check the explorer or try again." },
  "account-changed": { title: "Account changed", body: "You switched accounts while this transaction was in progress. It belongs to the previous account." },
};

const TONE: Record<TxState, string> = {
  idle: "border-border bg-card text-foreground",
  "awaiting-signature": "border-info-border bg-info-soft text-info",
  pending: "border-info-border bg-info-soft text-info",
  confirmed: "border-success-border bg-success-soft text-success",
  rejected: "border-warning-border bg-warning-soft text-warning",
  reverted: "border-danger-border bg-danger-soft text-danger",
  preparing: "border-info-border bg-info-soft text-info",
  simulating: "border-info-border bg-info-soft text-info",
  "failed-simulation": "border-danger-border bg-danger-soft text-danger",
  replaced: "border-warning-border bg-warning-soft text-warning",
  timeout: "border-warning-border bg-warning-soft text-warning",
  "account-changed": "border-warning-border bg-warning-soft text-warning",
};

const ICON = {
  idle: Clock,
  "awaiting-signature": PenLine,
  pending: Loader2,
  confirmed: CheckCircle2,
  rejected: AlertTriangle,
  reverted: XCircle,
  preparing: Loader2,
  simulating: ShieldAlert,
  "failed-simulation": XCircle,
  replaced: Repeat2,
  timeout: Timer,
  "account-changed": UserRoundX,
} as const;

export type TxStatusProps = {
  state: TxState;
  /** Transaction hash once known (pending / confirmed / reverted). */
  hash?: string;
  /** Block explorer URL for the hash. */
  explorerUrl?: string;
  /** Decoded failure reason for failed states (already human readable). */
  reason?: string;
  /** Seconds since submission, shown while pending. */
  elapsedSeconds?: number;
  className?: string;
};

/** Presentational transaction status. Live region so state changes are announced. */
export function TxStatus({ state, hash, explorerUrl, reason, elapsedSeconds, className }: TxStatusProps) {
  const Icon = ICON[state];
  const copy = COPY[state];
  return (
    <div
      role="status"
      aria-live="polite"
      data-slot="tx-status"
      data-state={state}
      className={cn("flex items-start gap-3 rounded-xl border p-4", TONE[state], className)}
    >
      <Icon className={cn("mt-0.5 size-5 shrink-0", (state === "pending" || state === "preparing") && "animate-spin")} aria-hidden />
      <div className="min-w-0 space-y-1">
        <p className="font-medium">{copy.title}</p>
        <p className="text-body-sm">{(state === "reverted" || state === "failed-simulation") && reason ? reason : copy.body}</p>
        {state === "pending" && elapsedSeconds !== undefined ? <p className="text-caption tabular-nums" aria-hidden>Waiting {elapsedSeconds}s</p> : null}
        {hash ? (
          <p className="text-body-sm">
            <span>Hash </span>
            <code className="font-mono" title={hash}>
              {shortenHex(hash, 10, 8)}
            </code>
            {explorerUrl ? (
              <a
                href={explorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-2 inline-flex items-center gap-1 underline underline-offset-4"
              >
                View on explorer <ExternalLink className="size-3.5" aria-hidden />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            ) : null}
          </p>
        ) : null}
      </div>
    </div>
  );
}
