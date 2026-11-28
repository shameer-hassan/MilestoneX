import { test, expect } from "../fixtures";
import { ETH, addressOf, agreementStatus, balanceOf, getMilestone, totalLiabilities, FAKE_HASH } from "../lib/chain";

// AC-E2E-02 / E2E-T02: create (funder) -> accept (recipient) -> fund (funder) -> submit (recipient) -> approve (approver)
// -> claim (recipient) -> Completed, everything through the UI by switching the injected account.
test("E2E-T02 happy path through all three wallets", async ({ app, page, ipfs }, info) => {
  test.setTimeout(240_000);
  await app.goto("/agreements/new");
  await app.connect("funder");

  // --- 1. funder creates the agreement with the wizard (2 milestones, description published to mock IPFS)
  await app.tid("field-recipient").fill(addressOf("recipient"));
  await app.tid("field-approver").fill(addressOf("approver"));
  await app.tid("field-arbitrator").fill(addressOf("arbitrator"));
  await expect(app.tid("arbitrator-ok")).toBeVisible(); // checked against governance on-chain
  await app.tid("wizard-next").click();
  await app.tid("wizard-next").click(); // timing: defaults
  await app.tid("milestone-title-0").fill("Design");
  await app.tid("milestone-amount-0").fill("1");
  await app.tid("add-milestone").click();
  await app.tid("milestone-title-1").fill("Build");
  await app.tid("milestone-amount-1").fill("0.5");
  await expect(app.tid("total-amount")).toContainText("1.5");
  await app.tid("wizard-next").click();
  await app.tid("field-title").fill("Website project");
  await app.tid("field-description").fill("Design and build a small website.");
  await app.tid("create-doc-consent").check();
  await app.tid("wizard-next").click();
  await expect(app.tid("review-step")).toBeVisible();
  await expect(app.tid("review-total")).toContainText("1.5");
  await app.screenshot(info, "02-wizard-review");
  await app.tid("create-agreement-submit").click();
  await app.tid("create-agreement-submit-confirm").click();
  await expect(app.tid("create-success")).toBeVisible();
  await expect(app.tid("created-id")).toHaveText("1");
  const link = await app.tid("share-link").innerText();
  expect(link).toContain("/agreements/1?doc=");
  expect(ipfs.uploads).toHaveLength(1);
  await app.screenshot(info, "02-created");

  // --- 1b. "Create another" returns to a fresh wizard (first step, empty fields)
  await app.tid("create-another").click();
  await expect(app.tid("create-success")).toHaveCount(0);
  await expect(app.tid("create-agreement")).toBeVisible();
  await expect(app.tid("field-recipient")).toHaveValue("");
  await expect(app.tid("field-title")).toHaveCount(0);
  await expect(page.locator('[aria-current="step"]')).toContainText("1. Parties");

  // --- 2. recipient opens the shared link and accepts the exact terms
  await app.switchTo("recipient");
  await page.goto(new URL(link).pathname + new URL(link).search);
  await expect(app.tid("agreement-page")).toHaveAttribute("data-status", "Proposed");
  await expect(app.tid("agreement-title")).toHaveText("Website project");
  await expect(app.tid("verify-state").first()).toHaveAttribute("data-state", "verified");
  await app.tx("action-accept", { fill: async () => {
    await expect(app.tid("terms-hash-ok")).toBeVisible();
    await app.tid("action-accept-reviewed").check();
  } });
  await expect(app.tid("agreement-page")).toHaveAttribute("data-status", "Accepted");
  await app.screenshot(info, "02-accepted");

  // --- 3. funder funds the exact total
  await app.switchTo("funder");
  await expect(app.tid("action-fund")).toBeVisible();
  await app.tx("action-fund", { fill: async () => { await expect(app.tid("fund-amount")).toContainText("1.5"); } });
  await expect(app.tid("agreement-page")).toHaveAttribute("data-status", "Active");
  expect(await totalLiabilities()).toBe(ETH("1.5"));

  for (const m of [0, 1]) {
    // --- 4. recipient submits evidence (file + note) for the milestone
    await app.switchTo("recipient");
    await app.tx(`action-submit-${m}`, { fill: async () => {
      await app.tid(`action-submit-${m}-note`).fill(`Delivered milestone ${m + 1}`);
      await app.tid(`action-submit-${m}-files`).setInputFiles({ name: "proof.txt", mimeType: "text/plain", buffer: Buffer.from(`proof ${m}`) });
      await app.tid(`action-submit-${m}-consent`).check();
    } });
    await expect(app.tid(`milestone-card-${m}`)).toHaveAttribute("data-status", "Submitted");
    expect((await getMilestone(1n, m)).evidenceHash).not.toBe(FAKE_HASH);

    // --- 5. approver approves
    await app.switchTo("approver");
    await app.tx(`action-approve-${m}`);
    await expect(app.tid(`milestone-card-${m}`)).toHaveAttribute("data-status", "Approved");
    await app.screenshot(info, `02-approved-${m}`);
  }

  // --- 6. recipient claims; balance moves by the amount minus gas
  await app.switchTo("recipient");
  const before = await balanceOf(addressOf("recipient"));
  await expect(app.tid("agreement-page")).toHaveAttribute("data-status", "Completed");
  await app.tx("claim-1");
  await expect(app.tid("action-panel")).toContainText("Nothing needs your action");
  const gained = (await balanceOf(addressOf("recipient"))) - before;
  expect(gained).toBeLessThanOrEqual(ETH("1.5"));
  expect(gained).toBeGreaterThan(ETH("1.5") - ETH("0.01"));

  // --- final assertions
  expect(await agreementStatus(1n)).toBe("Completed");
  expect(await totalLiabilities()).toBe(0n);
  await expect(app.tid("agreement-page")).toHaveAttribute("data-status", "Completed");
  await expect(app.tid("funds-summary")).toBeVisible();
  await app.screenshot(info, "02-completed");

  // timeline on the agreement page lists every event of the agreement (chain-log fallback, indexer is down)
  const types = await app.tid("timeline-event").allInnerTexts();
  expect(types.length).toBeGreaterThanOrEqual(12);

  // history page shows the events
  await page.goto("/history");
  await expect(app.tid("history-page")).toBeVisible();
  const rows = app.tid("history-row");
  await expect(rows.first()).toBeVisible();
  const seen = new Set(await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-type"))));
  for (const t of ["AgreementCreated", "AgreementAccepted", "EscrowFunded", "AgreementActivated", "MilestoneSubmitted", "MilestoneApproved", "AgreementCompleted", "PaymentClaimed"]) {
    expect(seen, `history shows ${t}`).toContain(t);
  }
  await app.screenshot(info, "02-history");
});
