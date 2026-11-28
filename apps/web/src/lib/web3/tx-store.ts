/**
 * Browser-side transaction bookkeeping (best effort, advisory only; never used to enable actions - AC-WEB-14).
 * - Last 20 submitted hashes per account (localStorage) for the history page.
 * - "Indexer sync" store: the block of the most recent confirmed transaction, so the UI can show the indexer-lag
 *   notice until `chain_metadata.latest_processed_block` catches up (AC-IDX-12).
 */

export type LocalTx = {
  hash: `0x${string}`;
  label: string;
  agreementId?: string;
  chainId: number;
  submittedAt: number; // ms
  status: "pending" | "confirmed" | "failed";
  blockNumber?: string; // decimal string
};

const MAX_LOCAL = 20;
const key = (chainId: number, account: string) => `mx:tx:${chainId}:${account.toLowerCase()}`;

function storage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function readLocalTxs(chainId: number, account: string, s: Storage | undefined = storage()): LocalTx[] {
  try {
    const raw = s?.getItem(key(chainId, account));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (t): t is LocalTx => !!t && typeof t === "object" && typeof (t as LocalTx).hash === "string" && /^0x[0-9a-fA-F]{64}$/.test((t as LocalTx).hash),
    );
  } catch {
    return [];
  }
}

export function upsertLocalTx(chainId: number, account: string, tx: LocalTx, s: Storage | undefined = storage()): LocalTx[] {
  const list = readLocalTxs(chainId, account, s).filter((t) => t.hash.toLowerCase() !== tx.hash.toLowerCase());
  list.unshift(tx);
  const trimmed = list.slice(0, MAX_LOCAL);
  try {
    s?.setItem(key(chainId, account), JSON.stringify(trimmed));
  } catch {
    /* storage full or blocked: advisory data only */
  }
  notifyLocalTxs();
  return trimmed;
}

// ---- tiny external stores (useSyncExternalStore) ------------------------------------------------------------------

type Listener = () => void;
const localListeners = new Set<Listener>();
export const subscribeLocalTxs = (l: Listener) => {
  localListeners.add(l);
  return () => localListeners.delete(l);
};
let localVersion = 0;
export const getLocalTxVersion = () => localVersion;
function notifyLocalTxs() {
  localVersion++;
  for (const l of localListeners) l();
}

/** Block number of the newest confirmed transaction that the indexer may not have processed yet. */
let awaitedBlock: bigint | undefined;
const syncListeners = new Set<Listener>();
export const subscribeIndexSync = (l: Listener) => {
  syncListeners.add(l);
  return () => syncListeners.delete(l);
};
export const getAwaitedBlock = () => awaitedBlock;
export function awaitIndexerBlock(block: bigint) {
  if (awaitedBlock === undefined || block > awaitedBlock) awaitedBlock = block;
  for (const l of syncListeners) l();
}
export function clearAwaitedBlock(upTo: bigint) {
  if (awaitedBlock !== undefined && upTo >= awaitedBlock) {
    awaitedBlock = undefined;
    for (const l of syncListeners) l();
  }
}
