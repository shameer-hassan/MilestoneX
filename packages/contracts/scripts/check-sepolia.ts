/**
 * READ-ONLY health check of the Sepolia deployment (D6 Part A, AC-DEP-01). Sends NO transaction, needs NO key
 * (only SEPOLIA_RPC_URL). Checks: code at each address, compiled-vs-deployed runtime bytecode (immutables masked),
 * ABI equality, wiring (registry.escrow, escrow.disputeResolver, resolver.escrow/registry, governance pointers),
 * paused state, admin and admin delay. Exit code 1 when any check fails (a failed bytecode check means redeploy).
 *
 *   pnpm --filter @milestonex/contracts check:sepolia
 */
import { artifacts, network } from "hardhat";
import { getAddress, type Address, type Hex } from "viem";

import { readDeploymentFile } from "./lib/deployment-file.js";
import { runtimeCodeMatches, type ImmutableRefs } from "./lib/onchain-check.js";

const { viem, networkName } = await network.create();
if (networkName !== "sepolia") throw new Error("check-sepolia must run with --network sepolia");
const client = await viem.getPublicClient();
const f = await readDeploymentFile("sepolia");

let failures = 0;
const check = (ok: boolean, label: string, detail = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? `  ${detail}` : ""}`);
};
const same = (a: Address, b: Address) => a.toLowerCase() === b.toLowerCase();

const chainId = await client.getChainId();
check(chainId === f.chainId && chainId === 11155111, "chainId is Sepolia", String(chainId));
const A = (n: string) => f.contracts[n].address;

for (const name of Object.keys(f.contracts)) {
  const code = (await client.getCode({ address: A(name) })) as Hex | undefined;
  check(code !== undefined && code !== "0x", `${name} has code at ${A(name)}`);
  if (code === undefined || code === "0x") continue;
  const art = await artifacts.readArtifact(name);
  const refs = (art as unknown as { immutableReferences?: ImmutableRefs }).immutableReferences;
  check(runtimeCodeMatches(code, art.deployedBytecode as Hex, refs), `${name} on-chain runtime bytecode == current compiled source (immutables masked)`);
  check(JSON.stringify(art.abi) === JSON.stringify(f.contracts[name].abi), `${name} ABI in deployments/sepolia.json == current compiled ABI`);
}

const gov = await viem.getContractAt("EscrowGovernance", A("EscrowGovernance"));
const reg = await viem.getContractAt("ProjectRegistry", A("ProjectRegistry"));
const esc = await viem.getContractAt("MilestoneEscrow", A("MilestoneEscrow"));
const res = await viem.getContractAt("DisputeResolver", A("DisputeResolver"));

check(same(await reg.read.escrow(), A("MilestoneEscrow")), "registry.escrow == MilestoneEscrow");
check(same(await esc.read.disputeResolver(), A("DisputeResolver")), "escrow.disputeResolver == DisputeResolver");
check(same(await esc.read.registry(), A("ProjectRegistry")), "escrow.registry == ProjectRegistry");
check(same(await res.read.escrow(), A("MilestoneEscrow")), "resolver.escrow == MilestoneEscrow");
check(same(await res.read.registry(), A("ProjectRegistry")), "resolver.registry == ProjectRegistry");
for (const [n, c] of [
  ["ProjectRegistry", reg],
  ["MilestoneEscrow", esc],
  ["DisputeResolver", res],
] as const)
  check(same(await c.read.governance(), A("EscrowGovernance")), `${n}.governance == EscrowGovernance`);

const admin = await gov.read.defaultAdmin();
check(same(admin, f.admin), "governance defaultAdmin == deployment admin", admin);
check(Number(await gov.read.defaultAdminDelay()) === f.adminDelaySeconds, `governance admin delay == ${f.adminDelaySeconds}s`);
const paused = await gov.read.paused();
check(paused === false, "protocol is NOT paused", `paused=${paused}`);
console.log(`info deployBlock ${f.deployBlock}, latest block ${await client.getBlockNumber()}, deployer ${getAddress(f.deployer)}`);

console.log(failures === 0 ? "ALL CHECKS PASSED" : `${failures} CHECK(S) FAILED`);
if (failures > 0) process.exitCode = 1;
