// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  SESSION_TTL_SECONDS, checkCredentials, hashPasswordSync, isBlocked, readAdminConfig, recordFailure, resetAttemptsForTests, safeEqual, signSession,
  verifyPassword, verifySession,
} from "@/lib/admin-auth";
import { gateDecision } from "@/lib/admin-gate";

const SECRET = "test-only-secret-test-only-secret-0123456789";
const HASH = hashPasswordSync("correct horse battery");

describe("password hash", () => {
  it("verifies the right password and rejects others", async () => {
    expect(HASH.startsWith("scrypt:")).toBe(true);
    expect(HASH).not.toContain("correct horse");
    expect(await verifyPassword("correct horse battery", HASH)).toBe(true);
    expect(await verifyPassword("correct horse batterY", HASH)).toBe(false);
    expect(await verifyPassword("", HASH)).toBe(false);
  });
  it("uses a random salt and rejects malformed hashes", async () => {
    expect(hashPasswordSync("x".repeat(12))).not.toBe(hashPasswordSync("x".repeat(12)));
    expect(await verifyPassword("a", "plaintext")).toBe(false);
    expect(await verifyPassword("a", "scrypt:1:2:3:a:b")).toBe(false);
  });
  it("checks username and password together", async () => {
    const cfg = { username: "boss", passwordHash: HASH, secret: SECRET };
    expect(await checkCredentials(cfg, "boss", "correct horse battery")).toBe(true);
    expect(await checkCredentials(cfg, "Boss", "correct horse battery")).toBe(false);
    expect(await checkCredentials(cfg, "boss", "nope")).toBe(false);
    expect(safeEqual("a", "a")).toBe(true);
    expect(safeEqual("a", "ab")).toBe(false);
  });
});

describe("config", () => {
  const env = { ADMIN_USERNAME: "boss", ADMIN_PASSWORD_HASH: HASH, ADMIN_SESSION_SECRET: SECRET };
  it("is present only when all three are valid", () => {
    expect(readAdminConfig(env)).toBeDefined();
    expect(readAdminConfig({ ...env, ADMIN_USERNAME: "" })).toBeUndefined();
    expect(readAdminConfig({ ...env, ADMIN_PASSWORD_HASH: undefined })).toBeUndefined();
    expect(readAdminConfig({ ...env, ADMIN_PASSWORD_HASH: "plaintext" })).toBeUndefined();
    expect(readAdminConfig({ ...env, ADMIN_SESSION_SECRET: "short" })).toBeUndefined();
    expect(readAdminConfig({})).toBeUndefined();
  });
});

describe("session", () => {
  const now = 1_800_000_000_000;
  it("accepts a fresh signed token", () => {
    const t = signSession(SECRET, now)!;
    expect(verifySession(t, SECRET, now + 1000)).toBe(true);
  });
  it("expires after 8 hours", () => {
    const t = signSession(SECRET, now)!;
    expect(verifySession(t, SECRET, now + (SESSION_TTL_SECONDS - 1) * 1000)).toBe(true);
    expect(verifySession(t, SECRET, now + (SESSION_TTL_SECONDS + 1) * 1000)).toBe(false);
  });
  it("rejects tampered payloads and signatures, and a different secret", () => {
    const t = signSession(SECRET, now)!;
    const [p, s] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ exp: 9_999_999_999 })).toString("base64url");
    expect(verifySession(`${forged}.${s}`, SECRET, now)).toBe(false);
    expect(verifySession(`${p}.${s.slice(0, -2)}AA`, SECRET, now)).toBe(false);
    expect(verifySession(t, SECRET + "x", now)).toBe(false);
    expect(verifySession("garbage", SECRET, now)).toBe(false);
    expect(verifySession(`${p}.`, SECRET, now)).toBe(false);
  });
  it("is closed when the secret or token is missing", () => {
    expect(signSession(undefined, now)).toBeUndefined();
    expect(signSession("short", now)).toBeUndefined();
    const t = signSession(SECRET, now)!;
    expect(verifySession(t, undefined, now)).toBe(false);
    expect(verifySession(t, "", now)).toBe(false);
    expect(verifySession(undefined, SECRET, now)).toBe(false);
  });
});

describe("proxy gate decision", () => {
  const now = 1_800_000_000_000;
  const t = signSession(SECRET, now)!;
  it("redirects /admin without a valid session", () => {
    expect(gateDecision("/admin", undefined, SECRET, now)).toBe("login");
    expect(gateDecision("/admin/anything", "bad.token", SECRET, now)).toBe("login");
    expect(gateDecision("/admin", t, SECRET, now + (SESSION_TTL_SECONDS + 5) * 1000)).toBe("login");
  });
  it("stays locked when the secret is not configured", () => {
    expect(gateDecision("/admin", t, undefined, now)).toBe("login");
  });
  it("lets a valid session, the login page and other routes through", () => {
    expect(gateDecision("/admin", t, SECRET, now)).toBe("next");
    expect(gateDecision("/admin/login", undefined, SECRET, now)).toBe("next");
    expect(gateDecision("/dashboard", undefined, SECRET, now)).toBe("next");
    expect(gateDecision("/administrator", undefined, SECRET, now)).toBe("next");
  });
});

describe("attempt counter", () => {
  it("blocks an IP after repeated failures and recovers after the window", () => {
    resetAttemptsForTests();
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) recordFailure("1.2.3.4", t0);
    expect(isBlocked("1.2.3.4", t0 + 1000)).toBe(true);
    expect(isBlocked("5.6.7.8", t0)).toBe(false);
    expect(isBlocked("1.2.3.4", t0 + 16 * 60 * 1000)).toBe(false);
  });
});
