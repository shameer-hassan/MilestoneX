# MilestoneX — Project Scope

| Field | Value |
|---|---|
| Course project | Fall 2026 Blockchain Empowerment Project |
| Version | 0.1, 2026-11-26 |
| Owner | Agent B (with Agent A for contract scope); audited by the coordinator |

## 1. Purpose

MilestoneX is a general-purpose milestone escrow and indexing platform on Ethereum test networks. A funder locks test ETH in an agreement split into milestones. A recipient delivers off-chain evidence, whose hash is committed on-chain. An authorized approver approves or rejects. Funds are withdrawn by pull payment. A predefined arbitrator settles disputes. An Envio HyperIndex indexer exposes the full history through GraphQL, and a Next.js frontend lets each role operate the workflow.

The project demonstrates, for a university assessment, a hybrid on-chain/off-chain design: what must be on-chain (money, authorization, deadlines, commitments), what is off-chain (documents and evidence on IPFS) and what is derived (the index).

## 2. In scope

**Level 1 (required)**
- Four Solidity contracts (governance, registry, escrow, dispute resolver) with the state machines in `docs/SRS.md`.
- Hardhat 3 test suite, gas benchmarks with at least two optimizations, security analysis (Slither, invariant and attack tests).
- Next.js frontend: wallet connection, network handling, landing, dashboard, create agreement, agreement details, disputes, transaction history, all UI states, responsive and accessible layout.
- Evidence upload to IPFS via Pinata through a server route; hash commitment and integrity verification.
- Envio HyperIndex indexer for all events and GraphQL queries.
- Playwright end-to-end tests with funder, recipient, approver and arbitrator wallets.
- Local deployment, Sepolia deployment, Vercel frontend, hosted indexer.
- Documentation package: architecture, requirements and traceability, security design, gas report, technical report.

**Level 2 (optional, after Level 1 is complete)**
- A Chainlink CRE TypeScript workflow verifying that a GitHub PR merged and CI passed, delivering a report through KeystoneForwarder to a consumer approver contract. Minimum deliverable: local simulation. DON deployment only if Early Access is granted.

## 3. Out of scope

**MilestoneX is not a freelance marketplace.**

- **No freelance marketplace features:** no job listings, no profiles, no bidding or proposals, no reputation or ratings, no messaging or chat, no search for workers, no fees or platform revenue model.
- ERC-20 or other tokens (ETH only in v1).
- Upgradeable contracts or proxies.
- Mainnet deployment or any real funds. Test ETH only.
- KYC, identity verification, legal enforceability or fiat on/off-ramps.
- Automatic verification of real-world delivery or quality (Level 1 uses authorized human approval).
- Account management, email or push notifications, or any off-chain database of users.
- Mutual early termination and deadline extensions (listed as future work in the SRS).

## 4. Level 1 versus Level 2

| | Level 1 | Level 2 (optional) |
|---|---|---|
| Approval | A named human approver (EOA, multisig or any address) | A contract approver driven by a CRE workflow reading GitHub |
| Contracts | 4 core modules | Plus a small `CREApprover` consumer; core unchanged |
| Off-chain | IPFS evidence, Envio indexer, Next.js app | Plus `services/oracle` workflow |
| Dependency risk | Low | Chainlink Early Access for DON deployment; simulation only otherwise |
| Required for submission | Yes | No; never allowed to delay Level 1 |

## 5. The six deliverables

| # | Deliverable (master-prompt title) | Main content | Lead |
|---|---|---|---|
| D1 | Research, Requirements, Architecture & Foundation | Monorepo scaffold, research, SRS, contract and security design, architecture, acceptance criteria, traceability, decision log | A and B |
| D2 | Core Smart Contracts & Escrow Workflows (includes deployment scripts) | Four contracts, Hardhat 3 tests, local deployment, ABI and deployment export | A |
| D3 | Security, Threat Model & Gas Optimization | Threat model, Slither, invariant and attack tests, gas baseline and at least two optimizations, security report | A |
| D4 | Event Indexing & Off-Chain Evidence Integration | Envio config, schema, handlers, reorg handling; IPFS/Pinata upload route, CID/hash commitment, integrity verification, invalid-upload handling, no exposed keys | B |
| D5 | Complete Frontend & End-to-End Integration | Design system, all pages, wallet, contract reads/writes, Envio GraphQL in the UI, evidence submission UI, approvals, deposits/withdrawals, disputes, transaction notifications, responsive and accessible layout, Playwright E2E with funder, recipient and arbitrator wallets | B |
| D6 | Final Deployment, Documentation, Demo & Optional Level 2 | Part A: Sepolia deployment, frontend deployment, regressions, final documentation, contribution matrix. Part B (optional): Chainlink CRE | A and B, coordinator |

Optional Level 2 work is D6 Part B and starts only after D6 Part A. Status per deliverable is tracked in `docs/PROGRESS.md`; traceability to the assignment criteria in `docs/REQUIREMENTS_TRACEABILITY.md`.

## 6. Assumptions

- Test ETH is obtainable from a Sepolia faucet; Sepolia remains available during the project.
- The grader or audience can run Node 24 (≥ 22.15) and pnpm, or view the deployed demo.
- MetaMask (or another EIP-6963 injected wallet) is available for the live demo.
- Pinata free tier is sufficient for evidence uploads during development and demo.
- Participants manage their own keys; approvers and arbitrators are chosen by the parties.
- The requirement criteria A–H and the submission artefacts are taken from the master prompt, Part 12.

## 7. Constraints

| Constraint | Detail | Handling |
|---|---|---|
| University PDF not provided | The original assignment document was not supplied. Requirements are taken from the master prompt Part 12 (criteria A–H, submission artefacts). | Traceability document uses those; re-check against the PDF as soon as it is available |
| Docker not installed | Envio local development needs Docker or Podman, and on Windows runs inside WSL2 | Install Docker Desktop (WSL2 backend) or Podman in WSL2 before D4; mock-DB tests need no Docker; hosted Envio is the fallback (ADR-007) |
| CRE needs Early Access | Deploying a CRE workflow to a DON requires approval; the CLI's Windows support is unconfirmed | Simulation-first; use WSL2; request access early (ADR-008) |
| Test ETH only | Sepolia faucets limit supply | Small amounts; 10-minute minimum windows allow short live demos |
| Windows development machine | pnpm via npm global (corepack EPERM), WSL2 present | Documented in `context.md` and ADR-002 |
| Time | Fall 2026 course schedule | Level 2 is strictly optional |
| No secrets in the repository | Keys and tokens only in env or keystore | `.env*` ignored; CI scan; NFR-SEC-07 |
| Single viem version | Frontend and Hardhat toolbox must agree | pnpm catalog (ADR-009) |
