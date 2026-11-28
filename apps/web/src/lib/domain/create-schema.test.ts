import { describe, expect, it } from "vitest";
import { MAX_UINT128, makeCreateAgreementSchema, parseEthAmount, percentToBps, toChainInput, windowToSeconds, type CreateAgreementValues } from "./create-schema";
import { unixToLocalInput } from "@/lib/time";

const FUNDER = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const RECIPIENT = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const APPROVER = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
const ARBITRATOR = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65";
const NOW = 1_800_000_000n;
const local = (offsetSeconds: number) => unixToLocalInput(Number(NOW) + offsetSeconds);

function valid(): CreateAgreementValues {
  return {
    recipient: RECIPIENT, approver: FUNDER, arbitrator: ARBITRATOR, activationDeadline: local(7 * 86400),
    reviewWindow: { amount: "3", unit: "days" }, disputeWindow: { amount: "3", unit: "days" }, arbitrationWindow: { amount: "7", unit: "days" },
    timeoutPercent: "50",
    milestones: [{ title: "Design", amount: "0.5", dueDate: local(14 * 86400) }, { title: "Build", amount: "1.25", dueDate: local(21 * 86400) }],
    title: "", description: "",
  };
}
const schema = makeCreateAgreementSchema({ funder: FUNDER, now: NOW });
const issues = (v: CreateAgreementValues) => {
  const r = schema.safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
};
const hasIssueAt = (v: CreateAgreementValues, path: string) => issues(v).some((i) => i.path === path);

describe("create agreement schema (AC-WEB-08)", () => {
  it("WEB-T30: accepts a valid fixture", () => {
    expect(issues(valid())).toEqual([]);
  });

  it("accepts lowercase addresses (and rejects a bad checksum)", () => {
    expect(issues({ ...valid(), recipient: RECIPIENT.toLowerCase() })).toEqual([]);
    const bad = RECIPIENT.slice(0, 20) + RECIPIENT.slice(20).toUpperCase();
    expect(hasIssueAt({ ...valid(), recipient: bad === RECIPIENT ? RECIPIENT.replace("C", "c") : bad }, "recipient")).toBe(true);
  });

  describe("WEB-T31: one test per rule", () => {
    it("BR-01 milestone count 1..20", () => {
      expect(hasIssueAt({ ...valid(), milestones: [] }, "milestones")).toBe(true);
      const many = Array.from({ length: 21 }, () => ({ title: "", amount: "1", dueDate: local(14 * 86400) }));
      expect(hasIssueAt({ ...valid(), milestones: many }, "milestones")).toBe(true);
      expect(issues({ ...valid(), milestones: many.slice(0, 20) })).toEqual([]);
    });
    it("amount > 0 and <= uint128", () => {
      const m = (amount: string) => ({ ...valid(), milestones: [{ title: "", amount, dueDate: local(14 * 86400) }] });
      expect(hasIssueAt(m("0"), "milestones.0.amount")).toBe(true);
      expect(hasIssueAt(m(""), "milestones.0.amount")).toBe(true);
      expect(hasIssueAt(m("-1"), "milestones.0.amount")).toBe(true);
      expect(hasIssueAt(m("1e3"), "milestones.0.amount")).toBe(true);
      expect(hasIssueAt(m("340282366920938463463.374607431768211456"), "milestones.0.amount")).toBe(true); // 2^128 wei
    });
    it("activation deadline must be in the future", () => {
      expect(hasIssueAt({ ...valid(), activationDeadline: local(-60) }, "activationDeadline")).toBe(true);
      expect(hasIssueAt({ ...valid(), activationDeadline: "" }, "activationDeadline")).toBe(true);
    });
    it("each due date must be after the activation deadline", () => {
      const v = valid();
      v.milestones[1].dueDate = v.activationDeadline;
      expect(hasIssueAt(v, "milestones.1.dueDate")).toBe(true);
    });
    it("windows between 10 minutes and 90 days", () => {
      expect(hasIssueAt({ ...valid(), reviewWindow: { amount: "9", unit: "minutes" } }, "reviewWindow.amount")).toBe(true);
      expect(hasIssueAt({ ...valid(), reviewWindow: { amount: "10", unit: "minutes" } }, "reviewWindow.amount")).toBe(false);
      expect(hasIssueAt({ ...valid(), disputeWindow: { amount: "91", unit: "days" } }, "disputeWindow.amount")).toBe(true);
      expect(hasIssueAt({ ...valid(), arbitrationWindow: { amount: "90", unit: "days" } }, "arbitrationWindow.amount")).toBe(false);
      expect(hasIssueAt({ ...valid(), arbitrationWindow: { amount: "1.5", unit: "days" } }, "arbitrationWindow.amount")).toBe(true);
    });
    it("bps 0..10000", () => {
      expect(hasIssueAt({ ...valid(), timeoutPercent: "100.01" }, "timeoutPercent")).toBe(true);
      expect(hasIssueAt({ ...valid(), timeoutPercent: "-1" }, "timeoutPercent")).toBe(true);
      expect(hasIssueAt({ ...valid(), timeoutPercent: "0" }, "timeoutPercent")).toBe(false);
      expect(hasIssueAt({ ...valid(), timeoutPercent: "100" }, "timeoutPercent")).toBe(false);
    });
    it("non-zero valid addresses", () => {
      expect(hasIssueAt({ ...valid(), recipient: "" }, "recipient")).toBe(true);
      expect(hasIssueAt({ ...valid(), recipient: "0x123" }, "recipient")).toBe(true);
      expect(hasIssueAt({ ...valid(), arbitrator: "0x0000000000000000000000000000000000000000" }, "arbitrator")).toBe(true);
    });
    it("BR-03 role separation", () => {
      expect(hasIssueAt({ ...valid(), recipient: FUNDER }, "recipient")).toBe(true);
      expect(hasIssueAt({ ...valid(), approver: RECIPIENT }, "approver")).toBe(true);
      expect(hasIssueAt({ ...valid(), arbitrator: FUNDER }, "arbitrator")).toBe(true);
      expect(hasIssueAt({ ...valid(), arbitrator: RECIPIENT }, "arbitrator")).toBe(true);
      expect(hasIssueAt({ ...valid(), approver: APPROVER, arbitrator: APPROVER }, "arbitrator")).toBe(true);
      expect(issues({ ...valid(), approver: APPROVER })).toEqual([]); // a separate approver is fine
    });
  });

  it("WEB-T32: ETH parsing is exact (no floating point)", () => {
    expect(parseEthAmount("0.000000000000000001")).toBe(1n);
    expect(parseEthAmount("1")).toBe(10n ** 18n);
    expect(parseEthAmount("0.1")).toBe(10n ** 17n);
    expect(parseEthAmount("0.0000000000000000001")).toBeUndefined(); // 19 decimals
    expect(parseEthAmount("1e-18")).toBeUndefined();
    expect(parseEthAmount(".5")).toBeUndefined();
    expect(parseEthAmount("1,5")).toBeUndefined();
    expect(parseEthAmount("")).toBeUndefined();
    expect(parseEthAmount("340282366920938463463.374607431768211455")).toBe(MAX_UINT128);
  });

  it("percent and window helpers", () => {
    expect(percentToBps("37.5")).toBe(3750);
    expect(percentToBps("100")).toBe(10000);
    expect(percentToBps("0.01")).toBe(1);
    expect(percentToBps("50.123")).toBeUndefined();
    expect(windowToSeconds({ amount: "2", unit: "hours" })).toBe(7200);
    expect(windowToSeconds({ amount: "x", unit: "hours" })).toBeUndefined();
  });

  it("converts valid values into exact contract arguments", () => {
    const c = toChainInput(valid(), `0x${"11".repeat(32)}`);
    expect(c.total).toBe(1_750_000_000_000_000_000n);
    expect(c.params.reviewWindow).toBe(3 * 86400);
    expect(c.params.timeoutRecipientBps).toBe(5000);
    expect(c.milestones.map((m) => m.amount)).toEqual([500_000_000_000_000_000n, 1_250_000_000_000_000_000n]);
    expect(c.params.metadataHash).toBe(`0x${"11".repeat(32)}`);
  });
});

describe("toChainInput specHashes", () => {
  const h = (n: string) => `0x${n.repeat(32)}` as `0x${string}`;
  it("defaults every specHash to zero when no spec files are given", () => {
    const c = toChainInput(valid());
    expect(c.milestones.every((m) => m.specHash === `0x${"0".repeat(64)}`)).toBe(true);
  });
  it("uses the uploaded hash only for milestones that have one", () => {
    const v = valid();
    v.milestones = [v.milestones[0], { ...v.milestones[0] }];
    const c = toChainInput(v, undefined, [undefined, h("ab")]);
    expect(c.milestones[0].specHash).toBe(`0x${"0".repeat(64)}`);
    expect(c.milestones[1].specHash).toBe(h("ab"));
  });
});
