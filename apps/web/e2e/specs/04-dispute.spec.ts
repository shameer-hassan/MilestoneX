import { test, expect } from "../fixtures";
import { ETH, addressOf, balanceOf, createActiveAgreement, milestoneStatus, submit, totalLiabilities, claimable } from "../lib/chain";

// AC-E2E-04 / E2E-T04: recipient submits, approver rejects, recipient opens a dispute, both add evidence, the arbitrator
// rules a split, both claim. INV-10: the disputed amount is conserved.
test("E2E-T04 dispute resolved by the arbitrator", async ({ app }, info) => {
  test.setTimeout(240_000);
  const id = await createActiveAgreement(); // milestones: 1 ETH and 0.5 ETH
  await submit(id, 0); // recipient submission (script; its document link is not pinned)
  const doc = (prefix: string, text: string) => async () => {
    await app.tid(`${prefix}-note`).fill(text);
    await app.tid(`${prefix}-consent`).check();
  };

  await app.open(`/agreements/${id}`, "approver");
  await app.tx("action-reject-0", { fill: doc("action-reject-0", "Does not meet the brief.") });
  await app.milestoneStatus(0, "Rejected");

  await app.switchTo("recipient");
  await app.tx("action-dispute-0", { fill: doc("action-dispute-0", "The brief was met; see attached.") });
  await app.milestoneStatus(0, "Disputed");
  await expect(app.tid("action-addEvidence-1")).toBeVisible();
  await app.tx("action-addEvidence-1", { fill: doc("action-addEvidence-1", "Recipient evidence: screenshots.") });

  await app.switchTo("funder");
  await app.tx("action-addEvidence-1", { fill: doc("action-addEvidence-1", "Funder evidence: the spec.") });
  await expect(app.tid("action-resolve-1")).toHaveCount(0); // funder is not the arbitrator
  await app.screenshot(info, "04-dispute-open");

  // arbitrator rules 0.25 ETH to the recipient, 0.75 ETH to the funder
  await app.switchTo("arbitrator");
  await expect(app.tid("action-resolve-1")).toBeVisible();
  await app.tx("action-resolve-1", { fill: async () => {
    await app.tid("ruling-amount").fill("0.25");
    await expect(app.tid("ruling-recipient")).toContainText("0.25");
    await expect(app.tid("ruling-funder")).toContainText("0.75");
    await doc("action-resolve-1", "Partial delivery: 25% to the recipient.")();
  } });
  await app.milestoneStatus(0, "Resolved");
  expect(await milestoneStatus(id, 0)).toBe("Resolved");
  expect(await claimable(id, "recipient")).toBe(ETH("0.25"));
  expect(await claimable(id, "funder")).toBe(ETH("0.75"));
  await expect(app.tid("ruling-document")).toBeVisible();
  await expect(app.tid("ruling-document").getByTestId("verify-state")).toHaveAttribute("data-state", "verified");
  await expect(app.tid("ruling-document")).toContainText("Partial delivery");
  await app.screenshot(info, "04-ruling");

  // both claim; balances match the ruling
  await app.switchTo("recipient");
  const r0 = await balanceOf(addressOf("recipient"));
  await app.tx(`claim-${id}`);
  const rGain = (await balanceOf(addressOf("recipient"))) - r0;
  expect(rGain).toBeLessThanOrEqual(ETH("0.25"));
  expect(rGain).toBeGreaterThan(ETH("0.25") - ETH("0.01"));

  await app.switchTo("funder");
  const f0 = await balanceOf(addressOf("funder"));
  await app.tx(`claim-${id}`);
  const fGain = (await balanceOf(addressOf("funder"))) - f0;
  expect(fGain).toBeLessThanOrEqual(ETH("0.75"));
  expect(fGain).toBeGreaterThan(ETH("0.75") - ETH("0.01"));
  expect(await totalLiabilities()).toBe(ETH("0.5")); // only the untouched second milestone is still locked
});
