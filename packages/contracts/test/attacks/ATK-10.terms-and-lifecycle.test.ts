import { describe, it } from "node:test";

import { deployMilestoneX } from "../../scripts/lib/deploy.js";
import {
  EVIDENCE,
  REASON,
  URI,
  activeAgreement,
  createAgreement,
  defaultTerms,
  load,
  submit,
  time,
  viem,
} from "../helpers/fixture.js";
import { assert } from "./helpers.js";

describe("ATK-10 stale-UI / replayed terms (INV-18, T-12, T-15)", () => {
  it("accepting with another agreement's termsHash reverts; the hash is domain-separated per deployment", async () => {
    const fx = await load();
    const a = await createAgreement(fx);
    const b = await createAgreement(fx);
    assert.notEqual(a.termsHash, b.termsHash, "same terms, different agreementId -> different hash");
    await viem.assertions.revertWithCustomError(
      fx.registry.write.acceptAgreement([a.id, b.termsHash], { account: fx.recipient.account }), fx.registry, "TermsHashMismatch");

    const other = await deployMilestoneX(viem, { deployer: fx.admin, adminDelaySeconds: 0 });
    const reg2 = await viem.getContractAt("ProjectRegistry", other.contracts.ProjectRegistry.address);
    const gov2 = await viem.getContractAt("EscrowGovernance", other.contracts.EscrowGovernance.address);
    await gov2.write.grantRole([await gov2.read.ARBITRATOR_ROLE(), fx.arbitrator.account.address], { account: fx.admin.account });
    const { params, milestones } = await defaultTerms(fx);
    await reg2.write.createAgreement([params, milestones], { account: fx.funder.account });
    const replay = await reg2.read.getAgreement([1n]);
    assert.notEqual(replay.termsHash, a.termsHash, "cross-deployment replay impossible");
    await viem.assertions.revertWithCustomError(
      reg2.write.acceptAgreement([1n, a.termsHash], { account: fx.recipient.account }), reg2, "TermsHashMismatch");
  });
});

describe("Invalid lifecycle transitions (INV-11)", () => {
  it("agreement lifecycle: no milestone actions before Active, no fund/accept after cancel, no cancel after Active", async () => {
    const fx = await load();
    const p = await createAgreement(fx);
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.submitMilestone([p.id, 0n, EVIDENCE, URI], { account: fx.recipient.account }), fx.escrow, "AgreementNotActive");
    await viem.assertions.revertWithCustomError(
      fx.registry.write.expireAgreement([p.id], { account: fx.outsider.account }), fx.registry, "ActivationDeadlineNotReached");
    await fx.registry.write.cancelAgreement([p.id], { account: fx.funder.account });
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.fund([p.id], { account: fx.funder.account, value: p.total }), fx.escrow, "InvalidAgreementStatus");
    await viem.assertions.revertWithCustomError(
      fx.registry.write.acceptAgreement([p.id, p.termsHash], { account: fx.recipient.account }), fx.registry, "InvalidAgreementStatus");

    const a = await activeAgreement(fx);
    await viem.assertions.revertWithCustomError(
      fx.registry.write.cancelAgreement([a.id], { account: fx.funder.account }), fx.registry, "InvalidAgreementStatus");
  });

  it("milestone lifecycle: wrong-state, unknown-id, past-due and post-completion actions revert", async () => {
    const fx = await load();
    const a = await activeAgreement(fx);
    const e = fx.escrow;
    await viem.assertions.revertWithCustomError(e.write.approveMilestone([a.id, 0n], { account: fx.approver.account }), e, "InvalidMilestoneStatus");
    await viem.assertions.revertWithCustomError(e.write.submitMilestone([a.id, 3n, EVIDENCE, URI], { account: fx.recipient.account }), e, "InvalidMilestoneId");
    await submit(fx, a.id, 0n);
    await viem.assertions.revertWithCustomError(e.write.submitMilestone([a.id, 0n, EVIDENCE, URI], { account: fx.recipient.account }), e, "InvalidMilestoneStatus");
    await e.write.rejectMilestone([a.id, 0n, REASON, URI], { account: fx.approver.account });
    await viem.assertions.revertWithCustomError(e.write.rejectMilestone([a.id, 0n, REASON, URI], { account: fx.approver.account }), e, "InvalidMilestoneStatus");
    await time.increaseTo(a.milestones[0].dueDate + 1n);
    await viem.assertions.revertWithCustomError(e.write.submitMilestone([a.id, 0n, EVIDENCE, URI], { account: fx.recipient.account }), e, "DeadlinePassed");

    // complete the agreement, then every milestone action reports AgreementNotActive
    const c = await activeAgreement(fx, {}, [1n]);
    await submit(fx, c.id, 0n);
    await e.write.approveMilestone([c.id, 0n], { account: fx.approver.account });
    await viem.assertions.revertWithCustomError(e.write.submitMilestone([c.id, 0n, EVIDENCE, URI], { account: fx.recipient.account }), e, "AgreementNotActive");
    await viem.assertions.revertWithCustomError(e.write.approveMilestone([c.id, 0n], { account: fx.approver.account }), e, "AgreementNotActive");
  });
});
