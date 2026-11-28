import { describe, it } from "node:test";

import {
  EVIDENCE,
  REASON,
  RULING,
  URI,
  activeAgreement,
  load,
  openDispute,
  submit,
  viem,
  type Fixture,
} from "./helpers/fixture.js";

type Wallet = Fixture["funder"];

/**
 * Negative-authorization matrix (AC-SEC-01, SRS §2.1): every restricted function is called by every role that is
 * NOT allowed to call it, and must revert with the named custom error.
 */
describe("Access control — negative authorization matrix (AC-SEC-01)", () => {
  it("role-restricted user functions revert for every unauthorized role", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n); // milestone 0 Submitted
    await submit(fx, c.id, 1n);
    const did = await openDispute(fx, c.id, 1n, "funder"); // milestone 1 Disputed

    const all: Record<string, Wallet> = {
      admin: fx.admin,
      funder: fx.funder,
      recipient: fx.recipient,
      approver: fx.approver,
      arbitrator: fx.arbitrator,
      otherArbitrator: fx.arbitrator2,
      outsider: fx.outsider,
    };
    const rows: {
      fn: string;
      allowed: string[];
      contract: unknown;
      error: string;
      call: (w: Wallet) => Promise<unknown>;
    }[] = [
      {
        fn: "submitMilestone",
        allowed: ["recipient"],
        contract: fx.escrow,
        error: "NotRecipient",
        call: (w) => fx.escrow.write.submitMilestone([c.id, 2n, EVIDENCE, URI], { account: w.account }),
      },
      {
        fn: "approveMilestone",
        allowed: ["approver"],
        contract: fx.escrow,
        error: "NotApprover",
        call: (w) => fx.escrow.write.approveMilestone([c.id, 0n], { account: w.account }),
      },
      {
        fn: "rejectMilestone",
        allowed: ["approver"],
        contract: fx.escrow,
        error: "NotApprover",
        call: (w) => fx.escrow.write.rejectMilestone([c.id, 0n, REASON, URI], { account: w.account }),
      },
      {
        fn: "reclaimExpiredMilestone",
        allowed: ["funder"],
        contract: fx.escrow,
        error: "NotFunder",
        call: (w) => fx.escrow.write.reclaimExpiredMilestone([c.id, 2n], { account: w.account }),
      },
      {
        fn: "fund",
        allowed: ["funder"],
        contract: fx.escrow,
        error: "NotFunder",
        call: (w) => fx.escrow.write.fund([c.id], { account: w.account, value: c.total }),
      },
      {
        fn: "openDispute",
        allowed: ["funder", "recipient"],
        contract: fx.resolver,
        error: "NotDisputeParty",
        call: (w) => fx.resolver.write.openDispute([c.id, 0n, REASON, URI], { account: w.account }),
      },
      {
        fn: "submitDisputeEvidence",
        allowed: ["funder", "recipient"],
        contract: fx.resolver,
        error: "NotDisputeParty",
        call: (w) => fx.resolver.write.submitDisputeEvidence([did, EVIDENCE, URI], { account: w.account }),
      },
      {
        fn: "resolveDispute",
        allowed: ["arbitrator"],
        contract: fx.resolver,
        error: "NotArbitrator",
        call: (w) => fx.resolver.write.resolveDispute([did, 0n, RULING, URI], { account: w.account }),
      },
      {
        fn: "acceptAgreement",
        allowed: ["recipient"],
        contract: fx.registry,
        error: "NotAgreementParty",
        call: (w) => fx.registry.write.acceptAgreement([c.id, c.termsHash], { account: w.account }),
      },
      {
        fn: "cancelAgreement",
        allowed: ["funder", "recipient"],
        contract: fx.registry,
        error: "NotAgreementParty",
        call: (w) => fx.registry.write.cancelAgreement([c.id], { account: w.account }),
      },
      {
        fn: "setEscrow",
        allowed: ["admin"],
        contract: fx.registry,
        error: "UnauthorizedGovernanceCaller",
        call: (w) => fx.registry.write.setEscrow([fx.escrow.address], { account: w.account }),
      },
      {
        fn: "setDisputeResolver",
        allowed: ["admin"],
        contract: fx.escrow,
        error: "UnauthorizedGovernanceCaller",
        call: (w) => fx.escrow.write.setDisputeResolver([fx.resolver.address], { account: w.account }),
      },
      {
        fn: "sweepSurplus",
        allowed: ["admin"],
        contract: fx.escrow,
        error: "UnauthorizedGovernanceCaller",
        call: (w) => fx.escrow.write.sweepSurplus([w.account.address], { account: w.account }),
      },
      {
        fn: "governance.pause",
        allowed: ["admin"],
        contract: fx.governance,
        error: "AccessControlUnauthorizedAccount",
        call: (w) => fx.governance.write.pause({ account: w.account }),
      },
    ];

    let checked = 0;
    for (const row of rows) {
      for (const [role, wallet] of Object.entries(all)) {
        if (row.allowed.includes(role)) continue;
        await viem.assertions.revertWithCustomError(
          row.call(wallet) as Promise<`0x${string}`>,
          row.contract as Parameters<typeof viem.assertions.revertWithCustomError>[1],
          row.error,
        );
        checked++;
      }
    }
    if (checked < 60) throw new Error(`expected at least 60 negative cases, ran ${checked}`);
  });
});

describe("Access control — contract-to-contract hooks reject direct EOA calls (T-05)", () => {
  it("registry hooks accept only the wired escrow", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    for (const w of [fx.admin, fx.funder, fx.outsider]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        fx.registry.write.onEscrowFunded([c.id], { account: w.account }),
        fx.registry,
        "CallerNotEscrow",
        [w.account.address],
      );
      await viem.assertions.revertWithCustomErrorWithArgs(
        fx.registry.write.markCompleted([c.id], { account: w.account }),
        fx.registry,
        "CallerNotEscrow",
        [w.account.address],
      );
    }
  });

  it("escrow dispute hooks accept only the wired resolver", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    for (const w of [fx.admin, fx.arbitrator, fx.funder, fx.recipient, fx.outsider]) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        fx.escrow.write.markDisputed([c.id, 0n, fx.funder.account.address], { account: w.account }),
        fx.escrow,
        "CallerNotResolver",
        [w.account.address],
      );
      await viem.assertions.revertWithCustomErrorWithArgs(
        fx.escrow.write.settleDispute([c.id, 0n, c.total, 0n, false], { account: w.account }),
        fx.escrow,
        "CallerNotResolver",
        [w.account.address],
      );
    }
  });
});
