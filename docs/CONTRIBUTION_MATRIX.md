# Contribution matrix

Filled in by the team (names, IDs, areas). The evidence column must be completed by each member with their own commits, PRs and reviews. Rubric rule: AI-agent contributions must NOT count as student contributions; AI-assisted work is listed separately in section 3. Rubric criterion H (H.1 to H.4) stays NOT STARTED until names and evidence are supplied.

## 1. Members and areas (H.1, H.2)

| Member | Student ID | Areas owned (contracts / frontend / indexer / IPFS / tests / docs / deployment / demo) | Specific deliverables | Evidence (commits, PRs, files, test links) | Approx. share |
|---|---|---|---|---|---|
| Shameer Hassan | 23i-2063 | Off-chain backend: indexer, IPFS, deployment | Envio indexer (`services/indexer/`), IPFS nonce/upload/verify routes and `apps/web/src/lib/ipfs/`, GraphQL client (`apps/web/src/graphql/`), Sepolia and hosting deployment; **Security package**; report §4.3, §4.5, §6; demo: evidence upload and indexer history | `<to add: own commits / PRs / reviews>` | ≈ 1/3 (agreed) |
| Aatif Ali Khan | 23i-2120 | Smart contracts | All of `packages/contracts/` (four contracts, `GovernedModule`, interfaces, tests, attack simulations, invariants, deploy scripts); **Architecture package**; report §3, §4.2; demo: dispute and arbitrator ruling | `<to add: own commits / PRs / reviews>` | ≈ 1/3 (agreed) |
| Fahad Raza | 22i-1768 | Frontend and end-to-end tests | All of `apps/web/` pages, components, hooks, wallet/transaction handling, admin portal, Playwright E2E; **Gas evaluation sheet**; report §1, §2, §4.4, §5, §7; demo: full user flow | `<to add: own commits / PRs / reviews>` | ≈ 1/3 (agreed) |

Evidence hints (H.3): `git shortlog -sn --no-merges`, `git log --author="<name>" --stat`, PR and review links, the demo segment each member presents.

## 2. Work allocation justification (H.4)

The work is split into three complete, independent areas matching the three layers of the system: smart contracts (Aatif Ali Khan), off-chain backend (Shameer Hassan) and frontend (Fahad Raza). The layers communicate only through contract ABIs, contract events and HTTP routes, so each area can be built, tested and defended on its own. Each member also owns one assessment package (architecture: Aatif; security: Shameer; gas evaluation: Fahad), the matching sections of the technical report and one segment of the demo. Balance: the contracts are the most security-critical code; the off-chain backend has the most moving parts and carries the security package (its off-chain threats are Shameer's own code; contract threats are prepared together with Aatif); the frontend is the largest codebase and carries the gas sheet and the most report sections. Full justification: technical report §9 (`deliverable/04-technical-report/`).

## 3. AI-assisted work (NOT student contribution)

Produced with AI agents (Claude Code) under human direction. Listed for transparency; not counted toward any member's contribution. Members remain responsible for understanding and defending it.

| Area | AI-assisted work | Human involvement |
|---|---|---|
| Requirements and design docs (D1) | Drafts of SRS, architecture, security design, acceptance criteria | All three members (shared review) — responsible for review and defence |
| Smart contracts and tests (D2, D3) | Implementation, test suites, Slither and gas notes | Owner: Aatif Ali Khan — responsible for review and defence |
| Indexer and IPFS integration (D4) | Envio handlers, GraphQL client, IPFS routes | Owner: Shameer Hassan — responsible for review and defence |
| Frontend and E2E (D5) | UI, Playwright suite, CI job | Owner: Fahad Raza — responsible for review and defence |
| Deployment prep and docs (D6 Part A) | Vercel config, smoke tests, README, DEPLOYMENT, DEMO_SCRIPT | Owner: Shameer Hassan (deployment), Fahad Raza (frontend docs) — responsible for review and defence |
| Audits | Coordinator-agent audit records per deliverable (`docs/TEST_RESULTS.md`) | All three members — responsible for review and defence |
