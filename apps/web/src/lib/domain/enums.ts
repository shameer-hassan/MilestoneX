import type { AgreementStatusName, MilestoneStatusName } from "@/lib/status";

/** Numeric enums as returned by the contracts (MilestoneXTypes.sol). */
export const AGREEMENT_STATUS_BY_INDEX = ["None", "Proposed", "Accepted", "Funded", "Active", "Completed", "Cancelled"] as const;
export const MILESTONE_STATUS_BY_INDEX: readonly MilestoneStatusName[] = [
  "Pending", "Submitted", "Rejected", "Approved", "Disputed", "Resolved", "Refunded",
];
export const DISPUTE_STATUS_BY_INDEX = ["None", "Open", "Resolved"] as const;
export const CREDIT_REASON_BY_INDEX = [
  "Approval", "ReviewTimeout", "DeadlineRefund", "CancellationRefund", "ArbitrationRuling", "ArbitrationTimeout",
] as const;

export type AgreementStatusOrNone = (typeof AGREEMENT_STATUS_BY_INDEX)[number];

export function agreementStatusName(i: number): AgreementStatusOrNone {
  return AGREEMENT_STATUS_BY_INDEX[i] ?? "None";
}
export function milestoneStatusName(i: number): MilestoneStatusName {
  return MILESTONE_STATUS_BY_INDEX[i] ?? "Pending";
}
export type { AgreementStatusName };
