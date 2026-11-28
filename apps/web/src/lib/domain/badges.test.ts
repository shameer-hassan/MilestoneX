import { describe, expect, it } from "vitest";
import type { ActionContext } from "./availability";
import { deriveBadges, sortByUrgency, urgencyScore } from "./badges";

const A = { funder: "0xf1", recipient: "0xa2", approver: "0xb3", arbitrator: "0xc4" };
const NOW = 1_000_000n;

function ctx(account: string, over: Partial<ActionContext> = {}, agreement: Partial<ActionContext["agreement"]> = {}): ActionContext {
  return {
    account, now: NOW, paused: false, timeoutsEnabledAt: 0n, claimable: 0n, isApprovedArbitrator: false, milestones: [], disputes: [], ...over,
    agreement: {
      status: "Active", ...A, activationDeadline: NOW - 1n, reviewWindow: 600n, disputeWindow: 600n, arbitrationWindow: 600n,
      funded: true, cancelRefunded: false, ...agreement,
    },
  };
}

describe("dashboard badges (WEB-T29)", () => {
  it("recipient: submit evidence with the time left", () => {
    const b = deriveBadges(ctx("0xa2", { milestones: [{ id: 0, status: "Pending", dueDate: NOW + 172_800n, lastActionAt: 0n } as never] }));
    expect(b[0].label).toBe("Submit evidence, milestone 1 (2d left)");
    expect(b[0].actionRequired).toBe(true);
  });
  it("approver: review submission with the window end; anyone: auto-approval after it", () => {
    const m = { id: 1, status: "Submitted" as const, dueDate: NOW + 9999n, lastActionAt: NOW - 100n };
    expect(deriveBadges(ctx("0xb3", { milestones: [m] }))[0].label).toBe("Review submission, milestone 2 (8m 20s left)");
    const late = { ...m, lastActionAt: NOW - 1000n };
    expect(deriveBadges(ctx("0x99", { milestones: [late] })).map((x) => x.label)).toEqual(["Auto-approval available, milestone 2"]);
  });
  it("funder: fund agreement; recipient: accept terms", () => {
    const a = { status: "Proposed" as const, funded: false, activationDeadline: NOW + 3600n };
    expect(deriveBadges(ctx("0xf1", {}, a))[0].label).toBe("Fund agreement (1h left)");
    expect(deriveBadges(ctx("0xa2", {}, a))[0].label).toBe("Accept terms (1h left)");
  });
  it("arbitrator: rule on dispute; claim badge when funds are credited; none for an uninvolved Completed agreement", () => {
    const d = { id: 3n, milestoneId: 0, status: "Open" as const, deadline: NOW + 60n };
    expect(deriveBadges(ctx("0xc4", { disputes: [d] }))[0].label).toBe("Rule on dispute #3 (1m left)");
    expect(deriveBadges(ctx("0xa2", { claimable: 1n }, { status: "Completed" })).map((b) => b.key)).toEqual(["claim"]);
    expect(deriveBadges(ctx("0xb3", {}, { status: "Completed" }))).toEqual([]);
  });
  it("urgency sorting puts the soonest deadline first and no-action items last", () => {
    const mk = (id: string, dueAt?: bigint, required = true) => ({ id, badges: dueAt === undefined && required ? [] : [{ key: "k", label: "x", tone: "warning" as const, actionRequired: required, dueAt }] });
    const sorted = sortByUrgency([mk("1", NOW + 500n), mk("2"), mk("3", NOW + 10n), mk("4", NOW - 5n)], NOW);
    expect(sorted.map((s) => s.id)).toEqual(["4", "3", "1", "2"]);
    expect(urgencyScore([], NOW)).toBe(Number.MAX_SAFE_INTEGER);
  });
});
