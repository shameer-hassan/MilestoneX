import { describe, it } from "node:test";

import {
  AMOUNTS,
  REASON,
  RULING,
  URI,
  activeAgreement,
  assertSolvency,
  createAgreement,
  defaultTerms,
  load,
  openDispute,
  submit,
  viem,
} from "../helpers/fixture.js";
import { assert, balanceOf } from "./helpers.js";

describe("ATK-04 unauthorized withdrawals (INV-06, INV-13)", () => {
  it("nobody but the credited account can withdraw a balance, to any destination, from any agreement", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    const other = await activeAgreement(fx);
    await submit(fx, c.id, 1n);
    const did = await openDispute(fx, c.id, 1n, "funder");
    await fx.resolver.write.resolveDispute([did, AMOUNTS[1] / 2n, RULING, URI], { account: fx.arbitrator.account });
    // both parties now hold credits on agreement c; nobody else does
    for (const who of [fx.approver, fx.arbitrator, fx.admin, fx.outsider, fx.keeper]) {
      await viem.assertions.revertWithCustomError(fx.escrow.write.claim([c.id], { account: who.account }), fx.escrow, "NothingToClaim");
      await viem.assertions.revertWithCustomError(
        fx.escrow.write.claimTo([c.id, who.account.address], { account: who.account }),
        fx.escrow,
        "NothingToClaim",
      );
    }
    // a credited party cannot pull from another agreement where it has no credit
    await viem.assertions.revertWithCustomError(fx.escrow.write.claim([other.id], { account: fx.recipient.account }), fx.escrow, "NothingToClaim");
    // the recipient's claim pays only the recipient's own credit; the funder's credit is untouched
    const funderCredit = await fx.escrow.read.claimable([c.id, fx.funder.account.address]);
    const before = await balanceOf(fx.escrow.address);
    await fx.escrow.write.claim([c.id], { account: fx.recipient.account });
    assert.equal(before - (await balanceOf(fx.escrow.address)), AMOUNTS[1] / 2n);
    assert.equal(await fx.escrow.read.claimable([c.id, fx.funder.account.address]), funderCredit);
    await assertSolvency(fx, [c.id, other.id]);
  });
});

describe("ATK-04 unauthorized milestone approvals (INV-07, INV-19, T-01)", () => {
  it("self-approval and role-collusion configurations are rejected at creation", async () => {
    const fx = await load();
    const r = fx.recipient.account.address;
    for (const over of [{ approver: r }, { arbitrator: fx.approver.account.address }, { arbitrator: r }]) {
      const { params, milestones } = await defaultTerms(fx, over);
      await viem.assertions.revertWithCustomError(
        fx.registry.write.createAgreement([params, milestones], { account: fx.funder.account }),
        fx.registry,
        "InvalidParticipants",
      );
    }
  });

  it("only the named approver can approve or reject; nobody can shortcut the review window", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    for (const who of [fx.funder, fx.recipient, fx.arbitrator, fx.admin, fx.outsider]) {
      await viem.assertions.revertWithCustomError(fx.escrow.write.approveMilestone([c.id, 0n], { account: who.account }), fx.escrow, "NotApprover");
      await viem.assertions.revertWithCustomError(
        fx.escrow.write.rejectMilestone([c.id, 0n, REASON, URI], { account: who.account }),
        fx.escrow,
        "NotApprover",
      );
    }
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.approveAfterReviewTimeout([c.id, 0n], { account: fx.recipient.account }),
      fx.escrow,
      "ReviewWindowOpen",
    );
    // the approver of one agreement has no authority over a different agreement with another approver
    const other = await createAgreement(fx, { approver: fx.keeper.account.address });
    await fx.registry.write.acceptAgreement([other.id, other.termsHash], { account: fx.recipient.account });
    await fx.escrow.write.fund([other.id], { account: fx.funder.account, value: other.total });
    await submit(fx, other.id, 0n);
    await viem.assertions.revertWithCustomError(
      fx.escrow.write.approveMilestone([other.id, 0n], { account: fx.approver.account }),
      fx.escrow,
      "NotApprover",
    );
    await assertSolvency(fx, [c.id, other.id]);
  });
});
