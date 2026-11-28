import { test, expect } from "../fixtures";
import { createAgreement } from "../lib/chain";

// AC-E2E-06 / E2E-T06 (AC-WEB-03): the provider starts on chain 1; the app shows a banner and disables writes; a rejected
// switch keeps the banner; an accepted switch re-enables the actions.
test("E2E-T06 wrong network and switching", async ({ app, wallet }, info) => {
  const id = await createAgreement(); // Proposed: the funder may cancel it
  wallet.chainId = 1;
  wallet.switchBehavior = "unsupported"; // the wallet does not follow the app's switch request while connecting
  await app.open(`/agreements/${id}`);
  await expect(app.tid("wallet-connected").first()).toHaveAttribute("data-status", "wrong-network");
  await expect(app.tid("wrong-network-banner")).toBeVisible();
  await expect(app.tid("wrong-network-banner")).toContainText("Hardhat Local");
  await expect(app.tid("action-cancel")).toBeDisabled();
  await expect(app.page.getByText("Switch your wallet to Hardhat Local").first()).toBeVisible();
  await app.screenshot(info, "06-wrong-network");

  // the user rejects the switch in the wallet
  wallet.switchBehavior = "reject";
  await app.page.getByRole("button", { name: /Switch to Hardhat Local/ }).click();
  await expect(app.page.getByText("Network not changed")).toBeVisible();
  await expect(app.tid("wrong-network-banner")).toBeVisible();
  await expect(app.tid("action-cancel")).toBeDisabled();

  // the user accepts the switch
  wallet.switchBehavior = "accept";
  await app.page.getByRole("button", { name: /Switch to Hardhat Local/ }).click();
  await expect(app.tid("wrong-network-banner")).toHaveCount(0);
  await expect(app.tid("wallet-connected").first()).toHaveAttribute("data-status", "connected");
  await expect(app.tid("action-cancel")).toBeEnabled();
  await app.tx("action-cancel");
  await app.agreementStatus("Cancelled");

  // the wallet moves to another network by itself: banner returns, writes disabled again
  await wallet.setChain(1);
  await expect(app.tid("wrong-network-banner")).toBeVisible();
});
