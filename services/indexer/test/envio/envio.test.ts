// Runs ONLY where the Envio runtime is available (Linux/macOS/WSL2, after `envio codegen`):
//   pnpm --filter indexer test:envio
// The Envio native addon does not load on Windows, so this file could not be executed on the
// development machine; it runs in CI (ubuntu). The handler logic itself is covered by test/unit.
import { describe, it } from "vitest";
import { createTestIndexer } from "envio";

const CHAIN = 11155111;
const A = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const B = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const C = "0xcccccccccccccccccccccccccccccccccccccccc";
const D = "0xdddddddddddddddddddddddddddddddddddddddd";
const hash = (n: number) => `0x${n.toString(16).padStart(64, "0")}`;

describe("Envio test indexer (simulated events, no network)", () => {
  it("indexes create -> accept -> fund -> submit and exposes entities", async (t) => {
    const indexer = createTestIndexer();
    await indexer.process({
      chains: {
        [CHAIN]: {
          simulate: [
            { contract: "ProjectRegistry", event: "AgreementCreated", params: { agreementId: 1n, funder: A, recipient: B, approver: C, arbitrator: D, totalAmount: 10n, milestoneCount: 1n, activationDeadline: 99n, reviewWindow: 600n, disputeWindow: 600n, arbitrationWindow: 600n, timeoutRecipientBps: 5000n, metadataHash: hash(1), termsHash: hash(2) } },
            { contract: "ProjectRegistry", event: "MilestoneDefined", params: { agreementId: 1n, milestoneId: 0n, amount: 10n, dueDate: 100n, specHash: hash(3) } },
            { contract: "ProjectRegistry", event: "AgreementAccepted", params: { agreementId: 1n, recipient: B } },
            { contract: "MilestoneEscrow", event: "EscrowFunded", params: { agreementId: 1n, funder: A, amount: 10n } },
            { contract: "ProjectRegistry", event: "AgreementActivated", params: { agreementId: 1n, activatedAt: 5n } },
            { contract: "MilestoneEscrow", event: "MilestoneSubmitted", params: { agreementId: 1n, milestoneId: 0n, recipient: B, evidenceHash: hash(9), evidenceURI: "ipfs://bafytest", submissionCount: 1n } },
          ],
        },
      },
    });
    const agreement = await indexer.Agreement.getOrThrow("1");
    t.expect(agreement.status).toBe("Active");
    t.expect(agreement.totalAmount).toBe(10n);
    const milestone = await indexer.Milestone.getOrThrow("1-0");
    t.expect(milestone.status).toBe("Submitted");
    t.expect(milestone.latestEvidenceURI).toBe("ipfs://bafytest");
  });
});
