# MilestoneX — Decision Log (ADR-style)

All entries dated 2026-11-26 (D1). Status "Accepted" means accepted by the project team for planning, not yet verified by a delivered artefact unless stated. Contract decisions (ADR-010 onward) are owned by Agent A and recorded here from `docs/CONTRACT_DESIGN.md`, `docs/SRS.md` and `docs/SECURITY_DESIGN.md`.

| ID | Decision (short) |
|---|---|
| ADR-001 | Stack versions |
| ADR-002 | pnpm installed via npm global |
| ADR-003 | shadcn/ui style `base-nova` |
| ADR-004 | Wagmi injected connector with EIP-6963 |
| ADR-005 | Pinata `pinata` SDK, server-side |
| ADR-006 | Playwright with a mock EIP-1193 provider |
| ADR-007 | Envio local via Docker + WSL2, hosted as fallback |
| ADR-008 | Simulation-first CRE |
| ADR-009 | Single viem version via pnpm catalog |
| ADR-010 | Four contracts plus `GovernedModule` base |
| ADR-011 | `AccessControlDefaultAdminRules` |
| ADR-012 | `ReentrancyGuardTransient` |
| ADR-013 | Pull payments |
| ADR-014 | Exact single-payment funding |
| ADR-015 | Half-open review windows with auto-approval |
| ADR-016 | Arbitrator timeout split |
| ADR-017 | Pause semantics |
| ADR-018 | D2 baseline, D3 gas optimizations |
| ADR-019 | OpenZeppelin 5.6.1, Solidity 0.8.38, `prague` |
| ADR-020 | Approved timing defaults |
| ADR-021 | Evidence commitment definition |
| ADR-022 | Darker muted-text token |
| ADR-023 | Indexer is a non-authoritative query layer |
| ADR-024..029 | Coordinator decisions on open questions (event freeze, hash convention, deployment export, labelled accounts, signed uploads, upload limits) |
| DEC-C01..C14 | Contracts toolchain decisions (Agent A, phase 2), below |
| DEC-C15..C23, PROC-01 | D2 implementation decisions (Agent A), process decision PROC-01, at the end |

---

## ADR-001 — Stack versions
- **Date:** 2026-11-26
- **Decision:** Node 24 (`.nvmrc`; `engines >=22.15.0`), pnpm 12.23.0, Next.js 16.4.6, React 19.3.0, Tailwind CSS 4.3.3, shadcn CLI 4.23.0, wagmi 3.7.11, viem 2.58.6 (workspace catalog), @tanstack/react-query 5.108.4, react-hook-form 7.92.0, zod 4.6.7, lucide-react 1.80.0, Vitest 5.1.2, TypeScript 5.9.3. Planned: `pinata` 2.7.0, `@playwright/test` 1.65.1, `envio` 3.17.1. Installed versions were read from the registry on 2026-11-26 and recorded in the lockfile.
- **Rationale:** Current stable lines; Envio requires Node ≥ 22.15, wagmi requires TypeScript ≥ 5.9.3 and viem 2.x.
- **Alternatives:** TypeScript 7.0.2 (exists on npm, rejected: tooling such as ESLint and Next targets 5.x and wagmi only states a floor); older Next 15.
- **Consequences:** Next 16 conventions differ from older docs (generated `AGENTS.md`; `LayoutProps` needs `next typegen`). Versions move quickly, so the lockfile is the pin.

## ADR-002 — pnpm installed via npm global
- **Decision:** Install pnpm with `npm i -g pnpm` and pin `packageManager: pnpm@12.23.0` in the root `package.json`.
- **Rationale:** `corepack enable pnpm` failed with `EPERM` writing `C:\Program Files\nodejs\pnpx` (no admin rights); the npm global install worked.
- **Alternatives:** Run an elevated shell for corepack; use npm workspaces; standalone pnpm script installer.
- **Consequences:** Contributors on Windows may hit the same EPERM and should use the same fallback. CI uses `pnpm/action-setup`, which reads `packageManager`.

## ADR-003 — shadcn/ui style `base-nova`
- **Decision:** Use the style chosen by `shadcn init -d` in CLI 4.23.0 (`base-nova`, components built on `@base-ui/react`, class helper from the `cn` package, which is maintained by shadcn).
- **Rationale:** It is the CLI default for the current version; keeps generated components consistent with future `shadcn add` calls.
- **Alternatives:** Radix-based style; hand-written components.
- **Consequences:** Component APIs follow Base UI, not Radix; the `cn` dependency replaces clsx + tailwind-merge. Palette is applied as CSS variables; dark theme removed (light only).

## ADR-004 — Wagmi `injected` connector with EIP-6963
- **Decision:** Use Wagmi's `injected()` connector (EIP-6963 discovery picks MetaMask) with `ssr: true` and cookie storage, plus `cookieToInitialState` in the root layout.
- **Rationale:** Requirement is MetaMask only; the injected connector avoids the extra MetaMask SDK dependency and works with the mock provider used for E2E tests.
- **Alternatives:** `metaMask()` connector (extra SDK, heavier), WalletConnect (out of scope).
- **Consequences:** Only injected wallets are supported; no mobile deep-link flow. Not yet verified against the wagmi v3 connector docs; to be confirmed when D5 starts.

## ADR-005 — Pinata `pinata` SDK, server-side
- **Decision:** Use the `pinata` package (not the legacy `@pinata/sdk`) inside Next.js route handlers; `PINATA_JWT` and `PINATA_GATEWAY` are server-only.
- **Rationale:** It is the maintained SDK; keeps the JWT off the client; supports signed upload URLs for files above the Next.js body limit.
- **Alternatives:** Client-side direct upload with a scoped key; web3.storage; self-hosted IPFS node.
- **Consequences:** Evidence depends on Pinata availability (documented risk). Route needs abuse controls (AC-IPFS-01).

## ADR-006 — Playwright with a mock EIP-1193 provider
- **Decision:** E2E tests inject a mock `window.ethereum` (via `addInitScript`) that signs with viem for the public Hardhat test accounts, against a local Hardhat node. Optional real-MetaMask smoke tests (dappwright or Synpress) only if time allows.
- **Rationale:** Deterministic and CI-friendly; avoids extension flakiness; supports multiple wallets by switching accounts.
- **Alternatives:** Synpress/dappwright as the main suite (high fidelity, slow, brittle); wagmi `mock` connector (bypasses the real connector path).
- **Consequences:** The real MetaMask UX is not covered by the main suite. The mock must implement the provider events used by the app (`accountsChanged`, `chainChanged`).

## ADR-007 — Envio local via Docker + WSL2; hosted Envio as fallback
- **Decision:** Run the indexer locally with Docker Desktop (WSL2 backend) or Podman inside WSL2; unit-test handlers with Envio's mock-DB framework (no Docker); use Envio's hosted service for Sepolia.
- **Rationale:** Envio docs require Docker or Podman for local runs and WSL on Windows; Docker is not installed on this machine, so the fallback keeps D4/D6 unblocked.
- **Alternatives:** The Graph/subgraph (rejected: course requires Envio); a custom indexer with viem (rejected: out of requirement).
- **Consequences:** Setup time is a D4 risk; local chain 31337 is RPC-only (not on HyperSync); reorg detection on RPC is best effort.

## ADR-008 — Simulation-first Chainlink CRE
- **Decision:** Treat `cre workflow simulate` as the committed Level 2 outcome; attempt `--broadcast` to Sepolia with the MockKeystoneForwarder; DON deployment only with approved Early Access.
- **Rationale:** DON deployment requires approval that is not guaranteed; simulation is unrestricted.
- **Alternatives:** Skip Level 2; build a custom off-chain oracle (rejected: weaker trust story).
- **Consequences:** Consumer must disable expected workflow id/author checks in simulation. Use WSL2 for the CLI (Windows support unconfirmed).

## ADR-009 — Single viem version via pnpm catalog
- **Decision:** Declare `viem` once in the `catalog:` section of `pnpm-workspace.yaml` (added by Agent A; currently 2.58.6) and reference it as `catalog:` from `apps/web` and `packages/contracts`.
- **Rationale:** Hardhat's viem toolbox and the frontend must share one viem to avoid duplicate types and subtle ABI-type mismatches. Agent A's research pinned 2.57.18 for the contracts package; the catalog supersedes it with the version actually installed.
- **Alternatives:** Independent pins in each package.
- **Consequences:** Upgrading viem is a one-line catalog change plus a full test run. `apps/web` now uses `catalog:` (done in the D1 audit corrections; verified in `apps/web/package.json`).

## ADR-010 — Four contracts plus `GovernedModule` base *(Agent A)*
- **Decision:** `EscrowGovernance`, `ProjectRegistry`, `MilestoneEscrow` (the only ETH holder), `DisputeResolver`, with abstract `GovernedModule` and interface files.
- **Rationale:** Least privilege for funds, separation of terms/money/adjudication, independent reasoning and tests; cost is cross-contract calls, measured in D3.
- **Alternatives:** Single monolith; proxy-based modular system (rejected: upgradeability risk).
- **Consequences:** Wiring is write-once; indexer and frontend must handle four addresses (CONTRACT_DESIGN §1, §8).

## ADR-011 — `AccessControlDefaultAdminRules` *(Agent A)*
- **Decision:** `EscrowGovernance` extends it: single admin, two-step delayed transfer; `ARBITRATOR_ROLE` administered by `ARBITRATOR_MANAGER_ROLE`.
- **Rationale:** Prevents accidental or instant admin takeover; the role registry doubles as the approved-arbitrator list.
- **Alternatives:** Plain `Ownable`/`AccessControl`.
- **Consequences:** Admin delay 0 locally and 1 day on Sepolia; role events come from OZ and must be indexed.

## ADR-012 — `ReentrancyGuardTransient` *(Agent A)*
- **Decision:** `MilestoneEscrow` uses the transient-storage guard (EIP-1153); the D2 baseline may use the storage-based guard for the gas comparison (OPT-2).
- **Rationale:** Cheaper lock; Sepolia supports it.
- **Alternatives:** Storage-based `ReentrancyGuard`.
- **Consequences:** Requires EIP-1153 networks.

## ADR-013 — Pull payments *(Agent A)*
- **Decision:** ETH leaves only through `claim`/`claimTo`/`sweepSurplus`; credits recorded per (agreement, account) with a `CreditReason`.
- **Rationale:** A failing recipient cannot block others; reentrancy surface is minimal.
- **Alternatives:** Push payment on approval.
- **Consequences:** Users need a second transaction to withdraw; frontend must show claimable balances.

## ADR-014 — Exact single-payment funding *(Agent A)*
- **Decision:** `fund` requires `msg.value == totalAmount` once; no partial or over-funding.
- **Rationale:** Simplifies INV-03 and removes underfunded-agreement states.
- **Alternatives:** Per-milestone funding or top-ups.
- **Consequences:** Funder must have the full amount; the UI reads the amount from the chain.

## ADR-015 — Half-open review windows with auto-approval *(Agent A)*
- **Decision:** An action "within window W from t" is allowed iff `t ≤ now < t + W`; timeout actions iff `now ≥ t + W`. Silence after the review window means approval (anyone may finalize).
- **Rationale:** Exactly one side can act at any instant; the recipient cannot be frozen by an inactive approver; the funder keeps a dispute remedy.
- **Alternatives:** Recipient disputes after the window.
- **Consequences:** The UI must show exact boundaries and use block time.

## ADR-016 — Arbitrator timeout split *(Agent A)*
- **Decision:** If the arbitrator does not rule by `openedAt + arbitrationWindow`, anyone may call `resolveByTimeout`: recipient gets `amount * timeoutRecipientBps / 10_000` (floor), the funder the remainder; bps is agreed in the terms.
- **Rationale:** No frozen funds; neither side gains by stalling.
- **Alternatives:** Full refund or full payout on timeout.
- **Consequences:** Revoking an arbitrator mid-dispute leads to the timeout path.

## ADR-017 — Pause semantics *(Agent A)*
- **Decision:** Pause blocks all actions except `claim`/`claimTo`; auto-expires after at most 7 days; re-pause blocked for 1 day after a pause ends; timeout actions blocked for 1 day after unpause (`timeoutsEnabledAt`).
- **Rationale:** Emergency stop without risk of permanent freeze or pause-induced unfair timeouts.
- **Alternatives:** Indefinite pause; pause blocking claims.
- **Consequences:** The UI must read `paused()` (includes expiry) and `timeoutsEnabledAt` on-chain; the indexer cannot infer expiry from events.

## ADR-018 — D2 baseline, D3 gas optimizations *(Agent A)*
- **Decision:** D2 ships a simple correct baseline layout and is git-tagged `gas-baseline`; D3 applies and measures OPT-1 (packing), OPT-2 (transient guard), OPT-3 (event-only commitments), evaluates OPT-4 (term caching), and tags `gas-optimized`.
- **Rationale:** Honest before/after numbers; ABI stable across both (external widths fixed).
- **Alternatives:** Optimize from the start.
- **Consequences:** Indexer and frontend need no change between baseline and optimized, because the ABI and events are stable. If OPT-3 removes `specHash` storage, the indexer must keep it from events.

## ADR-019 — OpenZeppelin 5.6.1, Solidity 0.8.38, `prague` *(Agent A)*
- **Decision:** `@openzeppelin/contracts` 5.6.1 (npm `latest`), `pragma solidity 0.8.38`, `evmVersion: prague`, optimizer 200 runs baseline.
- **Rationale:** 0.8.38 is the newest version with listed Hardhat coverage support; OZ 5.6.1 is the npm `latest` tag (5.7.0 is only on the `dev` tag).
- **Alternatives:** Solidity 0.8.39; OZ 5.7.0.
- **Consequences:** Revisit at D3 (open question Q1 in contracts research).

## ADR-020 — Approved timing defaults *(Agent A, approved by the coordinator)*
- **Decision:** Window minimum 10 minutes, maximum 90 days; maximum pause 7 days; pause cooldown 1 day; post-pause grace 1 day; admin transfer delay 1 day on Sepolia (0 locally).
- **Rationale:** 10-minute minimum allows live Sepolia demos; others bound governance power.
- **Alternatives:** Hour-level minimums.
- **Consequences:** Demo and E2E tests use short windows; real deployments would raise the minimum.

## ADR-021 — Evidence commitment definition *(Agent B, proposed; confirmation requested from Agent A)*
- **Decision:** Off-chain documents are JSON manifests; every `*Hash` committed on-chain is `keccak256` of the exact manifest bytes pinned on IPFS; the URI is `ipfs://<manifest CID>`. The client and the server both compute the hash and compare before the transaction.
- **Rationale:** A `bytes32` cannot hold a full CID, and keccak256 is native to the EVM and viem. The CID separately binds the bytes, so two independent integrity checks exist.
- **Alternatives:** Store the CID's sha256 digest as the commitment; store the CID string on-chain (costly).
- **Consequences:** The contracts treat hashes as opaque, so no contract change is needed (SRS §12.3).

## ADR-022 — Darker muted-text token *(Agent B)*
- **Decision:** Add `--mx-muted-text: #6B5F56` for text. Computed WCAG contrast: 5.83:1 on `#FAF8F5`, 6.18:1 on `#FFFFFF`, 5.33:1 on `#F5EDE3`. `#82756B` (4.21:1 on `#FAF8F5`) is limited to non-text decoration. `#B48A64` is never used alone for text or focus; focus ring uses `#5D4037`.
- **Rationale:** WCAG 2.1 AA requires 4.5:1 for normal text.
- **Alternatives:** Keep the original colour for large text only.
- **Consequences:** `apps/web/src/app/globals.css` still maps `--muted-foreground` to the old value; the change is scheduled with AC-WEB-19 (not made in this docs-only phase).

## ADR-023 — Indexer is a non-authoritative query layer *(Agent B)*
- **Decision:** All write preconditions and balances that enable actions are read from the chain; the indexer serves lists, history and search, and the UI degrades to chain reads and bounded `getLogs` when it is unavailable.
- **Rationale:** Matches SECURITY_DESIGN §2; keeps funds safe from indexer bugs or lag.
- **Alternatives:** Treat the indexer as authoritative (rejected).
- **Consequences:** More RPC calls from the frontend; extra fallback code and tests (AC-IDX-12, -13).

---

## Contracts toolchain decisions (Agent A, phase 2; recorded as DEC-C##)

| ID | Date | Decision | Rationale | Alternatives | Consequences |
|---|---|---|---|---|---|
| DEC-C01 | 2026-11-26 | `@openzeppelin/contracts` pinned to exactly 5.6.1 | npm `latest` is 5.6.1; 5.7.0 is published under the npm `dev` tag, and the modules we use are unchanged in 5.7.0 | 5.7.0 | Reproducible install; revisit if 5.7.x becomes `latest` |
| DEC-C02 | 2026-11-26 | solc 0.8.38 exact, `evmVersion: prague`, no viaIR, optimizer on with 200 runs | Hardhat coverage supports up to 0.8.38 (verified working); prague provides EIP-1153 transient storage | 0.8.39; viaIR; other run counts | OPT-6 in D3 may evaluate runs/viaIR; coverage must be re-run after any change |
| DEC-C03 | 2026-11-26 | D2 ships an intentionally unpacked baseline; D3 applies OPT-1..3 (packing, transient guard, event-only commitments) and evaluates OPT-4. Measured with `hardhat test --gas-stats-json` on git tags `gas-baseline` / `gas-optimized`, external ABI identical | Honest before/after numbers; indexer and frontend unaffected | Optimize from the start | Two tags to maintain; event-only commitments mean the indexer must keep `specHash` |
| DEC-C04 | 2026-11-26 | Review, dispute and arbitration windows of 10 minutes to 90 days, set per agreement; both parties consent at creation | Short minimum allows live demos; per-agreement flexibility | Global fixed windows | UI must show windows in human units; E2E uses short windows |
| DEC-C05 | 2026-11-26 | Approver inactivity: anyone may finalize approval after the review window. Windows are half-open: reject and funder-dispute only before the end, auto-approve from the end on | Recipient cannot be frozen; exactly one side can act at any instant | Recipient disputes after the window | UI must show exact boundaries from block time |
| DEC-C06 | 2026-11-26 | Arbitrator inactivity or revocation: after the deadline anyone applies the `timeoutRecipientBps` split agreed at creation (recipient rounded down, remainder to the funder) | No frozen funds; neither side gains by stalling | Full refund or full payout on timeout | Revocation mid-dispute leads to the timeout path |
| DEC-C07 | 2026-11-26 | Pause lasts at most 7 days with auto-expiry, 1-day re-pause cooldown, 1-day post-unpause grace for timeout actions; `claim`/`claimTo` are never paused | Emergency stop without permanent freeze or pause-induced unfair timeouts | Indefinite pause; pause blocking claims | UI reads `paused()` and `timeoutsEnabledAt()` on-chain; no event on expiry |
| DEC-C08 | 2026-11-26 | `AccessControlDefaultAdminRules` with a 1-day admin-transfer delay on Sepolia and 0 locally | Safe admin handover | Plain AccessControl/Ownable | Role events must be indexed |
| DEC-C09 | 2026-11-26 | Single viem 2.58.6 via the pnpm catalog (done; `apps/web` now uses `catalog:`) | One viem across contracts toolchain and frontend | Separate pins | Upgrade is one line plus full test run |
| DEC-C10 | 2026-11-26 | Hardhat 3 Solidity invariant tests (`invariant_*`, verified at 256 runs) plus TypeScript sequence tests | Native invariant support; sequence tests catch cross-contract flows | Foundry | Two test styles to maintain |
| DEC-C11 | 2026-11-26 | `SEPOLIA_RPC_URL` and `DEPLOYER_PRIVATE_KEY` only through Hardhat `configVariable` (keystore or env), resolved only when the sepolia network is used; `.env*` git-ignored | No secrets in the repository or config files | `.env` files read by dotenv | Local runs need no secrets |
| DEC-C12 | 2026-11-26 | Slither 0.11.6 runs on `hardhat build --no-tests` output | crytic-compile 0.4.2 does not map `project/test/...` source names | Run on the full build | Test sources are not analysed by Slither (they are test-only) |
| DEC-C13 | 2026-11-26 | Hardhat 3's simulated network is named `default`; `localhost` and `sepolia` are also defined | Hardhat 3 naming | Custom names | Scripts and docs must use these names |
| DEC-C14 | 2026-11-26 | (Coordinator decision) `allowBuilds: esbuild: false` in `pnpm-workspace.yaml`; pnpm's "hardhat skills" approval prompt left unapproved | esbuild's postinstall is not needed; build, test, coverage and typecheck verified without it | Approve the build script | `pnpm install` no longer fails with `ERR_PNPM_IGNORED_BUILDS` |

## Coordinator decisions on Agent B open questions (D1 audit #1)

## ADR-024 — Event list frozen in D2 *(coordinator)*
- **Date:** 2026-11-26
- **Decision:** Agent A freezes the event list (names, parameters, indexed fields) during D2, before the D4 indexer is generated.
- **Rationale:** Indexer schema and handlers depend on exact signatures.
- **Alternatives:** Freeze during D4.
- **Consequences:** Any later event change requires a documented change request and an indexer update.

## ADR-025 — Evidence hash convention confirmed in D2 *(coordinator)*
- **Date:** 2026-11-26
- **Decision:** Agent A confirms the ADR-021 convention (keccak256 of the manifest bytes, URI `ipfs://CID`) in D2 and records it in SRS/CONTRACT_DESIGN.
- **Rationale:** Single definition shared by contracts, route and verifier.
- **Alternatives:** Define only in the off-chain code.
- **Consequences:** ADR-021 stays "proposed" until that confirmation.

## ADR-026 — Deployment export file *(coordinator)*
- **Date:** 2026-11-26
- **Decision:** The D2 deploy script writes `packages/contracts/deployments/<network>.json` with addresses, ABIs, chainId and deploy block.
- **Rationale:** One source for the web app and indexer; no hand-copied addresses.
- **Alternatives:** Per-consumer config files.
- **Consequences:** The file must contain no secrets; the indexer `start_block` reads from it.

## ADR-027 — Demo accounts are labelled *(coordinator)*
- **Date:** 2026-11-26
- **Decision:** The deploy/seed script labels demo accounts (funder, recipient, approver, arbitrator) for the Playwright harness and demos.
- **Rationale:** Deterministic E2E and clear demos.
- **Alternatives:** Ad hoc accounts per test.
- **Consequences:** Only the public Hardhat dev keys are used locally.

## ADR-028 — Upload route requires a wallet-signed message *(coordinator)*
- **Date:** 2026-11-26
- **Decision:** `POST /api/ipfs/upload` requires a wallet-signed nonce/message (verified server-side with viem); there is no anonymous pinning. Size/type limits and rate limiting remain.
- **Rationale:** Protects the Pinata quota and ties uploads to an address.
- **Alternatives:** Optional signature (earlier proposal); IP rate limit only.
- **Consequences:** Upload UX needs one extra signature (no transaction, no gas); a short-lived server-side nonce store is needed; the E2E mock provider must support `personal_sign`. Supersedes the earlier "optional" wording, now updated in AC-IPFS-01 and FR-40.

## ADR-029 — Upload limits *(coordinator)*
- **Date:** 2026-11-26
- **Decision:** 10 MB per file and 5 files per submission.
- **Rationale:** Fits free-tier use and the evidence use case.
- **Alternatives:** Larger limits with TUS/signed URLs.
- **Consequences:** Files above 10 MB are rejected (413); constants live in one config file.

---

## D2 implementation decisions (Agent A, Opus 5.5, 2026-11-26)

## DEC-C15 — Event list FROZEN v1.0
- **Decision:** CONTRACT_DESIGN §7 is frozen as v1.0 and matches the compiled ABIs. The only change from D1: `DisputeEvidenceSubmitted(uint256 indexed disputeId, uint256 indexed agreementId, uint256 indexed milestoneId, address party, bytes32 evidenceHash, string evidenceURI)`.
- **Rationale:** Agent B's finding (a). The indexer can filter evidence by agreement/milestone without a join, and the ids come from dispute storage that is already loaded. Findings (b)–(e) need no ABI change (documented in §7).
- **Alternatives:** Keep `party` indexed (rejected: Solidity allows at most 3 indexed parameters); add a separate event (rejected: duplicate logs).
- **Consequences:** Implements ADR-024. Later changes need a change request and an indexer update.

## DEC-C16 — Commitment convention confirmed (closes ADR-021 / ADR-025)
- **Decision:** Every `bytes32` commitment is keccak256 of the exact pinned JSON manifest bytes, and the URI is `ipfs://<manifest CID>`, emitted only. The contracts enforce only `≠ 0` for evidence, reason, ruling and dispute evidence.
- **Rationale:** EVM-native hash, opaque to the contracts, two independent bindings (hash + CID).
- **Alternatives:** CID sha256 digest as the commitment; storing CIDs on-chain (cost).
- **Consequences:** ADR-021 is now Accepted. Recorded in CONTRACT_DESIGN §7.1 and SRS §4.

## DEC-C17 — D2 baseline uses storage-based `ReentrancyGuard`
- **Decision:** `MilestoneEscrow` inherits OZ `ReentrancyGuard` in D2. `ReentrancyGuardTransient` is D3's OPT-2.
- **Rationale:** DEC-C03 needs an honest "before" measurement. Both are equally safe.
- **Alternatives:** Ship the transient version in D2 (rejected: no baseline for OPT-2).
- **Consequences:** CONTRACT_DESIGN §2 diagram is annotated "D3 target".

## DEC-C18 — Deployment through a viem script (not Ignition)
- **Decision:** `scripts/lib/deploy.ts` deploys and wires the 4 contracts, reads back both one-time links, and returns tx hashes and blocks. `scripts/deploy.ts` writes `deployments/<network>.json`, and `scripts/seed-local.ts` labels accounts.
- **Rationale:** One code path, used by the CLI and by the deploy smoke test, records every deployment tx hash and block (ADR-026) and verifies wiring.
- **Alternatives:** Ignition module + journal parsing (more moving parts; deterministic resume is not needed for 4 contracts).
- **Consequences:** `ignition/modules/` stays empty. For Sepolia (D6) the same script runs with `--network sepolia`.

## DEC-C19 — `AgreementCreated` emitted from storage
- **Decision:** The 14-field `AgreementCreated` event is emitted by `_emitCreated(agreementId)`, which reads the stored record.
- **Rationale:** Emitting it from calldata hit "Stack too deep" under the legacy pipeline. DEC-C02 forbids viaIR in the baseline.
- **Alternatives:** viaIR (changes the baseline); splitting the event (changes the indexer contract).
- **Consequences:** A few extra SLOADs (warm) at creation; D3 may revisit.

## DEC-C20 — Small ABI additions beyond the D1 design
- **Decision:** Added errors `IMilestoneEscrow.InvalidAgreementStatus` (same selector as the Registry's), `IMilestoneEscrow.ModuleMismatch`, `IDisputeResolver.ModuleMismatch` and `IProjectRegistry.InvalidMilestoneId`. Added views `IProjectRegistry.getMilestoneSpecHash` and `ProjectRegistry.protocolLimits()`.
- **Rationale:** Precise revert reasons for `fund` and wiring; a stored `specHash` needs a getter; clients need the limits.
- **Alternatives:** Reuse unrelated errors.
- **Consequences:** Errors and views only. No event changed except DEC-C15.

## DEC-C21 — No separately declared total
- **Decision:** `totalAmount` is always computed as the sum of milestone amounts. A "sum mismatch" between a declared total and the milestones cannot exist by construction. A deposit different from the sum reverts `IncorrectFundingAmount`.
- **Rationale:** Removes a whole class of input-validation errors (INV-03).
- **Alternatives:** Declare a total and compare it with the sum.
- **Consequences:** Tests cover the funding-mismatch path instead.

## DEC-C22 — Test helpers are never deployed by scripts
- **Decision:** `CompilerSmoke`, `ContractParty` (configurable accept/reject/re-enter ETH receiver) and `ForceEtherSender` (SELFDESTRUCT force-send) live in `contracts/test-helpers/` and are deployed only by tests. The deploy smoke test asserts they are absent from the deployments JSON.
- **Rationale:** Keeps the production surface to 4 contracts.
- **Consequences:** Slither and coverage results should exclude `test-helpers/` in D3.


## DEC-C23 — D2 Slither triage and test-helper scope (2026-11-27, Agent A fresh instance)
- **Decision:** Slither 0.11.6 is run on the whole `contracts/` tree. Findings in `test-helpers/` (`arbitrary-send-eth`, `missing-zero-check`, `assembly`, `low-level-calls`, `reentrancy-benign`) are accepted because those contracts are test-only and never deployed by scripts (DEC-C22). Findings in production contracts (timestamp, `incorrect-equality` on `pausedAt == 0`, `uninitialized-local` for `total` and `reason`, `unused-return` on tuple reads, `reentrancy-benign`/`events` in `openDispute`, naming of constant getters, unused `GOVERNANCE_ADMIN_ROLE` in `DisputeResolver`) are justified in `docs/TEST_RESULTS.md` (D2 section); no contract change was needed.
- **Rationale:** No High or Medium finding exists in production code; the only High-severity detector hit is the test helper `ContractParty.execute`.
- **Alternatives:** Exclude `test-helpers/` from the Slither run (D3 may do this, per DEC-C22).
- **Consequences:** D3 re-runs Slither with the filter and records the delta.

## PROC-01 — Fresh subagent per task (2026-11-26, user-directed)
- **Decision:** To control token cost, each task is executed by a fresh subagent instance of the Agent A or Agent B role instead of resuming long-lived instances; the two-role limit, auditor-only coordinator, six gated deliverables and record-keeping are unchanged.
- **Rationale / deviation:** Deviation from master prompt section 5.1 "reuse the same two agents", made at the user's request.
- **Consequences:** Every fresh instance re-reads `context.md`, `docs/PROGRESS.md` and the design documents before working; records stay append-only.

## DEC-C24 — OPT-1 storage packing applied (D3, 2026-11-27, Agent A Opus 5.5 fresh instance)
- **Decision:** Pack `ProjectRegistry.Agreement` (16 → 7 slots) and `MilestoneTerms` (3 → 2), `MilestoneEscrow.AgreementAccount` (5 → 2) and `MilestoneState` (4 → 2), and `DisputeResolver.Dispute` (9 → 4), as in CONTRACT_DESIGN §4. Amounts become `uint128`, timestamps `uint64`, counters `uint8`/`uint32`. External ABI types are unchanged (`uint256` amounts); this is verified with `scripts/abi-snapshot.mjs`.
- **Bounds:** milestone amount and the running total are both ≤ `type(uint128).max`, checked in `createAgreement`. The total check is new. It reuses `InvalidMilestoneAmount(index)`, so the ABI is unchanged, and it refuses only agreements that could never be funded (> 3.4 × 10^38 wei). `funded`, `released` and `refunded` are ≤ `totalAmount`; `settledCount` ≤ 20; `milestoneId` < 20 (validated by the escrow before the resolver stores it). The timeout split multiplies `uint256(amount) × bps`, widened to avoid a `uint128` overflow.
- **Rationale:** Combined with OPT-2, every benchmarked operation dropped by between −4.63% (`acceptAgreement`, registry only) and −40.64% (`createAgreement`, 1 milestone). The 5-milestone lifecycle dropped −31.63% (docs/GAS_EVALUATION.md). OPT-1 accounts for all of the gain except 1,917 gas per guarded escrow call.
- **Consequences:** Deployment gas for the 4 contracts plus wiring rose by +3.94% (+253,473). Per contract: Registry +4.73%, Escrow +4.17%, Resolver +6.71%, from the larger runtime code that the masking/shifting needs (+361, +555 and +362 bytes). Tests: `test/attacks/packing-bounds.test.ts`. One new revert condition (total > `uint128`), documented as THREAT_MODEL L-12.

## DEC-C25 — OPT-2 `ReentrancyGuardTransient` applied (supersedes the D2 baseline choice in DEC-C17)
- **Decision:** `MilestoneEscrow` inherits OZ 5.6.1 `ReentrancyGuardTransient` instead of `ReentrancyGuard`. The modifier, the guarded entry points and the error `ReentrancyGuardReentrantCall` are unchanged.
- **Rationale:** `TSTORE`/`TLOAD` (EIP-1153) replace the storage lock writes. Measured alone, on the baseline layout, it saves exactly −1,917 gas on every guarded escrow call (fund, submit, approve, reject, auto-approve, reclaim, claim, markDisputed and settleDispute via the resolver) and 0 on registry-only calls (GAS_EVALUATION §4).
- **Consequences:** Requires an EIP-1153 chain (Ethereum mainnet and Sepolia: yes; some L2s: no; THREAT_MODEL L-10). The compiler warns about transient storage; for reentrancy guards that use is safe.

## DEC-C26 — OPT-3 not applied; OPT-4 measured and rejected
- **OPT-3 (event-only commitments):** URIs are already event-only in D2. Dropping the stored `specHash` and latest `evidenceHash` would change what `getMilestoneSpecHash` and `getMilestone().evidenceHash` return, which breaks ABI semantics. Not applied.
- **OPT-4 (cache terms in the escrow at `fund`):** implemented experimentally and measured (`gas/opt4-experiment.patch`, `gas/opt4-experiment.json`). It meets the necessary condition of CONTRACT_DESIGN §9 (net gain for 5 milestones: −51,722 gas, −3.16%). But it costs +25,742 (+3.78%) for a 1-milestone agreement, and `fund` costs +66,991. It also duplicates authorization-relevant state (funder, recipient, approver) inside the only ETH-holding contract, where a cache bug would misdirect credits. **Rejected:** the security and consistency cost outweighs a ≤3% gain. The coordinator may overturn this; the patch reproduces the measurement.

## DEC-C27 — Stateful fuzzing configuration raised above the defaults
- **Decision:** `hardhat.config.ts` sets `test.solidity.fuzz.runs = 1000` and `test.solidity.invariant = { runs: 512, depth: 750 }`. The EDR defaults are 256 runs and depth 500. The handler in `test/invariants/EscrowConservation.t.sol` drives fund, cancel+refund, submit, approve, reject, auto-approve, reclaim, dispute (both openers), rule (awards up to 2× the amount), timeout, claim, claimTo, warp, forced ETH and attacker calls.
- **Consequences:** The Solidity suite takes about 5 minutes (observed 5 min 3 s), and coverage runs take longer. A lighter profile can be added via `test.solidity.profiles` if CI time matters.

## DEC-C28 — D3 Slither scope and triage
- **Decision:** Slither 0.11.6 now runs with `--filter-paths "node_modules|test-helpers"`. The D3 optimized tree gives 33 results, identical (detector and description, line numbers normalised) to the same command on tag `gas-baseline` (33). The optimizations introduced no new finding. The D2 triage (DEC-C23) still applies to every result. Report: `docs/security/slither-d3.txt`.

## DEC-C29 — Gas benchmark method (D3)
- **Decision:** A dedicated deterministic test, `test/gas/benchmark.test.ts`, records `gasUsed` from receipts on fixed inputs: absolute timestamps, fixed amounts, URIs and hashes, a fresh deployment and one funded warm-up agreement. It also records deployment gas and runtime size. The same file runs unchanged on a `git worktree` of tag `gas-baseline` and on the optimized tree, together with `--gas-stats-json`. Raw outputs: `gas/baseline.json`, `gas/optimized.json`. The network is EDR `edr-simulated` L1, chainId 31337, hardfork osaka; the bytecode is compiled for `prague`. It is never measured under coverage.

## DEC-C30 � Sepolia deployment pulled forward from D6 to unblock hosted Envio for D4 (2026-11-27, Agent A fresh instance)
- **Decision:** Deploy the frozen D3 contracts to Ethereum Sepolia now and verify them on Etherscan, instead of in D6 Part A. The user has no Docker, so the D4 indexer runs on hosted Envio, which needs live Sepolia contracts. Deployer and admin are the throwaway test wallet (admin delay 86400 s, DEC-C08); no personas, no seed. Addresses and links are in `packages/contracts/README.md` and `deployments/sepolia.json` (deploy block 12219987).
- **Rationale:** Hosted indexing cannot target the local chain. Contracts are unchanged (no `.sol` edit).
- **Incident:** the first run created all 6 transactions correctly but the post-wiring read-back failed because the load-balanced public RPC served a stale read. The deploy was not repeated; `deployments/sepolia.json` was rebuilt from the on-chain transactions and the wiring was re-read successfully. `scripts/lib/deploy.ts` now retries the read-back for up to 20 s.
- **Consequences:** `hardhat.config.ts` loads the root `.env` (no override of real env vars) and adds Etherscan v2 verification; `scripts/verify-sepolia.ts` re-derives constructor args from the deployment file. D6 Part A still owns the frontend deploy, regressions and final docs. Cost about 0.0014 Sepolia ETH.

## ADR-030 - Admin portal in the web app, no contract change, permissions read on-chain (D6, 2026-11-27)
- **Decision:** Add `/admin` to the web app for approving and removing arbitrators (`grantRole`/`revokeRole` of `ARBITRATOR_ROLE`) and for the bounded pause (`pause`/`unpause`). The contracts are unchanged. Whether the connected wallet may write is decided only from on-chain `hasRole(ARBITRATOR_MANAGER_ROLE | PAUSER_ROLE, wallet)` (XR-1); the indexer only supplies the list and grant dates, and every listed address is re-verified with `isApprovedArbitrator`. Without the indexer the list is rebuilt from `RoleGranted/RoleRevoked` logs (CONTRACT_DESIGN section 7 note (d)). The contract still enforces every role.
- **Rationale:** On Sepolia the only way to approve an arbitrator was Etherscan `grantRole`, which is error prone for the demo. The role-admin hierarchy already allows the manager role to do this, so no new on-chain power is introduced.
- **Consequences:** Removing an arbitrator does not touch funds: `DisputeResolver.resolve` checks `isApprovedArbitrator` at ruling time, so an open dispute can no longer be ruled by a revoked arbitrator and falls back to the agreed timeout split after the deadline; new agreements cannot name them. The create wizard tells everyone to ask the platform admin; there is no admin link or nav item anywhere in the app UI.
- **Update (2026-11-27), password gate plus on-chain role:** `/admin` is a separate area outside the app shell with its own `/admin/login` (username and password). Credentials exist only as server env vars (`ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH` as salted scrypt, `ADMIN_SESSION_SECRET`); a correct login sets an httpOnly, SameSite=Strict, Secure (production) HMAC-SHA256-signed cookie valid for 8 hours. `src/proxy.ts` (the Next.js 16 name for middleware) and the admin layout both verify signature and expiry on the server; unset or malformed env locks the area. Failed logins wait a fixed delay and are counted per IP in memory (per instance on Vercel, so only a speed bump).
- **Why both:** the password only decides who may open the admin page and see it; it grants no chain power. Approving, removing and pausing still need the connected wallet to hold the on-chain role (`hasRole`, enforced by the contract), so a leaked password alone cannot change state, and a stolen wallet key alone does not give access to the admin UI. Neither layer replaces the other.
