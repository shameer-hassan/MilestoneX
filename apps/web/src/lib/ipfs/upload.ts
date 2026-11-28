import {
  ENCRYPTED_MIME, MANIFEST_KINDS, MAX_BODY_BYTES, MAX_FILE_BYTES, MAX_FILES, MAX_NOTE_CHARS,
  NONCE_LIMIT_PER_IP, UPLOAD_LIMIT_PER_ADDRESS, UPLOAD_LIMIT_PER_IP, type ManifestKind,
} from "./config";
import { NonceStore, RateLimiter, verifyUploadAuth } from "./auth";
import { hashBytes, sanitizeFilename, serializeManifest, type Manifest } from "./manifest";
import { sniffMatchesDeclared } from "./sniff";

/** Narrow interface over the Pinata SDK so the handler is testable without network (AC-IPFS-01). */
export interface Pinner {
  pin(file: File, meta: { name: string; keyvalues: Record<string, string> }): Promise<{ cid: string; size: number }>;
}

export type UploadDeps = {
  pinner: Pinner;
  nonces: NonceStore;
  limiter: RateLimiter;
  now?: () => number;
};

export type ApiResult = { status: number; body: Record<string, unknown> };
const fail = (status: number, error: string, message: string): ApiResult => ({ status, body: { error, message } });

export const clientIp = (req: Request) => (req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown");

export function issueNonce(
  req: Request, deps: Pick<UploadDeps, "nonces" | "limiter">, chainId: number, randomNonce: () => string,
): ApiResult {
  const url = new URL(req.url);
  const address = url.searchParams.get("address") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return fail(400, "bad-address", "A valid wallet address is required.");
  if (!deps.limiter.take(`nonce:ip:${clientIp(req)}`, NONCE_LIMIT_PER_IP)) return fail(429, "rate-limited", "Too many requests. Try again later.");
  const issued = deps.nonces.issue(address, url.origin, chainId, randomNonce());
  return { status: 200, body: issued };
}

const isDecimal = (v: string) => /^\d{1,78}$/.test(v);

export async function processUpload(req: Request, deps: UploadDeps): Promise<ApiResult> {
  const now = deps.now ?? Date.now;

  const declaredLength = Number(req.headers.get("content-length") ?? "0");
  if (declaredLength > MAX_BODY_BYTES) return fail(413, "too-large", "Upload is too large.");
  if (!deps.limiter.take(`upload:ip:${clientIp(req)}`, UPLOAD_LIMIT_PER_IP)) return fail(429, "rate-limited", "Too many uploads. Try again later.");

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail(400, "bad-request", "Malformed upload request.");
  }
  const text = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : undefined;
  };

  // Required authentication fields (checked before any heavy work; verified below).
  const address = text("address");
  const nonce = text("nonce");
  const signature = text("signature");
  if (!address || !nonce || !signature) return fail(401, "unauthorized", "A wallet signature is required.");

  // Input validation (no side effects, nonce not yet consumed).
  const kind = text("kind") as ManifestKind | undefined;
  if (!kind || !(MANIFEST_KINDS as readonly string[]).includes(kind)) return fail(400, "bad-kind", "Unknown document kind.");
  const agreementId = text("agreementId");
  const milestoneId = text("milestoneId");
  if ((agreementId !== undefined && !isDecimal(agreementId)) || (milestoneId !== undefined && !isDecimal(milestoneId))) {
    return fail(400, "bad-id", "agreementId and milestoneId must be decimal integers.");
  }
  const note = text("note");
  if (note !== undefined && note.length > MAX_NOTE_CHARS) return fail(400, "note-too-long", `Note is limited to ${MAX_NOTE_CHARS} characters.`);
  const encrypted = text("encrypted") === "true";
  const iv = text("encryptionIv");
  if (encrypted && (!iv || !/^[A-Za-z0-9+/=_-]{8,64}$/.test(iv))) return fail(400, "bad-encryption", "Encrypted uploads need an initialisation vector.");

  const files = form.getAll("files").filter((v): v is File => typeof v !== "string");
  if (files.length > MAX_FILES) return fail(413, "too-many-files", `At most ${MAX_FILES} files per submission.`);
  if (files.length === 0 && !note) return fail(400, "empty", "Add at least one file or a note.");

  const loaded: { name: string; mime: string; bytes: Uint8Array }[] = [];
  for (const f of files) {
    if (f.size === 0) return fail(400, "empty-file", "Empty files are not accepted.");
    if (f.size > MAX_FILE_BYTES) return fail(413, "too-large", "A file exceeds the 10 MB limit.");
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (bytes.byteLength > MAX_FILE_BYTES) return fail(413, "too-large", "A file exceeds the 10 MB limit.");
    const mime = (f.type || "").split(";")[0].trim().toLowerCase();
    const sniff = sniffMatchesDeclared(bytes, mime, encrypted);
    if (!sniff.ok) {
      return sniff.reason === "type-not-allowed"
        ? fail(415, "type-not-allowed", "This file type is not allowed.")
        : fail(415, "content-mismatch", "File content does not match its declared type.");
    }
    loaded.push({ name: sanitizeFilename(f.name), mime, bytes });
  }

  // Wallet-signed single-use nonce (ADR-028).
  const auth = await verifyUploadAuth(deps.nonces, { address, nonce, signature }, now);
  if (!auth.ok) return fail(401, "unauthorized", "Wallet signature missing, invalid, expired or already used.");
  if (!deps.limiter.take(`upload:addr:${auth.address.toLowerCase()}`, UPLOAD_LIMIT_PER_ADDRESS)) {
    return fail(429, "rate-limited", "Too many uploads for this address. Try again later.");
  }

  const keyvalues: Record<string, string> = { app: "milestonex", kind, ...(agreementId ? { agreementId } : {}) };
  try {
    const manifestFiles: Manifest["files"] = [];
    for (const f of loaded) {
      const copy = new Uint8Array(f.bytes); // detach from the request buffer
      const pinned = await deps.pinner.pin(new File([copy as BlobPart], f.name, { type: f.mime }), { name: f.name, keyvalues: { ...keyvalues, role: "file" } });
      manifestFiles.push({ name: f.name, mimeType: f.mime, size: f.bytes.byteLength, cid: pinned.cid });
    }
    const manifest: Manifest = {
      schemaVersion: 1,
      kind,
      ...(agreementId ? { agreementId } : {}),
      ...(milestoneId ? { milestoneId } : {}),
      uploader: auth.address.toLowerCase(),
      createdAt: new Date(now()).toISOString(),
      files: manifestFiles,
      ...(note ? { note } : {}),
      ...(encrypted ? { encrypted: true, encryption: { algorithm: "AES-GCM" as const, iv: iv!, note: "Key is held by the uploader only." } } : {}),
    };
    const bytes = serializeManifest(manifest);
    const hash = hashBytes(bytes);
    const pinnedManifest = await deps.pinner.pin(new File([bytes as BlobPart], "manifest.json", { type: "application/json" }), {
      name: `milestonex-${kind}-manifest`, keyvalues: { ...keyvalues, role: "manifest", hash },
    });
    if (pinnedManifest.size !== bytes.byteLength) return fail(502, "pin-failed", "Could not store the document. Please retry.");
    return {
      status: 200,
      body: {
        cid: pinnedManifest.cid,
        uri: `ipfs://${pinnedManifest.cid}`,
        hash,
        size: bytes.byteLength,
        mimeType: "application/json",
        manifest: new TextDecoder().decode(bytes), // lets the client recompute keccak256 itself (AC-IPFS-03)
        files: manifestFiles,
      },
    };
  } catch {
    return fail(502, "pin-failed", "Could not store the document. Please retry."); // never forward provider errors
  }
}

export { ENCRYPTED_MIME };
