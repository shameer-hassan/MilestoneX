import assert from "node:assert/strict";

import { network } from "hardhat";
import { keccak256, parseEther, toHex, type Address, type Hex } from "viem";

import { deployMilestoneX } from "../../scripts/lib/deploy.js";

/**
 * Shared test fixture for the MilestoneX contracts (D2).
 * One in-process network connection per test process; `loadFixture` snapshots make each test start from the same
 * deployed and wired state.
 */
export const connection = await network.create();
export const { viem, networkHelpers } = connection;
export const { time } = networkHelpers;
export const publicClient = await viem.getPublicClient();

// ------------------------------------------------------------------------------------------------ constants
export const HOUR = 3600n;
export const DAY = 86_400n;
export const REVIEW_WINDOW = 1n * DAY;
export const DISPUTE_WINDOW = 2n * DAY;
export const ARBITRATION_WINDOW = 3n * DAY;
export const MIN_WINDOW = 600n;
export const MAX_WINDOW = 90n * DAY;
export const TIMEOUT_BPS = 5000;
export const AMOUNTS = [parseEther("1"), parseEther("2"), parseEther("3")] as const;
export const AGREEMENT_LEVEL = 2n ** 256n - 1n;
export const ZERO = "0x0000000000000000000000000000000000000000" as Address;
export const ZERO_HASH = `0x${"0".repeat(64)}` as Hex;

export const AgreementStatus = { None: 0, Proposed: 1, Accepted: 2, Funded: 3, Active: 4, Completed: 5, Cancelled: 6 } as const;
export const MilestoneStatus = {
  Pending: 0,
  Submitted: 1,
  Rejected: 2,
  Approved: 3,
  Disputed: 4,
  Resolved: 5,
  Refunded: 6,
} as const;
export const CreditReason = {
  Approval: 0,
  ReviewTimeout: 1,
  DeadlineRefund: 2,
  CancellationRefund: 3,
  ArbitrationRuling: 4,
  ArbitrationTimeout: 5,
} as const;

export const h = (label: string): Hex => keccak256(toHex(label));
export const EVIDENCE = h("evidence-manifest-v1");
export const REASON = h("reason-manifest");
export const RULING = h("ruling-manifest");
export const URI = "ipfs://bafybeigdyrztestcid";

// ------------------------------------------------------------------------------------------------ deployment
export async function deployFixture() {
  const wallets = await viem.getWalletClients();
  const [admin, funder, recipient, approver, arbitrator, outsider, arbitrator2, keeper] = wallets;
  const result = await deployMilestoneX(viem, { deployer: admin, adminDelaySeconds: 0 });

  const governance = await viem.getContractAt("EscrowGovernance", result.contracts.EscrowGovernance.address);
  const registry = await viem.getContractAt("ProjectRegistry", result.contracts.ProjectRegistry.address);
  const escrow = await viem.getContractAt("MilestoneEscrow", result.contracts.MilestoneEscrow.address);
  const resolver = await viem.getContractAt("DisputeResolver", result.contracts.DisputeResolver.address);

  const arbRole = await governance.read.ARBITRATOR_ROLE();
  await governance.write.grantRole([arbRole, arbitrator.account.address], { account: admin.account });
  await governance.write.grantRole([arbRole, arbitrator2.account.address], { account: admin.account });

  return {
    governance,
    registry,
    escrow,
    resolver,
    deployment: result,
    admin,
    funder,
    recipient,
    approver,
    arbitrator,
    outsider,
    arbitrator2,
    keeper,
  };
}
export type Fixture = Awaited<ReturnType<typeof deployFixture>>;

export async function load(): Promise<Fixture> {
  return networkHelpers.loadFixture(deployFixture);
}

// ------------------------------------------------------------------------------------------------ agreements
export interface ParamsOverrides {
  recipient?: Address;
  approver?: Address;
  arbitrator?: Address;
  activationDeadline?: bigint;
  reviewWindow?: number;
  disputeWindow?: number;
  arbitrationWindow?: number;
  timeoutRecipientBps?: number;
  metadataHash?: Hex;
}

export interface MilestoneSpec {
  amount: bigint;
  dueDate: bigint;
  specHash: Hex;
}

export async function defaultTerms(fx: Fixture, over: ParamsOverrides = {}, amounts: readonly bigint[] = AMOUNTS) {
  const now = BigInt(await time.latest());
  const activationDeadline = over.activationDeadline ?? now + 7n * DAY;
  const params = {
    recipient: over.recipient ?? fx.recipient.account.address,
    approver: over.approver ?? fx.approver.account.address,
    arbitrator: over.arbitrator ?? fx.arbitrator.account.address,
    activationDeadline,
    reviewWindow: over.reviewWindow ?? Number(REVIEW_WINDOW),
    disputeWindow: over.disputeWindow ?? Number(DISPUTE_WINDOW),
    arbitrationWindow: over.arbitrationWindow ?? Number(ARBITRATION_WINDOW),
    timeoutRecipientBps: over.timeoutRecipientBps ?? TIMEOUT_BPS,
    metadataHash: over.metadataHash ?? h("agreement-metadata"),
  };
  const milestones: MilestoneSpec[] = amounts.map((amount, i) => ({
    amount,
    dueDate: activationDeadline + BigInt(10 + 10 * i) * DAY, // m0 due +10d, m1 +20d, m2 +30d after deadline
    specHash: h(`milestone-spec-${i}`),
  }));
  return { params, milestones };
}

export interface Created {
  id: bigint;
  termsHash: Hex;
  total: bigint;
  milestones: MilestoneSpec[];
}

export async function createAgreement(
  fx: Fixture,
  over: ParamsOverrides = {},
  amounts: readonly bigint[] = AMOUNTS,
): Promise<Created> {
  const { params, milestones } = await defaultTerms(fx, over, amounts);
  await fx.registry.write.createAgreement([params, milestones], { account: fx.funder.account });
  const id = await fx.registry.read.agreementCount();
  const view = await fx.registry.read.getAgreement([id]);
  return { id, termsHash: view.termsHash, total: view.totalAmount, milestones };
}

/** Create → accept → fund: returns an Active agreement. */
export async function activeAgreement(
  fx: Fixture,
  over: ParamsOverrides = {},
  amounts: readonly bigint[] = AMOUNTS,
): Promise<Created> {
  const c = await createAgreement(fx, over, amounts);
  await fx.registry.write.acceptAgreement([c.id, c.termsHash], { account: fx.recipient.account });
  await fx.escrow.write.fund([c.id], { account: fx.funder.account, value: c.total });
  assert.equal(await fx.registry.read.statusOf([c.id]), AgreementStatus.Active);
  return c;
}

export async function submit(fx: Fixture, id: bigint, mid: bigint, evidence: Hex = EVIDENCE) {
  return fx.escrow.write.submitMilestone([id, mid, evidence, URI], { account: fx.recipient.account });
}

export async function reject(fx: Fixture, id: bigint, mid: bigint) {
  return fx.escrow.write.rejectMilestone([id, mid, REASON, URI], { account: fx.approver.account });
}

export async function milestone(fx: Fixture, id: bigint, mid: bigint) {
  return fx.escrow.read.getMilestone([id, mid]);
}

/** Open a dispute and return its id. */
export async function openDispute(fx: Fixture, id: bigint, mid: bigint, by: "funder" | "recipient") {
  const account = by === "funder" ? fx.funder.account : fx.recipient.account;
  await fx.resolver.write.openDispute([id, mid, REASON, URI], { account });
  return fx.resolver.read.disputeCount();
}

// ------------------------------------------------------------------------------------------------ time
/** Timestamp at which the next mined block will be produced, then mine nothing (next tx uses it). */
export async function atNextTx(ts: bigint) {
  await time.setNextBlockTimestamp(ts);
}

export async function lastTimestamp(): Promise<bigint> {
  return BigInt(await time.latest());
}

// ------------------------------------------------------------------------------------------------ invariants
/**
 * Checks INV-04 and INV-01/02 for the given agreements:
 * escrow balance == totalLiabilities == Σ locked + Σ claimable (no forced ETH in these scenarios),
 * and released + refunded ≤ funded per agreement.
 */
export async function assertSolvency(fx: Fixture, agreementIds: bigint[], extraAccounts: Address[] = []) {
  const balance = await publicClient.getBalance({ address: fx.escrow.address });
  const liabilities = await fx.escrow.read.totalLiabilities();
  assert.ok(balance >= liabilities, `INV-04 violated: balance ${balance} < liabilities ${liabilities}`);
  let sum = 0n;
  for (const id of agreementIds) {
    const [funded, released, refunded] = await fx.escrow.read.getAccount([id]);
    assert.ok(released + refunded <= funded, `INV-02 violated for agreement ${id}`);
    sum += await fx.escrow.read.lockedOf([id]);
    const a = await fx.registry.read.getAgreement([id]);
    const accounts = new Set([a.funder, a.recipient, ...extraAccounts]);
    for (const acct of accounts) sum += await fx.escrow.read.claimable([id, acct]);
  }
  assert.equal(sum, liabilities, "INV-04: Σ locked + Σ claimable must equal totalLiabilities");
  return { balance, liabilities };
}
