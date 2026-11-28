import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseEther } from "viem";

import {
  DAY,
  REVIEW_WINDOW,
  ZERO,
  activeAgreement,
  assertSolvency,
  atNextTx,
  createAgreement,
  defaultTerms,
  lastTimestamp,
  load,
  milestone,
  publicClient,
  submit,
  time,
  viem,
} from "./helpers/fixture.js";

const MAX_PAUSE = 7n * DAY;
const COOLDOWN = 1n * DAY;
const GRACE = 1n * DAY;

describe("EscrowGovernance — roles and wiring (AC-GOV-01, AC-GOV-02)", () => {
  it("bootstraps roles: single default admin, pauser, arbitrator manager administers ARBITRATOR_ROLE", async () => {
    const fx = await load();
    const g = fx.governance;
    const admin = fx.admin.account.address;
    assert.equal((await g.read.defaultAdmin()).toLowerCase(), admin.toLowerCase());
    assert.ok(await g.read.hasRole([await g.read.PAUSER_ROLE(), admin]));
    assert.ok(await g.read.hasRole([await g.read.ARBITRATOR_MANAGER_ROLE(), admin]));
    assert.equal(await g.read.getRoleAdmin([await g.read.ARBITRATOR_ROLE()]), await g.read.ARBITRATOR_MANAGER_ROLE());
    assert.equal((await fx.registry.read.escrow()).toLowerCase(), fx.escrow.address.toLowerCase());
    assert.equal((await fx.escrow.read.disputeResolver()).toLowerCase(), fx.resolver.address.toLowerCase());
  });

  it("only the arbitrator manager grants and revokes ARBITRATOR_ROLE", async () => {
    const fx = await load();
    const g = fx.governance;
    const role = await g.read.ARBITRATOR_ROLE();
    await viem.assertions.revertWithCustomErrorWithArgs(
      g.write.grantRole([role, fx.outsider.account.address], { account: fx.funder.account }),
      g,
      "AccessControlUnauthorizedAccount",
      [fx.funder.account.address, await g.read.ARBITRATOR_MANAGER_ROLE()],
    );
    await g.write.grantRole([role, fx.outsider.account.address], { account: fx.admin.account });
    assert.ok(await g.read.isApprovedArbitrator([fx.outsider.account.address]));
    await g.write.revokeRole([role, fx.outsider.account.address], { account: fx.admin.account });
    assert.equal(await g.read.isApprovedArbitrator([fx.outsider.account.address]), false);
  });

  it("module links are write-once, admin-only and consistency-checked", async () => {
    const fx = await load();
    await viem.assertions.revertWithCustomError(
      fx.registry.write.setEscrow([fx.escrow.address], { account: fx.admin.account }),
      fx.registry,
      "EscrowAlreadySet",
    );
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.setDisputeResolver([fx.resolver.address], { account: fx.admin.account }),
      fx.escrow,
      "ResolverAlreadySet",
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.registry.write.setEscrow([fx.escrow.address], { account: fx.outsider.account }),
      fx.registry,
      "UnauthorizedGovernanceCaller",
      [fx.outsider.account.address, `0x${"0".repeat(64)}`],
    );
    // fresh, unwired modules: zero address and a mismatched escrow are rejected; use before wiring reverts
    const reg2 = await viem.deployContract("ProjectRegistry", [fx.governance.address]);
    const esc2 = await viem.deployContract("MilestoneEscrow", [fx.governance.address, reg2.address]);
    await viem.assertions.revertWithCustomError(
      reg2.write.setEscrow([ZERO], { account: fx.admin.account }),
      reg2,
      "ZeroAddress",
    );
    await viem.assertions.revertWithCustomError(
      reg2.write.setEscrow([fx.escrow.address], { account: fx.admin.account }),
      reg2,
      "ModuleMismatch",
    );
    const { params, milestones } = await defaultTerms(fx);
    await reg2.write.createAgreement([params, milestones], { account: fx.funder.account });
    await viem.assertions.revertWithCustomError(
      esc2.write.fund([1n], { account: fx.funder.account, value: parseEther("6") }),
      reg2,
      "EscrowNotSet",
    );
    await viem.assertions.revertWithCustomError(
      viem.deployContract("DisputeResolver", [fx.governance.address, reg2.address, fx.escrow.address]),
      fx.resolver,
      "ModuleMismatch",
    );
  });
});

describe("EscrowGovernance — pause semantics (AC-GOV-03, AC-GOV-04)", () => {
  it("pause blocks protocol actions but never claims (INV-14)", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    await fx.escrow.write.approveMilestone([c.id, 0n], { account: fx.approver.account });
    await viem.assertions.emitWithArgs(
      fx.governance.write.pause({ account: fx.admin.account }),
      fx.governance,
      "Paused",
      [fx.admin.account.address],
    );
    assert.ok(await fx.governance.read.paused());
    const { params, milestones } = await defaultTerms(fx);
    const blocked = [
      () => fx.registry.write.createAgreement([params, milestones], { account: fx.funder.account }),
      () => fx.escrow.write.approveMilestone([c.id, 1n], { account: fx.approver.account }),
      () => submit(fx, c.id, 1n),
      () => fx.escrow.write.fund([c.id], { account: fx.funder.account, value: 1n }),
      () => fx.escrow.write.approveAfterReviewTimeout([c.id, 1n], { account: fx.keeper.account }),
      () => fx.escrow.write.reclaimExpiredMilestone([c.id, 1n], { account: fx.funder.account }),
      () => fx.escrow.write.refundCancelledAgreement([c.id], { account: fx.funder.account }),
      () => fx.resolver.write.openDispute([c.id, 1n, `0x${"1".repeat(64)}`, ""], { account: fx.funder.account }),
      () => fx.resolver.write.resolveByTimeout([1n], { account: fx.keeper.account }),
      () => fx.registry.write.cancelAgreement([c.id], { account: fx.funder.account }),
      () => fx.registry.write.expireAgreement([c.id], { account: fx.funder.account }),
      () => fx.registry.write.acceptAgreement([c.id, c.termsHash], { account: fx.recipient.account }),
    ];
    for (const call of blocked) {
      await viem.assertions.revertWithCustomError(call(), fx.escrow, "ProtocolPaused");
    }
    await viem.assertions.emit(fx.escrow.write.claim([c.id], { account: fx.recipient.account }), fx.escrow, "PaymentClaimed");
    await assertSolvency(fx, [c.id]);
  });

  it("only the pauser pauses/unpauses; double pause and unpause-when-unpaused revert", async () => {
    const fx = await load();
    const g = fx.governance;
    await viem.assertions.revertWithCustomError(
      g.write.pause({ account: fx.outsider.account }),
      g,
      "AccessControlUnauthorizedAccount",
    );
    await viem.assertions.revertWithCustomError(g.write.unpause({ account: fx.admin.account }), g, "ExpectedPause");
    await g.write.pause({ account: fx.admin.account });
    await viem.assertions.revertWithCustomError(g.write.pause({ account: fx.admin.account }), g, "EnforcedPause");
    await viem.assertions.revertWithCustomError(
      g.write.unpause({ account: fx.outsider.account }),
      g,
      "AccessControlUnauthorizedAccount",
    );
    await g.write.unpause({ account: fx.admin.account });
    assert.equal(await g.read.paused(), false);
  });

  it("a pause expires automatically after 7 days (boundary 7d − 1 / 7d)", async () => {
    const fx = await load();
    const g = fx.governance;
    await g.write.pause({ account: fx.admin.account });
    const pausedAt = await g.read.pausedAt();
    await time.increaseTo(pausedAt + MAX_PAUSE - 1n);
    assert.equal(await g.read.paused(), true);
    await time.increaseTo(pausedAt + MAX_PAUSE);
    assert.equal(await g.read.paused(), false);
    assert.equal(await g.read.effectiveUnpauseTime(), pausedAt + MAX_PAUSE);
    await viem.assertions.revertWithCustomError(g.write.unpause({ account: fx.admin.account }), g, "ExpectedPause");
  });

  it("re-pausing requires a 1-day cooldown after the previous pause ended", async () => {
    const fx = await load();
    const g = fx.governance;
    await g.write.pause({ account: fx.admin.account });
    await g.write.unpause({ account: fx.admin.account });
    const ended = await g.read.lastUnpauseTime();
    await viem.assertions.revertWithCustomErrorWithArgs(
      g.write.pause({ account: fx.admin.account }),
      g,
      "PauseCooldownActive",
      [ended + COOLDOWN],
    );
    await atNextTx(ended + COOLDOWN);
    await g.write.pause({ account: fx.admin.account });
    assert.ok(await g.read.paused());
  });

  it("timeout actions wait for the post-pause grace period", async () => {
    const fx = await load();
    const g = fx.governance;
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    const t = (await milestone(fx, c.id, 0n)).lastActionAt;
    await g.write.pause({ account: fx.admin.account });
    assert.equal(await g.read.timeoutsEnabledAt(), 2n ** 64n - 1n);
    await time.increaseTo(t + REVIEW_WINDOW + 10n);
    await g.write.unpause({ account: fx.admin.account });
    const enabledAt = (await g.read.lastUnpauseTime()) + GRACE;
    assert.equal(await g.read.timeoutsEnabledAt(), enabledAt);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.approveAfterReviewTimeout([c.id, 0n], { account: fx.keeper.account }),
      fx.escrow,
      "PostPauseGraceActive",
      [enabledAt],
    );
    // the approver can still act during the grace period (manual approval is not a timeout action)
    await atNextTx(enabledAt);
    await fx.escrow.write.approveAfterReviewTimeout([c.id, 0n], { account: fx.keeper.account });
  });
});

describe("MilestoneEscrow — surplus and unexpected ETH (AC-GOV-05, INV-15)", () => {
  it("force-sent ETH becomes surplus; only the admin sweeps exactly balance − liabilities", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    const forced = parseEther("0.5");
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.sweepSurplus([fx.admin.account.address], { account: fx.admin.account }),
      fx.escrow,
      "NoSurplus",
    );
    await viem.deployContract("ForceEtherSender", [fx.escrow.address], { value: forced });
    assert.equal(await fx.escrow.read.surplus(), forced);
    const liabilities = await fx.escrow.read.totalLiabilities();
    assert.equal(await publicClient.getBalance({ address: fx.escrow.address }), liabilities + forced);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.escrow.write.sweepSurplus([fx.outsider.account.address], { account: fx.outsider.account }),
      fx.escrow,
      "UnauthorizedGovernanceCaller",
      [fx.outsider.account.address, `0x${"0".repeat(64)}`],
    );
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.sweepSurplus([ZERO], { account: fx.admin.account }),
      fx.escrow,
      "ZeroAddress",
    );
    await viem.assertions.emitWithArgs(
      fx.escrow.write.sweepSurplus([fx.keeper.account.address], { account: fx.admin.account }),
      fx.escrow,
      "SurplusSwept",
      [fx.keeper.account.address, forced],
    );
    assert.equal(await fx.escrow.read.totalLiabilities(), liabilities, "liabilities untouched");
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.sweepSurplus([fx.admin.account.address], { account: fx.admin.account }),
      fx.escrow,
      "NoSurplus",
    );
    await assertSolvency(fx, [c.id]);
  });

  it("an unfunded agreement is unaffected by governance (sanity)", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    assert.equal(await fx.escrow.read.lockedOf([c.id]), 0n);
    assert.ok((await lastTimestamp()) > 0n);
  });
});
