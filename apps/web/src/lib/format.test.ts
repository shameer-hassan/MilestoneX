import { describe, expect, it } from "vitest";
import { shortenHex } from "./format";

describe("shortenHex", () => {
  it("shortens long values", () => {
    expect(shortenHex("0x1234567890abcdef1234567890abcdef12345678")).toBe("0x1234…5678");
  });
  it("keeps short values", () => {
    expect(shortenHex("0x1234")).toBe("0x1234");
  });
});
