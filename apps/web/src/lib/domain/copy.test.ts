import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { FORBIDDEN_CLAIMS, LEVEL1_EXPLANATION } from "./copy";

const srcRoot = join(__dirname, "../..");
const read = (rel: string) => readFileSync(join(srcRoot, rel), "utf8");

describe("Level 1 verification wording (AC-WEB-21)", () => {
  it("WEB-T78: landing, create-agreement review step and milestone card use the shared copy constant", () => {
    expect(read("app/page.tsx")).toContain("LEVEL1_EXPLANATION");
    expect(read("components/pages/create-agreement-page.tsx")).toMatch(/data-testid="level1-review"[\s\S]*LEVEL1_EXPLANATION/);
    expect(read("components/pages/create-agreement-page.tsx")).toMatch(/data-testid="level1-create"/);
    expect(read("components/pages/agreement-page.tsx")).toMatch(/data-testid="level1-note"[^>]*>\{LEVEL1_EXPLANATION\}/);
  });

  it("states the required message", () => {
    expect(LEVEL1_EXPLANATION).toContain("does not check that the work is genuine");
    expect(LEVEL1_EXPLANATION).toContain("approval happens automatically after the review window");
    expect(LEVEL1_EXPLANATION).toContain("open a dispute");
  });

  it("WEB-T79: no UI source claims automatic, oracle-based or legally binding verification", () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d)) {
        const p = join(d, e);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx$/.test(e) && !/\.test\./.test(e) && !p.includes(`${sep}design-system${sep}`)) files.push(p);
      }
    };
    walk(srcRoot);
    walk(join(srcRoot, "..", "src"));
    const bad: string[] = [];
    for (const f of new Set(files)) {
      const text = readFileSync(f, "utf8") + (f.endsWith(`${sep}page.tsx`) ? "" : "");
      for (const re of FORBIDDEN_CLAIMS) if (re.test(text)) bad.push(`${f}: ${re}`);
    }
    expect(bad).toEqual([]);
    expect(LEVEL1_EXPLANATION).not.toMatch(/verified/i);
  });
});
