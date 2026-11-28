# MilestoneX — Gas Evaluation Sheet (D3)

| Field | Value |
|---|---|
| Owner | Agent A (Opus 5.5, fresh instance), 2026-11-27 |
| Baseline | git tag `gas-baseline` (= `d2-complete`, commit `eae0bf4`), measured in a `git worktree` of that tag |
| Optimized | D3 working tree (OPT-1 + OPT-2), to be tagged `gas-optimized` by the coordinator after audit |
| Raw data | `packages/contracts/gas/baseline.json`, `packages/contracts/gas/optimized.json` (benchmark rows + full `--gas-stats-json` output), `packages/contracts/gas/opt4-experiment.json` + `.patch` (rejected experiment) |
| Benchmark | `packages/contracts/test/gas/benchmark.test.ts` (identical file on both versions) |
| ABI | Identical. `node scripts/abi-snapshot.mjs check gas/abi-baseline.json` → "ABI IDENTICAL" (8 ABIs: 4 contracts + 4 interfaces; functions, events, errors) |

Every number below was produced by the commands in §1 and copied from the JSON files by a script, not typed by hand. Nothing is rounded except the percentages (2 decimals).

## 1. Method and reproduction

**Compiler config (both versions):** solc 0.8.38, `evmVersion: prague`, optimizer enabled with `runs: 200`, `viaIR: false` (hardhat.config.ts; recorded in the JSON `compiler` field).

**Network config (both versions):** Hardhat 3.22 in-process EDR network `default`, `type: edr-simulated`, `chainType: l1`, chainId 31337, hardfork `osaka` (EDR default; the bytecode targets `prague`), automine, `gasPrice: auto`. Gas is the receipt `gasUsed`, which includes the 21,000 intrinsic gas and calldata. Gas *price* plays no part. Never measured under `--coverage`.

**Fixed inputs:**
- Fresh deployment of the 4 contracts via the production deploy library, with the Hardhat default accounts.
- One warm-up agreement (3 milestones) created, accepted and funded first, so `agreementCount` and `totalLiabilities` are non-zero (steady state).
- Activation deadline `2_000_000_000`; due dates at +10, +20, ... days; milestone *i* = (*i*+1) ETH.
- Windows: review 1 day, dispute 2 days, arbitration 3 days; timeout split 5000 bps.
- Fixed hashes and a fixed 66-character `ipfs://` URI.
- The same transaction order on every run.

Two runs on the same tree produced byte-identical operation rows (determinism check).

```bash
# baseline (reproducible)
git worktree add <dir> gas-baseline
cp packages/contracts/test/gas/benchmark.test.ts <dir>/packages/contracts/test/gas/
cd <dir> && pnpm install --frozen-lockfile && cd packages/contracts
GAS_BENCH_OUT=<out.json> npx hardhat test nodejs test/gas/benchmark.test.ts --gas-stats-json <stats.json>
# optimized: the same command in packages/contracts of the D3 tree
```

## 2. Per-operation results (baseline → optimized)

Final = OPT-1 (storage packing) + OPT-2 (transient reentrancy guard). The "OPT-2 only" column is OPT-2 applied alone to the baseline layout, measured separately to attribute the savings.

| ID | Operation | Test inputs | Baseline gas | OPT-2 only | Optimized gas (final) | Δ gas | % change | Technique(s) |
|---|---|---|---:|---:|---:|---:|---:|---|
| G-01a | `createAgreement` | 1 milestone | 432112 | 432112 | 256491 | -175621 | -40.64% | OPT-1 |
| **G-01** | `createAgreement` | 3 milestones | 574572 | 574572 | 355035 | -219537 | -38.21% | OPT-1 |
| G-01b | `createAgreement` | 5 milestones | 717048 | 717048 | 453595 | -263453 | -36.74% | OPT-1 |
| G-01c | `createAgreement` | 10 milestones | 1073242 | 1073242 | 699999 | -373243 | -34.78% | OPT-1 |
| X-01 | `acceptAgreement` | 3 milestones, Proposed → Accepted | 42800 | 42800 | 40820 | -1980 | -4.63% | OPT-1 |
| **G-02** | `fund` | 3 milestones (6 ETH), Accepted → Active | 127265 | 125348 | 92237 | -35028 | -27.52% | OPT-1, OPT-2 |
| G-02a | `fund` | 1 milestone (1 ETH), Proposed → Funded | 105660 | 103743 | 87585 | -18075 | -17.11% | OPT-1, OPT-2 |
| X-02 | `acceptAgreement` | 1 milestone, Funded → Active | 66448 | 66448 | 47415 | -19033 | -28.64% | OPT-1 |
| **G-03** | `submitMilestone` | m0, first submission, 66-char URI | 171226 | 169309 | 106848 | -64378 | -37.60% | OPT-1, OPT-2 |
| **G-04** | `approveMilestone` | m0 (not last) | 153684 | 151767 | 116709 | -36975 | -24.06% | OPT-1, OPT-2 |
| **G-05** | `claim` | recipient, 1 ETH (first claim) | 79191 | 77274 | 60977 | -18214 | -23.00% | OPT-1, OPT-2 |
| **G-06a** | `openDispute` | funder, m1 Submitted, 66-char URI | 284258 | 282341 | 193292 | -90966 | -32.00% | OPT-1, OPT-2 |
| X-03 | `submitDisputeEvidence` | recipient, 66-char URI | 104408 | 104408 | 67344 | -37064 | -35.50% | OPT-1 |
| **G-06b** | `resolveDispute` | split 0.5 ETH / 1.5 ETH | 227309 | 225392 | 181547 | -45762 | -20.13% | OPT-1, OPT-2 |
| X-04 | `claim` | funder refund 1.5 ETH (first funder claim) | 79181 | 77264 | 60967 | -18214 | -23.00% | OPT-1, OPT-2 |
| X-05 | `rejectMilestone` | m2, 66-char URI | 86792 | 84875 | 63736 | -23056 | -26.56% | OPT-1, OPT-2 |
| X-06 | `submitMilestone` | m2 resubmission after rejection | 100184 | 98267 | 70006 | -30178 | -30.12% | OPT-1, OPT-2 |
| X-07 | `approveAfterReviewTimeout` | m2, last milestone → agreement Completed | 113142 | 111225 | 91281 | -21861 | -19.32% | OPT-1, OPT-2 |
| X-08 | `reclaimExpiredMilestone` | 1-milestone agreement, Pending past due date → Completed | 178978 | 177061 | 137124 | -41854 | -23.38% | OPT-1, OPT-2 |
| X-09 | `resolveByTimeout` | 5000 bps split of 1 ETH | 256055 | 254138 | 193205 | -62850 | -24.55% | OPT-1, OPT-2 |

G-06 combined (`openDispute` + `resolveDispute`): 511567 → 374839, Δ −136728 (−26.73%).

### Lifecycle totals (create + accept + fund + n × (submit + approve) + 1 claim)

| Lifecycle | Baseline | Optimized (final) | Δ gas | % change |
|---|---:|---:|---:|---:|
| 1 milestone | 1013841 | 681630 | -332211 | -32.77% |
| 3 milestones | 1703581 | 1158948 | -544633 | -31.97% |
| 5 milestones | 2393325 | 1636270 | -757055 | -31.63% |

## 3. Techniques, security and readability trade-offs

| Technique | Where | Mechanism (why gas drops) | Security trade-off | Readability trade-off | Decision |
|---|---|---|---|---|---|
| **OPT-1 storage packing** | Registry `Agreement` 16 → 7 slots, `MilestoneTerms` 3 → 2; Escrow `AgreementAccount` 5 → 2, `MilestoneState` 4 → 2; Resolver `Dispute` 9 → 4 | Fewer first-time non-zero `SSTORE`s (22,100 each when cold) on creation, funding, submission and dispute; fewer cold `SLOAD`s (2,100 each) in `getAgreement`, which every escrow operation calls | Narrow types can truncate or overflow. Mitigations: bounds checked before every narrowing (milestone amount **and running total** ≤ `uint128`); a new creation-time revert for totals > `uint128` (unfundable anyway; THREAT_MODEL L-12); `uint256(amount) × bps` widened before multiplying (an unwidened `uint128` product would overflow and DoS `resolveByTimeout` for huge amounts); checked arithmetic kept; proof test `packing-bounds.test.ts` (2^128 − 1 wei through dispute and timeout split) | Struct field order is now dictated by packing, with slot comments; explicit casts with bound comments | **Applied** (DEC-C24) |
| **OPT-2 `ReentrancyGuardTransient`** | `MilestoneEscrow` | Lock in transient storage (`TSTORE`/`TLOAD`, EIP-1153) instead of a storage slot: exactly −1,917 gas per guarded escrow entry (column "OPT-2 only") | Requires EIP-1153 (mainnet and Sepolia yes; some L2s no; L-10). Same modifier, same error, same entry points; cross-function and cross-contract reentrancy still blocked (ATK-01) | None (one import changed) | **Applied** (DEC-C25) |
| OPT-3 event-only commitments | — | Would save one `SSTORE` per milestone (`specHash`) and per submission (`evidenceHash`) | Would break the semantics of the existing views `getMilestoneSpecHash` and `getMilestone().evidenceHash` (ABI must stay identical). URIs are already event-only since D2 | — | **Not applied** (DEC-C26) |
| OPT-4 term caching in the escrow | experiment only | Copies funder/recipient/approver/windows/count into 3 escrow slots at `fund`, replacing `getAgreement` with `statusOf` + cached reads | Duplicates authorization-relevant state in the ETH-holding contract; a cache bug would misdirect credits | More state, one more invariant (cache == registry) | **Measured, rejected** (§5) |

## 4. Attribution: OPT-2 alone

OPT-2 applied alone to the baseline layout changed every guarded escrow call by exactly −1,917 gas: `fund`, `submitMilestone`, `approveMilestone`, `rejectMilestone`, `approveAfterReviewTimeout`, `reclaimExpiredMilestone`, `claim`, plus `openDispute`, `resolveDispute` and `resolveByTimeout` through the escrow hooks. Registry-only calls (`createAgreement`, `acceptAgreement`) and `submitDisputeEvidence` were unchanged (0). The rest of each final saving comes from OPT-1. The 5-milestone lifecycle with OPT-2 alone was 2370321 (−23004, −0.96%).

## 5. OPT-4 experiment (term caching) — measured, not kept

Applied on top of the final code (`gas/opt4-experiment.patch`; full suite passed with it: 109 passing) and measured with the same benchmark (`gas/opt4-experiment.json`):

| Operation | Final | With OPT-4 | Δ |
|---|---:|---:|---:|
| `fund` (G-02, G-02a) | 92237 / 87585 | 159228 / 154576 | +66991 |
| `submitMilestone`, `approveMilestone`, `rejectMilestone`, `approveAfterReviewTimeout`, `reclaimExpiredMilestone` | — | — | −9683 or −9684 each |
| `claim` (G-05, X-04) | 60977 / 60967 | 39094 / 39084 | −21883 |
| `openDispute`, `resolveDispute`, `resolveByTimeout` | 193292 / 181547 / 193205 | 195610 / 183864 / 195522 | +2318 / +2317 / +2317 |
| Lifecycle, 1 milestone | 681630 | 707372 | +25742 (+3.78%) |
| Lifecycle, 3 milestones | 1158948 | 1145958 | −12990 (−1.12%) |
| Lifecycle, 5 milestones | 1636270 | 1584548 | −51722 (−3.16%) |

CONTRACT_DESIGN §9 made a net gain at 5 milestones a *necessary* condition for keeping OPT-4. That condition is met, but the gain is ≤ 3.16%, single-milestone agreements and every dispute path get more expensive, and the cache duplicates funder, recipient and approver inside the only ETH-holding contract. Decision: **not kept** (DEC-C26). The coordinator can reproduce it with `git apply packages/contracts/gas/opt4-experiment.patch`.

## 6. Deployment cost

| Contract / tx | Baseline gas | Optimized gas | Δ gas | % change | Baseline runtime bytes | Optimized runtime bytes | Δ bytes |
|---|---:|---:|---:|---:|---:|---:|---:|
| EscrowGovernance | 1178945 | 1178945 | 0 | 0.00% | 4578 | 4578 | 0 |
| ProjectRegistry | 1652300 | 1730417 | 78117 | 4.73% | 7389 | 7750 | 361 |
| MilestoneEscrow | 2326962 | 2424019 | 97057 | 4.17% | 10410 | 10965 | 555 |
| DisputeResolver | 1166905 | 1245204 | 78299 | 6.71% | 5072 | 5434 | 362 |
| `setEscrow` (wiring) | 55003 | 55003 | 0 | 0.00% | — | — | — |
| `setDisputeResolver` (wiring) | 55683 | 55683 | 0 | 0.00% | — | — | — |
| **Total** | 6435798 | 6689271 | 253473 | 3.94% | | | |

Deployment is a one-time cost. Packing adds masking and shifting code, so the runtime code grows by 361–555 bytes per module, all far below the 24,576-byte limit. The extra 253,473 gas is recovered after roughly one agreement lifecycle: a single 1-milestone lifecycle already saves 332,211.

## 7. Not done / limits of this evaluation

- OPT-5 (calldata and loop micro-optimizations) and OPT-6 (optimizer `runs` / `viaIR`) were not applied. The compiler config is unchanged, so the comparison isolates code changes.
- Numbers are for the EDR L1 simulation with the osaka hardfork gas schedule. On L2s the costs are dominated by different (data) fees.
- `--gas-stats-json` statistics (inside the two JSON files) aggregate every call made by the benchmark test, including warm-up transactions. The per-operation rows above come from individual receipts and are the authoritative figures.
