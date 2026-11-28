import { describe, expect, it } from "vitest";
import { amountToPercent, percentOfAmount, rulingSplit, timeoutSplit } from "./split";

describe("dispute payout preview (WEB-T51, INV-10)", () => {
  it("timeout split floors the recipient share and gives the remainder to the funder", () => {
    expect(timeoutSplit(500_000_000_000_000n, 5000)).toEqual({ recipient: 250_000_000_000_000n, funder: 250_000_000_000_000n });
    expect(timeoutSplit(5n, 5000)).toEqual({ recipient: 2n, funder: 3n });
    expect(timeoutSplit(1n, 9999).recipient).toBe(0n);
    expect(timeoutSplit(10n, 10_000)).toEqual({ recipient: 10n, funder: 0n });
    expect(timeoutSplit(10n, 0)).toEqual({ recipient: 0n, funder: 10n });
  });
  it("always sums to the amount, including near uint128 max", () => {
    const max = (1n << 128n) - 1n;
    for (const bps of [0, 1, 3333, 5000, 9999, 10000]) {
      const s = timeoutSplit(max, bps);
      expect(s.recipient + s.funder).toBe(max);
    }
  });
  it("ruling preview validates recipientAmount <= amount", () => {
    expect(rulingSplit(100n, 40n)).toEqual({ recipient: 40n, funder: 60n, valid: true });
    expect(rulingSplit(100n, 101n).valid).toBe(false);
    expect(rulingSplit(100n, -1n).valid).toBe(false);
    expect(rulingSplit(100n, 100n)).toEqual({ recipient: 100n, funder: 0n, valid: true });
  });
  it("slider conversion round-trips for whole percents", () => {
    expect(percentOfAmount(1000n, 25)).toBe(250n);
    expect(percentOfAmount(1000n, 150)).toBe(1000n);
    expect(amountToPercent(1000n, 250n)).toBe(25);
    expect(amountToPercent(0n, 0n)).toBe(0);
  });
});
