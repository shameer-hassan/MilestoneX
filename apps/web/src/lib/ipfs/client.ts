// Client-side helpers (browser or node). Contains NO secrets: it talks to /api/ipfs/* only.
import type { ManifestKind } from "./config";
import { hashBytes, isCommitmentHash } from "./manifest";
import type { VerifyResult } from "./verify";

export class IntegrityError extends Error {
  constructor() {
    super("Upload integrity check failed, retry");
    this.name = "IntegrityError";
  }
}

export type UploadedEvidence = {
  cid: string;
  uri: string;
  hash: `0x${string}`;
  manifest: string;
  files: { name: string; mimeType: string; size: number; cid: string }[];
};

export type UploadInput = {
  address: `0x${string}`;
  /** Wallet `personal_sign` of the message (wagmi `signMessageAsync({ message })`). */
  signMessage: (message: string) => Promise<`0x${string}`>;
  kind: ManifestKind;
  files?: File[];
  note?: string;
  agreementId?: string;
  milestoneId?: string;
  encryption?: { iv: string };
};

/** nonce -> wallet signature -> multipart upload -> local keccak256 over the returned manifest bytes (AC-IPFS-03). */
export async function uploadEvidence(input: UploadInput, fetchImpl: typeof fetch = fetch): Promise<UploadedEvidence> {
  const nr = await fetchImpl(`/api/ipfs/nonce?address=${input.address}`);
  if (!nr.ok) throw new Error("Could not start the upload. Please retry.");
  const { nonce, message } = (await nr.json()) as { nonce: string; message: string };
  const signature = await input.signMessage(message);

  const form = new FormData();
  form.set("address", input.address);
  form.set("nonce", nonce);
  form.set("signature", signature);
  form.set("kind", input.kind);
  if (input.agreementId) form.set("agreementId", input.agreementId);
  if (input.milestoneId) form.set("milestoneId", input.milestoneId);
  if (input.note) form.set("note", input.note);
  if (input.encryption) {
    form.set("encrypted", "true");
    form.set("encryptionIv", input.encryption.iv);
  }
  for (const f of input.files ?? []) form.append("files", f);

  const res = await fetchImpl("/api/ipfs/upload", { method: "POST", body: form });
  const body = (await res.json().catch(() => ({}))) as Partial<UploadedEvidence> & { message?: string };
  if (!res.ok) throw new Error(body.message ?? "Upload failed. Please retry.");
  if (!body.manifest || !body.hash || !body.cid || !body.uri || !isCommitmentHash(body.hash)) throw new IntegrityError();

  const local = hashBytes(new TextEncoder().encode(body.manifest));
  if (local.toLowerCase() !== body.hash.toLowerCase() || body.uri !== `ipfs://${body.cid}`) throw new IntegrityError(); // block the tx
  return { cid: body.cid, uri: body.uri, hash: local, manifest: body.manifest, files: body.files ?? [] };
}

/** Verify displayed evidence against the on-chain hash via the server route (gateway host stays server-side). */
export async function verifyEvidence(uri: string, expectedHash: string, fetchImpl: typeof fetch = fetch): Promise<VerifyResult> {
  try {
    const res = await fetchImpl(`/api/ipfs/verify?uri=${encodeURIComponent(uri)}&hash=${encodeURIComponent(expectedHash)}`);
    const body = (await res.json()) as VerifyResult;
    return ["verified", "mismatch", "unavailable", "invalid"].includes(body.status) ? body : { status: "unavailable" };
  } catch {
    return { status: "unavailable" };
  }
}

// ---- Optional client-side encryption (AC-IPFS-06). The key never leaves the browser and is not stored. ----

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function encryptBytes(plain: Uint8Array): Promise<{ cipher: Uint8Array; iv: string; key: string }> {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain as BufferSource));
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  return { cipher, iv: b64(iv), key: b64(raw) }; // show `key` to the user once
}

export async function decryptBytes(cipher: Uint8Array, iv: string, keyB64: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", unb64(keyB64) as BufferSource, "AES-GCM", false, ["decrypt"]);
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) as BufferSource }, key, cipher as BufferSource));
}
