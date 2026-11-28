import { test, expect } from "../fixtures";
import { DAY, ETH, claimable, createActiveAgreement, getMilestone, increaseTime, publicClient, send, setTime, submit, contracts } from "../lib/chain";
import { abis } from "../../src/contracts";

const timeoutsEnabledAt = () =>
  publicClient.readContract({ address: contracts.governance, abi: abis.governance, functionName: "timeoutsEnabledAt" }) as Promise<bigint>;

// AC-E2E-08 / E2E-T08 (AC-WEB-17, INV-14): the pauser pauses via script; the UI blocks actions but still allows claims;
// after unpausing, timeout actions stay blocked until timeoutsEnabledAt.
test("E2E-T08 pause behaviour and post-pause grace period", async ({ app }, info) => {
  test.setTimeout(180_000);
  const id = await createActiveAgreement({ reviewWindow: DAY });
  await submit(id, 0);
  await send("approver", "escrow", "approveMilestone", [id, 0n]); // 1 ETH becomes claimable by the recipient
  await submit(id, 1); // second milestone waits for review
  const reviewEnd = (await getMilestone(id, 1)).lastActionAt + BigInt(DAY);

  await send("admin", "governance", "pause");
  await app.open(`/agreements/${id}`, "approver");
  await expect(app.tid("pause-banner")).toBeVisible();
  await expect(app.tid("action-approve-1")).toBeDisabled();
  await expect(app.tid("action-approve-1-reason")).toContainText("paused");
  await app.screenshot(info, "08-paused");

  // claiming is never blocked by a pause
  await app.switchTo("recipient");
  await expect(app.tid(`claim-${id}`)).toBeEnabled();
  expect(await claimable(id, "recipient")).toBe(ETH("1"));
  await app.tx(`claim-${id}`);
  expect(await claimable(id, "recipient")).toBe(0n);

  // unpause: normal actions return, timeout actions wait for the grace period
  await increaseTime(60);
  await send("admin", "governance", "unpause");
  const enabledAt = await timeoutsEnabledAt();
  expect(enabledAt).toBeGreaterThan(reviewEnd - BigInt(DAY));
  await setTime(reviewEnd + 10n > enabledAt ? reviewEnd + 10n : enabledAt - 10n); // review window over, still inside the grace
  await app.switchTo("outsider");
  await app.reload();
  await expect(app.tid("pause-banner")).toHaveCount(0);
  await expect(app.tid("grace-banner")).toBeVisible();
  await expect(app.tid("action-autoApprove-1")).toBeDisabled();
  await expect(app.tid("action-autoApprove-1-reason")).toContainText("grace period");
  await app.screenshot(info, "08-grace");

  await setTime(enabledAt);
  await app.reload();
  await expect(app.tid("grace-banner")).toHaveCount(0);
  await expect(app.tid("action-autoApprove-1")).toBeEnabled();
  await app.tx("action-autoApprove-1");
  await app.milestoneStatus(1, "Approved");
  void DAY;
});
