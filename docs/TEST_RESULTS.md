# MilestoneX — Test Results

Only results actually observed are recorded here. Anything not run is stated as not run. Entries are chronological within each deliverable.

## D1 — Research, Requirements, Architecture & Foundation

### 1. Agent B phase 1: web scaffold (2026-11-26)

| Field | Value |
|---|---|
| Machine | Windows 10 Pro (10.0.21996); Git Bash and PowerShell |
| Versions | Node v24.11.0, npm 11.6.1, pnpm 12.23.0, git 2.43 |
| Libraries | next 16.4.6, react 19.3.0, tailwindcss 4.3.3, wagmi 3.7.11, viem 2.58.6, @tanstack/react-query 5.108.4, shadcn CLI 4.23.0, vitest 5.1.2, typescript 5.9.3, eslint 9.39.5 |

| Command | Result | Key output |
|---|---|---|
| `pnpm install` | PASS | Lockfile created |
| `pnpm -r lint` | PASS | `$ eslint`, no errors |
| `pnpm -r typecheck` | PASS after a fix | First run FAILED: `src/app/layout.tsx(20,50): error TS2304: Cannot find name 'LayoutProps'`. Fixed with `next typegen && tsc --noEmit` |
| `pnpm -r test` | PASS | Vitest v5.1.2: Test Files 1 passed (1), Tests 2 passed (2) |
| `pnpm --filter web build` | PASS | "Compiled successfully in 6.2s"; 4 static pages; routes `/` and `/_not-found` |

Other notable commands: `corepack enable pnpm` FAILED (`EPERM … C:\Program Files\nodejs\pnpx`); `npm i -g pnpm` PASS (12.23.0); `shadcn init -d -y --base-color neutral` FAILED (`unknown option '--base-color'`), re-run without the flag PASS; `git check-ignore -v apps/web/.env.example` showed it ignored by `apps/web/.gitignore`, fixed with `!.env.example`.

### 2. Agent A phase 2: contracts toolchain (2026-11-26; results as reported by the coordinator, not re-run by Agent B at the time)

| Command / check | Result | Key output |
|---|---|---|
| `pnpm install` | FAILED first, then PASS | `ERR_PNPM_IGNORED_BUILDS esbuild@0.28.2`; fixed with `allowBuilds: esbuild: false` (DEC-C14) |
| Contracts build | PASS | "Compiled 7 Solidity files with solc 0.8.38 (evm target: prague)" |
| Contracts test | PASS | "10 passing (4 solidity, 6 nodejs)", including a fuzz test with 256 runs and an invariant test with 256 runs |
| Contracts coverage | PASS | `CompilerSmoke.sol` 100% line / 100% statement; the report has no branch metric |
| Gas stats command | PASS (command works) | Smoke numbers only; NOT a gas baseline |
| Contracts typecheck | PASS | Also from a clean checkout |
| Slither 0.11.6 (on `hardhat build --no-tests` output; DEC-C12) | PASS with findings | 6 informational naming findings, accepted |

### 3. Main Claude coordinator independent audit run (2026-11-26; as reported by the coordinator)

| Command / check | Result |
|---|---|
| `pnpm install --frozen-lockfile` | OK |
| `pnpm -r lint` | PASS |
| `pnpm -r typecheck` | PASS (web and contracts) |
| `pnpm -r test` | PASS: web 2/2, contracts 10 passing |
| Contracts coverage | 100% |
| `pnpm --filter web build` | PASS |
| Secret scan of untracked files | No 64-hex keys; no `.env` files |
| Required documents present | All 11 present |
| Audit verdict | FAILED on documentation and configuration defects (see `docs/PROGRESS.md` D1 and `context.md`) |

### 4. Agent B documentation checks (phase 2, 2026-11-26)

| Check | Result |
|---|---|
| Contrast calculations in AC-WEB and ADR-022 | Computed with a script using the WCAG 2.x relative-luminance formula: `#82756B` on `#FAF8F5` 4.21, on `#FFFFFF` 4.46, on `#F5EDE3` 3.85; `#6B5F56` on `#FAF8F5` 5.83, on `#FFFFFF` 6.18, on `#F5EDE3` 5.33, on `#E8D7C3` 4.40; `#B48A64` on `#FAF8F5` 2.93; `#5D4037` on `#FAF8F5` 8.79; white on `#5D4037` 9.32 |
| Mermaid diagrams in `docs/ARCHITECTURE.md` | NOT rendered or syntax-checked by any tool |
| Event-name cross-check against CONTRACT_DESIGN §7 | Done by reading |

### 5. Agent B corrections re-run after audit #1 (2026-11-26)

Changes before the run: `@types/node` in `apps/web` bumped to `^24`; CI web job restricted to `pnpm --filter web …`; documentation fixes.

| Command | Result | Key output |
|---|---|---|
| `pnpm install` | PASS | Lockfile updated for `@types/node` ^24; no peer warning printed; "Packages awaiting approval: hardhat skills" (deliberately left unapproved) |
| `pnpm install --frozen-lockfile` | PASS (exit 0) | "Lockfile is up to date, resolution step is skipped" |
| `pnpm -r lint` | PASS (exit 0) | `$ eslint`, no errors |
| `pnpm -r typecheck` | PASS (exit 0) | Web `next typegen && tsc --noEmit`; contracts "Compiled 7 Solidity files with solc 0.8.38 (evm target: prague)" then Done. The build log contains one Solidity warning mentioning `tstore` in a dependency source; not investigated |
| `pnpm -r test` | PASS (exit 0) | Web: Test Files 1 passed (1), Tests 2 passed (2). Contracts: "10 passing (4 solidity, 6 nodejs)" |
| `pnpm --filter web build` | PASS (exit 0) | "Compiled successfully in 2.7s"; TypeScript finished in 2.4s; 4 static pages generated |

Not run: Playwright, indexer tests, GitHub Actions workflows (no remote), Sepolia commands, contracts coverage and Slither by Agent B (reported by Agent A and the coordinator above).

## D1 audit record

| Field | Value |
|---|---|
| Status | COMPLETED (audit #1 FAILED on documentation and configuration; audit #2 APPROVED, 2026-11-26) |
| Responsible agent | Agent A + Agent B |
| Selected model(s) | Opus 5.5 (Agent A), Sonnet 5.5 (Agent B) |
| Model-selection justification | Escrow state machines, invariants and threat modelling carry the highest correctness risk and need the strongest reasoning model (A). Scaffolding, documentation and integration research are lower risk and constrained by verifiable commands (B). |
| Requirements implemented | Foundation only (no product feature): monorepo, web scaffold with palette tokens, contracts toolchain, CI workflow, research, SRS, contract and security design, architecture, scope, traceability, decision log |
| Files changed | See `docs/PROGRESS.md` D1 "Files changed" |
| Acceptance criteria | AC-D1-01..08 per `docs/PROGRESS.md` (document and structure checks; coordinator scan found no secrets) |
| Test commands | `pnpm install --frozen-lockfile`, `pnpm -r lint`, `pnpm -r typecheck`, `pnpm -r test`, `pnpm --filter web build`, contracts coverage, Slither on `hardhat build --no-tests` output, secret scan |
| Passing tests | Frozen install OK; lint pass; typecheck pass (web and contracts); web 2/2; contracts 10 passing (4 solidity, 6 nodejs); web build pass; contracts coverage 100% (smoke contract) |
| Failing tests | None |
| Security findings | Slither 0.11.6: 6 informational findings, accepted; no secrets found |
| Gas results (if applicable) | N/A (gas-stats command works; smoke numbers only, not a baseline) |
| Main Claude verdict | APPROVED after audit #2 |
| Known limitations | Docker absent (Envio local needs Docker/WSL2); CRE needs Early Access; muted-text contrast fix due in D5; CI not yet run remotely; university PDF and team names not provided |
| Ready for next deliverable: YES/NO | YES |


---

## D2 — Core Smart Contracts & Escrow Workflows (2026-11-27, Agent A fresh instance, Sonnet 5.5)

All commands were run from the repo root on Windows (Node 24, pnpm 12.23.0, solc 0.8.38 prague). Outputs below are from this run, not copied from earlier reports.

### 1. Commands and results

| Command | Result | Observed output |
|---|---|---|
| `pnpm install --frozen-lockfile` | PASS (exit 0) | "Lockfile is up to date, resolution step is skipped" (the "Packages awaiting approval: hardhat skills" line is a pnpm 12 message, not an error) |
| `pnpm --filter @milestonex/contracts build` | PASS (exit 0) | "No contracts to compile" (already compiled); a clean rebuild before Slither compiled the 15 Solidity files |
| `pnpm --filter @milestonex/contracts test` | PASS (exit 0), run twice | "108 passing (7 solidity, 101 nodejs)", 0 failing |
| `pnpm --filter @milestonex/contracts coverage` | PASS (exit 0) | 108 passing; table in section 2 |
| `pnpm --filter @milestonex/contracts gas` | PASS (exit 0) | 108 passing; saved to `packages/contracts/gas/d2-reference.txt` (labelled NOT the D3 baseline) |
| `pnpm -r typecheck` | FAIL first, then PASS (exit 0) | First run: 2 TS2345 errors in `test/registry.test.ts` (error name typed as string). Fixed with `as never` casts in the test helper; re-run exit 0 |
| `pnpm -r lint` | PASS (exit 0) | eslint, no errors |
| Slither 0.11.6 | RAN | 41 results, triage in section 5 |
| Local node + deploy + seed | PASS | section 7 |

### 2. Coverage (Hardhat 3 built-in; line and statement only)

| File | Line % | Statement % | Uncovered |
|---|---|---|---|
| contracts/base/GovernedModule.sol | 100.00 | 100.00 | - |
| contracts/governance/EscrowGovernance.sol | 100.00 | 100.00 | - |
| contracts/registry/ProjectRegistry.sol | 100.00 | 100.00 | - |
| contracts/escrow/MilestoneEscrow.sol | 100.00 | 100.00 | - |
| contracts/disputes/DisputeResolver.sol | 100.00 | 100.00 | - |
| contracts/test-helpers/* (3 files) | 100.00 | 100.00 | - |
| **Total** | **100.00** | **100.00** | |

The target (at least 95% for the 4 production contracts and GovernedModule) is met. Hardhat does not print a branch percentage; boundary and negative paths are covered by dedicated tests instead.

### 3. Test counts by file (`it()` blocks counted statically; the runner total of 108 also counts generated table-driven cases and the 7 Solidity tests)

| File | Blocks | Covers |
|---|---|---|
| registry.test.ts | 22 | creation valid and invalid (zero/duplicate participants, approver == recipient, zero/over-20 milestones, bad windows, bad bps, past deadlines, sum), acceptance (wrong caller, wrong hash, double, late), cancel/decline/expire |
| escrow.funding.test.ts | 8 | exact deposit (under, over, double, wrong caller, after deadline), activation-expiry refund, cancellation refund, plain ETH rejected |
| escrow.milestones.test.ts | 16 | submission, approval (authorized vs unauthorized), duplicate payment, reject + resubmit, auto-approve t+RW-1 / t+RW, due-date reclaim |
| escrow.claims.test.ts | 6 | claim, claimTo, double claim, rejecting receiver, re-entrant claim, per-agreement isolation |
| disputes.test.ts | 13 | both dispute paths, wrong windows, recipient/funder/split rulings, over-allocation, unauthorized/revoked arbitrator, timeout split |
| governance.test.ts | 10 | roles, write-once wiring, pause (claims still work), 7-day expiry, cooldown, post-pause grace, sweepSurplus bound, forced ETH |
| state-matrix.test.ts | 2 | table-driven invalid milestone and agreement transitions (many generated cases) |
| access-control.negative.test.ts | 3 | wrong-wallet matrix over every external function; EOAs calling registry and escrow hooks |
| defence-in-depth.test.ts | 4 | checks behind trusted-module calls, zero/mismatched wiring |
| e2e.happy-path.test.ts | 1 | 3-milestone agreement (approve, auto-approve, dispute split) asserting balance == liabilities at every step |
| deploy.smoke.test.ts | 1 | 4-contract deploy, wiring, secret-free export |
| toolchain.smoke.test.ts | 4 | ABI/interface checks from D1 |
| test/invariants/EscrowConservation.t.sol | 3 | handler-driven `invariant_Conservation`, `invariant_BalanceEqualsLiabilities` (256 runs each) |
| test/CompilerSmoke.t.sol | 4 | D1 smoke incl. fuzz timeout-split conservation |

Gap check against the mandatory D2 list: no missing category was found, so no new test files were added in this pass.

### 4. Frozen events vs compiled ABIs (programmatic)

A script parsed every event signature in the CONTRACT_DESIGN section 7 table and compared name, parameter types, indexed flags and parameter names with the `artifacts/contracts/**` ABIs: **22 events matched, 0 mismatches, 0 compiled events missing from the table** (governance events come from OpenZeppelin).

### 5. Slither 0.11.6 triage (`--filter-paths node_modules`, 31 contracts, 102 detectors, 41 results)

No High or Medium finding in production code. Detector hits and decisions:

| Detector | Severity | Location | Decision |
|---|---|---|---|
| arbitrary-send-eth | High | `ContractParty.execute` (test helper) | Accepted: test-only, never deployed by scripts (DEC-C22) |
| reentrancy-benign | Low | `DisputeResolver.openDispute` | Accepted: the external call `escrow.markDisputed` goes to the wired trusted module; the writes after it only fill a fresh dispute record, and a second `openDispute` for the same milestone is blocked by the escrow state change. Same detector in `ContractParty.receive` (test helper) accepted |
| reentrancy-events | Low | `DisputeResolver.openDispute` | Accepted: event emitted after a trusted call, no state hazard |
| incorrect-equality | Medium class | `EscrowGovernance.timeoutsEnabledAt`, `pausedAt == 0` | Accepted: sentinel for "never paused", not a balance comparison |
| uninitialized-local | Low | `ProjectRegistry.cancelAgreement` `reason`; `createAgreement` `total` | False positive: `reason` is assigned in every non-reverting branch; `total` is a loop accumulator that starts at 0 by design |
| unused-return | Low | `MilestoneEscrow` tuple reads from `getMilestoneTerms`, `onEscrowFunded` | Accepted: only the needed tuple members are used |
| timestamp | Low | windows, deadlines, pause logic | Accepted: windows are minutes to days (minimum 10 minutes); miner skew of seconds is documented in SECURITY_DESIGN; boundaries are tested to the second |
| missing-zero-check, assembly, low-level-calls | Low/Info | `ContractParty` (test helper) | Accepted: test-only |
| naming-convention | Info | `IEscrowGovernance` constant getters | Accepted: matches OpenZeppelin constant naming |
| unused-state | Info | `GOVERNANCE_ADMIN_ROLE` unused in `DisputeResolver` | Accepted: inherited from the shared `GovernedModule` base |

No production code was changed because of Slither. D3 re-runs it with `test-helpers/` filtered.

### 6. Gas (reference only, NOT the D3 baseline)

Saved in `packages/contracts/gas/d2-reference.txt`. Representative averages: `fund` 136,832; `submitMilestone` 169,043; `approveMilestone` 154,510; `claim` 84,572; `openDispute` 266,085; `resolveDispute` 216,428. Deployment gas: MilestoneEscrow 2,326,962 (bytecode 10,410 bytes); DisputeResolver 1,166,905 (5,072 bytes). The figures include test-only reverts and fuzz runs, so D3 must produce its own baseline.

### 7. Local deployment run

1. `pnpm --filter @milestonex/contracts node` (background Hardhat node on 127.0.0.1:8545; stopped by PID after the run).
2. `pnpm --filter @milestonex/contracts deploy:local`: chainId 31337, deploy block 1. EscrowGovernance `0x5FbDB2315678afecb367f032d93F642f64180aa3`, ProjectRegistry `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512`, MilestoneEscrow `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0`, DisputeResolver `0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9`, plus setEscrow and setDisputeResolver tx hashes.
3. `pnpm --filter @milestonex/contracts seed:local`: ARBITRATOR_ROLE granted to demo account #4; labelled admin, funder, recipient, approver, arbitrator and outsider addresses written to the file.
4. `deployments/localhost.json` verified: keys `schemaVersion, network, chainId, deployedAt, deployer, admin, adminDelaySeconds, deployBlock, contracts{address, deploymentTxHash, blockNumber, abi}, wiring, labels, seed`; ABI lengths 51 / 46 / 69 / 28; 7 transaction hashes (4 deploy, 2 wiring, 1 seed); no private key or mnemonic text.

### 8. Not run in this pass

Sepolia deployment (D6 Part A), Playwright and indexer tests (D4/D5), GitHub Actions (no remote), mutation testing, formal verification.

---

## Deliverable D2 Audit Record

| Field | Value |
|---|---|
| Status | COMPLETED |
| Responsible agent | Agent A |
| Selected model(s) | Opus 5.5 (contracts + most tests), Sonnet 5.5 (completion/verification), Haiku 5.5 (this record) |
| Model-selection justification | Opus for high-risk escrow accounting; Sonnet for routine completion; Haiku for documentation-only edits |
| Requirements implemented | AC-GOV, AC-AGR, AC-ESC, AC-MS, AC-DSP, AC-EVT, AC-DEP-01 (local) |
| Files changed | `packages/contracts/**` (contracts, scripts, tests, deployments/localhost.json, gas/d2-reference.txt, README), docs updates |
| Acceptance criteria | See `docs/ACCEPTANCE_CRITERIA.md` D2 items |
| Test commands | As in section "D2 (2026-11-27)" above: `pnpm install --frozen-lockfile`, `pnpm -r lint`, `pnpm -r typecheck`, `pnpm -r test`, contracts coverage, Slither on `hardhat build --no-tests` output, local deploy and seed |
| Passing tests | 108 contracts (7 solidity, 101 nodejs) + 27 web |
| Failing tests | None |
| Security findings | None blocking; Slither triaged in DEC-C23 |
| Gas results (if applicable) | D2 reference only (`gas/d2-reference.txt`), not the D3 baseline |
| Main Claude verdict | APPROVED |
| Known limitations | No Sepolia deployment (D6); attack simulations and gas baseline/optimizations are D3 |
| Ready for next deliverable: YES/NO | YES |

## D3 — Security, Threat Model & Gas Optimization (2026-11-27, Agent A fresh instance, Opus 5.5)

All commands were run on Windows (Node 24, pnpm 12.23.0, solc 0.8.38 prague, Hardhat 3.22). Results come from this run. The stale-process check (`Get-CimInstance Win32_Process -Filter "Name='node.exe'"`) found no hardhat process for this repo before the long runs. Processes of other projects were not touched.

### 1. Commands and results

| Command | Result | Observed output |
|---|---|---|
| `pnpm install --frozen-lockfile` (repo root) | PASS (exit 0) | "Done in 78ms" (the "Packages awaiting approval: hardhat skills" line is pnpm 12 information) |
| `pnpm --filter @milestonex/contracts build` | PASS (exit 0) | "Compiled 2 Solidity files with solc 0.8.38 (evm target: prague)" (the remaining files were already built) |
| `pnpm --filter @milestonex/contracts test` | PASS (exit 0) | **150 passing (11 solidity, 139 nodejs)**, 0 failing |
| `npx hardhat test solidity` (separately, timed) | PASS | 11 passing; fuzz `runs: 1000`; 7 invariants at `runs: 512` (depth 750); real 5m3s |
| `pnpm --filter @milestonex/contracts coverage` | PASS (exit 0) | table in section 3 |
| `pnpm -r typecheck` | PASS (exit 0) | no errors |
| `pnpm -r lint` | PASS (exit 0) | eslint, no errors |
| `node scripts/abi-snapshot.mjs check gas/abi-baseline.json` | PASS (exit 0) | "ABI IDENTICAL" for 8 ABIs (EscrowGovernance 51, ProjectRegistry 46, MilestoneEscrow 69, DisputeResolver 28 items; interfaces 23/39/60/22) |
| Gas benchmark, baseline worktree (`git worktree add <scratch>/baseline gas-baseline`, `pnpm install --frozen-lockfile --offline`) | PASS | 1 passing; lifecycle happyPath5 = 2393325; saved to `gas/baseline.json` |
| Full suite on the baseline worktree (with the benchmark file added) | PASS | 109 passing (7 solidity, 102 nodejs) |
| Gas benchmark, optimized tree | PASS | 1 passing; operation, deployment and lifecycle rows identical to the earlier OPT-1+2 run (determinism); saved to `gas/optimized.json` |
| OPT-4 experiment (applied, measured, full suite, reverted) | PASS / rejected | 109 passing with OPT-4; numbers in `gas/opt4-experiment.json` |
| Slither 0.11.6, `--filter-paths "node_modules|test-helpers"`, D3 tree and `gas-baseline` worktree | RAN | 33 results on each; identical sets; section 5 |
| Local node + `deploy:local` + `seed:local` | PASS | section 7 |

### 2. New tests (D3)

| File | Tests | Result |
|---|---|---|
| `test/attacks/ATK-01.reentrancy.test.ts` | 8 (same-function bubbled and swallowed; cross-function claimTo, approveAfterReviewTimeout, submitMilestone; cross-contract via openDispute; read-only reentrancy; mutation: guard removed; positive control: CEI violated; production guard-first) | 8 pass |
| `test/attacks/ATK-02.dispute-bypass.test.ts` | 4 (dispute bypass ×6 paths; dispute windows; invalid resolution; revoked-arbitrator fallback) | 4 pass |
| `test/attacks/ATK-03.over-allocation.test.ts` | 2 (over-allocation and cross-agreement; EOA + ForgedResolver + ForgedEscrow hooks) | 2 pass |
| `test/attacks/ATK-04.unauthorized.test.ts` | 3 (unauthorized withdrawals; role collusion at creation; unauthorized approvals) | 3 pass |
| `test/attacks/ATK-05.deadline-race.test.ts` | 3 (adjacent blocks; same block at t+RW both orders; same block at t+RW−1 both orders) | 3 pass |
| `test/attacks/ATK-06.rejecting-receiver.test.ts` | 1 | 1 pass |
| `test/attacks/ATK-07.forced-ether.test.ts` | 2 | 2 pass |
| `test/attacks/ATK-08.admin-misuse.test.ts` | 4 (pause vs claims, expiry, cooldown, grace; bounded sweep and no admin fund powers; one-time wiring; admin transfer delay) | 4 pass |
| `test/attacks/ATK-09.double-payment.test.ts` | 4 (double settlement on every path; double funding; invalid cancellation refund; invalid deadline reclaim) | 4 pass |
| `test/attacks/ATK-10.terms-and-lifecycle.test.ts` | 3 (stale/replayed termsHash incl. cross-deployment; agreement and milestone lifecycle transitions) | 3 pass |
| `test/attacks/packing-bounds.test.ts` | 2 (uint128 total bound; 2^128−1 wei milestone through dispute and 3333-bps timeout) | 2 pass |
| `test/gas/benchmark.test.ts` | 1 | 1 pass |
| `test/invariants/EscrowConservation.t.sol` (rewritten handler) | 1 unit + 6 invariants: Solvency, PerAgreementBounds, ClaimableBounded, Conservation, NoDoubleSettlement, NoUnauthorizedSuccess | 7 pass (512 runs × depth 750) |

The runner reports 139 node tests (D2: 101; the baseline worktree with only the benchmark added: 102). The new files contain 37 static `it()` blocks (34 attack, 2 bounds, 1 benchmark). The runner total is one higher than 101 + 37; that difference was not investigated. The Solidity test count went from 7 to 11. All 150 tests are marked ✔ in the output.

### 3. Coverage (Hardhat 3 built-in; line and statement only)

| File | Line % | Statement % | Uncovered |
|---|---|---|---|
| contracts/base/GovernedModule.sol | 100.00 | 100.00 | - |
| contracts/governance/EscrowGovernance.sol | 100.00 | 100.00 | - |
| contracts/registry/ProjectRegistry.sol | 100.00 | 100.00 | - |
| contracts/escrow/MilestoneEscrow.sol | 100.00 | 100.00 | - |
| contracts/disputes/DisputeResolver.sol | 100.00 | 100.00 | - |
| contracts/test-helpers/{CompilerSmoke,ContractParty,ForceEtherSender,ForgedModules,ReentrantClaimer,RejectingReceiver}.sol | 100.00 | 100.00 | - |
| contracts/test-helpers/EscrowCEIHarness.sol (test-only) | 83.33 | 85.71 | line 28 (`NothingToClaim` guard of the deliberately vulnerable mutant, never reached) |
| **Total** | **99.80** | **99.82** | |

Target (≥ 95% line and statement on the production contracts) met: 100.00 / 100.00 on all four contracts and GovernedModule. The coverage run itself reported 150 passing (11 solidity, 139 nodejs), exit 0.

### 4. Gas (summary; full sheet in `docs/GAS_EVALUATION.md`)

| Op | Baseline | Optimized | % |
|---|---:|---:|---:|
| createAgreement (3 milestones) | 574572 | 355035 | -38.21% |
| fund (3 milestones, Accepted → Active) | 127265 | 92237 | -27.52% |
| submitMilestone | 171226 | 106848 | -37.60% |
| approveMilestone | 153684 | 116709 | -24.06% |
| claim | 79191 | 60977 | -23.00% |
| openDispute + resolveDispute | 511567 | 374839 | -26.73% |
| Deployment (4 contracts + wiring) | 6435798 | 6689271 | +3.94% |

### 5. Slither 0.11.6 (D3)

The command is in `packages/contracts/README.md` with `--filter-paths "node_modules|test-helpers"`. 36 contracts, 102 detectors, **33 results**. The same command on the `gas-baseline` worktree gives 33 results. Normalised by detector and description, without line numbers, the two sets are identical: **no finding was introduced by OPT-1/OPT-2**. Breakdown: incorrect-equality 1 (`pausedAt == 0` sentinel), uninitialized-local 2 (`total`, `reason`: false positives), unused-return 5 (tuple reads and `onEscrowFunded` return), reentrancy-benign 1 and reentrancy-events 1 (`openDispute` → trusted wired escrow), timestamp 16, naming-convention 6, unused-state 1. Every one is the D2 triage (section D2.5 / DEC-C23). The test-helper findings of D2 (arbitrary-send-eth, etc.) are no longer in scope. Report: `docs/security/slither-d3.txt`.

### 6. Findings during D3

| ID | Finding | Severity | Action |
|---|---|---|---|
| F-D3-01 | SECURITY_DESIGN §9 said OZ `sendValue` does not copy return data. On failure it bubbles the receiver's revert data (ATK-06 observes `EtherRejected`). | Low (doc) | Corrected (THREAT_MODEL C-01, SECURITY_DESIGN §9 note); no code change: pull payments limit the effect to the claimant's own tx |
| F-D3-02 | Packing pitfall: with `Dispute.amount` as `uint128`, `amount × bps` would be computed in `uint128` and could overflow for huge amounts. | Medium (would-be bug introduced by OPT-1) | Prevented in the same change: `uint256(d.amount) × bps`; proven by `packing-bounds.test.ts` |
| F-D3-03 | Packing needs total ≤ `uint128`; the baseline allowed sums up to 20 × (2^128 − 1). | Low | New check in `createAgreement` reusing `InvalidMilestoneAmount(index)` (ABI unchanged); only unfundable agreements are affected (L-12) |
| F-D3-04 | Deployment-time wiring accepts a getter-perfect fake resolver if the admin wires it first. | Low (trust assumption) | Documented as L-03, demonstrated in ATK-08; no code change |

### 7. Local deployment run (D3 bytecode)

Run from the repo root: `pnpm --filter @milestonex/contracts node` (port 8545 was free beforehand), then `deploy:local` (exit 0) and `seed:local` (exit 0). The node was then stopped by PID (process tree 13812 → listener 16768), and port 8545 was confirmed closed.
- chainId 31337, deploy block 1.
- Addresses are unchanged from D2 (deterministic): EscrowGovernance `0x5FbDB2315678afecb367f032d93F642f64180aa3`, ProjectRegistry `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512`, MilestoneEscrow `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0`, DisputeResolver `0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9`.
- `ARBITRATOR_ROLE` was granted to the labelled arbitrator.
- `deployments/localhost.json` changed in 8 lines only (tx hashes and `deployedAt`), because the ABIs embedded in it are identical.
- It contains exactly 7 64-hex values (the 7 tx hashes). A grep for the well-known Hardhat account-0 key and `PRIVATE_KEY=0x` found nothing in `docs/` or `packages/contracts/`.

### 8. Not run / limitations of this pass
- No Sepolia deployment (D6 Part A). No CI run remotely. No external audit or formal verification.
- Coverage still reports line and statement only (no branch metric).

## Deliverable D3 Audit Record

| Field | Value |
|---|---|
| Status | COMPLETED |
| Responsible agent | Agent A |
| Selected model(s) | Opus 5.5 (implementation), Haiku 5.5 (this record) |
| Model-selection justification | Opus for fund-holding code changes and reentrancy/economic attack analysis; Haiku for documentation-only edits |
| Requirements implemented | AC-SEC-*, AC-GAS-*, criteria D and E |
| Files changed | Production contracts (packing + transient guard: `MilestoneEscrow.sol`, `ProjectRegistry.sol`, `DisputeResolver.sol`), test-helpers attack contracts, `test/attacks`, `test/gas`, `gas/*.json`, `docs/THREAT_MODEL.md`, `docs/GAS_EVALUATION.md`, `docs/security/slither-d3.txt` |
| Acceptance criteria | AC-SEC-*, AC-GAS-* per `docs/ACCEPTANCE_CRITERIA.md` |
| Test commands | As recorded in the D3 section above (section 1, "Commands and results") |
| Passing tests | 150 contracts (11 solidity, 139 nodejs) + 27 web |
| Failing tests | None |
| Security findings | F-D3-01..04, none exploitable; Slither unchanged (33, triaged) |
| Gas results (if applicable) | −23% to −41% per operation, deployment +3.94% (see `docs/GAS_EVALUATION.md`) |
| Main Claude verdict | APPROVED |
| Known limitations | THREAT_MODEL L-01..L-12 |
| Ready for next deliverable: YES/NO | YES |

## Deliverable D4 implementation (Agent B, 2026-11-27) - awaiting audit

Environment: Windows 10, Node 24.11.0, pnpm 12.23.0. Envio 3.17.1 refuses to start on native Windows ("envio doesn't run natively on Windows. Use WSL 2"), no WSL distribution and no Docker are installed, so `envio codegen`, `test:envio` and any hosted run were NOT executed here.

| Command | Result (observed) |
|---|---|
| `pnpm --filter indexer test` (`vitest run test/unit`) | 2 files, 31 tests passed |
| `pnpm --filter indexer typecheck` (`tsc --noEmit -p tsconfig.lib.json`) | no errors |
| `pnpm --filter indexer check:config` | OK (config.yaml, config.localhost.yaml and abis/ match the deployments files) |
| `pnpm --filter web test` | 6 files passed, 1 skipped (opt-in live test); 62 tests passed, 1 skipped (27 pre-existing + 35 new IPFS tests) |
| `pnpm --filter web typecheck` | no errors |
| `pnpm --filter web lint` | no errors, no warnings |
| `pnpm --filter web build` | success; dynamic routes `/api/ipfs/nonce`, `/api/ipfs/upload`, `/api/ipfs/verify` |
| Bundle scan of `apps/web/.next/static` for the first 40 chars of PINATA_JWT, the gateway host and the string `PINATA_JWT` | 0 files each |

Not executed: `envio codegen`, `pnpm --filter indexer test:envio` (1 simulated-event test, written for the CI `indexer-envio` job, never run), hosted Envio indexing, full `pnpm -r test` (the contracts suite was started but stopped after it ran for several minutes; no file under `packages/contracts/contracts` or `test` was touched by Agent B; Agent A had concurrent edits to deploy scripts for the Sepolia deployment).

### Indexer coverage
Events registered: 26 = the 22 frozen v1.0 events (7 registry, 12 escrow, 3 resolver) + `RoleGranted`, `RoleRevoked`, `Paused`, `Unpaused`. Asserted by `test/unit/coverage.test.ts` (config vs ABIs vs handler registrations vs logic functions). Config: Sepolia 11155111, start block 12219987 (from `packages/contracts/deployments/sepolia.json`), per-contract start blocks 12219987..12219990, `rollback_on_reorg: true`, `max_reorg_depth: 32`, lower-case addresses.

### Pinata live smoke (AC-IPFS-01 IPFS-T04), 2026-11-27
Run: `LIVE_PINATA=1 vitest run src/lib/ipfs/ipfs.live.test.ts` (real route logic `processUpload` with a throwaway signing key and the real Pinata SDK; JWT not printed).
- Manifest CID: `bafkreigzpqlsqhag4hnuhnj3w6wiugq5v2euuqghvbjsykd6k7wtm237aa`
- URI: `ipfs://bafkreigzpqlsqhag4hnuhnj3w6wiugq5v2euuqghvbjsykd6k7wtm237aa`
- keccak256 of the manifest bytes: `0x8ac1f1214f0ae137d111c65d0b97105d5645d6710ac3946a783962a87fa75ad9`
- Fetched back through the configured gateway: hash equal, schema valid, status `verified`. The test passed (1/1).


### D4 audit-gap closure: AC-IDX-04 (IDX-T17) and AC-IDX-07 (IDX-T23/T24) (Agent B fresh instance, 2026-11-27)

Envio itself was still not run (no WSL/Docker). Both gaps are closed with tests that need no Docker.

**IDX-T17 reconciliation** - `packages/contracts/test/indexer.reconciliation.test.ts` (script `pnpm --filter contracts test:reconcile`; also part of `pnpm --filter contracts test`). It deploys the real contracts on Hardhat's in-process network, runs a scripted scenario, reads ALL logs of the four contracts (`getLogs` from block 0, asserted to be in block/log order), decodes them with `services/indexer/abis/*.json`, feeds them to the same `src/lib/logic.ts` functions the Envio handlers call (in-memory `MemDb` store) and compares the store with view functions. Scenario (6 agreements, 89 logs): pause/unpause, grant/revoke of ARBITRATOR_ROLE and PAUSER_ROLE; A1 create/accept/fund/activate, submit+approve, submit+auto-approve after the review window (time travel), claim, submit+reject, recipient dispute with three evidence submissions, arbitrator ruling 40/60, recipient claim and funder claimTo; A2 reject, resubmit, funder dispute, timeout resolution, deadline reclaim of an unsubmitted milestone, claims; A3 funded then declined by the recipient, cancellation refund, claim; A4 cancelled by funder; A5 expired after the activation deadline; A6 left Active with a Submitted milestone; final state paused.
Compared on-chain vs indexed: agreement status/parties/amounts/windows/hashes/timestamps, funded/released/refunded/locked amounts, per-party `claimable` vs `Balance`, claimed = credited - claimable, sums of Claim and Credit rows, each milestone (status, amount, due date, submissionCount, specHash, latest evidenceHash, evidence row count, approved/refunded/settled amounts), each dispute (status, ids, opener, amount, deadline, openedAt, evidenceCount, evidence sequence 1..n, byTimeout, split amounts), indexed locked + claimable == `totalLiabilities`, no negative balances, role holders (`hasRole`, `isApprovedArbitrator`), `paused`, ProtocolState escrow/resolver, zero Inconsistency rows, EventLog row count.
Observed output of the run: `replayed 89 logs`; `reconciliation assertions executed: 309`; 1 passing (about 2.3 s). Handled events: AgreementCreated 6, MilestoneDefined 16, AgreementAccepted 3, EscrowFunded 4, AgreementActivated 3, MilestoneSubmitted 6, MilestoneApproved 2, MilestoneRejected 2, MilestoneDisputed 2, MilestoneSettled 2, MilestoneRefunded 1, FundsCredited 8, PaymentClaimed 3, RefundClaimed 3, DisputeOpened 2, DisputeEvidenceSubmitted 4, DisputeResolved 2, AgreementCompleted 2, AgreementCancelled 3, RoleGranted 7 (2 for roles the indexer does not track), RoleRevoked 2, Paused 2, Unpaused 1, EscrowSet 1, DisputeResolverSet 1. Not covered: SurplusSwept (needs forced ether; unit-tested only).

**IDX-T23/T24 query contract** - `apps/web/src/graphql/` (`queries.ts` 15 documents incl. the 4 role-filtered lists, `schemas.ts` Zod, `client.ts`, `hasura-schema.testutil.ts`, `graphql.test.ts`). Every document is parsed and validated with the `graphql` package (added as web devDependency 16.11.0) against a Hasura-style schema generated from `services/indexer/schema.graphql` (entity root fields, `_by_pk`, `where/order_by/limit/offset`, `_eq/_in/_gt/_or`, `x_id` columns, enums). The built-in `chain_metadata` column set is modelled from Envio documentation and could not be checked against a live endpoint here. 27 new tests: documents compile (15), validator rejects bad documents, ordering/pagination convention, helper functions, Zod fixtures (BigInt as string or safe number, unsafe numbers and malformed rows rejected), client success, error mapping (not-configured, network, http, invalid-response, graphql) and timeout/abort.

| Command | Result (observed) |
|---|---|
| `pnpm --filter indexer test` | 2 files, 31 tests passed |
| `pnpm --filter indexer typecheck` | no errors |
| `pnpm --filter web test` | 7 files passed, 1 skipped (opt-in live test); 89 tests passed, 1 skipped (62 before + 27 new) |
| `pnpm --filter web typecheck` | no errors |
| `pnpm --filter web lint` | no errors, no warnings |
| `pnpm --filter web build` | success (routes as before) |
| `pnpm --filter contracts test` | 151 passing (11 solidity, 140 nodejs): the previous 150 plus the reconciliation test |
| `pnpm --filter contracts typecheck` | no errors (after fixing one cast in the new test) |
| `pnpm --filter contracts test:reconcile` | 1 passing, `reconciliation assertions executed: 309` |
| Mutation check (temporary, reverted): `refundsClaimed + p.amount + 1n` in `logic.ts` | reconciliation test failed with "RECONCILIATION MISMATCH: agreement 1 claimed == credited - claimable"; `logic.ts` restored byte-identical |


### Sepolia live smoke run (Agent A, 2026-11-27) - PARTIAL

Script `packages/contracts/scripts/sepolia-smoke.ts` (`pnpm --filter @milestonex/contracts smoke:sepolia`), record `packages/contracts/deployments/sepolia-smoke.json` (public data only). One run, 14 transactions, blocks 12220274 to 12220290.

| Item | Observed |
|---|---|
| Funder/approver, recipient, arbitrator | 0xEE732Dc4773E757B5B08aFeBd665be45B3e38b95, 0x5535398FAC9686E026739172637D1aa40D0867F4, 0x9236571E343174a4101A8215fA699619aD665884 |
| Scenario A (agreement 1) | created, accepted (termsHash), funded 0.0009 ETH (Active), 2 milestones submitted and approved, recipient claimed 0.0009 ETH, agreement Completed (status 5 read back) |
| Scenario B (agreement 2) | created and accepted only; `fund` failed ("insufficient funds for gas * price + value": the funder's gas buffer was exhausted). Dispute path NOT exercised on chain |
| Events emitted | RoleGranted 1, AgreementCreated 2, MilestoneDefined 3, AgreementAccepted 2, EscrowFunded 1, AgreementActivated 1, MilestoneSubmitted 2, MilestoneApproved 2, FundsCredited 2, AgreementCompleted 1, PaymentClaimed 1 |
| Sweep back to deployer | failed: 3 sweep txs timed out (fee below base fee). Stranded ephemeral balances: funder 0.0006 ETH, recipient 0.0009 ETH, arbitrator ~0 |
| Deployer spend | 0.101454 -> 0.099820 ETH = 0.001634 ETH net (0.0015 ETH of it is the stranded dust) |

Cause: gas buffers were sized on `estimateFeesPerGas` (about 40 000 wei at the time) while the real per-tx fee varied; the script now floors buffers and sweep fees at 0.5 gwei (typechecks, not re-run live). A second run is needed to cover the dispute events (MilestoneRejected, MilestoneDisputed, DisputeOpened, DisputeEvidenceSubmitted, DisputeResolved, MilestoneSettled, RefundClaimed).


### Sepolia live dispute run (Agent A, 2026-11-27) - FAILED at resolveDispute (gas limit too low)
Single user-authorized re-run of `packages/contracts/scripts/sepolia-smoke.ts` (now dispute-only). Public data in `packages/contracts/deployments/sepolia-smoke.json` under `disputeRun` (run-1 data kept).

| Item | Value |
|---|---|
| Fee model | baseFee 108 477 wei, priority 2 wei, eth_gasPrice 108 479 wei; fee used = floor 2 gwei (budget and sends) |
| Ephemerals (fresh, keys in memory only) | funder/approver 0xBD0cbfb5F668DB40B144475277625597f46B9d71, recipient 0x99c6dD228420a9639b594D550b77964fAE18BF98, arbitrator 0xFBce391a59255ecc20F82883017Dd8C35C72aBe1 |
| Agreement / dispute | agreement 3 (1 milestone, 0.0005 ETH), dispute 1 opened by the recipient after the funder's reject |
| Steps that succeeded | 3 ephemeral top-ups, grant ARBITRATOR_ROLE, create, accept, fund, submit (real CID bafkreigzpq...37aa, hash 0x8ac1f121...5ad9), reject, openDispute, dispute evidence x2 (recipient, funder) |
| Failed step | arbitrator `resolveDispute` tx 0xbe0f05a71c2686cfc5eca7b5efb87518941f2e225e965423235b28739efb987d, block 12220442, status reverted, gasLimit 520 000, gasUsed 416 952. `eth_estimateGas` for the same call afterwards returned 593 045, so the failure is an out-of-gas from my unobserved-gas guess, not a contract defect |
| Not exercised | resolve split, recipient claim, funder claim, role revoke |
| Events emitted (15 txs total) | RoleGranted 1, AgreementCreated 1, MilestoneDefined 1, AgreementAccepted 1, EscrowFunded 1, AgreementActivated 1, MilestoneSubmitted 1, MilestoneRejected 1, MilestoneDisputed 1, DisputeOpened 1, DisputeEvidenceSubmitted 2 |
| Sweep | all 3 succeeded: funder 0xf4eea60b...d7b9b7, recipient 0x1cd12244...fe2dc7c, arbitrator 0xf70149d1...b766b692a (0.004565, 0.002666, 0.000998 ETH); remaining dust about 0.000042 ETH per account |
| Deployer spend | 0.099820 -> 0.098196 ETH = 0.001624 ETH (0.0005 ETH of it is still escrowed for agreement 3) |

Open state left on Sepolia: dispute 1 Open (arbitration deadline = openedAt + 600 s), 0.0005 ETH held in escrow, ARBITRATOR_ROLE still granted to the discarded ephemeral arbitrator. Cleanup (deployer role revoke; `resolveByTimeout(1)` after the deadline) was NOT done because the user authorized only one run. The indexer can still verify AgreementCreated, MilestoneDefined, AgreementAccepted, EscrowFunded, AgreementActivated, MilestoneSubmitted, MilestoneRejected, MilestoneDisputed, DisputeOpened and DisputeEvidenceSubmitted on live data; DisputeResolved, FundsCredited, PaymentClaimed for a dispute remain unverified live.

## Deliverable D4 Audit Record

| Field | Value |
|---|---|
| Deliverable | D4 — Event Indexing & Off-Chain Evidence Integration |
| Auditor | Main Claude (coordinator), 2026-11-27 |
| Result | **APPROVED** |
| Independent re-runs | `pnpm --filter indexer test` 31/31; `pnpm --filter indexer check:config` clean; `pnpm --filter web test` 89 passed + 1 opt-in skipped; `pnpm --filter contracts test:reconcile` 1 passing, 309 reconciliation assertions; secret scan of all commits and tracked files clean (Pinata JWT read only in `apps/web/src/lib/ipfs/server.ts`). |
| Sepolia deployment check (DEC-C30) | Read via a second RPC (Tenderly gateway): all 4 contracts have code; registry↔escrow↔resolver wiring and governance pointers correct; defaultAdmin = deployer 0x4648…0C59. Etherscan API v2 `getsourcecode` returns the correct ContractName for all 4 (verified). |
| Hosted Envio run | Envio hosted (Development plan), commit 6356706 on branch `d4-wip`, endpoint `https://indexer.dev.hyperindex.xyz/ca076a1/v1/graphql`, root `services/indexer`. Built and ran on Linux (first execution of codegen + handlers); synced 100% from block 12219987; `Inconsistency` table empty throughout. |
| Live lifecycle verification | Coordinator queried the endpoint after each run. Run 1 (agreement 1 happy path): every event type/count matched the transactions (RoleGranted→ArbitratorGranted 1, AgreementCreated 2, MilestoneDefined 3, AgreementAccepted 2, EscrowFunded 1, AgreementActivated 1, MilestoneSubmitted 2, MilestoneApproved 2, FundsCredited 2, AgreementCompleted 1, PaymentClaimed 1); agreement 1 = Completed. Run 2 (agreement 3 dispute): MilestoneRejected, MilestoneDisputed, DisputeOpened, DisputeEvidenceSubmitted ×2 matched; dispute 1 Open with evidenceCount 2. Coordinator then sent (user-approved) `resolveByTimeout(1)` tx 0x047b6c72…52e8 (block 12220516, gasUsed 577 045) and `revokeRole(ARBITRATOR_ROLE, 0xFBce…aBe1)` tx 0xfcfec25c…ab7f (block 12220517). Indexer showed DisputeResolved, MilestoneSettled, FundsCredited ×2, AgreementCompleted, ArbitratorRevoked; dispute 1 Resolved, byTimeout true, 250000000000000 / 250000000000000 wei split of 500000000000000; milestone 3-0 Resolved; agreement 3 Completed; role 0xfbce… isActive false. |
| Finding F-D4-01 (gas repricing on Sepolia) | Sepolia charges ~3× the local (Hardhat, evmVersion prague) gas for state-writing calls: createAgreement 1 049 971 vs 355 035; fund 300 577 vs 92 237; submitMilestone 277 588 vs 106 848; openDispute 635 705 vs 193 292; resolveDispute needed ~594 069 (estimate) vs 181 547, which is why the run-2 `resolveDispute` with a hard-coded 520 000 limit reverted (out of gas; tx 0xbe0f05a7…987d). Not a contract defect. Consequences: the frontend (D5) must always use `eth_estimateGas` (no fixed gas limits); D6 must re-measure gas against the current Sepolia rules and note it in GAS_EVALUATION. |
| Accepted residuals | Agreement 2 (run 1) stays Accepted/unfunded and dispute-1 credits plus ~0.0015 ETH from run 1 are unclaimable (ephemeral keys discarded by design; test ETH only). Ephemeral arbitrator 0x9236…5884 from run 1 still holds ARBITRATOR_ROLE (harmless, key discarded; revoke in D6 cleanup). Nonce/rate-limit store is per-instance (shared KV needed for multi-instance production, documented). Uploads >4.5 MB will hit Vercel's body cap (signed-URL upload not implemented; D6 note). |
| Handoff to D5 | Use `NEXT_PUBLIC_INDEXER_GRAPHQL_URL` (set in `apps/web/.env.local`), queries/Zod/client in `apps/web/src/graphql`, IPFS routes `/api/ipfs/{nonce,upload,verify}`, `ipfs-public-notice` component; no fixed gas limits (F-D4-01); show indexer lag via `chain_metadata`. Envio release branch should be switched from `d4-wip` to `main` in the Envio dashboard. |

## Deliverable D5 Phase 1 — Frontend (AC-WEB-01..21), recorded 2026-11-27 (Agent B)

Commands run from the repository root. Outputs are copied from the terminal.

| Command | Result |
|---|---|
| `pnpm --filter web typecheck` | `next typegen && tsc --noEmit`: "Types generated successfully", exit 0 |
| `pnpm --filter web lint` | `eslint`, no output, exit 0 |
| `pnpm --filter web test` | `Test Files 21 passed \| 1 skipped (22)`, `Tests 195 passed \| 1 skipped (196)` (D4 baseline: 89 passed + 1 skipped, so 106 new tests; the skipped one is the opt-in live Pinata test) |
| `pnpm --filter web build` | Compiled successfully; 15 routes: `/`, `/_not-found`, `/agreements/[id]` (partial prerender), `/agreements/new`, `/api/ipfs/{nonce,upload,verify}` (dynamic), `/claim`, `/dashboard`, `/design-system`, `/disputes`, `/disputes/[id]` (partial prerender), `/history` |
| `pnpm --filter web scan:bundle` | `scanned 50 files under .next/static; looked for 3 configured secret value(s); 49 known public fixtures; 26 other 0x+64-hex constants (library selectors/constants) not matching any configured secret` then `bundle scan: clean` (checks: configured PINATA_JWT value, JWT-shaped tokens, the name PINATA_JWT, any 64-hex secret from the git-ignored env files; values are never printed) |

New test files (counts are from the Vitest run): `lib/domain/availability.test.ts` 20 (role x state x time matrix, t-1/t/t+1 for every window, pause and grace), `lib/domain/badges.test.ts` 5, `lib/domain/create-schema.test.ts` 13, `lib/domain/split.test.ts` 4, `lib/domain/terms-hash.test.ts` 2 (reproduces the real Sepolia agreement 1 `termsHash`), `lib/domain/copy.test.ts` 3 (AC-WEB-21 copy constants and forbidden claims), `lib/web3/errors.test.ts` 8 (every ABI error has a message, args interpolated, unknown selector), `lib/web3/tx-machine.test.ts` 7, `hooks/use-tx.test.tsx` 7 (confirmed, no gas key, rejection, revert, simulation failure without wallet prompt, double click, wrong chain), `components/web3/web3-components.test.tsx` 21, `contracts/contracts.test.ts` 5 (generated config equals the deployments JSON; no hand-typed addresses), `lib/env.test.ts` 4, `lib/query-keys.test.ts` 2, `lib/hygiene.test.ts` 5 (no fixed gas, no Pinata names outside the server module, no dangerouslySetInnerHTML, noopener on new-tab links).

Manual smoke (not automated):
- `next dev -p 3457` against Sepolia with the real indexer: `/`, `/dashboard`, `/agreements/new`, `/agreements/1`, `/claim`, `/disputes`, `/disputes/1`, `/history`, `/design-system` all returned HTTP 200; `/nope` returned 404. Headless Chrome rendered `/agreements/1` with live data: lifecycle track, funds bar, milestone cards, evidence with "Hash verified" badges (one real mismatch from the D4 smoke data is shown as "Hash does not match"), parties, terms, timeline of 12+ events, no terms-hash mismatch banner (the recomputed hash equals the on-chain one).
- Local chain: Hardhat node + `deploy:local` + `seed:local` + one `createAgreement` from the funder account, app started with `NEXT_PUBLIC_CHAIN_ID=31337` and an empty indexer URL: `/agreements/1` rendered from direct chain reads with the "Limited view" notice (degraded mode). Node and dev servers were stopped by PID; `deployments/localhost.json` was restored byte-for-byte afterwards.
- Dev-server errors found and fixed during the smoke: `Date.now()`, `usePathname()` and `crypto.randomUUID()` in client components under `cacheComponents`.

Not verified in this phase: wallet-driven flows in a real browser (connect, sign, send), axe-core, the 320-1440 px viewport sweep (Chrome headless imposes a minimum window width, so mobile checks were limited to code review of the grid/min-w-0 rules), keyboard-only run. These are AC-E2E / WEB-T e2e items for phase 2.


## Deliverable D5 Phase 2 — Playwright E2E, accessibility, responsive (AC-E2E-01..12), recorded 2026-11-27 (Agent B)

**Coordinator's independent run (before the T11 fix):**

| Command | Result |
|---|---|
| `pnpm --filter web typecheck` | pass |
| `pnpm --filter web lint` | pass |
| `pnpm --filter web test` | 199 passed, 1 skipped (22 files passed, 1 skipped; the skipped one is the opt-in live Pinata test) |
| `pnpm --filter web build` | pass |
| `pnpm --filter web scan:bundle` | clean |
| `pnpm --filter web e2e` | 22 passed, 1 failed: the flaky T11 keyboard test (`11-responsive-a11y.spec.ts`, "keyboard-only: connect, open a dialog, focus stays inside, Escape returns focus") |

**Flaky-test fix.** The assertion ran immediately after each `Tab`, while Base UI's focus guard was still redirecting focus (the failure snapshot showed focus on a "Copy value" button inside the dialog). The check now uses `expect.poll` and requires focus to settle inside `action-accept-dialog` within 3 s. This is stricter than before (a lingering focus guard no longer passes), and focus leaking to the page behind the dialog still fails. No app change was needed.

| Command | Result |
|---|---|
| `playwright test e2e/specs/11-responsive-a11y.spec.ts --repeat-each=5` | 15 passed (3 tests x 5), including the keyboard test 5/5 |
| `pnpm --filter web e2e --reporter=list` (full suite) | 23 passed, 0 failed (4.2 min) |

**Earlier history.** An agent run gave 8 failed / 15 passed. Cause: a shared `.next` directory overwritten by a concurrent build. Fixed with `NEXT_DIST_DIR=.next-e2e` for E2E (`distDir` env in `next.config.ts`, set in `playwright.config.ts`). The T11 focus-guard assertion was at that point relaxed to accept Base UI's guard (since replaced by the poll above). Lint ignores were added for `playwright-report`, `test-results` and `.next-e2e`.

**Evidence.** Screenshots are in `apps/web/e2e/evidence/`.

**Not covered:** AC-E2E-12 has no CI run URL until the branch is pushed; AC-E2E-13 (live smoke) is D6.

## Deliverable D5 Audit Record

| Field | Value |
|---|---|
| Deliverable | D5 — Complete Frontend & End-to-End Integration |
| Auditor | Main Claude (coordinator), 2026-11-27 |
| Result | **APPROVED** |
| Independent re-runs | Fresh build: `pnpm --filter web typecheck` pass; `lint` pass; `test` 199 passed / 1 skipped (22 files + 1 skipped); `build` pass; `scan:bundle` clean (50 files); `e2e` 22 passed / 1 failed (T11 keyboard focus, timing). After the fix: T11 spec `--repeat-each=3` 9/9 passed (coordinator); full suite 23/23 (Agent B). |
| Review | E2E harness written by a stopped agent instance reviewed by a fresh instance and the coordinator: localhost-only targets, public Hardhat keys only, Pinata env blanked, IPFS mocked. Generated state and build output are gitignored. Focus-trap assertion is now stricter (must settle inside the dialog). |
| Accepted residuals | AC-E2E-12 partial (CI job present, no run URL until pushed). History amount only in chain-log fallback mode. Dark mode and client-side encryption UI not done. |
| Handoff to D6 | AC-E2E-13 deployment smoke (Sepolia + Vercel + hosted indexer), full regression, live part of AC-IDX-11. Part B (CRE) skipped by user decision. |


## Deliverable D6 Part A

Recorded 2026-11-27 by Agent B (Agent A contract-side results are recorded separately). Status: TESTING. Live items are **pending user deployment**.

| Check | Command | Result |
|---|---|---|
| Lint | `pnpm -r lint` | pass |
| Typecheck (web) | `pnpm --filter web typecheck` | pass. `pnpm -r typecheck` stops at `packages/contracts` (viem type error in Agent A's in-progress Sepolia scripts, untouched by Agent B) |
| Web unit tests | `pnpm --filter web test` | 199 passed, 1 skipped |
| Production build, Sepolia env (chain 11155111, hosted indexer URL, empty Pinata values) | `pnpm --filter web build` | pass |
| Bundle secret scan | `pnpm --filter web scan:bundle` | clean (50 files scanned) |
| Smoke, `E2E_BASE_URL` unset | `pnpm --filter web e2e:smoke` | 4 skipped (clean skip) |
| Smoke vs local production server (`next start`, Sepolia env + hosted indexer; NOT the Vercel URL) | `E2E_BASE_URL=http://localhost:3200 E2E_INDEXER_URL=... pnpm --filter web e2e:smoke` | 4 passed (landing, wallet-less agreement 1 read from Sepolia, indexer chain_metadata, limited-view fallback) |
| Hosted indexer (AC-IDX-11, read-only) | `INDEXER_URL=https://indexer.dev.hyperindex.xyz/ca076a1/v1/graphql pnpm --filter web check:indexer` | OK: chain 11155111, start block 12219987, block height and processed block both 12222847 (lag 0), 41 events processed, Inconsistency table empty |
| D6 admin portal (`/admin`, ADR-030; no contract change; permissions read on-chain), 2026-11-27 Agent B | `pnpm --filter web typecheck`, `lint`, `test`, `build`, `scan:bundle`, `e2e` | typecheck, lint, build pass; 211 passed, 1 skipped (12 new unit tests in `admin.test.ts`); bundle scan clean; new `12-admin.spec.ts` 4/4 passed; full Playwright suite 27 passed (23 previous + 4 new) |

**Pending user deployment (not verified):** CI run URL (AC-E2E-12), live Vercel URL smoke (AC-E2E-13, SMOKE-T01 manual checklist and evidence), IDX-T31 create-then-compare on the deployed app, contribution matrix names (H.1 to H.4). **Part B (Chainlink CRE): NOT DONE by user decision.**

## Deliverable D6 Part A Audit Record (preparation)

| Field | Value |
|---|---|
| Deliverable | D6 — Final Deployment, Documentation, Demo & Optional Level 2 (Part A preparation) |
| Auditor | Main Claude (coordinator), 2026-11-27 |
| Result | **PREPARATION APPROVED; deliverable not COMPLETED** (live steps are the user's) |
| Independent re-runs | `pnpm -r typecheck` pass; `pnpm --filter web lint` pass; `pnpm --filter web test` 199 passed / 1 skipped; `pnpm --filter @milestonex/contracts check:sepolia` ALL CHECKS PASSED (read-only; latest block 12222992); `pnpm --filter @milestonex/contracts test` 156 passing (11 solidity, 145 nodejs). |
| Review | No secrets in new or changed files (no added 64-hex values; `vercel.json` holds only install/build settings). No Sepolia transaction was sent. Redeploy not needed (bytecode and ABI match, immutables masked). F-D4-01 fixed: contract writes in `sepolia-smoke.ts` use estimated gas with a 150% margin, covered by `test/sepolia-scripts.test.ts`. |
| Open before COMPLETED | (1) GitHub push and green CI run URL (AC-E2E-12). (2) Vercel deploy plus `e2e:smoke` and the manual SMOKE-T01 run (AC-E2E-13, AC-IDX-11 IDX-T31). (3) Optional live dispute re-run (`smoke:sepolia`). (4) Human team names in `docs/CONTRIBUTION_MATRIX.md` (H.1..H.4). (5) Demo video link. |

