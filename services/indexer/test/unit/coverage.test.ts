import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { keccak256, toHex } from "viem";
import * as L from "../../src/lib/logic.js";

const root = join(import.meta.dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const FROZEN_22 = [
  "AgreementCreated", "MilestoneDefined", "AgreementAccepted", "AgreementActivated", "AgreementCancelled", "AgreementCompleted", "EscrowSet",
  "EscrowFunded", "MilestoneSubmitted", "MilestoneApproved", "MilestoneRejected", "MilestoneRefunded", "MilestoneDisputed", "MilestoneSettled",
  "FundsCredited", "PaymentClaimed", "RefundClaimed", "DisputeResolverSet", "SurplusSwept",
  "DisputeOpened", "DisputeEvidenceSubmitted", "DisputeResolved",
];
const GOV = ["RoleGranted", "RoleRevoked", "Paused", "Unpaused"];

describe("event coverage (frozen v1.0: 22 events + 4 governance)", () => {
  const cfg = read("config.yaml");
  const configured = [...cfg.matchAll(/- event: (\w+)/g)].map((m) => m[1]);
  const handlerSrc = readdirSync(join(root, "src", "handlers")).map((f) => read(`src/handlers/${f}`)).join("\n");
  const registered = [...handlerSrc.matchAll(/event: "(\w+)"/g)].map((m) => m[1]);

  it("frozen list has 22 distinct events", () => expect(new Set(FROZEN_22).size).toBe(22));
  it("config.yaml indexes all 22 + 4 governance events exactly once", () => {
    expect([...configured].sort()).toEqual([...FROZEN_22, ...GOV].sort());
  });
  it("every configured event has an Envio registration and a logic function", () => {
    expect([...registered].sort()).toEqual([...configured].sort());
    for (const e of configured) expect(typeof (L as Record<string, unknown>)[`on${e}`], e).toBe("function");
  });
  it("every configured event exists in the ABI file of its contract", () => {
    for (const name of ["ProjectRegistry", "MilestoneEscrow", "DisputeResolver", "EscrowGovernance"]) {
      const abi = JSON.parse(read(`abis/${name}.json`)) as { type: string; name: string }[];
      const abiEvents = new Set(abi.filter((x) => x.type === "event").map((x) => x.name));
      const block = cfg.split(`- name: ${name}\n    abi_file_path`)[1].split(/\n {2}- name:|\nchains:/)[0];
      const evs = [...block.matchAll(/- event: (\w+)/g)];
      expect(evs.length).toBeGreaterThan(0);
      for (const m of evs) expect(abiEvents.has(m[1]), `${name}.${m[1]}`).toBe(true);
    }
  });
  it("rollback_on_reorg is explicitly true, max_reorg_depth set on Sepolia, addresses lower-case (IDX-T28)", () => {
    expect(cfg).toMatch(/^rollback_on_reorg: true$/m);
    expect(cfg).toMatch(/- id: 11155111[\s\S]*max_reorg_depth: \d+/);
    expect(cfg).toMatch(/^address_format: lowercase$/m);
  });
  it("role hash constants equal keccak256 of the role names", () => {
    expect(L.ARBITRATOR_ROLE).toBe(keccak256(toHex("ARBITRATOR_ROLE")));
    expect(L.PAUSER_ROLE).toBe(keccak256(toHex("PAUSER_ROLE")));
  });
  it("schema defines the entities required by AC-IDX-01", () => {
    const s = read("schema.graphql");
    for (const t of ["Agreement", "Milestone", "Dispute", "DisputeEvidence", "Evidence", "Credit", "Claim", "ArbitratorRole", "ProtocolState", "EventLog"]) {
      expect(s, t).toMatch(new RegExp(`^type ${t} \\{`, "m"));
    }
  });
});
