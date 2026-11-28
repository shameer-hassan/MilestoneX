import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { describe, it } from "node:test";

import hre from "hardhat";
import { parseEther, type Hash, type Hex } from "viem";

import {
  AgreementStatus,
  DAY,
  EVIDENCE,
  REASON,
  RULING,
  connection,
  h,
  load,
  publicClient,
  time,
  type Fixture,
} from "../helpers/fixture.js";

/**
 * D3 deterministic gas benchmark (CONTRACT_DESIGN §9, AC-GAS-01).
 *
 * Fixed inputs: absolute timestamps (activation deadline 2_000_000_000, due dates at +10/+20/... days), fixed amounts
 * ((i+1) ETH for milestone i), fixed hashes and URIs, the Hardhat default accounts and the same transaction order on a
 * fresh deployment. A warm-up agreement is created and funded first so that measurements reflect steady state
 * (`agreementCount` and `totalLiabilities` already non-zero). Gas is read from transaction receipts (`gasUsed`, which
 * includes the 21 000 intrinsic gas and calldata cost).
 *
 * The same file runs against the `gas-baseline` tag and the optimized tree. When `GAS_BENCH_OUT` is set, the results
 * are written there as JSON (with compiler and network configuration); otherwise they are only printed.
 */

const ACTIVATION_DEADLINE = 2_000_000_000n;
const FIXED_URI = "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

interface Row {
  id: string;
  operation: string;
  inputs: string;
  gasUsed: number;
}

const rows: Row[] = [];
const deployment: Record<string, { gasUsed: number; runtimeBytes: number; initBytes: number }> = {};
const lifecycle: Record<string, number> = {};

async function gas(hash: Hash): Promise<number> {
  const r = await publicClient.waitForTransactionReceipt({ hash });
  assert.equal(r.status, "success");
  return Number(r.gasUsed);
}

async function record(id: string, operation: string, inputs: string, tx: Promise<Hash>): Promise<number> {
  const g = await gas(await tx);
  rows.push({ id, operation, inputs, gasUsed: g });
  return g;
}

function terms(fx: Fixture, n: number) {
  const params = {
    recipient: fx.recipient.account.address,
    approver: fx.approver.account.address,
    arbitrator: fx.arbitrator.account.address,
    activationDeadline: ACTIVATION_DEADLINE,
    reviewWindow: Number(DAY),
    disputeWindow: Number(2n * DAY),
    arbitrationWindow: Number(3n * DAY),
    timeoutRecipientBps: 5000,
    metadataHash: h("bench-metadata"),
  };
  const milestones = Array.from({ length: n }, (_, i) => ({
    amount: parseEther(String(i + 1)),
    dueDate: ACTIVATION_DEADLINE + BigInt(10 + 10 * i) * DAY,
    specHash: h(`bench-spec-${i}`),
  }));
  const total = milestones.reduce((s, m) => s + m.amount, 0n);
  return { params, milestones, total };
}

async function create(fx: Fixture, n: number): Promise<{ id: bigint; termsHash: Hex; total: bigint; tx: Hash }> {
  const t = terms(fx, n);
  const tx = await fx.registry.write.createAgreement([t.params, t.milestones], { account: fx.funder.account });
  await gas(tx);
  const id = await fx.registry.read.agreementCount();
  const { termsHash } = await fx.registry.read.getAgreement([id]);
  return { id, termsHash, total: t.total, tx };
}

describe("D3 gas benchmark (deterministic, receipts)", () => {
  it("measures G-01..G-06 and extras on fixed inputs", async () => {
    const fx = await load();
    const { recipient, approver, funder, arbitrator } = fx;

    // ---- deployment cost (from the fixture's deployment receipts) and bytecode sizes
    for (const [name, rec] of Object.entries(fx.deployment.contracts)) {
      const art = await hre.artifacts.readArtifact(name);
      deployment[name] = {
        gasUsed: await gas(rec.deploymentTxHash),
        runtimeBytes: (art.deployedBytecode.length - 2) / 2,
        initBytes: (art.bytecode.length - 2) / 2,
      };
    }
    deployment["wiring:setEscrow"] = { gasUsed: await gas(fx.deployment.wiring.setEscrowTxHash), runtimeBytes: 0, initBytes: 0 };
    deployment["wiring:setDisputeResolver"] = {
      gasUsed: await gas(fx.deployment.wiring.setDisputeResolverTxHash),
      runtimeBytes: 0,
      initBytes: 0,
    };

    // ---- warm-up agreement (not measured): steady-state counters
    const w = await create(fx, 3);
    await fx.registry.write.acceptAgreement([w.id, w.termsHash], { account: recipient.account });
    await fx.escrow.write.fund([w.id], { account: funder.account, value: w.total });

    // ---- G-01 createAgreement
    const a1 = await create(fx, 1);
    rows.push({ id: "G-01a", operation: "createAgreement", inputs: "1 milestone", gasUsed: await gas(a1.tx) });
    const a3 = await create(fx, 3);
    rows.push({ id: "G-01", operation: "createAgreement", inputs: "3 milestones", gasUsed: await gas(a3.tx) });
    const a5 = await create(fx, 5);
    rows.push({ id: "G-01b", operation: "createAgreement", inputs: "5 milestones", gasUsed: await gas(a5.tx) });
    const a10 = await create(fx, 10);
    rows.push({ id: "G-01c", operation: "createAgreement", inputs: "10 milestones", gasUsed: await gas(a10.tx) });

    // ---- acceptance + G-02 fund (3 milestones: Accepted -> Active) and fund-first (1 milestone: Proposed -> Funded)
    await record("X-01", "acceptAgreement", "3 milestones, Proposed -> Accepted",
      fx.registry.write.acceptAgreement([a3.id, a3.termsHash], { account: recipient.account }));
    await record("G-02", "fund", "3 milestones (6 ETH), Accepted -> Active",
      fx.escrow.write.fund([a3.id], { account: funder.account, value: a3.total }));
    await record("G-02a", "fund", "1 milestone (1 ETH), Proposed -> Funded",
      fx.escrow.write.fund([a1.id], { account: funder.account, value: a1.total }));
    await record("X-02", "acceptAgreement", "1 milestone, Funded -> Active",
      fx.registry.write.acceptAgreement([a1.id, a1.termsHash], { account: recipient.account }));

    // ---- G-03 submit, G-04 approve, G-05 claim (agreement a3, milestone 0)
    await record("G-03", "submitMilestone", "m0, first submission, 66-char URI",
      fx.escrow.write.submitMilestone([a3.id, 0n, EVIDENCE, FIXED_URI], { account: recipient.account }));
    await record("G-04", "approveMilestone", "m0 (not last)",
      fx.escrow.write.approveMilestone([a3.id, 0n], { account: approver.account }));
    await record("G-05", "claim", "recipient, 1 ETH (first claim)",
      fx.escrow.write.claim([a3.id], { account: recipient.account }));

    // ---- G-06 openDispute + resolveDispute (milestone 1, funder disputes during review, split ruling)
    await fx.escrow.write.submitMilestone([a3.id, 1n, EVIDENCE, FIXED_URI], { account: recipient.account });
    await record("G-06a", "openDispute", "funder, m1 Submitted, 66-char URI",
      fx.resolver.write.openDispute([a3.id, 1n, REASON, FIXED_URI], { account: funder.account }));
    const did = await fx.resolver.read.disputeCount();
    await record("X-03", "submitDisputeEvidence", "recipient, 66-char URI",
      fx.resolver.write.submitDisputeEvidence([did, EVIDENCE, FIXED_URI], { account: recipient.account }));
    await record("G-06b", "resolveDispute", "split 0.5 ETH / 1.5 ETH",
      fx.resolver.write.resolveDispute([did, parseEther("0.5"), RULING, FIXED_URI], { account: arbitrator.account }));
    await record("X-04", "claim", "funder refund 1.5 ETH (first funder claim)",
      fx.escrow.write.claim([a3.id], { account: funder.account }));

    // ---- extras: reject, resubmit, auto-approve of the final milestone (completes the agreement)
    await fx.escrow.write.submitMilestone([a3.id, 2n, EVIDENCE, FIXED_URI], { account: recipient.account });
    await record("X-05", "rejectMilestone", "m2, 66-char URI",
      fx.escrow.write.rejectMilestone([a3.id, 2n, REASON, FIXED_URI], { account: approver.account }));
    await record("X-06", "submitMilestone", "m2 resubmission after rejection",
      fx.escrow.write.submitMilestone([a3.id, 2n, EVIDENCE, FIXED_URI], { account: recipient.account }));
    await time.increase(DAY);
    await record("X-07", "approveAfterReviewTimeout", "m2, last milestone -> agreement Completed",
      fx.escrow.write.approveAfterReviewTimeout([a3.id, 2n], { account: fx.keeper.account }));
    assert.equal(await fx.registry.read.statusOf([a3.id]), AgreementStatus.Completed);

    // ---- lifecycle total, 5 milestones (OPT-4 decision metric): accept, fund, 5 x (submit + approve), 1 claim
    let total = await gas(a5.tx);
    total += await gas(await fx.registry.write.acceptAgreement([a5.id, a5.termsHash], { account: recipient.account }));
    total += await gas(await fx.escrow.write.fund([a5.id], { account: funder.account, value: a5.total }));
    for (let i = 0n; i < 5n; i++) {
      total += await gas(await fx.escrow.write.submitMilestone([a5.id, i, EVIDENCE, FIXED_URI], { account: recipient.account }));
      total += await gas(await fx.escrow.write.approveMilestone([a5.id, i], { account: approver.account }));
    }
    total += await gas(await fx.escrow.write.claim([a5.id], { account: recipient.account }));
    assert.equal(await fx.registry.read.statusOf([a5.id]), AgreementStatus.Completed);
    lifecycle["happyPath5"] = total;

    // ---- lifecycle totals for 1 and 3 milestones (same shape; added so OPT-4 is judged across sizes)
    for (const n of [1, 3]) {
      const c = await create(fx, n);
      let t = await gas(c.tx);
      t += await gas(await fx.registry.write.acceptAgreement([c.id, c.termsHash], { account: recipient.account }));
      t += await gas(await fx.escrow.write.fund([c.id], { account: funder.account, value: c.total }));
      for (let i = 0n; i < BigInt(n); i++) {
        t += await gas(await fx.escrow.write.submitMilestone([c.id, i, EVIDENCE, FIXED_URI], { account: recipient.account }));
        t += await gas(await fx.escrow.write.approveMilestone([c.id, i], { account: approver.account }));
      }
      t += await gas(await fx.escrow.write.claim([c.id], { account: recipient.account }));
      lifecycle[`happyPath${n}`] = t;
    }

    // ---- extras: deadline reclaim (agreement a1, last and only milestone) and arbitration timeout (warm-up agreement)
    await fx.escrow.write.submitMilestone([w.id, 0n, EVIDENCE, FIXED_URI], { account: recipient.account });
    await fx.escrow.write.rejectMilestone([w.id, 0n, REASON, FIXED_URI], { account: approver.account });
    await fx.resolver.write.openDispute([w.id, 0n, REASON, FIXED_URI], { account: recipient.account });
    const wd = await fx.resolver.read.disputeCount();
    await time.increaseTo(ACTIVATION_DEADLINE + 11n * DAY);
    await record("X-08", "reclaimExpiredMilestone", "1-milestone agreement, Pending past due date -> Completed",
      fx.escrow.write.reclaimExpiredMilestone([a1.id, 0n], { account: funder.account }));
    await record("X-09", "resolveByTimeout", "5000 bps split of 1 ETH",
      fx.resolver.write.resolveByTimeout([wd], { account: fx.keeper.account }));

    // ---- report
    console.table(rows.map((r) => ({ id: r.id, operation: r.operation, inputs: r.inputs, gasUsed: r.gasUsed })));
    console.table(deployment);
    console.log("lifecycle", lifecycle);

    const out = process.env.GAS_BENCH_OUT;
    if (out !== undefined && out !== "") {
      const profile = hre.config.solidity.profiles.default;
      const compiler = profile.compilers[0];
      const chainId = await publicClient.getChainId();
      const nc = connection.networkConfig;
      writeFileSync(
        out,
        JSON.stringify(
          {
            label: process.env.GAS_BENCH_LABEL ?? "",
            generatedBy: "packages/contracts/test/gas/benchmark.test.ts",
            compiler: {
              version: compiler.version,
              evmVersion: compiler.settings.evmVersion,
              viaIR: compiler.settings.viaIR,
              optimizer: compiler.settings.optimizer,
            },
            network: {
              name: connection.networkName,
              chainId,
              type: nc.type,
              chainType: nc.chainType,
              hardfork: "hardfork" in nc ? nc.hardfork : undefined,
              mining: "mining" in nc ? nc.mining : undefined,
              gasPrice: nc.gasPrice,
            },
            scenario: {
              activationDeadline: ACTIVATION_DEADLINE.toString(),
              uri: FIXED_URI,
              amounts: "(i+1) ETH for milestone i",
              note: "fresh deployment, one funded warm-up agreement first; gasUsed from receipts",
            },
            operations: rows,
            deployment,
            lifecycle,
          },
          (_k, v) => (typeof v === "bigint" ? v.toString() : v),
          2,
        ),
      );
    }
  });
});
