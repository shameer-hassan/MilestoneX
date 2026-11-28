import type { AgreementStatusOrNone } from "@/lib/domain/enums";
import type { MilestoneStatusName } from "@/lib/status";
import { formatTimestamp } from "@/lib/time";

/**
 * AC-WEB-16 / AC-WEB-11: one pure function decides which actions exist for an account, mirroring SRS 2.1 and 5-6
 * and the contract preconditions (BR-13 half-open windows). The UI is a convenience; the contracts enforce.
 */

export const MAX_UINT64 = (1n << 64n) - 1n;

export type AgreementFacts = {
  status: AgreementStatusOrNone;
  funder: string;
  recipient: string;
  approver: string;
  arbitrator: string;
  activationDeadline: bigint;
  reviewWindow: bigint;
  disputeWindow: bigint;
  arbitrationWindow: bigint;
  /** Escrow account: `funded` > 0 */
  funded: boolean;
  cancelRefunded: boolean;
};

export type MilestoneFacts = {
  id: number;
  status: MilestoneStatusName;
  dueDate: bigint;
  /** `lastActionAt`: submittedAt / rejectedAt / disputedAt. */
  lastActionAt: bigint;
};

export type DisputeFacts = {
  id: bigint;
  milestoneId: number;
  status: "Open" | "Resolved";
  deadline: bigint;
};

export type ActionId =
  | "accept"
  | "decline"
  | "fund"
  | "cancel"
  | "expire"
  | "refundCancelled"
  | "submit"
  | "resubmit"
  | "approve"
  | "reject"
  | "autoApprove"
  | "dispute"
  | "reclaim"
  | "claim"
  | "addEvidence"
  | "resolve"
  | "resolveByTimeout";

export type ActionScope = "agreement" | "milestone" | "dispute" | "account";

export type AvailableAction = {
  id: ActionId;
  scope: ActionScope;
  milestoneId?: number;
  disputeId?: bigint;
  label: string;
  /** Visible to this account (role + state match). */
  visible: true;
  enabled: boolean;
  /** Why a visible action is disabled. */
  reason?: string;
};

export type ActionContext = {
  account?: string;
  /** Latest block timestamp (unix seconds). */
  now: bigint;
  paused: boolean;
  /** `timeoutsEnabledAt()`; 0 if never paused, MAX_UINT64 while paused. */
  timeoutsEnabledAt: bigint;
  agreement: AgreementFacts;
  milestones: MilestoneFacts[];
  disputes: DisputeFacts[];
  claimable: bigint;
  /** `isApprovedArbitrator(account)`. */
  isApprovedArbitrator: boolean;
};

const same = (a: string | undefined, b: string) => !!a && a.toLowerCase() === b.toLowerCase();
const PRE_ACTIVE: AgreementStatusOrNone[] = ["Proposed", "Accepted", "Funded"];

export type Roles = { funder: boolean; recipient: boolean; approver: boolean; arbitrator: boolean };
export function rolesOf(
  account: string | undefined,
  a: Pick<AgreementFacts, "funder" | "recipient" | "approver" | "arbitrator">,
): Roles {
  return {
    funder: same(account, a.funder),
    recipient: same(account, a.recipient),
    approver: same(account, a.approver),
    arbitrator: same(account, a.arbitrator),
  };
}

type Gate = { ok: true } | { ok: false; reason: string };
const ok: Gate = { ok: true };
const no = (reason: string): Gate => ({ ok: false, reason });

const PAUSED_REASON = "The protocol is paused. Withdrawals still work.";

/** Pause + post-pause grace gate for timeout actions. */
function timeoutGate(ctx: ActionContext): Gate {
  if (ctx.paused) return no(PAUSED_REASON);
  if (ctx.now < ctx.timeoutsEnabledAt) {
    return no(`Timeout actions resume after the post-pause grace period, at ${formatTimestamp(ctx.timeoutsEnabledAt)}.`);
  }
  return ok;
}
function pauseGate(ctx: ActionContext): Gate {
  return ctx.paused ? no(PAUSED_REASON) : ok;
}
function all(...gates: Gate[]): Gate {
  for (const g of gates) if (!g.ok) return g;
  return ok;
}

export function availableActions(ctx: ActionContext): AvailableAction[] {
  const out: AvailableAction[] = [];
  const a = ctx.agreement;
  const r = rolesOf(ctx.account, a);
  const connected = !!ctx.account;

  const push = (
    id: ActionId,
    scope: ActionScope,
    label: string,
    gate: Gate,
    extra: Partial<Pick<AvailableAction, "milestoneId" | "disputeId">> = {},
  ) => out.push({ id, scope, label, visible: true, enabled: gate.ok, reason: gate.ok ? undefined : gate.reason, ...extra });

  const pre = PRE_ACTIVE.includes(a.status);
  const beforeDeadline = ctx.now <= a.activationDeadline;
  const deadlinePassed = no("The activation deadline has passed.");

  // ---- agreement level
  if (r.recipient && (a.status === "Proposed" || a.status === "Funded")) {
    push("accept", "agreement", "Accept terms", all(pauseGate(ctx), beforeDeadline ? ok : deadlinePassed));
  }
  if (r.funder && !a.funded && (a.status === "Proposed" || a.status === "Accepted")) {
    push("fund", "agreement", "Fund agreement", all(pauseGate(ctx), beforeDeadline ? ok : deadlinePassed));
  }
  if (pre && r.funder) push("cancel", "agreement", "Cancel agreement", pauseGate(ctx));
  if (pre && r.recipient) push("decline", "agreement", "Decline agreement", pauseGate(ctx));
  if (pre && connected) {
    push(
      "expire",
      "agreement",
      "Expire agreement",
      all(
        pauseGate(ctx),
        ctx.now > a.activationDeadline
          ? timeoutGate(ctx)
          : no(`The activation deadline passes at ${formatTimestamp(a.activationDeadline)}.`),
      ),
    );
  }
  if (a.status === "Cancelled" && a.funded && !a.cancelRefunded && connected) {
    push("refundCancelled", "agreement", "Refund deposit", pauseGate(ctx));
  }

  // ---- milestone level (agreement must be Active)
  if (a.status === "Active") {
    for (const m of ctx.milestones) {
      const reviewEnd = m.lastActionAt + a.reviewWindow;
      const disputeEnd = m.lastActionAt + a.disputeWindow;
      const mi = { milestoneId: m.id };

      if (r.recipient && (m.status === "Pending" || m.status === "Rejected")) {
        push(
          m.status === "Rejected" ? "resubmit" : "submit",
          "milestone",
          m.status === "Rejected" ? "Resubmit evidence" : "Submit evidence",
          all(pauseGate(ctx), ctx.now <= m.dueDate ? ok : no(`The due date passed at ${formatTimestamp(m.dueDate)}.`)),
          mi,
        );
      }
      if (m.status === "Submitted") {
        if (r.approver) {
          push("approve", "milestone", "Approve", pauseGate(ctx), mi);
          push(
            "reject",
            "milestone",
            "Reject",
            all(pauseGate(ctx), ctx.now < reviewEnd ? ok : no("The review window has closed. Approval is now automatic.")),
            mi,
          );
        }
        if (r.funder) {
          push(
            "dispute",
            "milestone",
            "Open dispute",
            all(pauseGate(ctx), ctx.now < reviewEnd ? ok : no("The review window has closed.")),
            mi,
          );
        }
        if (connected) {
          push(
            "autoApprove",
            "milestone",
            "Release after review window",
            all(
              pauseGate(ctx),
              ctx.now >= reviewEnd
                ? timeoutGate(ctx)
                : no(`The review window ends at ${formatTimestamp(reviewEnd)}. Auto-approval opens then.`),
            ),
            mi,
          );
        }
      }
      if (m.status === "Rejected" && r.recipient) {
        push(
          "dispute",
          "milestone",
          "Open dispute",
          all(pauseGate(ctx), ctx.now < disputeEnd ? ok : no("The dispute window has closed.")),
          mi,
        );
      }
      if (r.funder && (m.status === "Pending" || m.status === "Rejected")) {
        let gate: Gate;
        if (ctx.now <= m.dueDate) gate = no(`The due date passes at ${formatTimestamp(m.dueDate)}.`);
        else if (m.status === "Rejected" && ctx.now < disputeEnd) {
          gate = no(`The dispute window ends at ${formatTimestamp(disputeEnd)}.`);
        } else gate = timeoutGate(ctx);
        push("reclaim", "milestone", "Reclaim milestone", all(pauseGate(ctx), gate), mi);
      }
    }
  }

  // ---- disputes
  for (const d of ctx.disputes) {
    if (d.status !== "Open") continue;
    const di = { milestoneId: d.milestoneId, disputeId: d.id };
    if (r.funder || r.recipient) push("addEvidence", "dispute", "Add evidence", pauseGate(ctx), di);
    // Visible only to the named arbitrator who still holds the role, and only until the deadline; afterwards the
    // timeout action replaces it (AC-WEB-13).
    if (r.arbitrator && ctx.isApprovedArbitrator && ctx.now < d.deadline) {
      push("resolve", "dispute", "Submit ruling", pauseGate(ctx), di);
    }
    if (connected) {
      push(
        "resolveByTimeout",
        "dispute",
        "Apply timeout split",
        all(
          pauseGate(ctx),
          ctx.now >= d.deadline ? timeoutGate(ctx) : no(`The arbitrator can rule until ${formatTimestamp(d.deadline)}.`),
        ),
        di,
      );
    }
  }

  // ---- claim: never paused (INV-14)
  if (connected && ctx.claimable > 0n) push("claim", "account", "Claim funds", ok);

  return out;
}

/** Convenience lookup used by cards. */
export function actionsFor(actions: AvailableAction[], scope: ActionScope, milestoneId?: number): AvailableAction[] {
  return actions.filter((x) => x.scope === scope && (milestoneId === undefined || x.milestoneId === milestoneId));
}
