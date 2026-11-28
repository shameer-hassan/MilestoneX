import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  AgreementStatus,
  MilestoneStatus,
  REVIEW_WINDOW,
  RULING,
  URI,
  assertSolvency,
  atNextTx,
  createAgreement,
  load,
  milestone,
  openDispute,
  publicClient,
  reject,
  submit,
  viem,
} from "./helpers/fixture.js";

/**
 * End-to-end on 3 milestones: m0 approved, m1 auto-approved after the review window, m2 rejected → disputed by the
 * recipient → split by the arbitrator. After EVERY step: escrow balance == totalLiabilities == Σ locked + Σ claimable.
 */
describe("End-to-end — 3-milestone agreement with approve, auto-approve and dispute split", () => {
  it("keeps the contract balance equal to the sum of liabilities at every step and completes", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    const ids = [c.id];
    const check = async (label: string) => {
      const { balance, liabilities } = await assertSolvency(fx, ids);
      assert.equal(balance, liabilities, `balance != liabilities after: ${label}`);
    };
    await check("create");

    await fx.registry.write.acceptAgreement([c.id, c.termsHash], { account: fx.recipient.account });
    await check("accept");
    await fx.escrow.write.fund([c.id], { account: fx.funder.account, value: c.total });
    await check("fund");
    assert.equal(await fx.registry.read.statusOf([c.id]), AgreementStatus.Active);

    // m0: submit → approve
    await submit(fx, c.id, 0n);
    await check("submit m0");
    await fx.escrow.write.approveMilestone([c.id, 0n], { account: fx.approver.account });
    await check("approve m0");

    // m1: submit → review window elapses → anyone auto-approves
    await submit(fx, c.id, 1n);
    await check("submit m1");
    const t1 = (await milestone(fx, c.id, 1n)).lastActionAt;
    await atNextTx(t1 + REVIEW_WINDOW);
    await fx.escrow.write.approveAfterReviewTimeout([c.id, 1n], { account: fx.keeper.account });
    await check("auto-approve m1");

    // recipient claims what is credited so far (m0 + m1)
    await viem.assertions.balancesHaveChanged(fx.escrow.write.claim([c.id], { account: fx.recipient.account }), [
      { address: fx.escrow.address, amount: -(c.milestones[0].amount + c.milestones[1].amount) },
    ]);
    await check("recipient claim 1");

    // m2: submit → reject → recipient disputes → arbitrator splits 40/60
    await submit(fx, c.id, 2n);
    await reject(fx, c.id, 2n);
    await check("reject m2");
    const did = await openDispute(fx, c.id, 2n, "recipient");
    await check("dispute m2");
    const amount2 = c.milestones[2].amount;
    const toRecipient = (amount2 * 4n) / 10n;
    await viem.assertions.emit(
      fx.resolver.write.resolveDispute([did, toRecipient, RULING, URI], { account: fx.arbitrator.account }),
      fx.registry,
      "AgreementCompleted",
    );
    await check("resolve m2");

    assert.equal(await fx.registry.read.statusOf([c.id]), AgreementStatus.Completed);
    assert.equal((await milestone(fx, c.id, 2n)).status, MilestoneStatus.Resolved);
    const [funded, released, refunded, settled] = await fx.escrow.read.getAccount([c.id]);
    assert.equal(funded, c.total);
    assert.equal(released, c.milestones[0].amount + c.milestones[1].amount + toRecipient);
    assert.equal(refunded, amount2 - toRecipient);
    assert.equal(settled, 3);

    await fx.escrow.write.claim([c.id], { account: fx.recipient.account });
    await check("recipient claim 2");
    await viem.assertions.emit(fx.escrow.write.claim([c.id], { account: fx.funder.account }), fx.escrow, "RefundClaimed");
    await check("funder claim");

    assert.equal(await fx.escrow.read.totalLiabilities(), 0n);
    assert.equal(await publicClient.getBalance({ address: fx.escrow.address }), 0n);
  });
});
