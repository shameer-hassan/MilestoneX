# MilestoneX — Team Contributions

This document records the division of work and individual responsibilities
for the MilestoneX project.

## 1. Shameer Hassan (23i-2063)

**GitHub:** shameer-hassan

**Primary responsibility:** Off-chain backend and deployment.

**Owned package and components:**
- Envio indexer: `services/indexer/`
- IPFS upload, verification and nonce routes
- IPFS utilities: `lib/ipfs/`
- GraphQL client: `apps/web/src/graphql/`
- Sepolia deployment and hosting deployment

**Report sections:**
- §4.3 Off-chain components
- §4.5 Deployment
- §6 Security

**Demonstration responsibility:**
- Evidence upload to IPFS
- Evidence hash verification
- Indexer-driven transaction history

## 2. Aatif Ali Khan (23i-2120)

**GitHub:** AatifAli64

**Primary responsibility:** Smart contract development.

**Owned package and components:**
- All smart contracts in `packages/contracts/`
- Four core contracts
- GovernedModule and interfaces
- Contract tests
- Attack simulations
- Invariant testing
- Contract deployment scripts

**Report sections:**
- §3 Architecture
- §4.2 Smart contracts

**Demonstration responsibility:**
- Dispute workflow
- Arbitrator ruling
- Smart contract interaction walkthrough

## 3. Fahad Raza (22i-1768)

**GitHub:** Gh05tp1r4t3

**Primary responsibility:** Frontend development and end-to-end testing.

**Owned package and components:**
- Frontend pages and components in `apps/web/`
- Frontend hooks
- Wallet integration
- Transaction handling
- Admin portal
- Playwright end-to-end tests

**Additional responsibility:**
- Gas evaluation sheet

**Report sections:**
- §1 Problem
- §2 Use case
- §4.4 Frontend
- §5 Gas optimization
- §7 Test results

**Demonstration responsibility:**
- Complete user flow:
  Create → Fund → Submit → Approve → Claim

## 4. Contribution attribution

The responsibilities above describe the team's agreed division of work.
The original repository history was maintained through a shared development
workflow. This document provides a retrospective record of individual
responsibilities and should be read alongside the source code, tests,
deployment evidence, report and demonstration.

Individual Git commit authorship should only be attributed to the person
who actually authored the corresponding work.
