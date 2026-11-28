import { test, expect } from "@playwright/test";

// AC-E2E-13 / SMOKE-T02 (read-only part). Env: E2E_BASE_URL (required), E2E_AGREEMENT_ID (default 1),
// E2E_INDEXER_URL (optional: also checks the hosted indexer answers chain_metadata).
const BASE = process.env.E2E_BASE_URL;
const AGREEMENT_ID = process.env.E2E_AGREEMENT_ID || "1";
const INDEXER = process.env.E2E_INDEXER_URL;

test.skip(!BASE, "E2E_BASE_URL is not set: deployment smoke skipped");

test.describe("deployment smoke (read-only, no wallet)", () => {
  test("landing loads over HTTPS", async ({ page }) => {
    const res = await page.goto("/");
    expect(res?.status()).toBe(200);
    expect(page.url().startsWith("https://") || BASE!.startsWith("http://localhost")).toBeTruthy();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("wallet-less agreement read from Sepolia", async ({ page }) => {
    await page.goto(`/agreements/${AGREEMENT_ID}`);
    await expect(page.getByTestId("agreement-page")).toBeVisible();
    await expect(page.getByTestId("agreement-title")).toBeVisible();
    await expect(page.getByTestId("terms-hash")).toBeVisible();
    await expect(page.getByTestId("milestones")).toBeVisible();
  });

  test("indexer status is reachable (hosted GraphQL answers chain_metadata)", async ({ request }) => {
    test.skip(!INDEXER, "E2E_INDEXER_URL not set");
    const res = await request.post(INDEXER!, {
      data: { query: "{ chain_metadata { chain_id block_height latest_processed_block } }" },
    });
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    const row = body.data.chain_metadata[0];
    expect(row.chain_id).toBe(11155111);
    expect(row.latest_processed_block).toBeGreaterThan(0);
  });

  test("limited-view fallback when the indexer is unreachable", async ({ page }) => {
    await page.route("**/v1/graphql", (route) => route.abort());
    await page.goto(`/agreements/${AGREEMENT_ID}`);
    await expect(page.getByTestId("agreement-limited-view")).toBeVisible();
    await expect(page.getByTestId("terms-hash")).toBeVisible(); // chain data still shown
  });
});
