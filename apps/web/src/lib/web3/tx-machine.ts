import type { HumanError } from "@/lib/web3/errors";

/**
 * AC-WEB-04: one state machine for every write.
 *
 *   idle -> preparing (uploads, signatures) -> simulating -> awaiting-signature -> pending -> confirmed
 *                                  \-> failed-simulation        \-> rejected          \-> reverted | replaced | timeout
 *
 * `confirmed` is only reachable from `pending` through a receipt with status "success" (never optimistic).
 */
export type TxPhase =
  | "idle"
  | "preparing"
  | "simulating"
  | "awaiting-signature"
  | "pending"
  | "confirmed"
  | "rejected"
  | "reverted"
  | "failed-simulation"
  | "replaced"
  | "timeout"
  | "account-changed";

export type TxState = {
  phase: TxPhase;
  hash?: `0x${string}`;
  blockNumber?: bigint;
  error?: HumanError;
  /** Account that started the transaction (lower-case); used to detect an account change (AC-WEB-02). */
  account?: string;
  startedAt?: number;
};

export type TxEvent =
  | { type: "start"; account: string; at: number }
  | { type: "simulate" }
  | { type: "signature" }
  | { type: "submitted"; hash: `0x${string}` }
  | { type: "confirmed"; blockNumber: bigint }
  | { type: "reverted"; error?: HumanError }
  | { type: "rejected"; error: HumanError }
  | { type: "simulation-failed"; error: HumanError }
  | { type: "replaced"; hash: `0x${string}`; reason: "repriced" | "cancelled" | "replaced" }
  | { type: "timeout" }
  | { type: "account-changed" }
  | { type: "reset" };

export const INITIAL_TX: TxState = { phase: "idle" };

/** Phases in which the primary button must be disabled (no double submit). */
export const BUSY_PHASES: readonly TxPhase[] = ["preparing", "simulating", "awaiting-signature", "pending"];
export const isBusy = (s: TxState) => BUSY_PHASES.includes(s.phase);
export const isFinal = (s: TxState) => ["confirmed", "rejected", "reverted", "failed-simulation", "replaced"].includes(s.phase);

/** Allowed transitions; anything else is ignored (the reducer is total and never throws). */
const NEXT: Record<TxEvent["type"], readonly TxPhase[]> = {
  start: ["idle", "confirmed", "rejected", "reverted", "failed-simulation", "replaced", "timeout", "account-changed"],
  simulate: ["preparing", "idle"],
  signature: ["simulating"],
  submitted: ["awaiting-signature"],
  confirmed: ["pending", "timeout"],
  reverted: ["pending", "timeout"],
  rejected: ["awaiting-signature", "preparing", "simulating"],
  "simulation-failed": ["simulating", "preparing"],
  replaced: ["pending", "timeout"],
  timeout: ["pending"],
  "account-changed": ["preparing", "simulating", "awaiting-signature", "pending", "timeout"],
  reset: ["idle", "confirmed", "rejected", "reverted", "failed-simulation", "replaced", "timeout", "account-changed"],
};

export function txReducer(state: TxState, event: TxEvent): TxState {
  if (!NEXT[event.type].includes(state.phase)) return state;
  switch (event.type) {
    case "start":
      return { phase: "preparing", account: event.account.toLowerCase(), startedAt: event.at };
    case "simulate":
      return { ...state, phase: "simulating" };
    case "signature":
      return { ...state, phase: "awaiting-signature" };
    case "submitted":
      return { ...state, phase: "pending", hash: event.hash };
    case "confirmed":
      return { ...state, phase: "confirmed", blockNumber: event.blockNumber, error: undefined };
    case "reverted":
      return { ...state, phase: "reverted", error: event.error };
    case "rejected":
      return { ...state, phase: "rejected", error: event.error };
    case "simulation-failed":
      return { ...state, phase: "failed-simulation", error: event.error };
    case "replaced":
      return { ...state, phase: "replaced", hash: event.hash };
    case "timeout":
      return { ...state, phase: "timeout" };
    case "account-changed":
      return { ...state, phase: "account-changed" };
    case "reset":
      return INITIAL_TX;
  }
}
