// Client-bundle secret scan (AC-WEB-20, WEB-T71). Run after `next build`: pnpm --filter web scan:bundle
// Fails (exit 1) when .next/static contains: the configured PINATA_JWT value, any JWT-shaped token, the literal
// variable name PINATA_JWT, or ANY 0x+64-hex value that is configured as a secret in the git-ignored env files
// (private keys). Other 0x+64-hex strings (library constants, selectors, public hash fixtures) are only counted.
// Secret values are never printed.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const staticDir = join(root, ".next", "static");
if (!existsSync(staticDir)) {
  console.error("No .next/static directory. Run `pnpm --filter web build` first.");
  process.exit(2);
}

const walk = (dir, out = []) => {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};

// Secrets to look for: values from the environment or the git-ignored .env.local (read, never printed).
const secrets = [];
const addFromEnvFile = (file) => {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!m) continue;
    const value = m[2].replace(/^["']|["']$/g, "");
    // PINATA_JWT, and every 64-hex value (private keys) from the env files; NEXT_PUBLIC_* values are public by design.
    if (m[1] === "PINATA_JWT" && value.length > 20) secrets.push(value);
    else if (!m[1].startsWith("NEXT_PUBLIC_")) for (const k of value.matchAll(/(?:0x)?[0-9a-fA-F]{64}/g)) secrets.push(k[0].replace(/^0x/, "").toLowerCase());
  }
};
addFromEnvFile(join(root, ".env.local"));
addFromEnvFile(join(root, "..", "..", ".env"));
if (process.env.PINATA_JWT && process.env.PINATA_JWT.length > 20) secrets.push(process.env.PINATA_JWT);

// Known public 64-hex fixtures: anything that also appears in source or deployment files is not a key.
const known = new Set();
const srcFiles = walk(join(root, "src")).filter((f) => /\.(ts|tsx|json|css)$/.test(f));
for (const f of srcFiles) for (const m of readFileSync(f, "utf8").matchAll(/0x[0-9a-fA-F]{64}/g)) known.add(m[0].toLowerCase());
const depDir = join(root, "..", "..", "packages", "contracts", "deployments");
if (existsSync(depDir)) {
  for (const f of walk(depDir)) for (const m of readFileSync(f, "utf8").matchAll(/0x[0-9a-fA-F]{64}/g)) known.add(m[0].toLowerCase());
}

const findings = [];
const otherHex = new Set();
const files = walk(staticDir).filter((f) => /\.(js|css|html|json|txt|map)$/.test(f));
for (const f of files) {
  const text = readFileSync(f, "utf8");
  const rel = f.slice(root.length + 1);
  const lower = text.toLowerCase();
  for (const s of secrets) if (text.includes(s) || lower.includes(s.toLowerCase())) findings.push(`${rel}: contains a configured secret value`);
  if (/PINATA_JWT/.test(text)) findings.push(`${rel}: references the name PINATA_JWT`);
  if (/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/.test(text)) findings.push(`${rel}: contains a JWT-shaped token`);
  for (const h of text.match(/0x[0-9a-fA-F]{64}/g) ?? []) {
    if (!known.has(h.toLowerCase())) otherHex.add(h.toLowerCase());
  }
}

console.log(`scanned ${files.length} files under .next/static; looked for ${secrets.length} configured secret value(s); ${known.size} known public fixtures; ${otherHex.size} other 0x+64-hex constants (library selectors/constants) not matching any configured secret`);
if (findings.length) {
  console.error(`FAILED:\n${[...new Set(findings)].join("\n")}`);
  process.exit(1);
}
console.log("bundle scan: clean");
