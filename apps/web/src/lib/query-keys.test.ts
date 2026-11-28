import { describe, expect, it } from "vitest";
import { isUserScopedKey, qk } from "./query-keys";

describe("query keys (AC-WEB-02, WEB-T08)", () => {
  it("user-scoped keys embed the lower-cased address, so accounts never share cache entries", () => {
    const a = qk.user("0xAAAA000000000000000000000000000000000001", "agreement", "1");
    const b = qk.user("0xBBBB000000000000000000000000000000000002", "agreement", "1");
    expect(a).not.toEqual(b);
    expect(a).toContain("0xaaaa000000000000000000000000000000000001");
    expect(qk.user(undefined, "x")).toContain("anon");
  });
  it("identifies keys of one account for cache clearing on switch/disconnect", () => {
    const addr = "0xAAAA000000000000000000000000000000000001";
    expect(isUserScopedKey(qk.user(addr, "claimable", "3"), addr)).toBe(true);
    expect(isUserScopedKey(qk.user("0xBBBB000000000000000000000000000000000002", "claimable", "3"), addr)).toBe(false);
    expect(isUserScopedKey(qk.public("protocol"), addr)).toBe(false);
  });
});
