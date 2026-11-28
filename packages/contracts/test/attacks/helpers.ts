import assert from "node:assert/strict";

import { encodeFunctionData, toFunctionSelector, type Abi, type Address, type Hex } from "viem";

import {
  AMOUNTS,
  EVIDENCE,
  URI,
  connection,
  defaultTerms,
  publicClient,
  viem,
  type Fixture,
} from "../helpers/fixture.js";

/** 4-byte selector of a custom error, e.g. sel("NothingToClaim()"). */
export const sel = (signature: string): Hex => toFunctionSelector(signature);

/** Any helper contract with `execute(address,uint256,bytes)` (ReentrantClaimer, RejectingReceiver, ContractParty). */
export interface Executor {
  address: Address;
  write: { execute: (args: [Address, bigint, Hex], opts: { account: Fixture["outsider"]["account"]; value?: bigint }) => Promise<Hex> };
}

/** Call `fn(args)` on `target` with the helper contract as msg.sender. */
export function asContract(fx: Fixture, party: Executor, target: { address: Address; abi: Abi }, fn: string, args: unknown[], value = 0n) {
  const data = encodeFunctionData({ abi: target.abi, functionName: fn, args } as never);
  return party.write.execute([target.address, value, data], { account: fx.outsider.account, value });
}

/** Active agreement whose RECIPIENT is the helper contract `party`. Milestone 0 is submitted and approved. */
export async function activeWithContractRecipient(fx: Fixture, party: Executor, approveM0 = true) {
  const { params, milestones } = await defaultTerms(fx, { recipient: party.address });
  await fx.registry.write.createAgreement([params, milestones], { account: fx.funder.account });
  const id = await fx.registry.read.agreementCount();
  const { termsHash, totalAmount } = await fx.registry.read.getAgreement([id]);
  await asContract(fx, party, fx.registry, "acceptAgreement", [id, termsHash]);
  await fx.escrow.write.fund([id], { account: fx.funder.account, value: totalAmount });
  if (approveM0) {
    await asContract(fx, party, fx.escrow, "submitMilestone", [id, 0n, EVIDENCE, URI]);
    await fx.escrow.write.approveMilestone([id, 0n], { account: fx.approver.account });
  }
  return { id, total: totalAmount };
}

export const balanceOf = (address: Address) => publicClient.getBalance({ address });

/** Enable/disable automining (for same-block ordering races). */
export async function setAutomine(on: boolean) {
  await connection.provider.request({ method: "evm_setAutomine", params: [on] });
}

export async function mine() {
  await connection.provider.request({ method: "evm_mine", params: [] });
}

/** Deploys a fresh, wired MilestoneX stack around the EscrowCEIHarness (test-only escrow subclass). */
export async function deployHarnessStack(fx: Fixture) {
  const governance = await viem.deployContract("EscrowGovernance", [0, fx.admin.account.address]);
  const registry = await viem.deployContract("ProjectRegistry", [governance.address]);
  const escrow = await viem.deployContract("EscrowCEIHarness", [governance.address, registry.address]);
  const resolver = await viem.deployContract("DisputeResolver", [governance.address, registry.address, escrow.address]);
  await registry.write.setEscrow([escrow.address], { account: fx.admin.account });
  await escrow.write.setDisputeResolver([resolver.address], { account: fx.admin.account });
  await governance.write.grantRole([await governance.read.ARBITRATOR_ROLE(), fx.arbitrator.account.address], {
    account: fx.admin.account,
  });
  return { governance, registry, escrow, resolver };
}

/** Σ locked + Σ claimable(funder, recipient, extra) − totalLiabilities for the given agreements (0 when consistent). */
export async function accountingGap(
  escrow: { read: { lockedOf: (a: [bigint]) => Promise<bigint>; claimable: (a: [bigint, Address]) => Promise<bigint>; totalLiabilities: () => Promise<bigint> } },
  ids: bigint[],
  accounts: Address[],
): Promise<bigint> {
  let sum = 0n;
  for (const id of ids) {
    sum += await escrow.read.lockedOf([id]);
    for (const a of accounts) sum += await escrow.read.claimable([id, a]);
  }
  return sum - (await escrow.read.totalLiabilities());
}

export { AMOUNTS, assert };
