import { Check } from "lucide-react";
import { cn } from "cn";
import { EthAmount } from "@/components/mx/eth-amount";
import type { MilestoneStatusName } from "@/lib/status";
import type { AgreementStatusOrNone } from "@/lib/domain/enums";

const SEGMENT: Record<MilestoneStatusName, string> = {
  Pending: "bg-card border-input",
  Submitted: "bg-info-soft border-info",
  Rejected: "bg-warning-soft border-warning",
  Approved: "bg-success border-success",
  Disputed: "bg-danger-soft border-danger",
  Resolved: "bg-success border-success",
  Refunded: "bg-tan border-bronze",
};
const TERMINAL: MilestoneStatusName[] = ["Approved", "Resolved", "Refunded"];

/**
 * Milestone progress: one segment per milestone, width proportional to its amount. Colour is paired with the text list
 * below it (status is never colour alone).
 */
export function MilestoneTrack({ milestones, className }: { milestones: Array<{ id: number; amount: bigint; status: MilestoneStatusName }>; className?: string }) {
  const total = milestones.reduce((s, m) => s + m.amount, 0n) || 1n;
  const done = milestones.filter((m) => TERMINAL.includes(m.status)).length;
  const summary = `${done} of ${milestones.length} milestones settled`;
  return (
    <div className={cn("grid gap-2", className)} data-testid="milestone-track">
      <div className="flex h-3 w-full gap-1" role="img" aria-label={`${summary}. ${milestones.map((m) => `Milestone ${m.id + 1}: ${m.status}`).join(", ")}`}>
        {milestones.map((m) => (
          <span
            key={m.id}
            className={cn("h-full min-w-2 rounded-full border transition-[flex-grow,background-color] duration-500", SEGMENT[m.status])}
            style={{ flexGrow: Math.max(1, Number((m.amount * 1000n) / total)) }}
            data-status={m.status}
          />
        ))}
      </div>
      <p className="text-body-sm text-muted-foreground">{summary}</p>
    </div>
  );
}

/** Funded -> released / refunded / still locked, as one stacked bar. All values in wei. */
export function FundsBar({ funded, released, refunded, locked, className }: { funded: bigint; released: bigint; refunded: bigint; locked: bigint; className?: string }) {
  const base = funded > 0n ? funded : 1n;
  const pct = (v: bigint) => Number((v * 10000n) / base) / 100;
  const parts = [
    { key: "released", label: "Paid to recipient", value: released, cls: "bg-success" },
    { key: "refunded", label: "Returned to funder", value: refunded, cls: "bg-bronze" },
    { key: "locked", label: "Locked in escrow", value: locked, cls: "bg-brown" },
  ];
  return (
    <div className={cn("grid gap-3", className)} data-testid="funds-bar">
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-secondary" role="img" aria-label={`Funded ${funded} wei: ${parts.map((p) => `${p.label} ${p.value} wei`).join(", ")}`}>
        {parts.map((p) => (
          <span key={p.key} className={cn("h-full transition-[width] duration-700", p.cls)} style={{ width: `${pct(p.value)}%` }} />
        ))}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-body-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Funded</dt>
          <dd><EthAmount wei={funded} maxDecimals={6} /></dd>
        </div>
        {parts.map((p) => (
          <div key={p.key}>
            <dt className="flex items-center gap-1.5 text-muted-foreground">
              <span className={cn("size-2 rounded-full", p.cls)} aria-hidden /> {p.label}
            </dt>
            <dd data-testid={`funds-${p.key}`}><EthAmount wei={p.value} maxDecimals={6} /></dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const ORDER = ["Proposed", "Accepted", "Funded", "Active", "Completed"] as const;

/** Horizontal lifecycle track for the agreement. Accepted and Funded can happen in either order. */
export function LifecycleTrack({ status, accepted, funded }: { status: AgreementStatusOrNone; accepted: boolean; funded: boolean }) {
  if (status === "Cancelled") {
    return (
      <p className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-body-sm font-medium text-danger" data-testid="lifecycle">
        Cancelled before activation
      </p>
    );
  }
  const reached = (s: (typeof ORDER)[number]) => {
    if (s === "Proposed") return true;
    if (s === "Accepted") return accepted || status === "Active" || status === "Completed";
    if (s === "Funded") return funded || status === "Active" || status === "Completed";
    if (s === "Active") return status === "Active" || status === "Completed";
    return status === "Completed";
  };
  const firstOpen = ORDER.find((s) => !reached(s));
  return (
    <ol className="grid grid-cols-5 gap-1" aria-label="Agreement lifecycle" data-testid="lifecycle">
      {ORDER.map((s) => {
        const done = reached(s);
        const current = s === firstOpen;
        return (
          <li key={s} aria-current={current ? "step" : undefined} className="min-w-0">
            <span className={cn("block h-1.5 rounded-full", done ? "bg-success" : current ? "bg-bronze" : "bg-border")} />
            <span className={cn("mt-1.5 flex items-center gap-1 text-caption font-medium", done ? "text-foreground" : "text-muted-foreground")}>
              {done ? <Check className="size-3 shrink-0 text-success" aria-hidden /> : null}
              <span className="truncate">{s}</span>
              <span className="sr-only">{done ? " (done)" : current ? " (next)" : " (upcoming)"}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
