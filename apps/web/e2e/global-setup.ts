import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { rpc, saveBaseSnapshot } from "./lib/chain";

const contractsDir = resolve(__dirname, "../../../packages/contracts");
export const deploymentFile = join(contractsDir, "deployments", "localhost.json");
export const deploymentBackup = join(__dirname, ".localhost.json.bak");

function hardhat(script: string) {
  const r = spawnSync(`pnpm hardhat run ${script} --network localhost`, { cwd: contractsDir, shell: true, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`hardhat run ${script} failed:\n${r.stdout}\n${r.stderr}`);
}

/**
 * Deterministic harness (AC-E2E-01): the Hardhat node is started by Playwright's webServer; here the contracts are
 * deployed and seeded (ARBITRATOR_ROLE granted) and a base snapshot is taken. Every test reverts to it first.
 * deployments/localhost.json is rewritten by the deploy script, so it is backed up and restored by global teardown.
 */
export default async function globalSetup() {
  if (existsSync(deploymentFile)) copyFileSync(deploymentFile, deploymentBackup);
  hardhat("scripts/deploy.ts");
  hardhat("scripts/seed-local.ts");
  // Addresses are deterministic (fresh node, deployer nonce 0..): they must equal the ones compiled into the web app.
  const { contracts } = await import("./lib/chain");
  const code = await rpc<string>("eth_getCode", [contracts.registry, "latest"]);
  if (!code || code === "0x") throw new Error("Deployed addresses differ from src/contracts/generated.ts: run `pnpm --filter web gen:contracts`.");
  saveBaseSnapshot(await rpc<string>("evm_snapshot"));
}
