import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const srcRoot = join(__dirname, "..");
const sources: { path: string; text: string }[] = [];
const walk = (d: string) => {
  for (const e of readdirSync(d)) {
    const p = join(d, e);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(e) && !/\.test\./.test(e) && !p.includes(`${sep}contracts${sep}generated.ts`)) {
      sources.push({ path: relative(srcRoot, p).split(sep).join("/"), text: readFileSync(p, "utf8") });
    }
  }
};
walk(srcRoot);

describe("source hygiene", () => {
  it("F-D4-01: no fixed gas limits anywhere (Sepolia gas is about 3x the local figures)", () => {
    const offenders = sources.filter((s) => /\bgasLimit\b|\bgas\s*:\s*[0-9n_]/.test(s.text)).map((s) => s.path);
    expect(offenders).toEqual([]);
  });

  it("XR-3: server-only Pinata settings are never referenced outside the server module", () => {
    const offenders = sources.filter((s) => /PINATA_(JWT|GATEWAY)/.test(s.text)).map((s) => s.path);
    expect(offenders.every((p) => p === "lib/ipfs/server.ts")).toBe(true);
    expect(sources.some((s) => /NEXT_PUBLIC_PINATA/.test(s.text))).toBe(false);
  });

  it("WEB-T03 / AC-WEB-03: the stale hand-typed address variables are gone", () => {
    expect(sources.filter((s) => /NEXT_PUBLIC_(ESCROW|FACTORY)_ADDRESS/.test(s.text))).toEqual([]);
  });

  it("evidence and document links are never rendered with dangerouslySetInnerHTML", () => {
    expect(sources.filter((s) => /dangerouslySetInnerHTML/.test(s.text)).map((s) => s.path)).toEqual([]);
  });

  it("every outbound link that opens a new tab sets rel=noopener", () => {
    for (const s of sources) {
      const tags = s.text.match(/<a\b[^>]*target="_blank"[^>]*>/g) ?? [];
      for (const t of tags) expect(t, `${s.path}: ${t}`).toMatch(/rel="noopener noreferrer"/);
    }
  });
});
