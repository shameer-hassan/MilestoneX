import { ExternalLink } from "lucide-react";
import { cn } from "cn";
import { eventMeta } from "@/lib/events";
import { explorerTxUrl } from "@/lib/chain";
import { shortenHex } from "@/lib/format";
import { formatTimestamp } from "@/lib/time";

export type TimelineEvent = {
  id: string;
  type: string;
  actor?: string | null;
  txHash: string;
  blockNumber: bigint;
  timestamp: bigint;
};

const TONE_DOT: Record<string, string> = {
  neutral: "border-input bg-card text-muted-foreground",
  info: "border-info-border bg-info-soft text-info",
  success: "border-success-border bg-success-soft text-success",
  warning: "border-warning-border bg-warning-soft text-warning",
  danger: "border-danger-border bg-danger-soft text-danger",
};

/** Agreement history as a vertical timeline. Block timestamps, tx links to the explorer where one exists. */
export function Timeline({ events, you, className }: { events: TimelineEvent[]; you?: string; className?: string }) {
  return (
    <ol className={cn("relative grid", className)} aria-label="Agreement activity" data-testid="timeline">
      {events.map((e, i) => {
        const m = eventMeta(e.type);
        const Icon = m.icon;
        const url = explorerTxUrl(e.txHash);
        const last = i === events.length - 1;
        return (
          <li key={e.id} className="relative flex gap-3 pb-5 last:pb-0" data-testid="timeline-event" data-type={e.type}>
            {!last ? <span aria-hidden className="absolute top-9 bottom-0 left-4 w-px -translate-x-1/2 bg-border" /> : null}
            <span className={cn("relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border", TONE_DOT[m.tone])}>
              <Icon className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <p className="font-medium">{m.label}</p>
              <p className="flex flex-wrap items-center gap-x-2 text-body-sm text-muted-foreground">
                <time dateTime={new Date(Number(e.timestamp) * 1000).toISOString()}>{formatTimestamp(e.timestamp, { seconds: true })}</time>
                {e.actor ? (
                  <span>
                    by <code className="font-mono">{shortenHex(e.actor)}</code>
                    {you && you.toLowerCase() === e.actor.toLowerCase() ? " (you)" : ""}
                  </span>
                ) : null}
                <span className="text-caption">block {e.blockNumber.toString()}</span>
                {url ? (
                  <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">
                    {shortenHex(e.txHash, 8, 6)} <ExternalLink className="size-3" aria-hidden />
                    <span className="sr-only">(opens explorer in a new tab)</span>
                  </a>
                ) : (
                  <code className="font-mono text-caption" title={e.txHash}>{shortenHex(e.txHash, 8, 6)}</code>
                )}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
