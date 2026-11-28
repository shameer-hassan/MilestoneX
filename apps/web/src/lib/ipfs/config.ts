// Single source for upload limits (ADR-029) and allowed types (AC-IPFS-02). Shared by server and client.

export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per file
export const MAX_FILES = 5;
/** Hard cap on the request body: all files plus form overhead. */
export const MAX_BODY_BYTES = MAX_FILES * MAX_FILE_BYTES + 256 * 1024;
export const MAX_NOTE_CHARS = 2000;
export const MAX_FILENAME_CHARS = 100;
/** A manifest is small JSON; refuse to read more than this when verifying. */
export const MAX_MANIFEST_BYTES = 256 * 1024;

export const ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "text/plain",
  "application/json",
  "application/zip",
] as const;
export type AllowedMime = (typeof ALLOWED_MIME_TYPES)[number];
/** Only accepted when the client declares client-side encryption (AC-IPFS-06); the bytes are ciphertext. */
export const ENCRYPTED_MIME = "application/octet-stream";

export const MANIFEST_KINDS = ["metadata", "spec", "evidence", "reason", "dispute-evidence", "ruling"] as const;
export type ManifestKind = (typeof MANIFEST_KINDS)[number];

export const NONCE_TTL_MS = 5 * 60 * 1000;
export const UPLOAD_LIMIT_PER_ADDRESS = { max: 10, windowMs: 10 * 60 * 1000 };
export const UPLOAD_LIMIT_PER_IP = { max: 20, windowMs: 10 * 60 * 1000 };
export const NONCE_LIMIT_PER_IP = { max: 40, windowMs: 10 * 60 * 1000 };

export const VERIFY_TIMEOUT_MS = 10_000;

/** Shown wherever a user is about to upload (AC-IPFS-06). */
export const PUBLIC_CONTENT_WARNING =
  "Anything you upload to IPFS is public and effectively permanent. Anyone who sees the link can read it. Do not upload private or personal data unless you encrypted it first.";
