/** WCAG 2.x relative luminance and contrast ratio helpers (used by tests and the style guide). */
function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(foreground: string, background: string): number {
  const [hi, lo] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

/** Design tokens mirrored from globals.css (kept in sync by tokens.test.ts, which parses the CSS). */
export const TOKENS = {
  white: "#ffffff",
  cream: "#faf8f5",
  sand: "#f5ede3",
  tan: "#e8d7c3",
  bronze: "#b48a64",
  brown: "#5d4037",
  brownHover: "#4a332b",
  ink: "#2f2925",
  muted: "#82756b",
  mutedText: "#6b5f56",
  inputBorder: "#8f7d6c",
  success: "#2f6b3f",
  successSoft: "#e7f0e3",
  warning: "#7a4f0e",
  warningSoft: "#f8ecd3",
  danger: "#a1342a",
  dangerSoft: "#f9e4e0",
  info: "#2d5a78",
  infoSoft: "#e3edf3",
} as const;
