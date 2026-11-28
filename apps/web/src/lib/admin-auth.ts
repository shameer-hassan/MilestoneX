// Admin gate (server side only; never import from a client component). Node crypto only.
// Credentials come from server env vars: ADMIN_USERNAME, ADMIN_PASSWORD_HASH (scrypt, salted), ADMIN_SESSION_SECRET.
import { createHash, createHmac, randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "mx_admin";
export const SESSION_TTL_SECONDS = 8 * 60 * 60;
const N = 16384, R = 8, P = 1, KEYLEN = 64;
const MIN_SECRET_LENGTH = 32;

export type AdminConfig = { username: string; passwordHash: string; secret: string };

/** Returns the config, or undefined when anything is missing or malformed (the gate then stays locked: never fail open). */
export function readAdminConfig(env: Record<string, string | undefined> = process.env): AdminConfig | undefined {
  const username = env.ADMIN_USERNAME?.trim();
  const passwordHash = env.ADMIN_PASSWORD_HASH?.trim();
  const secret = env.ADMIN_SESSION_SECRET?.trim();
  if (!username || !passwordHash || !secret || secret.length < MIN_SECRET_LENGTH) return undefined;
  if (!parseHash(passwordHash)) return undefined;
  return { username, passwordHash, secret };
}

// Hash format: scrypt:N:r:p:<salt base64url>:<hash base64url>  (no dollar signs: safe in .env files and Vercel).
export function hashPasswordSync(password: string, salt: Buffer = randomBytes(16)): string {
  const key = scryptSync(password, salt, KEYLEN, { N, r: R, p: P });
  return `scrypt:${N}:${R}:${P}:${salt.toString("base64url")}:${key.toString("base64url")}`;
}

function parseHash(stored: string) {
  const parts = stored.split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return undefined;
  const [n, r, p] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  if (![n, r, p].every((x) => Number.isInteger(x) && x > 0) || n > 1 << 20 || r > 32 || p > 16) return undefined;
  const salt = Buffer.from(parts[4], "base64url");
  const key = Buffer.from(parts[5], "base64url");
  if (salt.length < 8 || key.length < 16) return undefined;
  return { n, r, p, salt, key };
}

function scryptAsync(password: string, salt: Buffer, keylen: number, opts: { N: number; r: number; p: number }) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, keylen, { ...opts, maxmem: 256 * 1024 * 1024 }, (e, k) => (e ? reject(e) : resolve(k))),
  );
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const h = parseHash(stored);
  if (!h) return false;
  const key = await scryptAsync(password, h.salt, h.key.length, { N: h.n, r: h.r, p: h.p });
  return key.length === h.key.length && timingSafeEqual(key, h.key);
}

const sha = (s: string) => createHash("sha256").update(s).digest();
/** Constant-time string comparison (both sides are hashed to equal length first). */
export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(sha(a), sha(b));
}

/** Checks both fields; the password is always verified so timing does not reveal a wrong username. */
export async function checkCredentials(cfg: AdminConfig, username: string, password: string): Promise<boolean> {
  const userOk = safeEqual(username, cfg.username);
  const passOk = await verifyPassword(password, cfg.passwordHash);
  return userOk && passOk;
}

const mac = (payload: string, secret: string) => createHmac("sha256", secret).update(payload).digest();

export function signSession(secret: string | undefined, nowMs: number = Date.now()): string | undefined {
  if (!secret || secret.length < MIN_SECRET_LENGTH) return undefined;
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS })).toString("base64url");
  return `${payload}.${mac(payload, secret).toString("base64url")}`;
}

/** True only for a token signed with this secret that has not expired. */
export function verifySession(token: string | undefined, secret: string | undefined, nowMs: number = Date.now()): boolean {
  if (!token || !secret || secret.length < MIN_SECRET_LENGTH) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const given = Buffer.from(sig, "base64url");
  const want = mac(payload, secret);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return false;
  try {
    const { exp } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { exp?: unknown };
    return typeof exp === "number" && Number.isFinite(exp) && exp * 1000 > nowMs;
  } catch {
    return false;
  }
}

/**
 * Brute-force slowdown. NOTE: this counter lives in memory, so on Vercel it is per serverless instance and resets on
 * cold start; it is a speed bump, not a hard limit. The fixed failure delay and the scrypt cost apply on every instance.
 */
const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;
export const FAILURE_DELAY_MS = 800;
const attempts = new Map<string, { count: number; first: number }>();
export function isBlocked(ip: string, now = Date.now()): boolean {
  const a = attempts.get(ip);
  if (!a) return false;
  if (now - a.first > WINDOW_MS) { attempts.delete(ip); return false; }
  return a.count >= MAX_FAILURES;
}
export function recordFailure(ip: string, now = Date.now()) {
  const a = attempts.get(ip);
  if (!a || now - a.first > WINDOW_MS) attempts.set(ip, { count: 1, first: now });
  else a.count += 1;
  if (attempts.size > 5000) attempts.clear();
}
export function clearFailures(ip: string) { attempts.delete(ip); }
export function resetAttemptsForTests() { attempts.clear(); }
