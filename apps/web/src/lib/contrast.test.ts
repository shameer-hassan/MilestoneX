import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TOKENS, contrastRatio } from "./contrast";

describe("design token contrast (AC-WEB-19)", () => {
  const css = readFileSync(join(__dirname, "../app/globals.css"), "utf8").toLowerCase();

  it("TOKENS mirror the values declared in globals.css", () => {
    for (const hex of Object.values(TOKENS)) {
      expect(css, hex).toContain(hex);
    }
  });

  it("normal text pairs reach 4.5:1", () => {
    const pairs: [keyof typeof TOKENS, keyof typeof TOKENS][] = [
      ["ink", "cream"],
      ["ink", "white"],
      ["mutedText", "cream"],
      ["mutedText", "white"],
      ["mutedText", "sand"],
      ["white", "brown"],
      ["white", "brownHover"],
      ["brown", "cream"],
      ["success", "successSoft"],
      ["success", "cream"],
      ["warning", "warningSoft"],
      ["warning", "cream"],
      ["danger", "dangerSoft"],
      ["danger", "cream"],
      ["info", "infoSoft"],
      ["info", "cream"],
    ];
    for (const [fg, bg] of pairs) {
      expect(contrastRatio(TOKENS[fg], TOKENS[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("UI boundaries and focus reach 3:1", () => {
    expect(contrastRatio(TOKENS.brown, TOKENS.cream)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(TOKENS.inputBorder, TOKENS.white)).toBeGreaterThanOrEqual(3);
  });

  it("documents why the old muted colour is not used for text", () => {
    expect(contrastRatio(TOKENS.muted, TOKENS.cream)).toBeLessThan(4.5);
    expect(contrastRatio(TOKENS.bronze, TOKENS.cream)).toBeLessThan(3);
  });
});
