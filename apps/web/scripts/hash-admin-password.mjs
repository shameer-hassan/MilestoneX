// Prints a salted scrypt hash for ADMIN_PASSWORD_HASH. Usage: node scripts/hash-admin-password.mjs
// Prompts for the password (hidden input when run in a terminal); the password is never stored or printed.
// Format (must match src/lib/admin-auth.ts): scrypt:N:r:p:<salt base64url>:<hash base64url>
import { randomBytes, scryptSync } from "node:crypto";
import { createInterface } from "node:readline";

const N = 16384, R = 8, P = 1, KEYLEN = 64;

function ask(prompt) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: process.stdin.isTTY });
    if (process.stdin.isTTY) {
      rl._writeToOutput = (s) => { if (s.includes(prompt)) process.stderr.write(s); };
    }
    rl.question(prompt, (answer) => { rl.close(); if (process.stdin.isTTY) process.stderr.write("\n"); resolve(answer); });
  });
}

const password = await ask("Admin password: ");
if (password.length < 12) {
  console.error("Use at least 12 characters.");
  process.exit(1);
}
if (process.stdin.isTTY) {
  const again = await ask("Repeat password: ");
  if (again !== password) {
    console.error("Passwords do not match.");
    process.exit(1);
  }
}
const salt = randomBytes(16);
const key = scryptSync(password, salt, KEYLEN, { N, r: R, p: P });
console.log(`scrypt:${N}:${R}:${P}:${salt.toString("base64url")}:${key.toString("base64url")}`);
console.error("\nSet this value as ADMIN_PASSWORD_HASH. Generate ADMIN_SESSION_SECRET with:\n  node -e \"console.log(require('crypto').randomBytes(48).toString('base64url'))\"");
