import { test, expect } from "../fixtures";
import {
  ETH, createActiveAgreement, createAgreement, getAgreement, publicClient, send, submit, FAKE_HASH, FAKE_REASON, FAKE_URI, type Role,
  agreementStatus, milestoneStatus, contracts,
} from "../lib/chain";

// AC-E2E-09 / E2E-T09: role-restricted actions sent from the wrong account straight to the contract (through the same
// injected provider) revert with the right custom error, and the UI does not offer them to that account.
test("E2E-T09 unauthorized actions are reverted by the contract and not offered by the UI", async ({ app }, info) => {
  test.setTimeout(240_000);
  // Agreement 1 (Active): milestone 0 rejected + disputed (dispute 1), milestone 1 submitted, milestone 2 pending.
  const id = await createActiveAgreement({
    milestones: [{ amount: ETH("1"), dueIn: 30 * 86400 }, { amount: ETH("0.5"), dueIn: 40 * 86400 }, { amount: ETH("0.25"), dueIn: 50 * 86400 }],
  });
  await submit(id, 0);
  await send("approver", "escrow", "rejectMilestone", [id, 0n, FAKE_REASON, FAKE_URI]);
  await send("recipient", "resolver", "openDispute", [id, 0n, FAKE_REASON, FAKE_URI]);
  await submit(id, 1);
  const proposed = await createAgreement(); // agreement 2: Proposed
  const total = (await getAgreement(proposed)).totalAmount;

  await app.open(`/agreements/${id}`, "outsider");

  const cases: Array<[string, Role, Parameters<typeof app.rawCall>[1], string, unknown[], string, bigint?]> = [
    ["approve by outsider", "outsider", "escrow", "approveMilestone", [id, 1n], "NotApprover"],
    ["approve by funder", "funder", "escrow", "approveMilestone", [id, 1n], "NotApprover"],
    ["reject by recipient", "recipient", "escrow", "rejectMilestone", [id, 1n, FAKE_REASON, FAKE_URI], "NotApprover"],
    ["submit by outsider", "outsider", "escrow", "submitMilestone", [id, 2n, FAKE_HASH, FAKE_URI], "NotRecipient"],
    ["reclaim by recipient", "recipient", "escrow", "reclaimExpiredMilestone", [id, 2n], "NotFunder"],
    ["fund by outsider", "outsider", "escrow", "fund", [proposed], "NotFunder", total],
    ["accept by funder", "funder", "registry", "acceptAgreement", [proposed, FAKE_HASH], "NotAgreementParty"],
    ["cancel by outsider", "outsider", "registry", "cancelAgreement", [proposed], "NotAgreementParty"],
    ["open dispute by outsider", "outsider", "resolver", "openDispute", [id, 1n, FAKE_REASON, FAKE_URI], "NotDisputeParty"],
    ["dispute evidence by outsider", "outsider", "resolver", "submitDisputeEvidence", [1n, FAKE_HASH, FAKE_URI], "NotDisputeParty"],
    ["ruling by recipient", "recipient", "resolver", "resolveDispute", [1n, 0n, FAKE_HASH, FAKE_URI], "NotArbitrator"],
    ["ruling by approver", "approver", "resolver", "resolveDispute", [1n, 0n, FAKE_HASH, FAKE_URI], "NotArbitrator"],
    ["pause by funder", "funder", "governance", "pause", [], "AccessControlUnauthorizedAccount"],
    ["setEscrow by funder", "funder", "registry", "setEscrow", [contracts.escrow], "UnauthorizedGovernanceCaller"],
  ];
  for (const [label, role, contract, fn, args, expected, value] of cases) {
    expect(await app.rawCall(role, contract, fn, args, value), label).toBe(expected);
  }
  // nothing changed on chain
  expect(await milestoneStatus(id, 1)).toBe("Submitted");
  expect(await agreementStatus(proposed)).toBe("Proposed");
  expect(await publicClient.readContract({ address: contracts.governance, abi: (await import("../../src/contracts")).abis.governance, functionName: "paused" })).toBe(false);

  // The UI does not offer these actions to the wrong accounts.
  const gone = async (role: Role, ids: string[], path = `/agreements/${id}`) => {
    await app.open(path, role);
    await expect(app.tid("agreement-page")).toBeVisible();
    await expect(app.tid("milestone-card-1")).toBeVisible();
    for (const t of ids) await expect(app.tid(t), `${role} must not see ${t}`).toHaveCount(0);
  };
  await gone("outsider", ["action-approve-1", "action-reject-1", "action-submit-2", "action-reclaim-2", "action-resolve-1", "action-addEvidence-1", "action-dispute-1", "action-fund", "action-accept"]);
  await app.screenshot(info, "09-outsider-no-actions");
  await gone("recipient", ["action-approve-1", "action-reject-1", "action-reclaim-2", "action-resolve-1"]);
  await gone("funder", ["action-approve-1", "action-reject-1", "action-submit-2", "action-resolve-1", "action-accept"]);
  await gone("approver", ["action-submit-2", "action-reclaim-2", "action-resolve-1", "action-addEvidence-1", "action-dispute-1"]);
  await gone("outsider", ["action-fund", "action-accept", "action-cancel", "action-decline"], `/agreements/${proposed}`);
});
