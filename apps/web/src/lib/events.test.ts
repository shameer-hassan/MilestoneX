import { describe, expect, it } from "vitest";
import { eventAmount } from "./events";

describe("eventAmount", () => {
  it("returns a bigint amount when present", () => expect(eventAmount({ amount: 5n })).toBe(5n));
  it("returns undefined when the event has no amount", () => {
    expect(eventAmount(undefined)).toBeUndefined();
    expect(eventAmount({ amount: "5" })).toBeUndefined();
    expect(eventAmount({})).toBeUndefined();
  });
});
