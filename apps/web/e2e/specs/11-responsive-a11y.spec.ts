import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures";
import { ETH, createActiveAgreement, createAgreement, send, submit, FAKE_REASON, FAKE_URI, type Role } from "../lib/chain";

// AC-E2E-11 / E2E-T11 (AC-WEB-18, AC-WEB-19): viewport sweep 320..1440 px (no horizontal scroll, key controls reachable)
// and axe-core (WCAG 2.0/2.1 A and AA) on every page of the flow, plus a keyboard-only dialog run.
const VIEWPORTS = [
  { name: "320", width: 320, height: 640 },
  { name: "375", width: 375, height: 667 },
  { name: "768", width: 768, height: 1024 },
  { name: "1024", width: 1024, height: 768 },
  { name: "1440", width: 1440, height: 900 },
] as const;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

type Target = { name: string; path: string; role?: Role; ready: string };

async function axeViolations(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  return r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s), e.g. ${v.nodes[0]?.target.join(" ")} :: ${v.nodes[0]?.failureSummary?.split("\n")[1] ?? ""}`);
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test.describe("E2E-T11 responsive and accessibility", () => {
  test("viewport sweep and axe on every page", async ({ app, page }, info) => {
    test.setTimeout(480_000);
    // State with something on every page: agreement 1 (dispute open + submitted milestone), agreement 2 (proposed).
    const id = await createActiveAgreement();
    await submit(id, 0);
    await send("approver", "escrow", "rejectMilestone", [id, 0n, FAKE_REASON, FAKE_URI]);
    await send("recipient", "resolver", "openDispute", [id, 0n, FAKE_REASON, FAKE_URI]);
    await submit(id, 1);
    const proposed = await createAgreement({ milestones: [{ amount: ETH("0.1"), dueIn: 20 * 86400 }] });
    await send("approver", "escrow", "approveMilestone", [id, 1n]); // recipient has a claim

    const targets: Target[] = [
      { name: "landing", path: "/", ready: "connect-wallet" },
      { name: "dashboard", path: "/dashboard", role: "funder", ready: "agreement-list" },
      { name: "new-agreement", path: "/agreements/new", role: "funder", ready: "create-agreement" },
      { name: "agreement-active", path: `/agreements/${id}`, role: "approver", ready: "agreement-page" },
      { name: "agreement-recipient", path: `/agreements/${id}`, role: "recipient", ready: "agreement-page" },
      { name: "agreement-proposed", path: `/agreements/${proposed}`, role: "recipient", ready: "agreement-page" },
      { name: "claim", path: "/claim", role: "recipient", ready: "claim-page" },
      { name: "disputes", path: "/disputes", role: "arbitrator", ready: "disputes-page" },
      { name: "dispute-detail", path: "/disputes/1", role: "arbitrator", ready: "dispute-page" },
      { name: "history", path: "/history", role: "funder", ready: "history-page" },
      { name: "not-found", path: "/agreements/9999", role: "funder", ready: "not-found" },
      { name: "design-system", path: "/design-system", ready: "connect-wallet" },
    ];
    const failures: string[] = [];
    for (const t of targets) {
      if (t.role) await app.wallet.switchTo(t.role);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(t.path);
      if (t.role && !app.wallet.connected) await app.connect();
      else if (t.role) await expect(app.tid("wallet-connected").first()).toBeVisible();
      await expect(app.tid(t.ready).first()).toBeVisible({ timeout: 30_000 });
      await page.waitForLoadState("networkidle").catch(() => undefined);
      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.waitForTimeout(150); // layout settle (no wall-clock dependence on chain state)
        const o = await overflow(page);
        if (o > 0) failures.push(`${t.name} @${vp.name}px: horizontal overflow of ${o}px`);
        if (vp.width === 320 || vp.width === 1440) {
          for (const v of await axeViolations(page)) failures.push(`${t.name} @${vp.name}px: axe ${v}`);
        }
      }
      if (t.name === "agreement-active" || t.name === "dashboard" || t.name === "new-agreement") {
        for (const vp of [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[4]]) {
          await page.setViewportSize({ width: vp.width, height: vp.height });
          await page.screenshot({ path: `e2e/evidence/11-${t.name}-${vp.name}.png` });
        }
      }
    }
    expect(failures, failures.join("\n")).toEqual([]);
    void info;
  });

  test("axe on an open transaction dialog and on the create wizard steps", async ({ app, page }) => {
    test.setTimeout(240_000);
    const proposed = await createAgreement();
    await app.open(`/agreements/${proposed}`, "recipient");
    await app.tid("action-accept").click();
    await expect(app.tid("action-accept-dialog")).toBeVisible();
    const dialog = await axeViolations(page);
    expect(dialog, dialog.join("\n")).toEqual([]);
    await page.keyboard.press("Escape");

    await app.open("/agreements/new", "funder");
    const issues: string[] = [];
    for (let step = 0; step < 4; step++) {
      for (const v of await axeViolations(page)) issues.push(`wizard step ${step + 1}: ${v}`);
      await app.tid("field-recipient").waitFor({ state: "attached", timeout: 1 }).catch(() => undefined);
      if (step === 0) {
        await app.tid("field-recipient").fill("0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC");
        await app.tid("field-arbitrator").fill("0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65");
      }
      if (step === 2) await app.tid("milestone-amount-0").fill("1");
      await app.tid("wizard-next").click();
    }
    for (const v of await axeViolations(page)) issues.push(`wizard review: ${v}`);
    expect(issues, issues.join("\n")).toEqual([]);
  });

  test("keyboard-only: connect, open a dialog, focus stays inside, Escape returns focus", async ({ app, page }) => {
    const proposed = await createAgreement();
    await page.goto(`/agreements/${proposed}`);
    app.wallet.role = "recipient";
    await app.tid("connect-wallet").first().focus();
    await page.keyboard.press("Enter");
    await expect(app.tid("wallet-connected").first()).toHaveAttribute("data-status", "connected");
    const trigger = app.tid("action-accept");
    await trigger.focus();
    await page.keyboard.press("Enter");
    const dialog = app.tid("action-accept-dialog");
    await expect(dialog).toBeVisible();
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Tab");
      // Focus trapped: it stays inside the dialog or on the dialog library's own wrap-around focus guard (never the page behind).
      // Base UI's guard redirects focus asynchronously, so poll until focus settles inside; a leak to the page never settles and fails.
      await expect
        .poll(() => dialog.evaluate((d) => d.contains(document.activeElement)), { timeout: 3000, message: "focus must settle inside the dialog" })
        .toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    // the confirm checkbox is operable with the keyboard alone
    await page.keyboard.press("Enter");
    await app.tid("action-accept-reviewed").focus();
    await page.keyboard.press("Space");
    await expect(app.tid("action-accept-reviewed")).toBeChecked();
    await expect(app.tid("action-accept-confirm")).toBeEnabled();
  });
});
