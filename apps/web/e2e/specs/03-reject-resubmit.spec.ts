import { test, expect } from "../fixtures";
import { createActiveAgreement, getMilestone, milestoneStatus } from "../lib/chain";

// AC-E2E-03 / E2E-T03: submit -> reject (reason) -> resubmit -> approve.
test("E2E-T03 rejection and resubmission", async ({ app }, info) => {
  test.setTimeout(180_000);
  const id = await createActiveAgreement();
  const path = `/agreements/${id}`;
  const upload = (prefix: string, text: string, name: string) => async () => {
    await app.tid(`${prefix}-note`).fill(text);
    await app.tid(`${prefix}-files`).setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
    await app.tid(`${prefix}-consent`).check();
  };

  await app.open(path, "recipient");
  await app.tx("action-submit-0", { fill: upload("action-submit-0", "First delivery", "v1.txt") });
  await app.milestoneStatus(0, "Submitted");

  await app.switchTo("approver");
  await app.tx("action-reject-0", { fill: async () => {
    await app.tid("action-reject-0-note").fill("The footer is missing, please add it.");
    await app.tid("action-reject-0-consent").check();
  } });
  await app.milestoneStatus(0, "Rejected");
  await expect(app.tid("milestone-card-0").getByTestId("level1-note")).toBeVisible();

  await app.switchTo("recipient");
  await expect(app.tid("action-resubmit-0")).toBeVisible();
  await app.tx("action-resubmit-0", { fill: upload("action-resubmit-0", "Second delivery with footer", "v2.txt") });
  await app.milestoneStatus(0, "Submitted");
  expect((await getMilestone(id, 0)).submissionCount).toBe(2);

  // evidence list: both submissions and the rejection reason, each verified against its on-chain hash
  const list = app.tid("evidence-list-0");
  await expect(list.getByTestId("evidence-item")).toHaveCount(3);
  await expect(list).toContainText("Submission 1");
  await expect(list).toContainText("Submission 2");
  await expect(list).toContainText("Rejection reason");
  await expect(list.getByTestId("verify-state")).toHaveCount(3);
  for (const s of await list.getByTestId("verify-state").all()) await expect(s).toHaveAttribute("data-state", "verified");
  await expect(list).toContainText("The footer is missing");
  await app.screenshot(info, "03-evidence-both");

  await app.switchTo("approver");
  await app.tx("action-approve-0");
  await app.milestoneStatus(0, "Approved");
  expect(await milestoneStatus(id, 0)).toBe("Approved");
});
