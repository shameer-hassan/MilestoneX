import { describe, it } from "node:test";

import { parseEther, type Address } from "viem";

import {
  AgreementStatus,
  ZERO,
  activeAgreement,
  createAgreement,
  load,
  networkHelpers,
  openDispute,
  submit,
  viem,
} from "./helpers/fixture.js";

async function impersonate(address: Address) {
  await networkHelpers.impersonateAccount(address);
  await networkHelpers.setBalance(address, parseEther("10"));
  return address;
}

/**
 * Defence in depth (SECURITY_DESIGN §5): each module re-checks what its trusted caller already checked. These paths
 * are unreachable through the honest wiring, so the trusted caller is impersonated to prove the second check exists.
 */
describe("Defence in depth — checks behind trusted module calls", () => {
  it("escrow rejects an over/under-allocating settlement even from the real resolver address (INV-10)", async () => {
    const fx = await load();
    const c = await activeAgreement(fx);
    await submit(fx, c.id, 0n);
    await openDispute(fx, c.id, 0n, "funder");
    const resolver = await impersonate(fx.resolver.address);
    const amount = c.milestones[0].amount;
    for (const [toR, toF] of [
      [amount, 1n],
      [amount + 1n, 0n],
      [0n, amount - 1n],
    ] as const) {
      await viem.assertions.revertWithCustomErrorWithArgs(
        fx.escrow.write.settleDispute([c.id, 0n, toR, toF, false], { account: resolver }),
        fx.escrow,
        "InvalidSettlement",
        [toR, toF, amount],
      );
    }
  });

  it("registry rejects lifecycle hooks in the wrong status even from the real escrow address", async () => {
    const fx = await load();
    const active = await activeAgreement(fx);
    const proposed = await createAgreement(fx);
    const escrow = await impersonate(fx.escrow.address);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.registry.write.onEscrowFunded([active.id], { account: escrow }),
      fx.registry,
      "InvalidAgreementStatus",
      [active.id, AgreementStatus.Active],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.registry.write.markCompleted([proposed.id], { account: escrow }),
      fx.registry,
      "InvalidAgreementStatus",
      [proposed.id, AgreementStatus.Proposed],
    );
  });

  it("registry views reject out-of-range milestone ids", async () => {
    const fx = await load();
    const c = await createAgreement(fx);
    await viem.assertions.revertWithCustomErrorWithArgs(
      fx.registry.read.getMilestoneTerms([c.id, 3n]),
      fx.registry,
      "InvalidMilestoneId",
      [c.id, 3n],
    );
  });

  it("constructors and one-time setters reject zero and mismatched modules; hooks need wiring", async () => {
    const fx = await load();
    const g = fx.governance.address;
    await viem.assertions.revertWithCustomError(viem.deployContract("ProjectRegistry", [ZERO]), fx.registry, "ZeroAddress");
    await viem.assertions.revertWithCustomError(
      viem.deployContract("MilestoneEscrow", [g, ZERO]),
      fx.escrow,
      "ZeroAddress",
    );
    await viem.assertions.revertWithCustomError(
      viem.deployContract("DisputeResolver", [g, ZERO, fx.escrow.address]),
      fx.resolver,
      "ZeroAddress",
    );
    const reg2 = await viem.deployContract("ProjectRegistry", [g]);
    const esc2 = await viem.deployContract("MilestoneEscrow", [g, reg2.address]);
    await viem.assertions.revertWithCustomError(
      esc2.write.markDisputed([1n, 0n, fx.funder.account.address], { account: fx.admin.account }),
      esc2,
      "ResolverNotSet",
    );
    await viem.assertions.revertWithCustomError(
      esc2.write.setDisputeResolver([ZERO], { account: fx.admin.account }),
      esc2,
      "ZeroAddress",
    );
    await viem.assertions.revertWithCustomError(
      esc2.write.setDisputeResolver([fx.resolver.address], { account: fx.admin.account }),
      esc2,
      "ModuleMismatch",
    );
  });
});
