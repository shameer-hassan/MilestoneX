import {
  Ban, CheckCheck, CheckCircle2, CircleDollarSign, FileSignature, FileText, Gavel, HandCoins, Handshake, Landmark,
  PlayCircle, Scale, Send, Undo2, XCircle, type LucideIcon,
} from "lucide-react";

export type EventMeta = { label: string; icon: LucideIcon; tone: "neutral" | "info" | "success" | "warning" | "danger" };

/** Indexer `EventLog.type` values (one per frozen contract event). Unknown types fall back to a neutral row. */
export const EVENT_META: Record<string, EventMeta> = {
  AgreementCreated: { label: "Agreement created", icon: FileSignature, tone: "neutral" },
  MilestoneDefined: { label: "Milestone defined", icon: FileText, tone: "neutral" },
  AgreementAccepted: { label: "Terms accepted", icon: Handshake, tone: "info" },
  EscrowFunded: { label: "Escrow funded", icon: Landmark, tone: "info" },
  AgreementActivated: { label: "Agreement active", icon: PlayCircle, tone: "success" },
  AgreementCancelled: { label: "Agreement cancelled", icon: Ban, tone: "danger" },
  AgreementCompleted: { label: "Agreement completed", icon: CheckCheck, tone: "success" },
  MilestoneSubmitted: { label: "Evidence submitted", icon: Send, tone: "info" },
  MilestoneApproved: { label: "Milestone approved", icon: CheckCircle2, tone: "success" },
  MilestoneRejected: { label: "Milestone rejected", icon: XCircle, tone: "warning" },
  MilestoneRefunded: { label: "Milestone reclaimed", icon: Undo2, tone: "neutral" },
  MilestoneDisputed: { label: "Milestone disputed", icon: Gavel, tone: "danger" },
  MilestoneSettled: { label: "Dispute settled", icon: Scale, tone: "success" },
  FundsCredited: { label: "Funds credited", icon: CircleDollarSign, tone: "info" },
  PaymentClaimed: { label: "Payment claimed", icon: HandCoins, tone: "success" },
  RefundClaimed: { label: "Refund claimed", icon: HandCoins, tone: "success" },
  DisputeOpened: { label: "Dispute opened", icon: Gavel, tone: "danger" },
  DisputeEvidenceSubmitted: { label: "Dispute evidence added", icon: FileText, tone: "info" },
  DisputeResolved: { label: "Dispute resolved", icon: Scale, tone: "success" },
};

export const FALLBACK_EVENT: EventMeta = { label: "Event", icon: FileText, tone: "neutral" };
export const eventMeta = (type: string): EventMeta => (Object.prototype.hasOwnProperty.call(EVENT_META, type) ? EVENT_META[type] : { ...FALLBACK_EVENT, label: type });

/** Types shown on the history page filter (agreement-scoped events only). */
export const HISTORY_FILTER_TYPES = Object.keys(EVENT_META).filter((t) => t !== "MilestoneDefined");

/**
 * Amount (wei) carried by an event, when the event data has one. The indexed `EventLog` has no amount, so this applies to
 * chain-log rows (decoded args). Returns undefined for events without a single plain amount.
 */
export function eventAmount(args: Record<string, unknown> | undefined): bigint | undefined {
  const a = args?.amount;
  return typeof a === "bigint" ? a : undefined;
}
