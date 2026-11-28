import { createHash, randomBytes } from "node:crypto";
import type { BrowserContext, Route } from "@playwright/test";
import { NonceStore, RateLimiter } from "../../src/lib/ipfs/auth";
import { issueNonce, processUpload, type Pinner } from "../../src/lib/ipfs/upload";
import { verifyBytes } from "../../src/lib/ipfs/verify";
import { CHAIN_ID } from "./chain";

/**
 * In-memory Pinata + gateway stand-in (AC-E2E-01: "mocked Pinata"). It runs the REAL upload handler
 * (`processUpload`: wallet-signature check, MIME sniffing, manifest building, keccak256) with a fake pinner, and the REAL
 * verification logic (`verifyBytes`) over the stored bytes, so the browser flow is exercised end to end without network.
 */
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes: Uint8Array): string {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex"));
  let out = "";
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}
/** A real CIDv0 (sha2-256 multihash, base58btc) of the content. */
export function cidV0(bytes: Uint8Array): string {
  return base58(Buffer.concat([Buffer.from([0x12, 0x20]), createHash("sha256").update(bytes).digest()]));
}

export class MockIpfs {
  readonly store = new Map<string, Uint8Array>();
  readonly uploads: string[] = []; // CIDs of manifests, in order
  private nonces = new NonceStore();
  private limiter = new RateLimiter();
  /** "ok" (default) | "down" (gateway unreachable) | "tamper" (content differs from the committed hash) */
  gateway: "ok" | "down" | "tamper" = "ok";
  /** Make uploads fail (pin error). */
  failUploads = false;

  private pinner: Pinner = {
    pin: async (file) => {
      if (this.failUploads) throw new Error("pin failed");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const cid = cidV0(bytes);
      this.store.set(cid, bytes);
      if (file.name === "manifest.json") this.uploads.push(cid);
      return { cid, size: bytes.byteLength };
    },
  };

  private toRequest(route: Route): Request {
    const r = route.request();
    const body = r.postDataBuffer();
    return new Request(r.url(), {
      method: r.method(),
      headers: { ...r.headers(), "x-forwarded-for": "203.0.113.7" },
      ...(body ? { body: new Uint8Array(body), duplex: "half" } : {}),
    } as RequestInit);
  }
  private async respond(route: Route, status: number, body: unknown) {
    await route.fulfill({ status, contentType: "application/json", headers: { "cache-control": "no-store" }, body: JSON.stringify(body) });
  }

  async install(context: BrowserContext) {
    await context.route("**/api/ipfs/nonce*", async (route) => {
      const r = issueNonce(this.toRequest(route), { nonces: this.nonces, limiter: this.limiter }, CHAIN_ID, () => randomBytes(16).toString("hex"));
      await this.respond(route, r.status, r.body);
    });
    await context.route("**/api/ipfs/upload", async (route) => {
      const r = await processUpload(this.toRequest(route), { pinner: this.pinner, nonces: this.nonces, limiter: this.limiter });
      await this.respond(route, r.status, r.body);
    });
    await context.route("**/api/ipfs/verify*", async (route) => {
      const url = new URL(route.request().url());
      const cid = (url.searchParams.get("uri") ?? "").replace("ipfs://", "") || (url.searchParams.get("cid") ?? "");
      const hash = url.searchParams.get("hash") ?? "";
      if (this.gateway === "down") return this.respond(route, 200, { status: "unavailable" });
      let bytes = this.store.get(cid);
      if (!bytes) return this.respond(route, 200, { status: "unavailable" });
      if (this.gateway === "tamper") bytes = new TextEncoder().encode(new TextDecoder().decode(bytes) + " ");
      const r = verifyBytes(bytes, hash);
      return this.respond(route, 200, { status: r.status, computedHash: r.computedHash, manifest: r.manifest });
    });
  }
}
