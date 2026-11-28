import { ALLOWED_MIME_TYPES, ENCRYPTED_MIME } from "./config";

// Magic-byte checks (AC-IPFS-02): the declared type must match the content, and HTML-like text is refused so
// nothing pinned here can render as a page from a gateway.

const startsWith = (b: Uint8Array, sig: number[]) => sig.every((v, i) => b[i] === v);

const HTML_LIKE = /^\s*(<!doctype\s+html|<html|<head|<body|<script|<svg|<iframe)/i;

export type SniffResult = { ok: true } | { ok: false; reason: "type-not-allowed" | "content-mismatch" };

export function sniffMatchesDeclared(bytes: Uint8Array, declared: string, encrypted: boolean): SniffResult {
  if (encrypted) {
    return declared === ENCRYPTED_MIME ? { ok: true } : { ok: false, reason: "type-not-allowed" };
  }
  if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(declared)) return { ok: false, reason: "type-not-allowed" };
  let match = false;
  switch (declared) {
    case "application/pdf":
      match = startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
      break;
    case "image/png":
      match = startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      break;
    case "image/jpeg":
      match = startsWith(bytes, [0xff, 0xd8, 0xff]);
      break;
    case "application/zip":
      match = startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]);
      break;
    case "text/plain":
    case "application/json": {
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        if (text.includes("\u0000") || HTML_LIKE.test(text)) {
          match = false;
        } else if (declared === "application/json") {
          JSON.parse(text);
          match = true;
        } else {
          match = true;
        }
      } catch {
        match = false;
      }
      break;
    }
  }
  return match ? { ok: true } : { ok: false, reason: "content-mismatch" };
}
