// D3 ABI-stability check. Usage (from packages/contracts, after `hardhat build`):
//   node scripts/abi-snapshot.mjs write gas/abi-baseline.json   # snapshot the current ABIs
//   node scripts/abi-snapshot.mjs check gas/abi-baseline.json   # exit 1 if any production ABI differs
// Compares the full canonical ABI (functions, events, errors, constructor; names, types, indexed flags,
// mutability) of the four production contracts and their interfaces. Item order is normalised.
import { readFileSync, writeFileSync } from "node:fs";

const CONTRACTS = {
  EscrowGovernance: "contracts/governance/EscrowGovernance.sol",
  ProjectRegistry: "contracts/registry/ProjectRegistry.sol",
  MilestoneEscrow: "contracts/escrow/MilestoneEscrow.sol",
  DisputeResolver: "contracts/disputes/DisputeResolver.sol",
  IEscrowGovernance: "contracts/interfaces/IEscrowGovernance.sol",
  IProjectRegistry: "contracts/interfaces/IProjectRegistry.sol",
  IMilestoneEscrow: "contracts/interfaces/IMilestoneEscrow.sol",
  IDisputeResolver: "contracts/interfaces/IDisputeResolver.sol",
};

function canonical() {
  const out = {};
  for (const [name, src] of Object.entries(CONTRACTS)) {
    const art = JSON.parse(readFileSync(`artifacts/${src}/${name}.json`, "utf8"));
    out[name] = art.abi
      .map((item) => JSON.stringify(item))
      .sort()
      .map((s) => JSON.parse(s));
  }
  return out;
}

const [mode, file] = process.argv.slice(2);
const current = canonical();
if (mode === "write") {
  writeFileSync(file, JSON.stringify(current, null, 2) + "\n");
  console.log(`wrote ${Object.keys(current).length} ABIs to ${file}`);
} else if (mode === "check") {
  const base = JSON.parse(readFileSync(file, "utf8"));
  let diffs = 0;
  for (const name of Object.keys(CONTRACTS)) {
    const a = new Set((base[name] ?? []).map((i) => JSON.stringify(i)));
    const b = new Set(current[name].map((i) => JSON.stringify(i)));
    for (const i of a) if (!b.has(i)) { diffs++; console.log(`- ${name}: ${i}`); }
    for (const i of b) if (!a.has(i)) { diffs++; console.log(`+ ${name}: ${i}`); }
    console.log(`${name}: ${a.size} baseline items, ${b.size} current items`);
  }
  console.log(diffs === 0 ? "ABI IDENTICAL" : `ABI DIFFERS: ${diffs} item(s)`);
  process.exit(diffs === 0 ? 0 : 1);
} else {
  console.error("usage: node scripts/abi-snapshot.mjs write|check <file>");
  process.exit(2);
}
