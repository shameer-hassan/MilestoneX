import { describe, it } from "node:test";

import {
  AMOUNTS,
  DAY,
  RULING,
  URI,
  activeAgreement,
  assertSolvency,
  load,
  openDispute,
  submit,
  time,
  viem,
} from "../helpers/fixture.js";
import { assert, balanceOf } from "./helpers.js";

describe("ATK-08 administrative misuse (INV-13, INV-14, T-11)", () => {
  it("pause cannot block claims; it blocks new credits; it auto-expires; re-pause is rate-limited; timeouts get a grace", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    await fx.escrow.write.approveMilestone([c.id, 0n], { account: fx.approver.account });
    await submit(fx, c.id, 1n);
    await fx.governance.write.pause({ account: fx.admin.account });

    const before = await balanceOf(fx.escrow.address);
    await fx.escrow.write.claim([c.id], { account: fx.recipient.account });
    assert.equal(before - (await balanceOf(fx.escrow.address)), AMOUNTS[0], "claim works while paused");
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.approveMilestone([c.id, 1n], { account: fx.approver.account }), fx.escrow, "ProtocolPaused");

    await time.increase(7n * DAY); // MAX_PAUSE_DURATION
    assert.equal(await fx.governance.read.paused(), false, "pause expired by itself");
    await viem.assertions.revertWithCustomError(fx.governance.write.pause({ account: fx.admin.account }), fx.governance, "PauseCooldownActive");
    // the review window of milestone 1 elapsed during the pause: auto-approval must wait for the post-pause grace
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.approveAfterReviewTimeout([c.id, 1n], { account: fx.keeper.account }), fx.escrow, "PostPauseGraceActive");
    await time.increase(DAY);
    await fx.escrow.write.approveAfterReviewTimeout([c.id, 1n], { account: fx.keeper.account });
    await assertSolvency(fx, [c.id]);
  });

  it("sweep is bounded by surplus and admin-only; admin holds no milestone, dispute or settlement power", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.sweepSurplus([fx.admin.account.address], { account: fx.admin.account }), fx.escrow, "NoSurplus");
    const pauserRole = await fx.governance.read.PAUSER_ROLE();
    await fx.governance.write.grantRole([pauserRole, fx.keeper.account.address], { account: fx.admin.account });
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.sweepSurplus([fx.keeper.account.address], { account: fx.keeper.account }), fx.escrow, "UnauthorizedGovernanceCaller");

    await submit(fx, c.id, 0n);
    const did = await openDispute(fx, c.id, 0n, "funder");
    const a = fx.admin.account;
    await viem.assertions.revertWithCustomError(fx.escrow.write.approveMilestone([c.id, 0n], { account: a }), fx.escrow, "NotApprover");
    await viem.assertions.revertWithCustomError(fx.resolver.write.resolveDispute([did, 0n, RULING, URI], { account: a }), fx.resolver, "NotArbitrator");
    await viem.assertions.revertWithCustomError(fx.escrow.write.settleDispute([c.id, 0n, 0n, AMOUNTS[0], false], { account: a }), fx.escrow, "CallerNotResolver");
    await viem.assertions.revertWithCustomError(fx.escrow.write.reclaimExpiredMilestone([c.id, 1n], { account: a }), fx.escrow, "NotFunder");
    await assertSolvency(fx, [c.id]);
  });

  it("module wiring is one-time and consistency-checked", async () => {
    const fx = await load();
    const forged = await viem.deployContract("ForgedResolver", [fx.escrow.address, fx.registry.address, fx.governance.address]);
    await viem.assertions.revertWithCustomError(
      fx.registry.write.setEscrow([forged.address], { account: fx.admin.account }), fx.registry, "EscrowAlreadySet");
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.setDisputeResolver([forged.address], { account: fx.admin.account }), fx.escrow, "ResolverAlreadySet");

    // on a fresh, unwired escrow a resolver that points elsewhere is refused
    const reg2 = await viem.deployContract("ProjectRegistry", [fx.governance.address]);
    const esc2 = await viem.deployContract("MilestoneEscrow", [fx.governance.address, reg2.address]);
    const wrong = await viem.deployContract("ForgedResolver", [fx.escrow.address, reg2.address, fx.governance.address]);
    await viem.assertions.revertWithCustomError(
      esc2.write.setDisputeResolver([wrong.address], { account: fx.admin.account }), esc2, "ModuleMismatch");
    await viem.assertions.revertWithCustomError(
      esc2.write.setDisputeResolver([wrong.address], { account: fx.outsider.account }), esc2, "UnauthorizedGovernanceCaller");
    // KNOWN LIMITATION (THREAT_MODEL L-03): a getter-perfect forgery is accepted if the ADMIN wires it before the real
    // resolver. Wiring is admin-only and happens once at deployment; the deploy script verifies it by reading back.
    const mimic = await viem.deployContract("ForgedResolver", [esc2.address, reg2.address, fx.governance.address]);
    await esc2.write.setDisputeResolver([mimic.address], { account: fx.admin.account });
    assert.equal((await esc2.read.disputeResolver()).toLowerCase(), mimic.address.toLowerCase());
    await viem.assertions.revertWithCustomError(
      esc2.write.setDisputeResolver([wrong.address], { account: fx.admin.account }), esc2, "ResolverAlreadySet");
  });

  it("default-admin transfer is two-step with an enforced delay; direct grants of the admin role are refused", async () => {
    const fx = await load();
    const g = await viem.deployContract("EscrowGovernance", [Number(DAY), fx.admin.account.address]);
    const adminRole = await g.read.DEFAULT_ADMIN_ROLE();
    await viem.assertions.revertWithCustomError(
      g.write.grantRole([adminRole, fx.outsider.account.address], { account: fx.admin.account }), g, "AccessControlEnforcedDefaultAdminRules");
    await g.write.beginDefaultAdminTransfer([fx.outsider.account.address], { account: fx.admin.account });
    await viem.assertions.revertWithCustomError(
      g.write.acceptDefaultAdminTransfer({ account: fx.outsider.account }), g, "AccessControlEnforcedDefaultAdminDelay");
    await time.increase(DAY + 1n);
    await g.write.acceptDefaultAdminTransfer({ account: fx.outsider.account });
    assert.equal((await g.read.defaultAdmin()).toLowerCase(), fx.outsider.account.address.toLowerCase());
  });
});
