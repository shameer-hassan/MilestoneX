import { rolesOf, type ActionContext } from "@/lib/domain/availability";
import { formatDuration } from "@/lib/time";

/**
 * Dashboard "action required" badges and urgency sorting (AC-WEB-07, WEB-T29). Badges are advisory: every action
 * re-checks the chain (XR-1). Derived from the same facts as `availableActions`.
 */
export type AgreementBadge = {
  key: string;
  label: string;
  tone: "warning" | "info" | "success" | "danger";
  /** True when this account has to do something. */
  actionRequired: boolean;
  /** Unix seconds by which it must happen (for urgency sorting). */
  dueAt?: bigint;
};

const SOON = (due: bigint, now: bigint) => (due > now ? ` (${formatDuration(due - now)} left)` : "");

export function deriveBadges(ctx: ActionContext): AgreementBadge[] {
  const a = ctx.agreement;
  const r = rolesOf(ctx.account, a);
  const out: AgreementBadge[] = [];
  const now = ctx.now;

  if (r.funder && !a.funded && (a.status === "Proposed" || a.status === "Accepted") && now <= a.activationDeadline) {
    out.push({ key: "fund", label: `Fund agreement${SOON(a.activationDeadline, now)}`, tone: "warning", actionRequired: true, dueAt: a.activationDeadline });
  }
  if (r.recipient && (a.status === "Proposed" || a.status === "Funded") && now <= a.activationDeadline) {
    out.push({ key: "accept", label: `Accept terms${SOON(a.activationDeadline, now)}`, tone: "warning", actionRequired: true, dueAt: a.activationDeadline });
  }
  if ((a.status === "Proposed" || a.status === "Accepted" || a.status === "Funded") && now > a.activationDeadline) {
    out.push({ key: "expired", label: "Activation deadline passed", tone: "danger", actionRequired: !!ctx.account, dueAt: a.activationDeadline });
  }

  if (a.status === "Active") {
    for (const m of ctx.milestones) {
      const reviewEnd = m.lastActionAt + a.reviewWindow;
      if (r.recipient && (m.status === "Pending" || m.status === "Rejected") && now <= m.dueDate) {
        out.push({
          key: `submit-${m.id}`,
          label: `${m.status === "Rejected" ? "Resubmit" : "Submit"} evidence, milestone ${m.id + 1}${SOON(m.dueDate, now)}`,
          tone: "warning", actionRequired: true, dueAt: m.dueDate,
        });
      }
      if (m.status === "Submitted") {
        if (r.approver && now < reviewEnd) {
          out.push({ key: `review-${m.id}`, label: `Review submission, milestone ${m.id + 1}${SOON(reviewEnd, now)}`, tone: "warning", actionRequired: true, dueAt: reviewEnd });
        }
        if (now >= reviewEnd) {
          out.push({ key: `auto-${m.id}`, label: `Auto-approval available, milestone ${m.id + 1}`, tone: "info", actionRequired: true, dueAt: reviewEnd });
        }
      }
      if (r.funder && (m.status === "Pending" || m.status === "Rejected") && now > m.dueDate) {
        out.push({ key: `reclaim-${m.id}`, label: `Reclaim available, milestone ${m.id + 1}`, tone: "info", actionRequired: true, dueAt: m.dueDate });
      }
    }
  }
  for (const d of ctx.disputes) {
    if (d.status !== "Open") continue;
    if (r.arbitrator) out.push({ key: `rule-${d.id}`, label: `Rule on dispute #${d.id}${SOON(d.deadline, now)}`, tone: "danger", actionRequired: true, dueAt: d.deadline });
    else out.push({ key: `dispute-${d.id}`, label: `Dispute #${d.id} open`, tone: "danger", actionRequired: false, dueAt: d.deadline });
  }
  if (ctx.claimable > 0n) out.push({ key: "claim", label: "Funds ready to claim", tone: "success", actionRequired: true });
  return out;
}

/** Smaller = more urgent. Agreements without required actions sort last. */
export function urgencyScore(badges: AgreementBadge[], now: bigint): number {
  const required = badges.filter((b) => b.actionRequired);
  if (required.length === 0) return Number.MAX_SAFE_INTEGER;
  let best = Number.MAX_SAFE_INTEGER - 1;
  for (const b of required) {
    // Already-due items (dueAt <= now) and items without a deadline (claim) are most urgent.
    const left = b.dueAt === undefined ? -1 : Number(b.dueAt - now);
    if (left < best) best = left;
  }
  return best;
}

export function sortByUrgency<T extends { id: string; badges: AgreementBadge[] }>(items: T[], now: bigint): T[] {
  return [...items].sort((x, y) => {
    const d = urgencyScore(x.badges, now) - urgencyScore(y.badges, now);
    if (d !== 0) return d;
    return Number(BigInt(y.id) - BigInt(x.id)); // newest first among equals
  });
}
