import { describe, expect, it } from "vitest";
import { computeTermsHash } from "./terms-hash";
import { getContracts } from "@/contracts";

// Fixture: Sepolia agreement #1, read from ProjectRegistry (getAgreement / getMilestoneTerms / getMilestoneSpecHash).
const FIXTURE = {
  funder: "0xEE732Dc4773E757B5B08aFeBd665be45B3e38b95",
  recipient: "0x5535398FAC9686E026739172637D1aa40D0867F4",
  approver: "0xEE732Dc4773E757B5B08aFeBd665be45B3e38b95",
  arbitrator: "0x9236571E343174a4101A8215fA699619aD665884",
  termsHash: "0x6ecd7b31b6df48ba9163f654170e3744a39239db2a0e7db69a206a28aec75225",
  metadataHash: "0xf9ff4dcce8eb1b8ac1cd3a2993efbfac9e7966a5c4f0bb5d2fe4db2dff0cb1b0",
} as const;

describe("computeTermsHash", () => {
  const base = {
    chainId: 11155111,
    registry: getContracts(11155111).registry,
    agreementId: 1n,
    funder: FIXTURE.funder,
    params: {
      recipient: FIXTURE.recipient,
      approver: FIXTURE.approver,
      arbitrator: FIXTURE.arbitrator,
      activationDeadline: 1795746972n,
      reviewWindow: 600,
      disputeWindow: 600,
      arbitrationWindow: 600,
      timeoutRecipientBps: 5000,
      metadataHash: FIXTURE.metadataHash,
    },
    milestones: [
      { amount: 500000000000000n, dueDate: 1795750572n, specHash: "0x7bc0914bf0b8bffe2910fd96a237b068ea0447cb9b8a943cc69b43b8f1f6cd64" as const },
      { amount: 400000000000000n, dueDate: 1795750632n, specHash: "0xa5affee9bc57dbfd3c3ebdfa443a2a3f6e669f170cc681dbf4747858957c6c23" as const },
    ],
  };

  it("reproduces the on-chain terms hash of a real Sepolia agreement (AC-WEB-10)", () => {
    expect(computeTermsHash(base)).toBe(FIXTURE.termsHash);
  });

  it("changes when any term changes", () => {
    const tweaked = computeTermsHash({ ...base, milestones: [{ ...base.milestones[0], amount: 1n }, base.milestones[1]] });
    expect(tweaked).not.toBe(FIXTURE.termsHash);
  });
});
