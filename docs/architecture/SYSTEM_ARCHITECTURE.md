# MilestoneX – System Architecture

## 1. Overview

MilestoneX is a blockchain-based milestone escrow platform designed to make project payments more transparent, secure, and accountable.

The platform allows users to create milestone-based agreements, deposit funds, submit evidence of completed work, review submissions, and release payments according to agreed conditions.

## 2. Main Components

### 2.1 Frontend Application
Location: apps/web/

The frontend provides the user interface for interacting with the platform.

Responsibilities:
- User-facing application pages
- Wallet connection and transaction handling
- Milestone and project workflows
- Evidence submission interfaces
- Administrative functionality

### 2.2 Smart Contracts
Location: packages/contracts/

The smart contracts implement the platform's on-chain business logic.

Responsibilities:
- Milestone escrow management
- Fund deposits and releases
- Agreement and project state management
- Dispute handling
- Arbitrator decisions
- Contract-level security checks

### 2.3 Off-chain Indexer
Location: services/indexer/

The Envio indexer processes blockchain events and makes relevant application data available for querying.

Responsibilities:
- Monitoring smart contract events
- Indexing milestone and escrow activity
- Maintaining queryable application history
- Supporting frontend data retrieval

### 2.4 IPFS Integration

IPFS is used for decentralized evidence storage.

Responsibilities:
- Uploading submitted evidence
- Retrieving stored evidence
- Verifying evidence using content identifiers or hashes
- Keeping large evidence files outside blockchain storage

## 3. High-Level Workflow

1. A user connects their wallet through the frontend.
2. A project or milestone agreement is created through the smart contracts.
3. Funds are deposited into escrow.
4. The responsible participant submits evidence of completed work.
5. Evidence is uploaded to IPFS and its reference is associated with the workflow.
6. The other participant reviews the submission.
7. Funds are released following approval or the applicable dispute-resolution process.
8. Blockchain events are indexed by Envio and made available to the frontend.

## 4. Technology Stack

- Blockchain: Ethereum-compatible network
- Test network: Sepolia
- Smart contracts: Solidity
- Frontend: Next.js / React
- Wallet integration: Web3 wallet connectivity
- Indexing: Envio
- Decentralized storage: IPFS
- Package management: pnpm

## 5. Security Considerations

- Smart contracts enforce escrow and payment conditions.
- Wallet signatures authorize blockchain transactions.
- Evidence references support content verification.
- Dispute resolution provides a mechanism for handling disagreements.
- Contract tests help validate expected behavior and security assumptions.

## 6. Architecture Summary

The frontend acts as the user interaction layer, smart contracts enforce on-chain rules, IPFS stores evidence, and the Envio indexer provides queryable blockchain activity.

Together, these components form the MilestoneX milestone-based escrow platform.
