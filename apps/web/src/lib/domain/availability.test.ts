import { describe, expect, it } from "vitest";
import { availableActions, MAX_UINT64, type ActionContext, type ActionId, type AvailableAction } from "./availability";

const FUNDER = "0x00000000000000000000000000000000000000f1";
const RECIPIENT = "0x00000000000000000000000000000000000000a2";
const APPROVER = "0x00000000000000000000000000000000000000b3";
const ARBITRATOR = "0x00000000000000000000000000000000000000c4";
const STRANGER = "0x00000000000000000000000000000000000000d5";

const T = 1_000_000n;
const REVIEW = 600n;
const DISPUTE = 900n;

function ctx(over: Partial<ActionContext> & { account?: string } = {}, agreement: Partial<ActionContext["agreement"]> = {}): ActionContext {
  return {
    account: over.account,
    now: T,
    paused: false,
    timeoutsEnabledAt: 0n,
    claimable: 0n,
    isApprovedArbitrator: false,
    milestones: [],
    disputes: [],
    ...over,
    agreement: {
      status: "Active", funder: FUNDER, recipient: RECIPIENT, approver: APPROVER, arbitrator: ARBITRATOR,
      activationDeadline: T - 100n, reviewWindow: REVIEW, disputeWindow: DISPUTE, arbitrationWindow: 1200n,
      funded: true, cancelRefunded: false, ...agreement,
    },
  };
}
const ids = (a: AvailableAction[]) => a.map((x) => x.id).sort();
const find = (a: AvailableAction[], id: ActionId) => a.find((x) => x.id === id);

describe("availableActions: roles x states (WEB-T45, WEB-T60)", () => {
  const submitted = { id: 0, status: "Submitted" as const, dueDate: T + 5000n, lastActionAt: T - 100n };
  const pending = { id: 0, status: "Pending" as const, dueDate: T + 5000n, lastActionAt: 0n };
  const rejected = { id: 0, status: "Rejected" as const, dueDate: T + 5000n, lastActionAt: T - 100n };

  it("Proposed: recipient accepts/declines, funder funds/cancels, nobody else gets role actions", () => {
    const a = { status: "Proposed" as const, funded: false };
    expect(ids(availableActions(ctx({ account: RECIPIENT }, a)))).toEqual(["accept", "decline", "expire"]);
    expect(ids(availableActions(ctx({ account: FUNDER }, a)))).toEqual(["cancel", "expire", "fund"]);
    expect(ids(availableActions(ctx({ account: STRANGER }, a)))).toEqual(["expire"]);
    expect(availableActions(ctx({}, a))).toEqual([]); // disconnected: nothing
  });

  it("Funded -> recipient may still accept; Accepted -> funder may still fund", () => {
    expect(find(availableActions(ctx({ account: RECIPIENT }, { status: "Funded", activationDeadline: T + 1000n })), "accept")?.enabled).toBe(true);
    expect(find(availableActions(ctx({ account: FUNDER }, { status: "Accepted", funded: false, activationDeadline: T + 1000n })), "fund")?.enabled).toBe(true);
    expect(find(availableActions(ctx({ account: FUNDER }, { status: "Funded" })), "fund")).toBeUndefined();
  });

  it("Submitted: approver approves/rejects, funder disputes, anyone may auto-approve later; recipient cannot approve", () => {
    const c = { milestones: [submitted] };
    expect(ids(availableActions(ctx({ ...c, account: APPROVER })))).toEqual(["approve", "autoApprove", "reject"]);
    expect(ids(availableActions(ctx({ ...c, account: FUNDER })))).toEqual(["autoApprove", "dispute"]);
    expect(ids(availableActions(ctx({ ...c, account: RECIPIENT })))).toEqual(["autoApprove"]);
  });

  it("funder who is also approver gets approve, reject and dispute", () => {
    const a = { approver: FUNDER };
    expect(ids(availableActions(ctx({ milestones: [submitted], account: FUNDER }, a)))).toEqual(["approve", "autoApprove", "dispute", "reject"]);
  });

  it("Pending / Rejected: recipient submits or resubmits, rejected adds dispute, funder may reclaim later", () => {
    expect(ids(availableActions(ctx({ milestones: [pending], account: RECIPIENT })))).toEqual(["submit"]);
    expect(ids(availableActions(ctx({ milestones: [rejected], account: RECIPIENT })))).toEqual(["dispute", "resubmit"]);
    expect(ids(availableActions(ctx({ milestones: [pending], account: FUNDER })))).toEqual(["reclaim"]);
    expect(find(availableActions(ctx({ milestones: [pending], account: FUNDER })), "reclaim")?.enabled).toBe(false);
  });

  it("claim shows for any account with a balance and ignores the pause (INV-14)", () => {
    const paused = availableActions(ctx({ account: RECIPIENT, claimable: 5n, paused: true, timeoutsEnabledAt: MAX_UINT64 }, { status: "Completed" }));
    expect(find(paused, "claim")?.enabled).toBe(true);
    expect(find(availableActions(ctx({ account: STRANGER, claimable: 0n }, { status: "Completed" })), "claim")).toBeUndefined();
  });

  it("Cancelled and funded: anyone can trigger the refund credit until it is done", () => {
    expect(find(availableActions(ctx({ account: STRANGER }, { status: "Cancelled" })), "refundCancelled")?.enabled).toBe(true);
    expect(find(availableActions(ctx({ account: STRANGER }, { status: "Cancelled", cancelRefunded: true })), "refundCancelled")).toBeUndefined();
    expect(find(availableActions(ctx({ account: STRANGER }, { status: "Cancelled", funded: false })), "refundCancelled")).toBeUndefined();
  });
});

describe("availableActions: window boundaries t-1, t, t+1 (BR-13, WEB-T44)", () => {
  const sub = (lastActionAt: bigint) => ({ id: 0, status: "Submitted" as const, dueDate: T + 100000n, lastActionAt });
  const reviewEnd = (n: bigint) => n; // review ends at lastActionAt + REVIEW

  it("reject and dispute are allowed strictly before reviewEnd; auto-approve from reviewEnd", () => {
    const last = 10_000n;
    const end = last + REVIEW;
    for (const [now, inWindow] of [[end - 1n, true], [end, false], [end + 1n, false]] as const) {
      const base = { now, milestones: [sub(last)] };
      expect(find(availableActions(ctx({ ...base, account: APPROVER })), "reject")?.enabled).toBe(inWindow);
      expect(find(availableActions(ctx({ ...base, account: FUNDER })), "dispute")?.enabled).toBe(inWindow);
      expect(find(availableActions(ctx({ ...base, account: STRANGER })), "autoApprove")?.enabled).toBe(!inWindow);
    }
    void reviewEnd;
  });

  it("approve stays available after the window (same outcome as auto-approval)", () => {
    expect(find(availableActions(ctx({ now: 10_000n + REVIEW + 50n, milestones: [sub(10_000n)], account: APPROVER })), "approve")?.enabled).toBe(true);
  });

  it("submit is allowed through the due date (now <= dueDate) and refused after", () => {
    const due = 50_000n;
    for (const [now, ok] of [[due - 1n, true], [due, true], [due + 1n, false]] as const) {
      const m = { id: 0, status: "Pending" as const, dueDate: due, lastActionAt: 0n };
      expect(find(availableActions(ctx({ now, milestones: [m], account: RECIPIENT })), "submit")?.enabled).toBe(ok);
    }
  });

  it("recipient dispute of a rejection is allowed strictly before disputeEnd", () => {
    const last = 20_000n;
    const end = last + DISPUTE;
    for (const [now, ok] of [[end - 1n, true], [end, false], [end + 1n, false]] as const) {
      const m = { id: 0, status: "Rejected" as const, dueDate: end + 99999n, lastActionAt: last };
      expect(find(availableActions(ctx({ now, milestones: [m], account: RECIPIENT })), "dispute")?.enabled).toBe(ok);
    }
  });

  it("reclaim: Pending needs now > dueDate; Rejected also needs now >= disputeEnd", () => {
    const due = 30_000n;
    for (const [now, ok] of [[due, false], [due + 1n, true]] as const) {
      const m = { id: 0, status: "Pending" as const, dueDate: due, lastActionAt: 0n };
      expect(find(availableActions(ctx({ now, milestones: [m], account: FUNDER })), "reclaim")?.enabled).toBe(ok);
    }
    const last = 40_000n;
    const dEnd = last + DISPUTE;
    for (const [now, ok] of [[dEnd - 1n, false], [dEnd, true], [dEnd + 1n, true]] as const) {
      const m = { id: 0, status: "Rejected" as const, dueDate: 30_000n, lastActionAt: last };
      expect(find(availableActions(ctx({ now, milestones: [m], account: FUNDER })), "reclaim")?.enabled).toBe(ok);
    }
  });

  it("expire needs now > activationDeadline", () => {
    const dl = 5_000n;
    for (const [now, ok] of [[dl, false], [dl + 1n, true]] as const) {
      expect(find(availableActions(ctx({ now, account: STRANGER }, { status: "Proposed", funded: false, activationDeadline: dl })), "expire")?.enabled).toBe(ok);
    }
  });

  it("accept and fund are allowed through the activation deadline (now <= deadline)", () => {
    const dl = 5_000n;
    for (const [now, ok] of [[dl - 1n, true], [dl, true], [dl + 1n, false]] as const) {
      expect(find(availableActions(ctx({ now, account: RECIPIENT }, { status: "Proposed", funded: false, activationDeadline: dl })), "accept")?.enabled).toBe(ok);
      expect(find(availableActions(ctx({ now, account: FUNDER }, { status: "Proposed", funded: false, activationDeadline: dl })), "fund")?.enabled).toBe(ok);
    }
  });
});

describe("availableActions: disputes", () => {
  const dispute = { id: 7n, milestoneId: 0, status: "Open" as const, deadline: 2_000_000n };
  it("ruling is visible only to the named arbitrator who still holds the role, before the deadline", () => {
    const base = { now: 1_999_999n, disputes: [dispute] };
    expect(find(availableActions(ctx({ ...base, account: ARBITRATOR, isApprovedArbitrator: true })), "resolve")?.enabled).toBe(true);
    expect(find(availableActions(ctx({ ...base, account: ARBITRATOR, isApprovedArbitrator: false })), "resolve")).toBeUndefined();
    expect(find(availableActions(ctx({ ...base, account: STRANGER, isApprovedArbitrator: true })), "resolve")).toBeUndefined(); // WEB-T52
    expect(find(availableActions(ctx({ ...base, account: RECIPIENT })), "resolve")).toBeUndefined();
  });
  it("at the deadline the ruling form is replaced by the timeout action", () => {
    const base = { now: 2_000_000n, disputes: [dispute], isApprovedArbitrator: true };
    const a = availableActions(ctx({ ...base, account: ARBITRATOR }));
    expect(find(a, "resolve")).toBeUndefined();
    expect(find(a, "resolveByTimeout")?.enabled).toBe(true);
    expect(find(availableActions(ctx({ ...base, now: 1_999_999n, account: STRANGER })), "resolveByTimeout")?.enabled).toBe(false);
  });
  it("parties may add evidence while open; resolved disputes offer nothing", () => {
    expect(find(availableActions(ctx({ disputes: [dispute], account: FUNDER })), "addEvidence")?.enabled).toBe(true);
    expect(find(availableActions(ctx({ disputes: [dispute], account: STRANGER })), "addEvidence")).toBeUndefined();
    expect(availableActions(ctx({ disputes: [{ ...dispute, status: "Resolved" }], account: FUNDER }))).toEqual([]);
  });
});

describe("availableActions: pause and post-pause grace (AC-WEB-17)", () => {
  const sub = { id: 0, status: "Submitted" as const, dueDate: T + 100000n, lastActionAt: T - 10_000n };
  it("pause disables every write with the pause reason but not claim", () => {
    const a = availableActions(ctx({ paused: true, timeoutsEnabledAt: MAX_UINT64, claimable: 1n, milestones: [sub], account: APPROVER }));
    for (const x of a.filter((y) => y.id !== "claim")) {
      expect(x.enabled).toBe(false);
      expect(x.reason).toMatch(/paused/i);
    }
  });
  it("during the grace period timeout actions are disabled with the enable time, other actions work", () => {
    const base = { timeoutsEnabledAt: T + 3600n, milestones: [sub] };
    const auto = find(availableActions(ctx({ ...base, account: STRANGER })), "autoApprove");
    expect(auto?.enabled).toBe(false);
    expect(auto?.reason).toMatch(/grace/i);
    expect(find(availableActions(ctx({ ...base, account: APPROVER })), "approve")?.enabled).toBe(true);
  });
  it("after the grace period timeout actions work again", () => {
    expect(find(availableActions(ctx({ timeoutsEnabledAt: T - 1n, milestones: [sub], account: STRANGER })), "autoApprove")?.enabled).toBe(true);
  });
});
