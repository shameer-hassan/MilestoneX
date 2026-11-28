import { test, expect } from "../fixtures";
import {
  DAY, ETH, addressOf, balanceOf, claimable, createActiveAgreement, createAgreement, fundAgreement, getAgreement, getDispute,
  getMilestone, milestoneStatus, agreementStatus, send, setTime, submit, FAKE_HASH, FAKE_URI, FAKE_REASON, now,
} from "../lib/chain";

// AC-E2E-05 / E2E-T05a..d: time-based outcomes. Chain time is moved with evm_setNextBlockTimestamp; every action is
// asserted unavailable one second before its boundary and available at it. The page is reloaded after each move because
// the UI reads the latest block timestamp (BR-13 half-open windows).
test.describe("E2E-T05 time-based outcomes", () => {
  test("T05a auto-approval after the review window", async ({ app }, info) => {
    const id = await createActiveAgreement({ reviewWindow: DAY });
    await submit(id, 0);
    const reviewEnd = (await getMilestone(id, 0)).lastActionAt + BigInt(DAY);
    await app.open(`/agreements/${id}`, "outsider");

    await setTime(reviewEnd - 1n);
    await app.reload();
    await expect(app.tid("action-autoApprove-0")).toBeDisabled();
    await expect(app.tid("action-autoApprove-0-reason")).toContainText("review window ends");
    await app.screenshot(info, "05a-before-boundary");

    await setTime(reviewEnd);
    await app.reload();
    await expect(app.tid("action-autoApprove-0")).toBeEnabled();
    await app.tx("action-autoApprove-0");
    await app.milestoneStatus(0, "Approved");
    expect(await claimable(id, "recipient")).toBe(ETH("1"));
  });

  test("T05b funder reclaim after the due date", async ({ app }, info) => {
    const id = await createActiveAgreement({ milestones: [{ amount: ETH("1"), dueIn: 9 * DAY }, { amount: ETH("0.5"), dueIn: 60 * DAY }] });
    const due = (await getMilestone(id, 0)).dueDate;
    await app.open(`/agreements/${id}`, "funder");

    await setTime(due); // due date itself: still the recipient's time
    await app.reload();
    await expect(app.tid("action-reclaim-0")).toBeDisabled();
    await expect(app.tid("action-reclaim-0-reason")).toContainText("due date passes");
    await app.screenshot(info, "05b-before-boundary");

    await setTime(due + 1n);
    await app.reload();
    await expect(app.tid("action-reclaim-0")).toBeEnabled();
    await app.tx("action-reclaim-0");
    await app.milestoneStatus(0, "Refunded");
    expect(await claimable(id, "funder")).toBe(ETH("1"));
    await app.tx(`claim-${id}`);
    expect(await claimable(id, "funder")).toBe(0n);
  });

  test("T05c arbitration timeout split", async ({ app }, info) => {
    const id = await createActiveAgreement({ arbitrationWindow: DAY, timeoutBps: 5000 });
    await submit(id, 0);
    await send("approver", "escrow", "rejectMilestone", [id, 0n, FAKE_REASON, FAKE_URI]);
    await send("recipient", "resolver", "openDispute", [id, 0n, FAKE_REASON, FAKE_URI]);
    const deadline = (await getDispute(1n)).deadline;
    await app.open(`/agreements/${id}`, "outsider");

    await setTime(deadline - 1n);
    await app.reload();
    await expect(app.tid("action-resolveByTimeout-1")).toBeDisabled();
    await expect(app.tid("action-resolveByTimeout-1-reason")).toContainText("arbitrator can rule until");
    await app.screenshot(info, "05c-before-boundary");

    // the arbitrator can no longer rule at the deadline; anyone may apply the timeout split
    await setTime(deadline);
    await app.switchTo("arbitrator");
    await app.reload();
    await expect(app.tid("action-resolve-1")).toHaveCount(0);
    await expect(app.tid("action-resolveByTimeout-1")).toBeEnabled();
    await app.switchTo("outsider");
    await app.tx("action-resolveByTimeout-1");
    await app.milestoneStatus(0, "Resolved");
    const d = await getDispute(1n);
    expect(d.resolvedByTimeout).toBe(true);
    expect(await claimable(id, "recipient")).toBe(ETH("0.5"));
    expect(await claimable(id, "funder")).toBe(ETH("0.5"));
  });

  test("T05d expiry before activation, then cancellation refund", async ({ app }, info) => {
    const id = await createAgreement({ activationIn: 2 * DAY });
    await fundAgreement(id); // funded, recipient never accepts
    const deadline = (await getAgreement(id)).activationDeadline;
    await app.open(`/agreements/${id}`, "outsider");

    await setTime(deadline);
    await app.reload();
    await expect(app.tid("action-expire")).toBeDisabled();
    await expect(app.tid("action-expire-reason")).toContainText("activation deadline passes");
    await app.screenshot(info, "05d-before-boundary");

    await setTime(deadline + 1n);
    await app.reload();
    await expect(app.tid("action-expire")).toBeEnabled();
    await app.tx("action-expire");
    await app.agreementStatus("Cancelled");
    expect(await agreementStatus(id)).toBe("Cancelled");

    // cancellation refund: credit the deposit to the funder, who then claims it
    await app.switchTo("funder");
    await app.tx("action-refund");
    expect(await claimable(id, "funder")).toBe(ETH("1.5"));
    const before = await balanceOf(addressOf("funder"));
    await app.tx(`claim-${id}`);
    const gained = (await balanceOf(addressOf("funder"))) - before;
    expect(gained).toBeGreaterThan(ETH("1.5") - ETH("0.01"));
    void [now, milestoneStatus, FAKE_HASH];
  });
});
