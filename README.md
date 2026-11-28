# MilestoneX

![status](https://img.shields.io/badge/status-D1--D5%20audited%2C%20D6%20Part%20A%20testing-blue)

Milestone-based escrow and indexing DApp on Ethereum **Sepolia (test ETH only)**. Course project: do not use with real funds.

**Status.** D1 to D5 are audited. D6 Part A (deployment preparation, final docs) is in testing; the live Vercel deployment, the CI run URL and the contribution matrix names are pending the team (`docs/DEPLOYMENT.md`). D6 Part B (Chainlink CRE, optional) was **not done** by decision. See `docs/PROGRESS.md`.

## What it is

MilestoneX is a milestone-based escrow platform. A funder locks ETH in an agreement split into milestones; a recipient delivers off-chain evidence (stored on IPFS, its hash committed on-chain); a named approver approves or rejects; funds are withdrawn by the entitled party (pull payments); a predefined arbitrator settles disputes, with safe timeouts when someone goes silent. An Envio HyperIndex indexer exposes the history through GraphQL to the Next.js frontend.

MilestoneX is **not a freelance marketplace**; it is a general-purpose escrow: there are no job listings, profiles, bidding, ratings or messaging.

## Trust model in one paragraph

The smart contracts are the source of truth and the only component that holds or moves funds; they enforce who may act, when, and how much, and they are not upgradeable. The blockchain does not prove that work was actually delivered or is good: it proves who approved what, when, against which committed evidence hash. The indexer and the web app are untrusted convenience layers (every action re-reads the chain), IPFS content is authenticated by its on-chain hash (availability depends on pinning), and the approver and arbitrator are trusted for their judgement within bounded, time-limited powers. Details: `docs/SECURITY_DESIGN.md` section 2 and `docs/ARCHITECTURE.md` section 5.

## Architecture summary

```
Browser (Next.js 16 + wagmi/viem) --reads/writes--> Sepolia contracts (source of truth)
        |-- GraphQL reads --> Envio HyperIndex (hosted) --events--> Sepolia
        '-- /api/ipfs/* (server-only Pinata JWT) --> IPFS (hash committed on-chain)
```

Four non-upgradeable contracts: `EscrowGovernance` (roles, pause, admin delay), `ProjectRegistry` (agreement terms), `MilestoneEscrow` (funds and milestone lifecycle, pull payments), `DisputeResolver` (rulings and timeouts). Without the indexer the web app runs in a "limited view" that reads the chain directly. Details: `docs/ARCHITECTURE.md`.

## Monorepo layout

```
apps/web                 Next.js frontend, IPFS API routes, Vitest, Playwright (e2e/)
packages/contracts       Hardhat 3 + Solidity contracts, tests, deploy/verify/smoke scripts, deployments/
services/indexer         Envio HyperIndex (Sepolia)
services/oracle          Chainlink CRE (optional Level 2): NOT DONE, stub only
docs/                    requirements, design, deployment, demo, contribution matrix, tracking
.github/workflows        CI (install, lint, typecheck, unit, contracts, indexer, Playwright)
context.md               append-only project history
```

## Prerequisites

Node.js >= 22.15 (`.nvmrc` says 24), pnpm 12.23.0, MetaMask (or another EIP-6963 wallet). Docker/WSL2 only to run the Envio indexer locally.

## Quick start

```bash
pnpm install
cp apps/web/.env.example apps/web/.env.local   # fill values; never commit secrets
pnpm --filter web dev                           # http://localhost:3000
```

Without `NEXT_PUBLIC_INDEXER_GRAPHQL_URL` the app runs in limited view. `PINATA_JWT` is server-only (needed only for evidence upload). Full variable table: `docs/DEPLOYMENT.md`.

## Tests and checks

| Command | What it does |
|---|---|
| `pnpm lint` / `pnpm typecheck` | ESLint and TypeScript across workspaces |
| `pnpm --filter web test` | Vitest (web, GraphQL contract, IPFS routes) |
| `pnpm --filter @milestonex/contracts test` | Contract suite (about 5 min with invariants) |
| `pnpm --filter indexer test` | Envio mock-DB handler tests |
| `pnpm --filter web e2e` | Playwright against local Hardhat (run `pnpm --filter web e2e:install` once) |
| `pnpm --filter web e2e:smoke` | Read-only smoke against a deployed URL (`E2E_BASE_URL`); skips when unset |
| `pnpm --filter web check:indexer` | Read-only hosted indexer check (`INDEXER_URL`) |
| `pnpm --filter web build` then `pnpm --filter web scan:bundle` | Production build and client-bundle secret scan |

Observed results: `docs/TEST_RESULTS.md`.

## Deployment

Step by step (GitHub push, Vercel, post-deploy smoke, contracts): `docs/DEPLOYMENT.md`. Demo: `docs/DEMO_SCRIPT.md`. Contributions: `docs/CONTRIBUTION_MATRIX.md`.

## Sepolia addresses (chain 11155111, deploy block 12219987)

Source: `packages/contracts/deployments/sepolia.json`.

| Contract | Address |
|---|---|
| EscrowGovernance | `0xc929b861a2e0cffe8447887fd767fea1f5422e2c` |
| ProjectRegistry | `0x95f616403da0516c9a48b8e0868da6f9befacbf4` |
| MilestoneEscrow | `0xeab67b7e5bfd3285409c4231cd5e56dea7034773` |
| DisputeResolver | `0x2e2cf2a8c8558fa59ea79f46ecaf703a2c02d70d` |

Hosted indexer (GraphQL): `https://indexer.dev.hyperindex.xyz/ca076a1/v1/graphql`. Explorer: `https://sepolia.etherscan.io/address/<address>`.

## Known limitations

- Delivery truthfulness is not verified on-chain; approver and arbitrator honesty is assumed within bounded powers (`docs/THREAT_MODEL.md` section 9).
- No external audit or formal verification; Sepolia test ETH only.
- Evidence availability depends on IPFS pinning; content is authenticated by its on-chain hash.
- History "Amount" is only shown in chain-log fallback mode; dark mode and a client-side evidence encryption UI are not implemented.
- The hosted indexer is on Envio's Development plan (may be rate-limited or retired).
- Chainlink CRE (Level 2) is not done. Live Vercel deployment and CI run URL are pending the team.

## Documentation

`docs/PROJECT_SCOPE.md`, `SRS.md`, `CONTRACT_DESIGN.md`, `SECURITY_DESIGN.md`, `THREAT_MODEL.md`, `ARCHITECTURE.md`, `ACCEPTANCE_CRITERIA.md`, `REQUIREMENTS_TRACEABILITY.md`, `DECISIONS.md`, `PROGRESS.md`, `TEST_RESULTS.md`, `GAS_EVALUATION.md`, `DEPLOYMENT.md`, `DEMO_SCRIPT.md`, `CONTRIBUTION_MATRIX.md`.
