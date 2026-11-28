import { test, expect } from "../fixtures";
import { createActiveAgreement, createAgreement, agreementStatus, termsHash } from "../lib/chain";
import { raceWith } from "../lib/wallet";

// AC-E2E-07 / E2E-T07a,b (AC-WEB-04): wallet rejection (code 4001) and an on-chain revert, both recoverable.
test.describe("E2E-T07 wallet rejection and reverted transactions", () => {
  test("T07a the wallet rejects the request (4001): cancelled state, then retry works", async ({ app, wallet }, info) => {
    const id = await createAgreement();
    await app.open(`/agreements/${id}`, "funder");
    wallet.rejectNextSends = 1;
    await app.tid("action-fund").click();
    await app.tid("action-fund-confirm").click();
    const status = app.tid("action-fund-dialog").getByRole("status").first();
    await expect(status).toHaveAttribute("data-state", "rejected");
    await expect(status).toContainText("Request cancelled");
    await expect(status).toContainText("Nothing was sent");
    await app.screenshot(info, "07a-rejected");
    expect(wallet.sentTxs).toHaveLength(0);
    // recovered: the confirm button is enabled again and the retry succeeds
    await expect(app.tid("action-fund-confirm")).toBeEnabled();
    await app.tid("action-fund-confirm").click();
    await expect(status).toHaveAttribute("data-state", "confirmed");
    await app.tid("action-fund-done").click({ timeout: 2_000 }).catch(() => undefined);
    await app.agreementStatus("Funded");
  });

  test("T07a2 the wallet rejects the free upload signature: cancelled before any transaction, retry works", async ({ app, wallet }) => {
    const id = await createActiveAgreement();
    await app.open(`/agreements/${id}`, "recipient");
    await app.tid("action-submit-0").click();
    await app.tid("action-submit-0-note").fill("Done");
    await app.tid("action-submit-0-consent").check();
    wallet.rejectNextSigns = 1;
    await app.tid("action-submit-0-confirm").click();
    const status = app.tid("action-submit-0-dialog").getByRole("status").first();
    await expect(status).toHaveAttribute("data-state", "rejected");
    expect(wallet.sentTxs).toHaveLength(0);
    await expect(app.tid("action-submit-0-confirm")).toBeEnabled();
    await app.tid("action-submit-0-confirm").click();
    await expect(status).toHaveAttribute("data-state", "confirmed");
  });

  test("T07b a transaction that reverts on chain shows the failed state", async ({ app, wallet }, info) => {
    const id = await createAgreement();
    await app.open(`/agreements/${id}`, "recipient");
    await app.tid("action-accept").click();
    await app.tid("action-accept-reviewed").check();
    // between simulation and mining the funder cancels: the recipient's accept is mined after it and reverts
    raceWith(wallet, { role: "funder", contract: "registry", fn: "cancelAgreement", args: [id] });
    await app.tid("action-accept-confirm").click();
    const status = app.tid("action-accept-dialog").getByRole("status").first();
    await expect(status).toHaveAttribute("data-state", "reverted");
    await expect(status).toContainText("Transaction failed");
    await app.screenshot(info, "07b-reverted");
    expect(await agreementStatus(id)).toBe("Cancelled");
    expect(await termsHash(id)).toBeTruthy();
    // recovery: closing the dialog shows the real state and no action is offered
    await app.page.keyboard.press("Escape");
    await app.agreementStatus("Cancelled");
    await expect(app.tid("action-accept")).toHaveCount(0);
  });
});
