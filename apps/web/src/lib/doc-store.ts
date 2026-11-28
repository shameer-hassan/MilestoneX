/**
 * Metadata / specification documents are committed on-chain only as hashes (the ipfs:// link is not emitted for
 * `metadataHash`). The creator's browser remembers the link per hash, and the share link carries it as `?doc=<cid>`.
 * Best effort: everything is re-verified against the hash before it is shown (AC-IPFS-04).
 */
const key = (hash: string) => `mx:doc:${hash.toLowerCase()}`;

function store(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function saveDocUri(hash: string, uri: string, s: Storage | undefined = store()) {
  try {
    s?.setItem(key(hash), uri);
  } catch {
    /* ignore */
  }
}

export function readDocUri(hash: string, s: Storage | undefined = store()): string | undefined {
  try {
    return s?.getItem(key(hash)) ?? undefined;
  } catch {
    return undefined;
  }
}
