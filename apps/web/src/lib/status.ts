import type { LucideIcon } from "lucide-react";
import {
  Ban,
  CheckCheck,
  CheckCircle2,
  CircleDashed,
  FilePenLine,
  Handshake,
  Hourglass,
  Gavel,
  Landmark,
  PlayCircle,
  Scale,
  Send,
  Undo2,
  XCircle,
  Timer,
} from "lucide-react";

export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger";
export type StatusKind = "agreement" | "milestone" | "dispute";

export type StatusMeta = {
  /** Visible text: status is never conveyed by colour alone. */
  label: string;
  tone: StatusTone;
  icon: LucideIcon;
  /** One sentence for tooltips / screen readers. */
  description: string;
};

/** Mirrors `AgreementStatus` in CONTRACT_DESIGN §3 (None is not displayed). */
export const AGREEMENT_STATUSES = [
  "Proposed",
  "Accepted",
  "Funded",
  "Active",
  "Completed",
  "Cancelled",
] as const;
export type AgreementStatusName = (typeof AGREEMENT_STATUSES)[number];

/** Mirrors `MilestoneStatus` in CONTRACT_DESIGN §3. */
export const MILESTONE_STATUSES = [
  "Pending",
  "Submitted",
  "Rejected",
  "Approved",
  "Disputed",
  "Resolved",
  "Refunded",
] as const;
export type MilestoneStatusName = (typeof MILESTONE_STATUSES)[number];

/** `DisputeStatus` (Open, Resolved) plus a derived "ResolvedByTimeout" display state. */
export const DISPUTE_STATUSES = ["Open", "Resolved", "ResolvedByTimeout"] as const;
export type DisputeStatusName = (typeof DISPUTE_STATUSES)[number];

export const AGREEMENT_STATUS_META: Record<AgreementStatusName, StatusMeta> = {
  Proposed: { label: "Proposed", tone: "neutral", icon: FilePenLine, description: "Terms created; waiting for the recipient to accept and the funder to fund." },
  Accepted: { label: "Accepted", tone: "info", icon: Handshake, description: "The recipient accepted the terms; waiting for funding." },
  Funded: { label: "Funded", tone: "info", icon: Landmark, description: "The funder deposited the full amount; waiting for the recipient to accept." },
  Active: { label: "Active", tone: "success", icon: PlayCircle, description: "Accepted and funded; milestone work is under way." },
  Completed: { label: "Completed", tone: "success", icon: CheckCheck, description: "Every milestone reached a final state." },
  Cancelled: { label: "Cancelled", tone: "danger", icon: Ban, description: "Cancelled or expired before activation." },
};

export const MILESTONE_STATUS_META: Record<MilestoneStatusName, StatusMeta> = {
  Pending: { label: "Pending", tone: "neutral", icon: CircleDashed, description: "Waiting for the recipient to submit evidence." },
  Submitted: { label: "Submitted", tone: "info", icon: Send, description: "Evidence submitted; the approver is reviewing." },
  Rejected: { label: "Rejected", tone: "warning", icon: XCircle, description: "The approver rejected the submission; the recipient may resubmit or dispute." },
  Approved: { label: "Approved", tone: "success", icon: CheckCircle2, description: "Approved; the amount is claimable by the recipient." },
  Disputed: { label: "Disputed", tone: "danger", icon: Gavel, description: "Under arbitration." },
  Resolved: { label: "Resolved", tone: "success", icon: Scale, description: "Settled by the arbitrator or by the timeout split." },
  Refunded: { label: "Refunded", tone: "neutral", icon: Undo2, description: "Returned to the funder." },
};

export const DISPUTE_STATUS_META: Record<DisputeStatusName, StatusMeta> = {
  Open: { label: "Open", tone: "danger", icon: Hourglass, description: "Waiting for the arbitrator's ruling." },
  Resolved: { label: "Resolved", tone: "success", icon: Scale, description: "The arbitrator ruled." },
  ResolvedByTimeout: { label: "Resolved by timeout", tone: "warning", icon: Timer, description: "The arbitrator did not rule in time; the pre-agreed split was applied." },
};

export function statusMeta(kind: StatusKind, status: string): StatusMeta | undefined {
  const table: Record<string, StatusMeta> =
    kind === "agreement" ? AGREEMENT_STATUS_META : kind === "milestone" ? MILESTONE_STATUS_META : DISPUTE_STATUS_META;
  return Object.prototype.hasOwnProperty.call(table, status) ? table[status] : undefined;
}

/** Tailwind classes per tone: text, soft background and border all pass AA together. */
export const TONE_CLASSES: Record<StatusTone, string> = {
  neutral: "bg-secondary text-secondary-foreground border-border",
  info: "bg-info-soft text-info border-info-border",
  success: "bg-success-soft text-success border-success-border",
  warning: "bg-warning-soft text-warning border-warning-border",
  danger: "bg-danger-soft text-danger border-danger-border",
};
