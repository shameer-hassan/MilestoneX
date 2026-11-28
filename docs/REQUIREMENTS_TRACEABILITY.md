# MilestoneX — Requirements Traceability

| Field | Value |
|---|---|
| Version | 0.2, 2026-11-26 (D1 audit #1 corrections) |
| Owner | Agent B (maintained by whichever agent changes a row; audited by the main Claude coordinator) |
| Status legend | NOT STARTED, IN PROGRESS, COMPLETED (COMPLETED requires evidence recorded in `docs/TEST_RESULTS.md` or an artefact link) |
| Deliverables | D1 Research, Requirements, Architecture & Foundation · D2 Core Smart Contracts & Escrow Workflows · D3 Security, Threat Model & Gas Optimization · D4 Event Indexing & Off-Chain Evidence Integration · D5 Complete Frontend & End-to-End Integration · D6 Final Deployment, Documentation, Demo & Optional Level 2 |

Agent responsibilities: A = blockchain engineer (contracts, security, gas), B = full-stack and integration (indexer, IPFS, web, E2E, CI), Coordinator = main Claude (audit, commits, report). Planned paths and tests do not exist yet unless marked "exists". At the end of D1 the monorepo scaffold, the design documents, the web placeholder page, the contracts toolchain (interfaces, shared types, a compiler smoke test) and 2 + 10 passing tests exist.

**Rubric note.** The rubric totals 100 marks, including individual contribution and defense. AI-agent contributions must NOT count as student contributions: only real human team members' contributions count, and AI-assisted work must be clearly distinguished in the contribution matrix. Criterion H therefore stays NOT STARTED until the team member names are supplied by the user.

## 1. Criteria A–H (Part 12)

### A. Use Case and Technical Complexity

| ID | Requirement | Feature / AC IDs | Agent | Source files | Automated tests | Demo evidence | Status |
|---|---|---|---|---|---|---|---|
| A.1 | At least three meaningful workflows | Agreement creation/acceptance/funding (SRS §5; AC-AGR-01..06, AC-ESC-01); milestone submission/approval/rejection (SRS §6; AC-MS-01..05); disputes and arbitration (SRS §7; AC-DSP-01..04); refunds and cancellation (AC-AGR-04, -05, AC-ESC-02); UI flows AC-WEB-08..13, AC-E2E-02..05 | A, B | `packages/contracts/contracts/{registry,escrow,disputes}/*.sol`; `docs/SRS.md` | `escrow.*.test.ts`, `disputes.test.ts`, `registry.test.ts`, `e2e.happy-path.test.ts` (contracts); E2E-T02..T05 (planned D5) | Recorded flows (planned D5/D6) | CONTRACT LEVEL DONE in D2 (TESTING, audit pending); UI flows D5 |
| A.2 | At least two distinct roles | SRS §2 (funder, recipient, approver, arbitrator, governance admin, pauser, arbitrator manager); AC-GOV-01..03; AC-SEC-01; AC-WEB-16 | A, B | `docs/SRS.md` §2.1 (exists); `apps/web/src/lib/actions.ts` (planned D5) | Negative authorization tests (planned D2/D3); WEB-T60 (planned D5) | Per-role views (planned D5) | IN PROGRESS (designed) |
| A.3 | Nontrivial state transitions | SRS §5 (A1..A8), §6 (M1..M10); AC-AGR-*, AC-MS-*, AC-DSP-*; AC-WEB-09, -11 | A | `packages/contracts/contracts/**` | `state-matrix.test.ts` (table-driven), boundary tests in `escrow.milestones.test.ts`, `disputes.test.ts`, `governance.test.ts` | State diagrams in the report | IMPLEMENTED in D2 (TESTING, audit pending) |
| A.4 | Clear blockchain justification | SRS §1.1 (criterion A table); SECURITY_DESIGN §2 trust model; AC-WEB-21 (UI states what the chain does and does not guarantee) | A, B | `docs/SRS.md`, `docs/SECURITY_DESIGN.md` (exist) | — | Report section | IN PROGRESS (documented) |

### B. Multiple Contracts and Inheritance

| ID | Requirement | Feature / AC IDs | Agent | Source files | Automated tests | Demo evidence | Status |
|---|---|---|---|---|---|---|---|
| B.1 | At least three purposeful contracts/modules | CONTRACT_DESIGN §1 (`EscrowGovernance`, `ProjectRegistry`, `MilestoneEscrow`, `DisputeResolver`); AC-GOV-01 | A | `packages/contracts/contracts/{governance,registry,escrow,disputes}/*.sol` + `base/GovernedModule.sol` | `deploy.smoke.test.ts`, `governance.test.ts`, `defence-in-depth.test.ts`; local deployment `packages/contracts/deployments/localhost.json` (D2); Sepolia addresses D6 | Deployment addresses (D2 local, D6 Sepolia) | IMPLEMENTED in D2 (TESTING, audit pending); Sepolia D6 |
| B.2 | Meaningful Solidity inheritance | CONTRACT_DESIGN §2 (`AccessControlDefaultAdminRules`, `Pausable` override, abstract `GovernedModule`, `ReentrancyGuardTransient`); ARCHITECTURE §7; DEC-C08 | A | `EscrowGovernance.sol`, `GovernedModule.sol`, `MilestoneEscrow.sol` (OZ `ReentrancyGuard` in D2, transient guard is D3 OPT-2; DEC-C17) | `governance.test.ts` (pause expiry boundary 7d-1 / 7d), `escrow.claims.test.ts` (re-entrancy) | Inheritance diagram | IMPLEMENTED in D2 (TESTING, audit pending) |
| B.3 | Documented contract interactions | CONTRACT_DESIGN §2.3 call graph, §5 signatures, §6 errors, §7 events, §8 wiring; AC-GOV-01 (write-once wiring) | A | `docs/CONTRACT_DESIGN.md`; interfaces `contracts/interfaces/*.sol` | `governance.test.ts` (write-once wiring), `access-control.negative.test.ts` (hooks), `deploy.smoke.test.ts` | Report diagrams | IMPLEMENTED in D2 (TESTING, audit pending) |

### C. Hybrid On-Chain/Off-Chain Design

| ID | Requirement | Feature / AC IDs | Agent | Source files | Automated tests | Demo evidence | Status |
|---|---|---|---|---|---|---|---|
| C.1 | At least one real off-chain component | IPFS/Pinata evidence (AC-IPFS-01..07; FR-40..44); Envio indexer (AC-IDX-01..13; FR-36..39); optional CRE (AC-L2-01..05) | B | `apps/web/src/app/api/ipfs/*` (planned D4); `services/indexer/*` (stub README exists; generated D4) | IPFS-T01..T20, IDX-T01..T31 (planned D4) | Upload + verify demo, GraphQL screenshots (planned D4/D5) | NOT STARTED |
| C.2 | Clear data placement | SRS §4; ARCHITECTURE §3 (on-chain / IPFS / indexer / browser table); ADR-021, ADR-023 | A, B | `docs/SRS.md`, `docs/ARCHITECTURE.md` (exist) | — | Report section | IN PROGRESS (documented) |
| C.3 | Trust and integrity analysis | SECURITY_DESIGN §2; ARCHITECTURE §5; AC-IPFS-03, -04; AC-IDX-08, -09 | A, B | docs (exist); verification code (planned D4) | IPFS-T08..T14, IDX-T26..T28 (planned D4) | Mismatch demo (planned D5) | IN PROGRESS (analysis written; no implementation) |
| C.4 | Failure-handling strategy | ARCHITECTURE §6; AC-IPFS-05; AC-IDX-12, -13; AC-WEB-04, -15; AC-E2E-07, -10 | B | docs (exist); web (planned D5) | WEB-T73..T76, E2E-T07, T10 (planned D5) | Degraded-mode demo (planned D5) | IN PROGRESS (strategy written; no implementation) |

### D. Gas Optimization

| ID | Requirement | Feature / AC IDs | Agent | Source files | Automated tests | Demo evidence | Status |
|---|---|---|---|---|---|---|---|
| D.1 | Baseline for at least three state-changing operations | AC-GAS-01; CONTRACT_DESIGN §9.1 (G-01..G-06, all 6 measured plus 9 extras); NFR-GAS-01; DEC-C29 | A | `packages/contracts/test/gas/benchmark.test.ts`; tag `gas-baseline` (git worktree) | `benchmark.test.ts` (deterministic, receipts) + `--gas-stats-json` | `packages/contracts/gas/baseline.json`; `docs/GAS_EVALUATION.md` §2 | TESTING (D3, audit pending) |
| D.2 | At least two justified optimizations | OPT-1 storage packing (DEC-C24), OPT-2 ReentrancyGuardTransient (DEC-C25); OPT-3 not applied, OPT-4 measured and rejected (DEC-C26) | A | `contracts/registry/ProjectRegistry.sol`, `contracts/escrow/MilestoneEscrow.sol`, `contracts/disputes/DisputeResolver.sol` | Full suite + `test/attacks/packing-bounds.test.ts`; ABI check `scripts/abi-snapshot.mjs` | `docs/GAS_EVALUATION.md` §3–§5; `gas/opt4-experiment.{json,patch}` | TESTING (D3, audit pending) |
| D.3 | Comparable before/after measurements | Same benchmark file, same compiler (0.8.38, prague, 200 runs, no viaIR) and network (EDR L1, chainId 31337, osaka); tags `gas-baseline` / `gas-optimized` (tag after audit) | A | `packages/contracts/gas/{baseline,optimized}.json`, `gas/abi-baseline.json` | `benchmark.test.ts` on both versions; determinism re-run | `docs/GAS_EVALUATION.md` §1–§2, §6 | TESTING (D3, audit pending) |
| D.4 | Documented trade-offs | Security/readability trade-off per technique; deployment-cost increase +3.94% | A | `docs/GAS_EVALUATION.md` §3, §6; `docs/DECISIONS.md` DEC-C24..C29 | `packing-bounds.test.ts` (bound proofs) | Gas sheet | TESTING (D3, audit pending) |

### E. Smart Contract Security

| ID | Requirement | Feature / AC IDs | Agent | Source files | Automated tests | Demo evidence | Status |
|---|---|---|---|---|---|---|---|
| E.1 | Threat model | Actors, assets, trust boundaries (diagram), access-control pathways, cross-contract authorization, STRIDE × OWASP table T-01..T-20, INV-01..19 accounting review, limitations L-01..L-12; AC-SEC-02 | A | `docs/THREAT_MODEL.md`; `docs/SECURITY_DESIGN.md` (v0.2) | `test/attacks/*` | Security package | TESTING (D3, audit pending) |
| E.2 | Relevant security controls | INV-01..INV-19; ReentrancyGuardTransient + CEI, pull payments, bounded pause, role separation, write-once wiring, bounded settlement; AC-ESC-04, AC-GOV-03; off-chain controls AC-WEB-20, AC-IPFS-01, -02, -04 (D4/D5) | A, B | `MilestoneEscrow.sol`, `GovernedModule.sol`, `EscrowGovernance.sol`, `DisputeResolver.sol`, `ProjectRegistry.sol` | `test/invariants/EscrowConservation.t.sol` (6 invariants, 512 runs × depth 750), `escrow.claims.test.ts`, `defence-in-depth.test.ts`; Slither `docs/security/slither-d3.txt` | Slither + invariant output (TEST_RESULTS D3) | CONTRACT CONTROLS TESTING (D3, audit pending); off-chain part D4/D5 |
| E.3 | Negative authorization tests | AC-SEC-01 (matrix of SRS §2.1); AC-E2E-09 | A, B | `packages/contracts/test/access-control.negative.test.ts`, `test/attacks/ATK-04.unauthorized.test.ts`, `ATK-08.admin-misuse.test.ts`; `apps/web/e2e` (planned D5) | matrix + ATK-04 (3) + ATK-08 (4) | Test output | CONTRACT LEVEL TESTING (D3, audit pending); E2E part D5 |
| E.4 | At least two project-specific attack or misuse scenarios | AC-SEC-02: ATK-01..10 (project-specific: ATK-02 dispute bypass and revoked-arbitrator fallback, ATK-03 arbitrator over-allocation, ATK-05 deadline race at t+RW, ATK-08, ATK-09, ATK-10) | A | `packages/contracts/test/attacks/ATK-01..10*.test.ts`, `contracts/test-helpers/{ReentrantClaimer,RejectingReceiver,ForgedModules,EscrowCEIHarness}.sol` | 34 attack tests + 2 packing-bound tests | Attack simulation output (TEST_RESULTS D3) | TESTING (D3, audit pending) |
| E.5 | No secrets in the repository | AC-D1-05; NFR-SEC-07; DEC-C11; AC-WEB-20 | A, B, Coordinator | `.gitignore`, `.env.example` files (exist) | Secret scan in CI (planned); coordinator's manual scan of untracked files at D1 found no 64-hex keys and no `.env` files | Scan output | IN PROGRESS |

### F. DApp Frontend

| ID | Requirement | Feature / AC IDs | Agent | Source files | Automated tests | Demo evidence | Status |
|---|---|---|---|---|---|---|---|
| F.1 | Usable web interface | AC-WEB-06..09, -13, -14, -15, -18, -19; ADR-001, -003, -022 | B | `apps/web/**` (scaffold and placeholder page exist; product UI planned D5) | WEB-T23..T69 (planned D5); lint/typecheck/build pass on the scaffold | Screenshots, axe report (planned D5) | IN PROGRESS (scaffold only) |
| F.2 | Wallet integration | AC-WEB-01..03; ADR-004 | B | `apps/web/src/lib/wagmi.ts`, providers (planned D5) | WEB-T01..T13, E2E-T06 (planned D5) | Screen recording (planned D5) | NOT STARTED |
| F.3 | Real transaction feedback | AC-WEB-04, -05; AC-E2E-07 | B | `apps/web/src/lib/tx/*` (planned D5) | WEB-T14..T22, E2E-T07 (planned D5) | Recording | NOT STARTED |
| F.4 | Role-dependent actions | AC-WEB-10..13, -16, -17; AC-E2E-02..05, -09 | B | `apps/web/src/lib/actions.ts` (planned D5) | WEB-T39..T64, E2E-T09 (planned D5) | Recording | NOT STARTED |
| F.5 | An off-chain feature | IPFS evidence upload and verification (AC-IPFS-01..07, UI in D5); indexer-backed history (AC-WEB-14, AC-IDX-07) | B | D4 routes and indexer, D5 UI (planned) | IPFS-T*, IDX-T*, WEB-T53..T56 (planned) | Demo | NOT STARTED |

### G. Testing and Deployment

| ID | Requirement | Feature / AC IDs | Agent | Source files | Automated tests | Demo evidence | Status |
|---|---|---|---|---|---|---|---|
| G.1 | Reproducible local/testnet configuration | AC-DEP-01; AC-IDX-10, -11; NFR-REP-01, NFR-WEB-06; ADR-001, -002, -026; DEC-C01, -02, -09, -11, -13 | A, B | `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.nvmrc`, `README.md`, `packages/contracts/hardhat.config.ts`, `packages/contracts/scripts/{deploy.ts,seed-local.ts,lib/*}`, `packages/contracts/deployments/localhost.json`, `packages/contracts/README.md` | `deploy.smoke.test.ts`; manual local run recorded in TEST_RESULTS D2; Sepolia smoke (planned D6) | Etherscan links (D6) | LOCAL DONE in D2 (TESTING, audit pending); Sepolia D6 Part A |
| G.2 | Automated normal, boundary and failure tests | NFR-TEST-01, -02; AC-MS-*, AC-DSP-*, AC-ESC-*; AC-WEB-*, AC-IDX-*, AC-E2E-* | A, B | `packages/contracts/test/**`, `apps/web/**/*.test.ts`, `services/indexer/test`, `apps/web/e2e` (planned) | Existing: web 2 Vitest tests; contracts 10 passing (toolchain smoke, one fuzz and one invariant at 256 runs); contract coverage of the smoke contract 100% | Coverage and CI reports (planned) | IN PROGRESS (smoke tests only) |
| G.3 | Demo instructions | README setup section; AC-E2E-13 (deployment smoke checklist); demo script (planned D6) | A, B | `README.md` (exists, scaffold-level) | — | Demo script and recording (D6) | IN PROGRESS |
| G.4 | No exposed private keys | AC-D1-05; NFR-SEC-07; AC-WEB-20; DEC-C11; ADR-028 | A, B | `.gitignore`, `.env.example` (exist) | Secret scan, bundle scan (planned) | Scan output | IN PROGRESS |
| G.5 | CI pipeline | AC-E2E-12 | B | `.github/workflows/ci.yml` (exists: web job via `pnpm --filter web …`, contracts job) | GitHub Actions run (not yet executed; no remote) | Green run link | IN PROGRESS |

### H. Work Distribution

| ID | Requirement | Feature / AC IDs | Agent | Source files | Automated tests | Demo evidence | Status |
|---|---|---|---|---|---|---|---|
| H.1 | Member-wise contribution matrix | D6 Part A contribution matrix; human members only, AI-assisted work clearly distinguished | Coordinator + human team | `docs/CONTRIBUTION_MATRIX.md` (template exists; names pending) | — | Matrix | NOT STARTED (pending team member names from the user) |
| H.2 | Task ownership | PROGRESS.md "assigned agent" fields describe AI-agent work only; human task ownership to be assigned by the team | Human team | `docs/PROGRESS.md` (exists) | — | — | NOT STARTED (pending team names) |
| H.3 | Commit, testing and demo evidence | Git history by author (no commits yet), `docs/TEST_RESULTS.md`, demo recording | Human team | git history (not started), `docs/TEST_RESULTS.md` (exists) | — | Commit log, demo | NOT STARTED |
| H.4 | Clear justification of work allocation | Contribution matrix narrative | Human team | planned D6 | — | — | NOT STARTED |

## 2. Required submission artifacts

| Artifact | Feature / doc IDs | Agent | Source files | Tests | Demo evidence | Status |
|---|---|---|---|---|---|---|
| Complete source-code repository (clean, documented, no secrets) | G.1, G.4, E.5 | A, B, Coordinator | Monorepo root (`git init` done; no commits yet) | CI, secret scan (planned) | Repository link | IN PROGRESS |
| Architecture package (diagrams, data placement, inheritance, sequences) | `docs/ARCHITECTURE.md`, `docs/CONTRACT_DESIGN.md`, `docs/SRS.md`, `docs/PROJECT_SCOPE.md` | A, B | docs (exist, drafts) | Coordinator review | PDF export (planned D6) | IN PROGRESS (D1 drafts; first audit failed, corrections applied, awaiting re-audit) |
| Gas-evaluation sheet (baseline vs optimized, method) | D.1..D.4 | A | `docs/GAS_EVALUATION.md`, `packages/contracts/gas/*.json` | `test/gas/benchmark.test.ts` | Table in the report | TESTING (D3, audit pending) |
| Security package (threat model, invariants, Slither, attack tests) | E.1..E.4 | A | `docs/THREAT_MODEL.md`, `docs/SECURITY_DESIGN.md` (v0.2), `docs/security/slither-d3.txt` | `test/attacks/*`, `test/invariants/*` | Report | TESTING (D3, audit pending) |
| Technical report | All | A, B, Coordinator | `docs/report/` (planned D6) | — | PDF | NOT STARTED |
| Live demonstration (Sepolia contracts, hosted frontend, hosted indexer, recorded run) | AC-E2E-13; AC-IDX-11; FR-46 | A, B | Deployment records (planned D6) | Smoke tests (planned D6) | Demo script and recording | NOT STARTED |
| Optional Level 2 demonstration (CRE simulation) | AC-L2-01..05 (D6 Part B) | A, B | `services/oracle` (stub README only) | L2-T* (planned) | Simulation transcript | NOT STARTED (optional) |

## 3. Level 1 feature groups (Part 2) → acceptance criteria

| # | Feature group | AC IDs (contract side, Agent A) | AC IDs (off-chain / UI, Agent B) | Deliverables | Status |
|---|---|---|---|---|---|
| 1 | Wallet Connection | — | AC-WEB-01, -02, -03, -04; AC-E2E-06, -07 | D5 | NOT STARTED |
| 2 | Escrow Agreement Management | AC-AGR-01..06, AC-GOV-01 | AC-WEB-07, -08, -09, -10; AC-E2E-02, -05 | D2, D5 | CONTRACT LEVEL DONE in D2 (TESTING, audit pending) (UI D5) |
| 3 | Milestone Management | AC-MS-01..05 | AC-WEB-09, -11; AC-E2E-02, -03, -05 | D2, D5 | CONTRACT LEVEL DONE in D2 (TESTING, audit pending) (UI D5) |
| 4 | Escrow Funding | AC-ESC-01, -02, AC-AGR-04, -05 | AC-WEB-10; AC-E2E-02, -05 | D2, D5 | CONTRACT LEVEL DONE in D2 (TESTING, audit pending) (UI D5) |
| 5 | Verification Without an Oracle (frontend explains authorized approval, not automatic verification) | AC-MS-02, -03, -04 (approve, reject, auto-approval); SRS §7.3 | AC-WEB-21, AC-WEB-11, -16; AC-E2E-03 | D2, D5 | CONTRACT LEVEL DONE in D2 (TESTING, audit pending); UI NOT STARTED (explanation copy specified in AC-WEB-21) |
| 6 | Payment Release | AC-MS-02, -04, AC-ESC-03, -04 | AC-WEB-12; AC-E2E-02 | D2, D5 | CONTRACT LEVEL DONE in D2 (TESTING, audit pending) (UI D5) |
| 7 | Dispute Management | AC-DSP-01..04, AC-MS-04, -05 | AC-WEB-13; AC-E2E-04, -05 | D2, D5 | CONTRACT LEVEL DONE in D2 (TESTING, audit pending) (UI D5) |
| 8 | Blockchain Event Indexing | AC-EVT-01 | AC-IDX-01..13; AC-WEB-14; AC-E2E-10 | D2 (events), D4 (indexer), D5 (UI) | EVENTS FROZEN v1.0 and checked against compiled ABIs in D2 (TESTING, audit pending); indexer NOT STARTED |
| 9 | Off-Chain Evidence Storage | AC-MS-01, AC-DSP-02 (commitments on-chain) | AC-IPFS-01..07; AC-WEB-09, -11, -13 | D4 (route, verification), D5 (UI) | NOT STARTED |
| 10 | Security and Testing | AC-SEC-01..03, AC-GOV-03, -04, AC-ESC-04, AC-GAS-01 | AC-WEB-20; AC-IPFS-01, -02, -04; AC-E2E-01, -09, -12 | D2, D3, D4, D5 | CONTRACT SIDE IMPLEMENTED in D2 (TESTING, audit pending) (Slither run, 100% line coverage); D3 deepens |

## 4. Coverage check

- Every AC area (GOV, AGR, MS, ESC, DSP, SEC, GAS, EVT, DEP, WEB, IDX, IPFS, E2E, L2) is mapped to at least one criterion or feature group above.
- No requirement is COMPLETED. Executed checks at the end of D1 are listed in `docs/TEST_RESULTS.md`.
- Known inconsistency in Agent A's section (not edited by Agent B): AC-DEP-01 lists "D4+ (Sepolia, as scheduled)"; under the master-prompt numbering Sepolia deployment is D6 Part A.
