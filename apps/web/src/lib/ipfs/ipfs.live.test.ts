// @vitest-environment node
// Opt-in live smoke test against the real Pinata account: LIVE_PINATA=1 pnpm --filter web exec vitest run src/lib/ipfs/ipfs.live.test.ts
// Skipped by default and in CI. Uploads one tiny harmless manifest, fetches it back through the gateway and
// checks the keccak256. Never prints the JWT.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { keccak256 } from "viem";
import { NonceStore, RateLimiter } from "./auth";
import { issueNonce, processUpload } from "./upload";
import { verifyFromGateway } from "./verify";

function loadEnvLocal() {
  try {
    for (const line of readFileSync(join(__dirname, "..", "..", "..", ".env.local"), "utf8").split(/\r?\n/)) {
      const m = /^(PINATA_JWT|PINATA_GATEWAY)=(.*)$/.exec(line);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
    }
  } catch {
    /* env file optional */
  }
}

describe.skipIf(!process.env.LIVE_PINATA)("live Pinata smoke", () => {
  it("uploads a tiny manifest through the real route logic, fetches it back and matches keccak256", async () => {
    loadEnvLocal();
    const { createPinner, gatewayHost } = await import("./server");
    const pinner = createPinner();
    expect(pinner, "PINATA_JWT / PINATA_GATEWAY must be set").not.toBeNull();
    const deps = { pinner: pinner!, nonces: new NonceStore(), limiter: new RateLimiter() };
    const acct = privateKeyToAccount(generatePrivateKey()); // throwaway key, signs the nonce only
    const issued = issueNonce(new Request(`http://localhost/api/ipfs/nonce?address=${acct.address}`), deps, 11155111, () => "live" + Date.now().toString(16) + "abcdef0123456789");
    const { nonce, message } = issued.body as { nonce: string; message: string };
    const form = new FormData();
    form.set("address", acct.address);
    form.set("nonce", nonce);
    form.set("signature", await acct.signMessage({ message }));
    form.set("kind", "evidence");
    form.set("note", "MilestoneX D4 live smoke test (harmless, can be deleted)");
    form.append("files", new File([JSON.stringify({ smoke: "milestonex-d4" })], "smoke.json", { type: "application/json" }));
    const r = await processUpload(new Request("http://localhost/api/ipfs/upload", { method: "POST", body: form }), deps);
    expect(r.status).toBe(200);
    const body = r.body as { cid: string; uri: string; hash: string; manifest: string };
    expect(body.hash).toBe(keccak256(new TextEncoder().encode(body.manifest)));

    let result = await verifyFromGateway({ cid: body.cid, expectedHash: body.hash, gatewayHost: gatewayHost() });
    for (let i = 0; i < 5 && result.status === "unavailable"; i++) {
      await new Promise((res) => setTimeout(res, 2000));
      result = await verifyFromGateway({ cid: body.cid, expectedHash: body.hash, gatewayHost: gatewayHost() });
    }
    process.stderr.write(`LIVE_SMOKE cid=${body.cid} uri=${body.uri} hash=${body.hash} verify=${result.status}
`);
    expect(result.status).toBe("verified");
  }, 90_000);
});
