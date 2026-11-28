import { defineConfig, devices } from "@playwright/test";
import { APP_PORT, APP_URL, INDEXER_URL, E2E_ADMIN_PASSWORD_HASH, E2E_ADMIN_SESSION_SECRET, E2E_ADMIN_USERNAME } from "./e2e/lib/env";

/**
 * D5 end-to-end suite (AC-E2E-01). `pnpm --filter web e2e` boots a local Hardhat node (31337), deploys + seeds the
 * contracts (global setup), builds and serves the web app against that chain and runs the specs with ONE worker:
 * the chain is a single shared resource that every test resets with evm_snapshot / evm_revert.
 *
 * Only the public Hardhat dev keys are used. IPFS (Pinata) is mocked in the browser context; the indexer URL points to
 * a closed port, so the app runs in its documented "limited view" (chain reads and chain-log fallbacks).
 */

export default defineConfig({
  testDir: "./e2e/specs",
  outputDir: "./test-results",
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0, // AC-E2E-01: a flaky test fails CI after one retry
  forbidOnly: !!process.env.CI,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: APP_URL,
    trace: "retain-on-failure",
    video: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
    timezoneId: "UTC",
    locale: "en-US",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "pnpm hardhat node --port 8545",
      cwd: "../../packages/contracts",
      port: 8545,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: "ignore",
    },
    {
      command: "node e2e/scripts/serve-app.mjs",
      url: APP_URL,
      reuseExistingServer: false,
      timeout: 600_000,
      stdout: "pipe",
      env: {
        PORT: String(APP_PORT),
        NEXT_PUBLIC_CHAIN_ID: "31337",
        NEXT_PUBLIC_RPC_URL: "http://127.0.0.1:8545",
        NEXT_PUBLIC_INDEXER_GRAPHQL_URL: INDEXER_URL,
        NEXT_PUBLIC_CONFIRMATIONS: "1",
        NEXT_TELEMETRY_DISABLED: "1",
        NEXT_DIST_DIR: ".next-e2e",
        // Never inherit real Pinata credentials: the IPFS routes are mocked by the tests.
        PINATA_JWT: "",
        PINATA_GATEWAY: "",
        // Test-only admin gate credentials (obviously fake; see e2e/lib/env.ts).
        ADMIN_USERNAME: E2E_ADMIN_USERNAME,
        ADMIN_PASSWORD_HASH: E2E_ADMIN_PASSWORD_HASH,
        ADMIN_SESSION_SECRET: E2E_ADMIN_SESSION_SECRET,
      },
    },
  ],
});
