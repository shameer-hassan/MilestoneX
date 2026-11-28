/** Time helpers. Contract time is a unix timestamp in seconds (bigint or number). */

const UNITS: Array<[string, number]> = [
  ["d", 86_400],
  ["h", 3_600],
  ["m", 60],
  ["s", 1],
];

/** 93784 -> "1d 2h 3m". Shows the two most significant non-zero units; "0s" for zero. */
export function formatDuration(seconds: number | bigint): string {
  let s = Number(seconds < 0 ? 0 : seconds);
  if (!Number.isFinite(s) || s <= 0) return "0s";
  const parts: string[] = [];
  for (const [label, size] of UNITS) {
    if (s >= size) {
      const n = Math.floor(s / size);
      s -= n * size;
      parts.push(`${n}${label}`);
    }
    if (parts.length === 2) break;
  }
  return parts.join(" ");
}

/** Long human form for windows: 600 -> "10 minutes", 90000 -> "1 day 1 hour". */
export function formatWindow(seconds: number | bigint): string {
  let s = Number(seconds);
  if (s <= 0) return "0 seconds";
  const out: string[] = [];
  for (const [label, size] of [["day", 86_400], ["hour", 3_600], ["minute", 60], ["second", 1]] as const) {
    if (s >= size) {
      const n = Math.floor(s / size);
      s -= n * size;
      out.push(`${n} ${label}${n === 1 ? "" : "s"}`);
    }
    if (out.length === 2) break;
  }
  return out.join(" ");
}

export function formatTimestamp(ts: number | bigint, opts: { seconds?: boolean } = {}): string {
  const d = new Date(Number(ts) * 1000);
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(opts.seconds ? { second: "2-digit" } : {}),
  });
}

/** "in 2h 5m" / "5m ago" relative to `now` (both unix seconds). */
export function relativeTo(target: bigint | number, now: bigint | number): string {
  const diff = Number(target) - Number(now);
  return diff >= 0 ? `in ${formatDuration(diff)}` : `${formatDuration(-diff)} ago`;
}

export const MAX_UINT64 = (1n << 64n) - 1n;

/** Seconds -> unix seconds for a <input type="datetime-local"> value (local time). NaN-safe: returns undefined. */
export function localInputToUnix(value: string): bigint | undefined {
  if (!value) return undefined;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? BigInt(Math.floor(ms / 1000)) : undefined;
}

/** unix seconds -> value for <input type="datetime-local"> in local time. */
export function unixToLocalInput(ts: number | bigint): string {
  const d = new Date(Number(ts) * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
