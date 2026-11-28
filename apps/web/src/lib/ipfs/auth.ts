import { getAddress, isAddress, recoverMessageAddress } from "viem";
import { NONCE_TTL_MS } from "./config";

// Wallet-signed, single-use, short-lived nonce (ADR-028). personal_sign, no gas, no transaction.
// Store: in-memory per server instance. On a multi-instance deployment (Vercel serverless) the nonce may be
// issued by one instance and consumed by another; replace `NonceStore` with a shared KV for production.
// Documented residual risk in docs/ARCHITECTURE.md.

export type NonceRecord = { address: string; message: string; expiresAt: number };

export class NonceStore {
  private records = new Map<string, NonceRecord>();
  constructor(private readonly now: () => number = Date.now) {}

  issue(address: string, origin: string, chainId: number, nonce: string): { nonce: string; message: string; expiresAt: number } {
    this.sweep();
    const issuedAt = this.now();
    const expiresAt = issuedAt + NONCE_TTL_MS;
    const message = buildMessage({ address: getAddress(address), origin, chainId, nonce, issuedAt, expiresAt });
    this.records.set(nonce, { address: address.toLowerCase(), message, expiresAt });
    return { nonce, message, expiresAt };
  }

  /** Removes the nonce whatever the outcome: a failed attempt burns it too (no brute force on one nonce). */
  consume(nonce: string): NonceRecord | undefined {
    const r = this.records.get(nonce);
    this.records.delete(nonce);
    return r;
  }

  private sweep() {
    const t = this.now();
    for (const [k, v] of this.records) if (v.expiresAt <= t) this.records.delete(k);
    if (this.records.size > 10_000) this.records.clear(); // memory guard
  }
}

export function buildMessage(p: { address: string; origin: string; chainId: number; nonce: string; issuedAt: number; expiresAt: number }) {
  return [
    `${new URL(p.origin).host} wants you to authorize an evidence upload with your wallet.`,
    "",
    p.address,
    "",
    "Upload files to public IPFS through MilestoneX. This signature costs no gas and sends no transaction.",
    "",
    `URI: ${p.origin}`,
    `Chain ID: ${p.chainId}`,
    `Nonce: ${p.nonce}`,
    `Issued At: ${new Date(p.issuedAt).toISOString()}`,
    `Expiration Time: ${new Date(p.expiresAt).toISOString()}`,
  ].join("\n");
}

export type AuthResult = { ok: true; address: `0x${string}` } | { ok: false; reason: "missing" | "invalid-nonce" | "expired" | "bad-signature" };

export async function verifyUploadAuth(
  store: NonceStore,
  input: { address?: string; nonce?: string; signature?: string },
  now: () => number = Date.now,
): Promise<AuthResult> {
  const { address, nonce, signature } = input;
  if (!address || !nonce || !signature || !isAddress(address) || !/^0x[0-9a-fA-F]+$/.test(signature)) return { ok: false, reason: "missing" };
  const record = store.consume(nonce);
  if (!record || record.address !== address.toLowerCase()) return { ok: false, reason: "invalid-nonce" }; // unknown or replayed
  if (record.expiresAt <= now()) return { ok: false, reason: "expired" };
  try {
    const recovered = await recoverMessageAddress({ message: record.message, signature: signature as `0x${string}` });
    if (recovered.toLowerCase() !== record.address) return { ok: false, reason: "bad-signature" };
    return { ok: true, address: getAddress(recovered) };
  } catch {
    return { ok: false, reason: "bad-signature" };
  }
}

/** Fixed-window limiter, keyed by string. In-memory (see note above). */
export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();
  constructor(private readonly now: () => number = Date.now) {}
  /** Returns true if the call is allowed. */
  take(key: string, limit: { max: number; windowMs: number }): boolean {
    const t = this.now();
    const cur = this.hits.get(key);
    if (!cur || cur.resetAt <= t) {
      this.hits.set(key, { count: 1, resetAt: t + limit.windowMs });
      if (this.hits.size > 20_000) this.hits.clear();
      return true;
    }
    cur.count += 1;
    return cur.count <= limit.max;
  }
}
