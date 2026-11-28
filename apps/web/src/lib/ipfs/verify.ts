import { MAX_MANIFEST_BYTES, VERIFY_TIMEOUT_MS } from "./config";
import { hashBytes, isCommitmentHash, parseManifestBytes, type Manifest } from "./manifest";

// Integrity verification on retrieval (AC-IPFS-04, -05). Content is untrusted: nothing is rendered here,
// only hashed and schema-validated. SSRF prevention: only the configured gateway host and strict CIDs.

export type VerifyStatus = "verified" | "mismatch" | "unavailable" | "invalid";
export type VerifyResult = { status: VerifyStatus; computedHash?: `0x${string}`; manifest?: Manifest };

const CID_V0 = /^Qm[1-9A-HJ-NP-Za-km-z]{44}$/;
const CID_V1_BASE32 = /^b[a-z2-7]{50,120}$/;

export function isValidCid(cid: string): boolean {
  return CID_V0.test(cid) || CID_V1_BASE32.test(cid);
}

/** `ipfs://CID` -> CID, or null when the URI is not a plain ipfs:// URI with a valid CID (no path, query or fragment). */
export function cidFromUri(uri: string): string | null {
  const m = /^ipfs:\/\/([^/?#]+)$/.exec(uri);
  return m && isValidCid(m[1]) ? m[1] : null;
}

/** Accepts `name.mypinata.cloud` or `https://name.mypinata.cloud/`; returns the bare host or null. */
export function normalizeGatewayHost(raw: string | undefined): string | null {
  if (!raw) return null;
  const host = raw.trim().replace(/^https:\/\//i, "").replace(/\/+$/, "");
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(host) ? host.toLowerCase() : null;
}

export function gatewayUrl(host: string, cid: string): string {
  return `https://${host}/ipfs/${cid}`;
}

/** Pure check shared by server and client: hash the bytes, compare with the on-chain commitment, validate schema. */
export function verifyBytes(bytes: Uint8Array, expectedHash: string): VerifyResult {
  if (!isCommitmentHash(expectedHash)) return { status: "invalid" };
  const computedHash = hashBytes(bytes);
  if (computedHash.toLowerCase() !== expectedHash.toLowerCase()) return { status: "mismatch", computedHash }; // never "ok"
  const parsed = parseManifestBytes(bytes);
  if (!parsed.ok) return { status: "invalid", computedHash };
  return { status: "verified", computedHash, manifest: parsed.manifest };
}

async function readCapped(res: Response, cap: number): Promise<Uint8Array | null> {
  const len = Number(res.headers.get("content-length") ?? "0");
  if (len > cap) return null;
  if (!res.body) return null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

export async function verifyFromGateway(
  args: { cid: string; expectedHash: string; gatewayHost: string | null },
  fetchImpl: typeof fetch = fetch,
): Promise<VerifyResult> {
  if (!isValidCid(args.cid) || !isCommitmentHash(args.expectedHash)) return { status: "invalid" };
  if (!args.gatewayHost) return { status: "unavailable" };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), VERIFY_TIMEOUT_MS);
  try {
    const res = await fetchImpl(gatewayUrl(args.gatewayHost, args.cid), { signal: ctl.signal, redirect: "error", headers: { accept: "application/json" } });
    if (!res.ok) return { status: "unavailable" };
    const bytes = await readCapped(res, MAX_MANIFEST_BYTES);
    if (!bytes) return { status: "invalid" }; // too large to be a manifest
    return verifyBytes(bytes, args.expectedHash);
  } catch {
    return { status: "unavailable" };
  } finally {
    clearTimeout(timer);
  }
}
