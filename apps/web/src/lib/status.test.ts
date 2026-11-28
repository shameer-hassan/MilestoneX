import { describe, expect, it } from "vitest";
import {
  AGREEMENT_STATUSES,
  AGREEMENT_STATUS_META,
  DISPUTE_STATUSES,
  DISPUTE_STATUS_META,
  MILESTONE_STATUSES,
  MILESTONE_STATUS_META,
  TONE_CLASSES,
  statusMeta,
} from "./status";

describe("status mapping", () => {
  it("covers every contract status with label, tone, icon and description", () => {
    const groups = [
      ["agreement", AGREEMENT_STATUSES, AGREEMENT_STATUS_META],
      ["milestone", MILESTONE_STATUSES, MILESTONE_STATUS_META],
      ["dispute", DISPUTE_STATUSES, DISPUTE_STATUS_META],
    ] as const;
    for (const [kind, names, table] of groups) {
      expect(Object.keys(table).sort()).toEqual([...names].sort());
      for (const name of names) {
        const meta = statusMeta(kind, name);
        expect(meta, `${kind}:${name}`).toBeDefined();
        expect(meta!.label.length).toBeGreaterThan(0);
        expect(meta!.description.length).toBeGreaterThan(0);
        expect(meta!.icon).toBeTruthy();
        expect(TONE_CLASSES[meta!.tone]).toBeTruthy();
      }
    }
  });

  it("matches the contract enums in CONTRACT_DESIGN section 3", () => {
    expect([...AGREEMENT_STATUSES]).toEqual(["Proposed", "Accepted", "Funded", "Active", "Completed", "Cancelled"]);
    expect([...MILESTONE_STATUSES]).toEqual(["Pending", "Submitted", "Rejected", "Approved", "Disputed", "Resolved", "Refunded"]);
  });

  it("maps outcomes to sensible tones", () => {
    expect(statusMeta("milestone", "Approved")?.tone).toBe("success");
    expect(statusMeta("milestone", "Disputed")?.tone).toBe("danger");
    expect(statusMeta("agreement", "Cancelled")?.tone).toBe("danger");
    expect(statusMeta("dispute", "ResolvedByTimeout")?.tone).toBe("warning");
  });

  it("returns undefined for unknown or prototype keys", () => {
    expect(statusMeta("milestone", "Nope")).toBeUndefined();
    expect(statusMeta("milestone", "toString")).toBeUndefined();
  });
});
