import { describe, expect, it } from "vitest";
import { formatEth } from "./format";

describe("formatEth", () => {
  it("formats zero and whole numbers", () => {
    expect(formatEth(0n)).toBe("0");
    expect(formatEth(2_000_000_000_000_000_000n)).toBe("2");
  });

  it("trims trailing zeros", () => {
    expect(formatEth(1_500_000_000_000_000_000n)).toBe("1.5");
    expect(formatEth(1_230_000_000_000_000_000n)).toBe("1.23");
  });

  it("truncates (never rounds up) to maxDecimals", () => {
    expect(formatEth(1_999_999_999_999_999_999n)).toBe("1.9999");
    expect(formatEth(1_234_567_890_000_000_000n, { maxDecimals: 2 })).toBe("1.23");
  });

  it("shows tiny non-zero amounts as less-than", () => {
    expect(formatEth(1n)).toBe("<0.0001");
    expect(formatEth(99_999_999_999_999n)).toBe("<0.0001");
    expect(formatEth(1n, { maxDecimals: 2 })).toBe("<0.01");
  });

  it("groups thousands and keeps bigint precision for huge values", () => {
    expect(formatEth(1_234_567_890_123_456_789_012n)).toBe("1,234.5678");
    expect(formatEth(123_456_789_012_345_678_901_234_567n, { maxDecimals: 0 })).toBe("123,456,789");
  });

  it("handles negative values", () => {
    expect(formatEth(-1_500_000_000_000_000_000n)).toBe("-1.5");
  });
});
