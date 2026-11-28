// Builds (unless E2E_SKIP_BUILD=1) and serves the web app for the Playwright run. Env comes from playwright.config.ts.
import { spawn } from "node:child_process";

const port = process.env.PORT ?? "3100";
function run(args) {
  return new Promise((resolve, reject) => {
    const p = spawn("pnpm", ["exec", "next", ...args], { stdio: "inherit", shell: true, env: process.env });
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`next ${args.join(" ")} exited with ${code}`))));
  });
}

try {
  if (process.env.E2E_SKIP_BUILD !== "1") await run(["build"]);
  await run(["start", "-p", port, "-H", "127.0.0.1"]);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
