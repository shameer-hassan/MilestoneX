import { test, expect } from "../fixtures";
import { RPC_URL, createActiveAgreement, createAgreement, submit } from "../lib/chain";

// AC-E2E-10 / E2E-T10a..c: degraded dependencies. Indexer down (AC-IDX-13), IPFS gateway down (AC-IPFS-05), RPC failing.
test.describe("E2E-T10 degraded dependencies", () => {
  for (const mode of ["down", "error"] as const) {
    test(`T10a indexer ${mode === "down" ? "unreachable" : "answering HTTP 500"}: limited view, chain data and actions still work`, async ({ app, indexer }, info) => {
      indexer.mode = mode;
      const id = await createAgreement();
      await app.open("/dashboard", "funder");
      await expect(app.tid("indexer-unavailable")).toBeVisible();
      await expect(app.tid("limited-view")).toBeVisible();
      await expect(app.tid("agreement-card").first()).toBeVisible(); // listed from chain logs
      await app.screenshot(info, `10a-dashboard-limited-${mode}`);

      await app.open(`/agreements/${id}`);
      await expect(app.tid("agreement-limited-view")).toBeVisible();
      await expect(app.tid("terms-hash")).toBeVisible();
      await app.tx("action-fund"); // writes do not depend on the indexer
      await app.agreementStatus("Funded");

      await app.open("/history");
      await expect(app.tid("history-limited")).toBeVisible();
      await expect(app.tid("history-row").first()).toBeVisible();
    });
  }

  test("T10b IPFS gateway down: 'could not check' with retry; tampered content is a mismatch, never 'verified'", async ({ app, ipfs }, info) => {
    const id = await createActiveAgreement();
    await app.open(`/agreements/${id}`, "recipient");
    await app.tx("action-submit-0", { fill: async () => {
      await app.tid("action-submit-0-note").fill("Delivered");
      await app.tid("action-submit-0-consent").check();
    } });
    const item = app.tid("evidence-list-0").getByTestId("evidence-item").first();
    await expect(item.getByTestId("verify-state")).toHaveAttribute("data-state", "verified");

    ipfs.gateway = "down";
    await app.reload();
    await expect(item.getByTestId("verify-state")).toHaveAttribute("data-state", "unavailable");
    await expect(item).toContainText("could not be fetched from IPFS right now");
    await expect(item).toContainText("on-chain hash is still valid");
    await app.screenshot(info, "10b-gateway-down");

    ipfs.gateway = "ok";
    await item.getByRole("button", { name: /Check again/ }).click();
    await expect(item.getByTestId("verify-state")).toHaveAttribute("data-state", "verified");

    ipfs.gateway = "tamper";
    await app.reload();
    await expect(item.getByTestId("verify-state")).toHaveAttribute("data-state", "mismatch");
    await expect(item).toContainText("Do not rely on it");
    await expect(item.getByTestId("verify-state")).not.toHaveAttribute("data-state", "verified");
  });

  test("T10c RPC temporarily failing: error state with retry, then recovery", async ({ app, page }, info) => {
    test.setTimeout(180_000);
    const id = await createActiveAgreement();
    await page.context().route(`${RPC_URL}/**`, (route) => route.abort("connectionrefused"));
    await page.context().route(RPC_URL, (route) => route.abort("connectionrefused"));
    await page.goto(`/agreements/${id}`);
    await expect(app.tid("error-state")).toBeVisible({ timeout: 90_000 });
    await app.screenshot(info, "10c-rpc-error");
    await page.context().unroute(`${RPC_URL}/**`);
    await page.context().unroute(RPC_URL);
    await app.tid("retry").click();
    await expect(app.tid("agreement-page")).toBeVisible({ timeout: 30_000 });
    void submit;
  });
});
