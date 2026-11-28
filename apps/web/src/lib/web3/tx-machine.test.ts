import { describe, expect, it } from "vitest";
import { INITIAL_TX, isBusy, txReducer, type TxEvent, type TxState } from "./tx-machine";

const run = (events: TxEvent[], from: TxState = INITIAL_TX) => events.reduce(txReducer, from);
const HASH = `0x${"ab".repeat(32)}` as const;
const START: TxEvent = { type: "start", account: "0xAbC0000000000000000000000000000000000001", at: 1 };
const ERR = { kind: "unknown", title: "t", message: "m" } as const;

describe("transaction state machine (AC-WEB-04, WEB-T14)", () => {
  it("happy path: preparing -> simulating -> awaiting-signature -> pending -> confirmed", () => {
    const phases: string[] = [];
    let s = INITIAL_TX;
    const events: TxEvent[] = [START, { type: "simulate" }, { type: "signature" }, { type: "submitted", hash: HASH }, { type: "confirmed", blockNumber: 5n }];
    for (const e of events) {
      s = txReducer(s, e);
      phases.push(s.phase);
    }
    expect(phases).toEqual(["preparing", "simulating", "awaiting-signature", "pending", "confirmed"]);
    expect(s.hash).toBe(HASH);
    expect(s.blockNumber).toBe(5n);
    expect(s.account).toBe("0xabc0000000000000000000000000000000000001");
  });

  it("rejection in the wallet", () => {
    expect(run([START, { type: "simulate" }, { type: "signature" }, { type: "rejected", error: ERR }]).phase).toBe("rejected");
  });

  it("simulation failure happens before any wallet prompt", () => {
    const s = run([START, { type: "simulate" }, { type: "simulation-failed", error: ERR }]);
    expect(s.phase).toBe("failed-simulation");
    expect(s.hash).toBeUndefined();
  });

  it("revert, replacement and timeout all come from pending; a timed-out tx can still confirm", () => {
    const pending = run([START, { type: "simulate" }, { type: "signature" }, { type: "submitted", hash: HASH }]);
    expect(txReducer(pending, { type: "reverted", error: ERR }).phase).toBe("reverted");
    expect(txReducer(pending, { type: "replaced", hash: HASH, reason: "cancelled" }).phase).toBe("replaced");
    const timedOut = txReducer(pending, { type: "timeout" });
    expect(timedOut.phase).toBe("timeout");
    expect(txReducer(timedOut, { type: "confirmed", blockNumber: 9n }).phase).toBe("confirmed");
  });

  it("never reaches confirmed without a pending transaction (no optimistic success)", () => {
    expect(txReducer(INITIAL_TX, { type: "confirmed", blockNumber: 1n })).toBe(INITIAL_TX);
    expect(run([START, { type: "confirmed", blockNumber: 1n }]).phase).toBe("preparing");
    expect(run([START, { type: "simulate" }, { type: "submitted", hash: HASH }]).phase).toBe("simulating");
  });

  it("a second start while busy is ignored (no double submit)", () => {
    const s = run([START, { type: "simulate" }]);
    expect(txReducer(s, START)).toBe(s);
    expect(isBusy(s)).toBe(true);
  });

  it("account change marks an in-flight transaction and reset returns to idle", () => {
    const s = run([START, { type: "simulate" }, { type: "signature" }, { type: "submitted", hash: HASH }, { type: "account-changed" }]);
    expect(s.phase).toBe("account-changed");
    expect(txReducer(s, { type: "reset" })).toEqual(INITIAL_TX);
  });
});
