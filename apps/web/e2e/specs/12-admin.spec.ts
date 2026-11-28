import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { test, expect } from "../fixtures";
import { addressOf, contracts, publicClient, send } from "../lib/chain";
import { ARBITRATOR_ROLE } from "../../src/lib/domain/admin";
import { abis } from "../../src/contracts";
import { E2E_ADMIN_PASSWORD, E2E_ADMIN_USERNAME } from "../lib/env";
import type { Page } from "@playwright/test";

// D6 admin portal (no contract change). The E2E indexer is down, so the list uses the chain-event fallback ("limited view").
const isApproved = (a: string) =>
  publicClient.readContract({ address: contracts.governance, abi: abis.governance, functionName: "isApprovedArbitrator", args: [a as `0x${string}`] }) as Promise<boolean>;
/** Signs in through the login API; the session cookie lands in the page's browser context. */
async function signIn(page: Page) {
  const res = await page.request.post("/api/admin/login", { data: { username: E2E_ADMIN_USERNAME, password: E2E_ADMIN_PASSWORD } });
  expect(res.ok()).toBe(true);
}
const newArbitrator = () => privateKeyToAccount(generatePrivateKey()).address;

test("E2E-T12a admin approves an arbitrator, it is listed and usable in a new agreement", async ({ app, page }, info) => {
  test.setTimeout(180_000);
  const arb = newArbitrator();
  await signIn(page);
  await app.open("/admin", "admin");
  await expect(app.tid("admin-page")).toHaveAttribute("data-access", "admin");
  await expect(app.tid("admin-limited-view")).toBeVisible();

  // validation: malformed input keeps the button disabled
  await app.tid("admin-approve-input").fill("0x1234");
  await expect(app.tid("admin-approve")).toBeDisabled();

  // own wallet: warns but does not block
  await app.tid("admin-approve-input").fill(addressOf("admin"));
  await expect(app.tid("admin-self-warning")).toBeVisible();
  await expect(app.tid("admin-approve")).toBeEnabled();

  // already approved (seeded arbitrator): warned and blocked
  await app.tid("admin-approve-input").fill(addressOf("arbitrator"));
  await expect(app.tid("admin-already-approved")).toBeVisible();
  await expect(app.tid("admin-approve")).toBeDisabled();

  await app.tid("admin-approve-input").fill(arb);
  expect(await isApproved(arb)).toBe(false);
  await app.tx("admin-approve");
  expect(await isApproved(arb)).toBe(true);
  const row = app.page.locator(`[data-testid="admin-arbitrator-row"][data-address="${arb.toLowerCase()}"]`);
  await expect(row).toBeVisible();
  await expect(app.tid(`admin-verify-${arb.toLowerCase()}`)).toHaveAttribute("data-state", "approved");
  await app.screenshot(info, "12-admin-approved");

  // the new arbitrator can be named in a new agreement (funder, wizard)
  await app.switchTo("funder");
  await app.goto("/agreements/new");
  await app.settleWallet();
  await app.tid("field-recipient").fill(addressOf("recipient"));
  await app.tid("field-approver").fill(addressOf("approver"));
  await app.tid("field-arbitrator").fill(arb);
  await expect(app.tid("arbitrator-ok")).toBeVisible();
  await app.tid("wizard-next").click();
  await app.tid("wizard-next").click();
  await app.tid("milestone-title-0").fill("Work");
  await app.tid("milestone-amount-0").fill("1");
  await app.tid("wizard-next").click();
  await app.tid("wizard-next").click();
  await expect(app.tid("review-step")).toBeVisible();
  await app.tid("create-agreement-submit").click();
  await app.tid("create-agreement-submit-confirm").click();
  await expect(app.tid("create-success")).toBeVisible();
  await expect(app.tid("created-id")).toHaveText("1");
});

test("E2E-T12b admin removes an arbitrator after a confirm step", async ({ app, page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  const arb = newArbitrator();
  await send("admin", "governance", "grantRole", [ARBITRATOR_ROLE, arb]);
  await app.open("/admin", "admin");
  const id = arb.toLowerCase();
  await expect(app.tid(`admin-verify-${id}`)).toHaveAttribute("data-state", "approved");
  await app.tid(`admin-remove-${id}`).click();
  await expect(app.tid(`admin-remove-${id}-dialog`)).toContainText("cannot get rulings");
  await expect(app.tid(`admin-remove-${id}-dialog`)).toContainText("timeout split");
  await app.tid(`admin-remove-${id}-confirm`).click();
  await expect(app.page.locator(`[data-testid="admin-arbitrator-row"][data-address="${id}"]`)).toHaveCount(0);
  expect(await isApproved(arb)).toBe(false);
});

test("E2E-T12c non-admin wallet sees a read-only view and no Admin nav item; the wizard says to ask the admin", async ({ app, page }) => {
  test.setTimeout(120_000);
  const arb = newArbitrator();
  await signIn(page);
  await app.open("/admin", "outsider");
  await expect(app.tid("admin-page")).toHaveAttribute("data-access", "read-only");
  await expect(app.tid("admin-readonly")).toContainText("Only the platform admin");
  await expect(app.tid("admin-approve")).toHaveCount(0);
  await expect(app.tid("admin-pause-btn")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Admin" })).toHaveCount(0);

  // wizard: unapproved address -> "ask the platform admin" for a normal user
  await app.goto("/agreements/new");
  await app.settleWallet();
  await app.tid("field-arbitrator").fill(arb);
  await expect(app.tid("arbitrator-warning")).toBeVisible();
  await expect(app.tid("arbitrator-ask-admin")).toContainText("Ask the platform admin to approve this address.");
  await expect(app.tid("arbitrator-approve-link")).toHaveCount(0);

  // the admin wallet gets the same wording (no admin link anywhere in the app UI)
  await app.switchTo("admin");
  await app.reload();
  await app.tid("field-arbitrator").fill(arb);
  await expect(app.tid("arbitrator-ask-admin")).toBeVisible();
  await expect(app.tid("arbitrator-approve-link")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Admin" })).toHaveCount(0);
  await app.goto("/dashboard");
  await app.settleWallet();
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Admin" })).toHaveCount(0);
});

test("E2E-T12d admin pauses and unpauses the protocol", async ({ app, page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await app.open("/admin", "admin");
  await expect(app.tid("admin-pause-state")).toHaveAttribute("data-paused", "false");
  await expect(app.tid("admin-unpause-btn")).toBeDisabled();
  await app.tx("admin-pause-btn");
  await expect(app.tid("admin-pause-state")).toHaveAttribute("data-paused", "true");
  await expect(app.tid("admin-pause-expiry")).toBeVisible();
  await expect(app.tid("pause-banner")).toBeVisible();
  await expect(app.tid("admin-pause-btn")).toBeDisabled();
  await app.tx("admin-unpause-btn");
  await expect(app.tid("admin-pause-state")).toHaveAttribute("data-paused", "false");
  await expect(app.tid("pause-banner")).toHaveCount(0);
});

test("E2E-T12e signed-out visitors are sent to the login page and wrong credentials are rejected", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login$/);
  await expect(page.getByTestId("admin-page")).toHaveCount(0);

  // a forged cookie is not a session
  await page.context().addCookies([{ name: "mx_admin", value: "forged.token", url: "http://127.0.0.1:3100" }]);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login$/);

  // wrong password
  await page.getByTestId("admin-username").fill(E2E_ADMIN_USERNAME);
  await page.getByTestId("admin-password").fill("wrong-password-123");
  await page.getByTestId("admin-login-submit").click();
  await expect(page.getByTestId("admin-login-error")).toContainText("Wrong username or password");
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login$/);

  // correct login reaches the admin page, with the wallet note
  await page.getByTestId("admin-username").fill(E2E_ADMIN_USERNAME);
  await page.getByTestId("admin-password").fill(E2E_ADMIN_PASSWORD);
  await page.getByTestId("admin-login-submit").click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByTestId("admin-signed-in")).toContainText("Signed in. To make changes, connect the wallet that holds the admin role (Account 1).");
  const cookie = (await page.context().cookies()).find((c) => c.name === "mx_admin");
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe("Strict");

  // sign out clears the session
  await page.getByTestId("admin-sign-out").click();
  await expect(page).toHaveURL(/\/admin\/login$/);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login$/);
});
