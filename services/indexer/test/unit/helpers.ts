import type { Ctx, Ev, Params, Store } from "../../src/lib/types.js";

export const FUNDER = "0xAaAAaAaaAaAaAaaAaAAAAAAAAaaaAaAaAaaAaaAa";
export const RECIPIENT = "0xBBbbBBbBbBbbbbBbbBbBBbBbbbbBbbbbBBbBbbbB";
export const APPROVER = "0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC";
export const ARBITRATOR = "0xDDddDdDdDdDDDdDDddDDddDDDDdDdDDDDdDDdDdD";
export const KEEPER = "0xEeeeeEeeEeEeeEeEeEeEeEeEeEeEeEeEeEeEeEeE";
export const H = (n: number) => "0x" + n.toString(16).padStart(64, "0");
export const ETH = 10n ** 18n;
export const MAX = (1n << 256n) - 1n;

type Table = Map<string, { id: string }>;

/** In-memory stand-in for Envio's entity store (get/set only), used where the Envio runtime cannot run. */
export class MemDb {
  tables: Record<string, Table> = {};
  ctx: Ctx;
  constructor() {
    const names = ["Agreement", "Milestone", "Evidence", "Rejection", "Dispute", "DisputeEvidence", "Credit", "Claim", "Balance", "ArbitratorRole", "PauserRole", "ProtocolState", "EventLog", "Inconsistency"];
    const ctx: Record<string, Store<{ id: string }>> = {};
    for (const n of names) {
      const t: Table = (this.tables[n] = new Map());
      ctx[n] = { get: async (id) => t.get(id), set: (e) => void t.set(e.id, structuredClone(e)) };
    }
    this.ctx = ctx as unknown as Ctx;
  }
  all<T>(name: string): T[] { return [...this.tables[name].values()] as T[]; }
  get<T>(name: string, id: string): T { return this.tables[name].get(id) as T; }
  snapshot(): string {
    return JSON.stringify(
      Object.fromEntries(Object.entries(this.tables).map(([k, t]) => [k, [...t.entries()].sort(([a], [b]) => a.localeCompare(b))])),
      (_k, v) => (typeof v === "bigint" ? `${v}n` : v),
    );
  }
}

let log = 0;
export function resetClock() { log = 0; }
/** Builds an event at a given block/time. logIndex auto-increments to keep ids unique. */
export function ev<K extends keyof Params>(_name: K, params: Params[K], block = 10, time = 1_000, logIndex?: number): Ev<Params[K]> {
  const li = logIndex ?? log++;
  return { params, chainId: 11155111, logIndex: li, srcAddress: "0x0", block: { number: block, timestamp: time }, transaction: { hash: H(block * 1000 + li) } };
}
