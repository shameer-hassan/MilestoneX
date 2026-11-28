import { describe, expect, it } from "vitest";
import { getAddress } from "viem";
import { ARBITRATOR_MANAGER_ROLE, PAUSER_ROLE, adminAccess, pauseView, validateArbitratorInput } from "./admin";

const A = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const B = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";

describe("adminAccess (role gating)", () => {
  it("grants nothing while roles are unknown (disconnected, loading or failed read)", () => {
    expect(adminAccess({ manager: undefined, pauser: undefined })).toEqual({ canManageArbitrators: false, canPause: false, hasAny: false });
  });
  it("no role: read-only", () => {
    expect(adminAccess({ manager: false, pauser: false }).hasAny).toBe(false);
  });
  it("manager only / pauser only / both", () => {
    expect(adminAccess({ manager: true, pauser: false })).toEqual({ canManageArbitrators: true, canPause: false, hasAny: true });
    expect(adminAccess({ manager: false, pauser: true })).toEqual({ canManageArbitrators: false, canPause: true, hasAny: true });
    expect(adminAccess({ manager: true, pauser: true }).hasAny).toBe(true);
  });
  it("role ids are distinct keccak hashes", () => {
    expect(ARBITRATOR_MANAGER_ROLE).toMatch(/^0x[0-9a-f]{64}$/);
    expect(PAUSER_ROLE).not.toBe(ARBITRATOR_MANAGER_ROLE);
  });
});

describe("validateArbitratorInput", () => {
  const ctx = { approved: [B.toLowerCase()], connected: A };
  it("empty and malformed", () => {
    expect(validateArbitratorInput("  ", ctx).status).toBe("empty");
    expect(validateArbitratorInput("0x123", ctx).status).toBe("invalid");
    expect(validateArbitratorInput("hello", ctx).status).toBe("invalid");
  });
  it("accepts checksummed and all-lowercase", () => {
    expect(validateArbitratorInput(A, ctx).status).toBe("valid");
    expect(validateArbitratorInput(A.toLowerCase(), ctx).status).toBe("valid");
  });
  it("rejects a bad mixed-case checksum", () => {
    const bad = A.slice(0, -1) + (A.endsWith("8") ? "9" : "8");
    const r = validateArbitratorInput(bad.replace("c", "C"), ctx);
    expect(r.status).toBe("invalid");
  });
  it("rejects the zero address", () => {
    expect(validateArbitratorInput("0x" + "0".repeat(40), ctx).status).toBe("invalid");
  });
  it("flags already approved and self (case-insensitive) without blocking", () => {
    const r = validateArbitratorInput(getAddress(B), ctx);
    expect(r).toMatchObject({ status: "valid", alreadyApproved: true, isSelf: false });
    expect(validateArbitratorInput(A.toLowerCase(), ctx)).toMatchObject({ status: "valid", alreadyApproved: false, isSelf: true });
  });
});

describe("pauseView", () => {
  const DAY = 86_400n;
  it("never paused: can pause, cannot unpause", () => {
    expect(pauseView({ paused: false, pausedAt: 0n, effectiveUnpauseTime: 0n, now: 100n })).toMatchObject({ canPauseNow: true, canUnpauseNow: false });
  });
  it("paused: shows expiry at pausedAt + 7 days", () => {
    const v = pauseView({ paused: true, pausedAt: 1000n, effectiveUnpauseTime: 0n, now: 1500n });
    expect(v).toMatchObject({ paused: true, expiresAt: 1000n + 7n * DAY, canUnpauseNow: true, canPauseNow: false });
  });
  it("cooldown of 1 day after the last pause ended", () => {
    const v = pauseView({ paused: false, pausedAt: 1000n, effectiveUnpauseTime: 2000n, now: 2000n + DAY - 1n });
    expect(v).toMatchObject({ canPauseNow: false, cooldownUntil: 2000n + DAY });
    expect(pauseView({ paused: false, pausedAt: 1000n, effectiveUnpauseTime: 2000n, now: 2000n + DAY }).canPauseNow).toBe(true);
  });
});
