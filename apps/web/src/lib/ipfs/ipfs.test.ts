// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { keccak256 } from "viem";
import { NonceStore, RateLimiter } from "./auth";
import { decryptBytes, encryptBytes, IntegrityError, uploadEvidence, verifyEvidence } from "./client";
import { MAX_FILE_BYTES, MAX_FILES } from "./config";
import { hashBytes, isCommitmentHash, manifestSchema, parseManifestBytes, sanitizeFilename, serializeManifest, ZERO_HASH } from "./manifest";
import { sniffMatchesDeclared } from "./sniff";
import { issueNonce, processUpload, type Pinner, type UploadDeps } from "./upload";
import { cidFromUri, gatewayUrl, isValidCid, normalizeGatewayHost, verifyBytes, verifyFromGateway } from "./verify";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const pngBytes = (n = 64) => Uint8Array.from([...PNG, ...new Array(Math.max(0, n - PNG.length)).fill(7)]);
const pdfBytes = (n = 64) => Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, ...new Array(Math.max(0, n - 5)).fill(65)]);
const CID = (i: number) => `bafkrei${"a".repeat(44)}${"abcdefghij"[i % 10]}`;

class FakePinner implements Pinner {
  pins: { name: string; bytes: Uint8Array; keyvalues: Record<string, string> }[] = [];
  fail = false;
  async pin(file: File, meta: { name: string; keyvalues: Record<string, string> }) {
    if (this.fail) throw new Error("Pinata 401 secret-jwt-value eyJhbGci.leak");
    const bytes = new Uint8Array(await file.arrayBuffer());
    this.pins.push({ name: meta.name, bytes, keyvalues: meta.keyvalues });
    return { cid: CID(this.pins.length), size: bytes.byteLength };
  }
}

function setup(startMs = 1_800_000_000_000) {
  let t = startMs;
  const now = () => t;
  const deps: UploadDeps = { pinner: new FakePinner(), nonces: new NonceStore(now), limiter: new RateLimiter(now), now };
  return { deps, pinner: deps.pinner as FakePinner, advance: (ms: number) => (t += ms), now };
}
let nonceCounter = 0;
const rnd = () => `n${(nonceCounter++).toString(16).padStart(8, "0")}abcdef0123456789`;

async function authFor(s: ReturnType<typeof setup>, key = generatePrivateKey(), signer = key) {
  const acct = privateKeyToAccount(key);
  const issued = issueNonce(new Request(`http://localhost/api/ipfs/nonce?address=${acct.address}`), s.deps, 11155111, rnd);
  const { nonce, message } = issued.body as { nonce: string; message: string };
  const signature = await privateKeyToAccount(signer).signMessage({ message });
  return { acct, nonce, message, signature };
}

type FormOpts = { address: string; nonce?: string; signature?: string; kind?: string; files?: File[]; note?: string; extra?: Record<string, string> };
function formReq(o: FormOpts, headers: Record<string, string> = {}) {
  const f = new FormData();
  f.set("address", o.address);
  if (o.nonce) f.set("nonce", o.nonce);
  if (o.signature) f.set("signature", o.signature);
  f.set("kind", o.kind ?? "evidence");
  f.set("agreementId", "7");
  f.set("milestoneId", "1");
  if (o.note) f.set("note", o.note);
  for (const [k, v] of Object.entries(o.extra ?? {})) f.set(k, v);
  for (const file of o.files ?? []) f.append("files", file);
  return new Request("http://localhost/api/ipfs/upload", { method: "POST", body: f, headers });
}
const png = (name = "proof.png", n = 64) => new File([pngBytes(n) as BlobPart], name, { type: "image/png" });

async function okUpload(s: ReturnType<typeof setup>, files: File[] = [png()], note?: string) {
  const a = await authFor(s);
  const r = await processUpload(formReq({ address: a.acct.address, nonce: a.nonce, signature: a.signature, files, note }), s.deps);
  return { r, a };
}

describe("upload route: signature (AC-IPFS-01, ADR-028)", () => {
  it("accepts a valid signature and returns { cid, uri, hash } with a correct keccak256 of the manifest bytes", async () => {
    const s = setup();
    const { r, a } = await okUpload(s, [png(), new File([pdfBytes() as BlobPart], "a.pdf", { type: "application/pdf" })], "done");
    expect(r.status).toBe(200);
    const body = r.body as { cid: string; uri: string; hash: string; manifest: string; files: unknown[] };
    expect(body.uri).toBe(`ipfs://${body.cid}`);
    const bytes = new TextEncoder().encode(body.manifest);
    expect(body.hash).toBe(keccak256(bytes));
    // the manifest pinned to IPFS is byte-identical to the one that was hashed (AC-IPFS-03)
    const pinned = s.pinner.pins.at(-1)!;
    expect(Buffer.from(pinned.bytes).equals(Buffer.from(bytes))).toBe(true);
    expect(keccak256(pinned.bytes)).toBe(body.hash);
    const parsed = parseManifestBytes(bytes);
    expect(parsed.ok && parsed.manifest).toMatchObject({ schemaVersion: 1, kind: "evidence", agreementId: "7", milestoneId: "1", uploader: a.acct.address.toLowerCase(), note: "done" });
    expect(body.files).toHaveLength(2);
    expect(s.pinner.pins).toHaveLength(3);
    expect(s.pinner.pins[0].keyvalues).toMatchObject({ app: "milestonex", kind: "evidence", agreementId: "7" });
  });
  it("rejects a missing signature (401)", async () => {
    const s = setup();
    const a = await authFor(s);
    const r = await processUpload(formReq({ address: a.acct.address, nonce: a.nonce, files: [png()] }), s.deps);
    expect(r.status).toBe(401);
  });
  it("rejects a signature by another key (401)", async () => {
    const s = setup();
    const a = await authFor(s, generatePrivateKey(), generatePrivateKey());
    const r = await processUpload(formReq({ address: a.acct.address, nonce: a.nonce, signature: a.signature, files: [png()] }), s.deps);
    expect(r.status).toBe(401);
    expect(s.pinner.pins).toHaveLength(0);
  });
  it("rejects a replayed nonce (401), and a failed attempt burns the nonce", async () => {
    const s = setup();
    const a = await authFor(s);
    const mk = () => formReq({ address: a.acct.address, nonce: a.nonce, signature: a.signature, files: [png()] });
    expect((await processUpload(mk(), s.deps)).status).toBe(200);
    expect((await processUpload(mk(), s.deps)).status).toBe(401);
    const bad = await authFor(s, generatePrivateKey(), generatePrivateKey());
    await processUpload(formReq({ address: bad.acct.address, nonce: bad.nonce, signature: bad.signature, files: [png()] }), s.deps);
    const again = await processUpload(formReq({ address: bad.acct.address, nonce: bad.nonce, signature: await privateKeyToAccount(generatePrivateKey()).signMessage({ message: bad.message }), files: [png()] }), s.deps);
    expect(again.status).toBe(401);
  });
  it("rejects an expired nonce (401)", async () => {
    const s = setup();
    const a = await authFor(s);
    s.advance(5 * 60 * 1000 + 1);
    const r = await processUpload(formReq({ address: a.acct.address, nonce: a.nonce, signature: a.signature, files: [png()] }), s.deps);
    expect(r.status).toBe(401);
  });
  it("rejects a nonce presented for a different address (401)", async () => {
    const s = setup();
    const a = await authFor(s);
    const other = privateKeyToAccount(generatePrivateKey());
    const r = await processUpload(formReq({ address: other.address, nonce: a.nonce, signature: await other.signMessage({ message: a.message }), files: [png()] }), s.deps);
    expect(r.status).toBe(401);
  });
  it("nonce endpoint validates the address and rate limits", () => {
    const s = setup();
    expect(issueNonce(new Request("http://localhost/api/ipfs/nonce?address=nope"), s.deps, 11155111, rnd).status).toBe(400);
    const addr = privateKeyToAccount(generatePrivateKey()).address;
    let last = 200;
    for (let i = 0; i < 41; i++) last = issueNonce(new Request(`http://localhost/api/ipfs/nonce?address=${addr}`), s.deps, 11155111, rnd).status;
    expect(last).toBe(429);
  });
});

describe("upload route: limits and types (AC-IPFS-02)", () => {
  it("accepts exactly 10 MB and rejects 10 MB + 1 (413)", async () => {
    const s = setup();
    const exact = new File([pdfBytes(MAX_FILE_BYTES) as BlobPart], "big.pdf", { type: "application/pdf" });
    expect((await okUpload(s, [exact])).r.status).toBe(200);
    const over = new File([pdfBytes(MAX_FILE_BYTES + 1) as BlobPart], "big.pdf", { type: "application/pdf" });
    expect((await okUpload(s, [over])).r.status).toBe(413);
  });
  it("accepts 5 files and rejects 6 (413)", async () => {
    const s = setup();
    expect((await okUpload(s, Array.from({ length: MAX_FILES }, (_, i) => png(`f${i}.png`)))).r.status).toBe(200);
    expect((await okUpload(s, Array.from({ length: MAX_FILES + 1 }, (_, i) => png(`f${i}.png`)))).r.status).toBe(413);
  });
  it("rejects a disallowed type (415) and HTML disguised as text (415)", async () => {
    const s = setup();
    const exe = new File([new Uint8Array([0x4d, 0x5a, 0x90, 0]) as BlobPart], "a.exe", { type: "application/x-msdownload" });
    expect((await okUpload(s, [exe])).r.status).toBe(415);
    const html = new File(["<!DOCTYPE html><script>alert(1)</script>"], "a.txt", { type: "text/plain" });
    expect((await okUpload(s, [html])).r.status).toBe(415);
    const htmlType = new File(["<html></html>"], "a.html", { type: "text/html" });
    expect((await okUpload(s, [htmlType])).r.status).toBe(415);
  });
  it("rejects spoofed MIME: PNG bytes declared as PDF (415 content-mismatch)", async () => {
    const s = setup();
    const spoof = new File([pngBytes() as BlobPart], "x.pdf", { type: "application/pdf" });
    const { r } = await okUpload(s, [spoof]);
    expect(r.status).toBe(415);
    expect((r.body as { error: string }).error).toBe("content-mismatch");
  });
  it("rejects empty files and empty submissions (400)", async () => {
    const s = setup();
    expect((await okUpload(s, [new File([], "e.txt", { type: "text/plain" })])).r.status).toBe(400);
    expect((await okUpload(s, [])).r.status).toBe(400);
  });
  it("allows a note-only submission (reasons)", async () => {
    const s = setup();
    expect((await okUpload(s, [], "I reject because the logo is missing")).r.status).toBe(200);
  });
  it("rejects bad kind, bad ids and over-long notes (400)", async () => {
    const s = setup();
    const a = await authFor(s);
    const base = { address: a.acct.address, nonce: a.nonce, signature: a.signature, files: [png()] };
    expect((await processUpload(formReq({ ...base, kind: "script" }), s.deps)).status).toBe(400);
    expect((await processUpload(formReq({ ...base, extra: { agreementId: "1; DROP" } }), s.deps)).status).toBe(400);
    expect((await processUpload(formReq({ ...base, note: "x".repeat(2001) }), s.deps)).status).toBe(400);
  });
  it("sanitises filenames and sniffing works per type", async () => {
    expect(sanitizeFilename("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFilename("C:\\Users\\x\\evil<>.png")).toBe("evil.png");
    expect(sanitizeFilename("a".repeat(500)).length).toBe(100);
    expect(sanitizeFilename("..")).toBe("file");
    expect(sanitizeFilename("")).toBe("file");
    expect(sniffMatchesDeclared(new TextEncoder().encode("{\"a\":1}"), "application/json", false).ok).toBe(true);
    expect(sniffMatchesDeclared(new TextEncoder().encode("{oops"), "application/json", false).ok).toBe(false);
    expect(sniffMatchesDeclared(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0]), "application/zip", false).ok).toBe(true);
    expect(sniffMatchesDeclared(new Uint8Array([1, 2, 3]), "application/octet-stream", false).ok).toBe(false);
    expect(sniffMatchesDeclared(new Uint8Array([1, 2, 3]), "application/octet-stream", true).ok).toBe(true);
  });
  it("encrypted uploads are accepted as ciphertext and recorded in the manifest", async () => {
    const s = setup();
    const a = await authFor(s);
    const cipher = new File([new Uint8Array([9, 8, 7, 6, 5]) as BlobPart], "secret.bin", { type: "application/octet-stream" });
    const r = await processUpload(formReq({ address: a.acct.address, nonce: a.nonce, signature: a.signature, files: [cipher], extra: { encrypted: "true", encryptionIv: "AAAAAAAAAAAAAAAA" } }), s.deps);
    expect(r.status).toBe(200);
    const m = parseManifestBytes(new TextEncoder().encode((r.body as { manifest: string }).manifest));
    expect(m.ok && m.manifest).toMatchObject({ encrypted: true, encryption: { algorithm: "AES-GCM", iv: "AAAAAAAAAAAAAAAA" } });
  });
  it("rate limits uploads per address", async () => {
    const s = setup();
    const key = generatePrivateKey();
    let last = 200;
    for (let i = 0; i < 11; i++) {
      const a = await authFor(s, key);
      last = (await processUpload(formReq({ address: a.acct.address, nonce: a.nonce, signature: a.signature, files: [png()] }), s.deps)).status;
    }
    expect(last).toBe(429);
  });
  it("oversize Content-Length is refused before reading the body (413)", async () => {
    const s = setup();
    const a = await authFor(s);
    const r = await processUpload(formReq({ address: a.acct.address, nonce: a.nonce, signature: a.signature, files: [png()] }, { "content-length": String(60 * 1024 * 1024) }), s.deps);
    expect(r.status).toBe(413);
  });
});

describe("upload route: error mapping hides secrets (IPFS-T02)", () => {
  it("maps provider failures to a safe 502 without leaking the provider message", async () => {
    const s = setup();
    s.pinner.fail = true;
    const { r } = await okUpload(s);
    expect(r.status).toBe(502);
    expect(JSON.stringify(r.body)).not.toMatch(/secret|jwt|eyJ|Pinata/i);
  });
});

describe("manifest and hashing (IPFS-T08, T20)", () => {
  const m = { schemaVersion: 1 as const, kind: "evidence" as const, agreementId: "1", uploader: `0x${"a".repeat(40)}`, createdAt: "2026-11-27T10:00:00.000Z", files: [{ name: "a.png", mimeType: "image/png", size: 5, cid: CID(1) }] };
  it("serialisation is deterministic and the hash equals keccak256 of the bytes", () => {
    const b1 = serializeManifest(m);
    const b2 = serializeManifest({ ...m });
    expect(Buffer.from(b1).equals(Buffer.from(b2))).toBe(true);
    expect(hashBytes(b1)).toBe(keccak256(b1));
    expect(parseManifestBytes(b1).ok).toBe(true);
  });
  it("schema rejects unknown keys, bad kinds, long notes and malformed JSON", () => {
    expect(manifestSchema.safeParse({ ...m, extra: 1 }).success).toBe(false);
    expect(manifestSchema.safeParse({ ...m, kind: "other" }).success).toBe(false);
    expect(manifestSchema.safeParse({ ...m, note: "x".repeat(2001) }).success).toBe(false);
    expect(manifestSchema.safeParse({ ...m, schemaVersion: 2 }).success).toBe(false);
    expect(parseManifestBytes(new TextEncoder().encode("not json")).ok).toBe(false);
    expect(parseManifestBytes(new Uint8Array([0xff, 0xfe])).ok).toBe(false);
  });
  it("zero hash is never a valid commitment", () => {
    expect(isCommitmentHash(ZERO_HASH)).toBe(false);
    expect(isCommitmentHash("0x1234")).toBe(false);
    expect(isCommitmentHash(keccak256("0x01"))).toBe(true);
  });
});

describe("verification (AC-IPFS-04, -05)", () => {
  const bytes = serializeManifest({ schemaVersion: 1, kind: "evidence", uploader: `0x${"b".repeat(40)}`, createdAt: "2026-11-27T10:00:00.000Z", files: [] , note: "hello" });
  const hash = hashBytes(bytes);
  const okFetch = (b: Uint8Array, status = 200): typeof fetch => (async () => new Response(b as BlobPart, { status })) as typeof fetch;

  it("verified when bytes hash to the on-chain value", () => expect(verifyBytes(bytes, hash).status).toBe("verified"));
  it("one flipped byte -> mismatch, never verified", () => {
    const tampered = new Uint8Array(bytes);
    tampered[tampered.length - 3] ^= 1;
    expect(verifyBytes(tampered, hash).status).toBe("mismatch");
  });
  it("valid hash but not a manifest -> invalid document", () => {
    const junk = new TextEncoder().encode("hello world");
    expect(verifyBytes(junk, hashBytes(junk)).status).toBe("invalid");
  });
  it("gateway: verified / mismatch / 404 / network error / timeout-like abort / oversize", async () => {
    const cid = CID(3);
    expect((await verifyFromGateway({ cid, expectedHash: hash, gatewayHost: "gw.example.com" }, okFetch(bytes))).status).toBe("verified");
    const bad = new Uint8Array(bytes); bad[5] ^= 1;
    expect((await verifyFromGateway({ cid, expectedHash: hash, gatewayHost: "gw.example.com" }, okFetch(bad))).status).toBe("mismatch");
    expect((await verifyFromGateway({ cid, expectedHash: hash, gatewayHost: "gw.example.com" }, okFetch(bytes, 404))).status).toBe("unavailable");
    expect((await verifyFromGateway({ cid, expectedHash: hash, gatewayHost: "gw.example.com" }, (async () => { throw new Error("down"); }) as typeof fetch)).status).toBe("unavailable");
    expect((await verifyFromGateway({ cid, expectedHash: hash, gatewayHost: null })).status).toBe("unavailable");
    expect((await verifyFromGateway({ cid, expectedHash: hash, gatewayHost: "gw.example.com" }, okFetch(new Uint8Array(300 * 1024)))).status).toBe("invalid");
  });
  it("SSRF: only strict CIDs and the configured host are fetched", async () => {
    let called = 0;
    const spy = (async () => { called++; return new Response(bytes as BlobPart); }) as typeof fetch;
    for (const evil of ["../../etc/passwd", "http://169.254.169.254/", "QmShort", `${CID(1)}/../x`, "bafy?x=1", ""]) {
      expect((await verifyFromGateway({ cid: evil, expectedHash: hash, gatewayHost: "gw.example.com" }, spy)).status).toBe("invalid");
    }
    expect(called).toBe(0);
    expect(isValidCid(CID(1))).toBe(true);
    expect(isValidCid("QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG")).toBe(true);
    expect(cidFromUri(`ipfs://${CID(1)}`)).toBe(CID(1));
    expect(cidFromUri(`ipfs://${CID(1)}/path`)).toBeNull();
    expect(cidFromUri("https://evil.com/ipfs/x")).toBeNull();
    expect(normalizeGatewayHost("https://my-gw.mypinata.cloud/")).toBe("my-gw.mypinata.cloud");
    expect(normalizeGatewayHost("evil.com/path?x")).toBeNull();
    expect(normalizeGatewayHost("localhost")).toBeNull();
    expect(gatewayUrl("gw.example.com", CID(1))).toBe(`https://gw.example.com/ipfs/${CID(1)}`);
  });
  it("redirects are not followed (fetch is called with redirect: error)", async () => {
    let init: RequestInit | undefined;
    await verifyFromGateway({ cid: CID(1), expectedHash: hash, gatewayHost: "gw.example.com" }, (async (_u: unknown, i?: RequestInit) => { init = i; return new Response(bytes as BlobPart); }) as typeof fetch);
    expect(init?.redirect).toBe("error");
  });
  it("client verifyEvidence degrades to unavailable on network failure", async () => {
    expect((await verifyEvidence(`ipfs://${CID(1)}`, hash, (async () => { throw new Error("x"); }) as typeof fetch)).status).toBe("unavailable");
  });
});

describe("client upload helper (IPFS-T10, AC-IPFS-03)", () => {
  function wire(tamper?: (b: Record<string, unknown>) => void) {
    const s = setup();
    const acct = privateKeyToAccount(generatePrivateKey());
    const f: typeof fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = new URL(String(url), "http://localhost");
      const req = new Request(u, init);
      if (u.pathname.endsWith("/nonce")) {
        const r = issueNonce(req, s.deps, 11155111, rnd);
        return Response.json(r.body, { status: r.status });
      }
      const r = await processUpload(req, s.deps);
      if (tamper) tamper(r.body);
      return Response.json(r.body, { status: r.status });
    }) as typeof fetch;
    return { f, acct };
  }
  it("returns a hash equal to keccak256(manifest bytes) computed locally", async () => {
    const { f, acct } = wire();
    const r = await uploadEvidence({ address: acct.address, signMessage: (message) => acct.signMessage({ message }), kind: "evidence", files: [png()], agreementId: "3", milestoneId: "0" }, f);
    expect(r.hash).toBe(keccak256(new TextEncoder().encode(r.manifest)));
    expect(r.uri).toBe(`ipfs://${r.cid}`);
    expect(isCommitmentHash(r.hash)).toBe(true);
  });
  it("blocks the transaction when the server hash does not match the manifest (tampered response)", async () => {
    const { f, acct } = wire((b) => { b.hash = keccak256("0x1234"); });
    await expect(uploadEvidence({ address: acct.address, signMessage: (message) => acct.signMessage({ message }), kind: "evidence", files: [png()] }, f)).rejects.toBeInstanceOf(IntegrityError);
  });
  it("surfaces server errors as safe messages", async () => {
    const { f, acct } = wire();
    await expect(uploadEvidence({ address: acct.address, signMessage: (message) => acct.signMessage({ message }), kind: "evidence", files: [new File(["<html>"], "a.html", { type: "text/html" })] }, f)).rejects.toThrow(/not allowed/);
  });
});

describe("encryption round trip (IPFS-T17)", () => {
  it("AES-GCM encrypt/decrypt", async () => {
    const plain = new TextEncoder().encode("confidential evidence");
    const { cipher, iv, key } = await encryptBytes(plain);
    expect(Buffer.from(cipher).includes(Buffer.from(plain))).toBe(false);
    expect(new TextDecoder().decode(await decryptBytes(cipher, iv, key))).toBe("confidential evidence");
    const wrong = await encryptBytes(plain);
    await expect(decryptBytes(cipher, iv, wrong.key)).rejects.toThrow();
  });
});

describe("secret hygiene (IPFS-T03)", () => {
  const root = join(__dirname, "..", "..");
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const src = walk(root).filter((p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(".test.ts") && !p.endsWith(".test.tsx"));
  it("PINATA_JWT is only referenced from server-only modules; no NEXT_PUBLIC_PINATA anywhere", () => {
    const users = src.filter((p) => readFileSync(p, "utf8").includes("PINATA_JWT")).map((p) => p.replace(root, "").replaceAll("\\", "/"));
    expect(users).toEqual(["/lib/ipfs/server.ts"]);
    expect(src.some((p) => /NEXT_PUBLIC_PINATA/.test(readFileSync(p, "utf8")))).toBe(false);
  });
  it("no client component or client helper imports the server module or the pinata SDK", () => {
    for (const p of src) {
      const t = readFileSync(p, "utf8");
      const isClientish = /^["']use client["']/m.test(t) || p.includes(`${"components"}`) || p.endsWith("ipfs\\client.ts") || p.endsWith("ipfs/client.ts");
      if (isClientish) {
        expect(t, p).not.toMatch(/from ["'](pinata|.*ipfs\/server|\.\/server)["']/);
      }
    }
  });
});
