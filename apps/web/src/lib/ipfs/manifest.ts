import { keccak256 } from "viem";
import { z } from "zod";
import { MANIFEST_KINDS, MAX_FILENAME_CHARS, MAX_NOTE_CHARS } from "./config";

// Versioned evidence manifest (AC-IPFS-07, ADR-021). The manifest bytes are what gets hashed and committed.

const decimal = z.string().regex(/^\d{1,78}$/, "must be a decimal integer");

export const manifestFileSchema = z
  .object({
    name: z.string().min(1).max(MAX_FILENAME_CHARS),
    mimeType: z.string().min(1).max(100),
    size: z.number().int().positive(),
    cid: z.string().min(10).max(200),
  })
  .strict();

export const manifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    kind: z.enum(MANIFEST_KINDS),
    agreementId: decimal.optional(),
    milestoneId: decimal.optional(),
    uploader: z.string().regex(/^0x[0-9a-f]{40}$/),
    createdAt: z.string().datetime(),
    files: z.array(manifestFileSchema).max(5),
    note: z.string().max(MAX_NOTE_CHARS).optional(),
    encrypted: z.boolean().optional(),
    encryption: z
      .object({ algorithm: z.literal("AES-GCM"), iv: z.string().min(8).max(64), note: z.string().max(200).optional() })
      .strict()
      .optional(),
  })
  .strict();

export type Manifest = z.infer<typeof manifestSchema>;
export type ManifestFile = z.infer<typeof manifestFileSchema>;

/** Fixed key order and no whitespace, so the same logical manifest always yields the same bytes. */
export function serializeManifest(m: Manifest): Uint8Array {
  const ordered: Record<string, unknown> = {
    schemaVersion: m.schemaVersion,
    kind: m.kind,
    ...(m.agreementId !== undefined ? { agreementId: m.agreementId } : {}),
    ...(m.milestoneId !== undefined ? { milestoneId: m.milestoneId } : {}),
    uploader: m.uploader,
    createdAt: m.createdAt,
    files: m.files.map((f) => ({ name: f.name, mimeType: f.mimeType, size: f.size, cid: f.cid })),
    ...(m.note !== undefined ? { note: m.note } : {}),
    ...(m.encrypted !== undefined ? { encrypted: m.encrypted } : {}),
    ...(m.encryption !== undefined ? { encryption: m.encryption } : {}),
  };
  return new TextEncoder().encode(JSON.stringify(ordered));
}

/** keccak256 of the exact bytes (viem). This is the on-chain commitment (CONTRACT_DESIGN 7.1). */
export function hashBytes(bytes: Uint8Array): `0x${string}` {
  return keccak256(bytes);
}

export const ZERO_HASH = `0x${"0".repeat(64)}` as const;

export function isCommitmentHash(v: string): v is `0x${string}` {
  return /^0x[0-9a-fA-F]{64}$/.test(v) && !/^0x0{64}$/.test(v);
}

export function parseManifestBytes(bytes: Uint8Array): { ok: true; manifest: Manifest } | { ok: false } {
  try {
    const json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const r = manifestSchema.safeParse(json);
    return r.success ? { ok: true, manifest: r.data } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/** Strip path separators and control characters, cap the length. Never returns an empty name. */
export function sanitizeFilename(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").replace(/^\.+/, "").trim();
  const capped = cleaned.slice(0, MAX_FILENAME_CHARS);
  return capped.length > 0 ? capped : "file";
}
