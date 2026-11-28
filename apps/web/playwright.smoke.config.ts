import { defineConfig, devices } from "@playwright/test";

/**
 * AC-E2E-13 deployment smoke (read-only). Runs against an already deployed URL: `E2E_BASE_URL=https://... pnpm --filter web e2e:smoke`.
 * No local chain, no web server, no wallet, no transactions. Skips cleanly when E2E_BASE_URL is unset.
 */
export default defineConfig({
  testDir: "./e2e/smoke",
  outputDir: "./test-results-smoke",
  fullyParallel: false,
  workers: 1,
  retries: 1,
  timeout: 90_000,
  expect: { timeout: 30_000 },
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL || undefined,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    timezoneId: "UTC",
    locale: "en-US",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
