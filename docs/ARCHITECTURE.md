# MilestoneX — Architecture

| Field | Value |
|---|---|
| Owner | Agent B (system, off-chain, integration). Contract internals are owned by Agent A and only summarised here. |
| Version | 0.1 (D1 design, 2026-11-26). Nothing described here except the monorepo scaffold exists yet. |
| Related | `docs/SRS.md`, `docs/CONTRACT_DESIGN.md`, `docs/SECURITY_DESIGN.md`, `docs/ACCEPTANCE_CRITERIA.md`, `docs/DECISIONS.md`, `docs/research/offchain-research.md` |

## 1. System context

```mermaid
flowchart LR
    subgraph People
      F[Funder]
      R[Recipient]
      AP[Approver]
      AR[Arbitrator]
    end
    W[MetaMask wallet<br/>EIP-1193 / EIP-6963]
    subgraph MilestoneX
      WEB[Web app<br/>Next.js on Vercel]
      API[Server route<br/>/api/ipfs/*]
      IDX[Envio HyperIndex<br/>+ Postgres + Hasura GraphQL]
      SC[(Smart contracts<br/>4 modules, Sepolia or local Hardhat)]
    end
    PIN[Pinata<br/>IPFS pinning + gateway]
    RPC[Ethereum RPC node]
    HS[HyperSync / RPC<br/>Envio data source]
    EXP[Block explorer<br/>Etherscan Sepolia]

    F & R & AP & AR --> WEB
    WEB <--> W
    W -- signed txs --> RPC
    RPC --- SC
    WEB -- reads --> RPC
    WEB -- GraphQL --> IDX
    HS -- logs --> IDX
    SC -. events .-> HS
    WEB -- upload, verify --> API
    API -- JWT server-only --> PIN
    WEB -- fetch by CID --> PIN
    WEB -. links .-> EXP
```

Level 2 (optional) adds a Chainlink DON and a consumer contract. See §10.

## 2. Component diagram

```mermaid
flowchart TB
    subgraph Browser
      UI[Pages and components<br/>shadcn/ui + Tailwind]
      FORM[React Hook Form + Zod<br/>term validation BR-01..07]
      WAGMI[Wagmi + Viem<br/>connector, simulate, write, receipts]
      TQ[TanStack Query<br/>cache, polling, invalidation]
      AA[availableActions<br/>pure role x state x time function]
      ERR[Error decoder<br/>ABI custom errors]
      VER[Evidence verifier<br/>keccak256 vs on-chain hash]
    end
    subgraph "Next.js server (Vercel)"
      UP[POST /api/ipfs/upload<br/>validate, pin]
      VF[GET /api/ipfs/verify<br/>gateway fetch, hash]
      ENV[env validation<br/>PINATA_JWT server-only]
    end
    subgraph "services/indexer (Envio)"
      CFG[config.yaml<br/>chains, contracts, rollback_on_reorg]
      HND[TypeScript handlers<br/>deterministic, idempotent]
      DB[(Postgres)]
      GQL[Hasura GraphQL]
      CFG --> HND --> DB --> GQL
    end
    subgraph "packages/contracts (Agent A)"
      GOV[EscrowGovernance]
      REG[ProjectRegistry]
      ESC[MilestoneEscrow<br/>only holder of ETH]
      RES[DisputeResolver]
      ABI[ABIs + deployments json]
    end
    UI --> FORM & AA & TQ
    TQ --> WAGMI
    WAGMI --> REG & ESC & RES & GOV
    TQ -- GraphQL --> GQL
    UI --> ERR
    ABI --> WAGMI & CFG & ERR
    UI --> VER
    VER --> VF
    UI --> UP
    REG & ESC & RES & GOV -. events .-> HND
```

Responsibilities:

| Component | Responsibility | Must not |
|---|---|---|
| Web app | UX, validation, transaction orchestration, verification of evidence | Hold keys or secrets; treat indexer data as authoritative for writes |
| `/api/ipfs/*` | Pin content with the Pinata JWT; fetch and hash content for verification | Expose the JWT; fetch arbitrary URLs (only the configured gateway and strict CIDs) |
| Indexer | Turn events into queryable entities and history | Make RPC reads that change results (non-deterministic); hold any write path |
| Contracts | Enforce rules and custody funds | Store files or personal data |

## 3. Data placement

| Data | On-chain | IPFS (Pinata) | Indexer DB | Browser |
|---|---|---|---|---|
| Parties, roles, amounts, deadlines, windows, bps | Storage (Registry) | — | Copy from events | Cached query results |
| Agreement and milestone status | Storage + events | — | Derived from events | Cached; recomputed from chain on write paths |
| Funded, released, refunded, claimable balances | Storage (Escrow) | — | `Credit`/`Claim` rows (derived) | Read from chain before claim |
| `termsHash` | Event + storage | — | Stored | Shown; recomputed for acceptance |
| Agreement description / spec documents | `metadataHash`, `specHash` (hash only) | Manifest + files | Hash and URI from events | Rendered after verification |
| Delivery evidence | `evidenceHash` stored; `evidenceURI` in event only | Manifest + files | Hash and URI (from event) | Verified on view |
| Rejection reasons, dispute statements, rulings | Hash in event (`reasonHash`, `rulingHash`) + URI in event | Manifest | Stored | Verified on view |
| Event history (timeline, history page) | Logs | — | `EventLog` entities | Last 20 tx hashes in `localStorage` (best effort) |
| Approved arbitrator list | `ARBITRATOR_ROLE` holders | — | `ArbitratorRole` | Used for the create form picker; validated on-chain |
| Personal data (names, emails, addresses) | Never | Only encrypted by the user, or not at all | Never | Never persisted |
| Secrets (Pinata JWT, deployer key, Envio token) | Never | — | Never | Never; server env only |
| Wallet connection state | — | — | — | Cookie (Wagmi SSR storage) |

## 4. Sequence diagrams

### 4.1 Create → accept → fund → submit evidence → approve → claim

```mermaid
sequenceDiagram
    autonumber
    actor F as Funder
    actor R as Recipient
    actor A as Approver
    participant UI as Web app
    participant API as /api/ipfs
    participant P as Pinata
    participant REG as ProjectRegistry
    participant ESC as MilestoneEscrow
    participant IDX as Indexer

    F->>UI: fill terms (Zod validates BR-01..07)
    UI->>API: upload agreement description (optional)
    API->>P: pin manifest (JWT server-side)
    P-->>API: CID
    API-->>UI: CID + keccak256(manifest)
    UI->>REG: createAgreement(params, milestones) [simulate then send]
    REG-->>UI: agreementId, termsHash (AgreementCreated)
    REG-->>IDX: AgreementCreated, MilestoneDefined x n
    F->>R: share link /agreements/{id}
    R->>UI: review terms (read from chain)
    R->>REG: acceptAgreement(id, termsHash)
    REG-->>IDX: AgreementAccepted
    F->>ESC: fund(id) with msg.value = totalAmount (read from chain)
    ESC->>REG: onEscrowFunded(id)
    REG-->>IDX: AgreementActivated
    ESC-->>IDX: EscrowFunded
    R->>UI: select evidence files
    UI->>API: upload evidence manifest
    API->>P: pin
    P-->>API: CID
    API-->>UI: CID + hash
    UI->>UI: recompute keccak256 locally, must equal server hash
    R->>ESC: submitMilestone(id, m, evidenceHash, ipfs://CID)
    ESC-->>IDX: MilestoneSubmitted
    A->>UI: open evidence
    UI->>API: verify(CID, expected hash from event)
    API->>P: fetch via gateway
    API-->>UI: Verified / Mismatch / Unavailable
    A->>ESC: approveMilestone(id, m)
    ESC-->>IDX: MilestoneApproved, FundsCredited
    Note over ESC: last milestone terminal => registry.markCompleted => AgreementCompleted
    R->>ESC: claim(id)
    ESC-->>R: ETH (pull payment), PaymentClaimed
    ESC-->>IDX: PaymentClaimed
```

### 4.2 Dispute → resolve

```mermaid
sequenceDiagram
    autonumber
    actor R as Recipient
    actor F as Funder
    actor AR as Arbitrator
    participant UI as Web app
    participant RES as DisputeResolver
    participant ESC as MilestoneEscrow
    participant IDX as Indexer

    Note over ESC: milestone Rejected, inside the dispute window
    R->>UI: write reason, upload manifest (IPFS)
    R->>RES: openDispute(id, m, reasonHash, reasonURI)
    RES->>ESC: markDisputed(id, m, opener)
    ESC-->>IDX: MilestoneDisputed
    RES-->>IDX: DisputeOpened
    F->>RES: submitDisputeEvidence(disputeId, hash, URI)
    R->>RES: submitDisputeEvidence(disputeId, hash, URI)
    RES-->>IDX: DisputeEvidenceSubmitted x n
    alt arbitrator rules before openedAt + arbitrationWindow
        AR->>UI: review verified evidence, choose recipientAmount
        AR->>RES: resolveDispute(disputeId, recipientAmount, rulingHash, rulingURI)
        RES->>ESC: settleDispute(id, m, toRecipient, toFunder, false)
    else arbitrator silent past deadline and post-pause grace passed
        UI->>RES: resolveByTimeout(disputeId) [anyone]
        RES->>ESC: settleDispute(id, m, amount*bps/10000, rest, true)
    end
    ESC-->>IDX: MilestoneSettled, FundsCredited x <=2, DisputeResolved
    R->>ESC: claim(id) / F->>ESC: claim(id)
```

### 4.3 IPFS upload and verify

```mermaid
sequenceDiagram
    autonumber
    participant U as User (browser)
    participant API as Next.js route
    participant P as Pinata
    participant C as Chain
    U->>U: (optional) encrypt files with Web Crypto AES-GCM
    U->>API: POST files (type, size, count validated)
    API->>API: sniff magic bytes, sanitize names, build manifest JSON
    API->>P: upload manifest + files (PINATA_JWT)
    P-->>API: manifest CID
    API-->>U: { cid, hash = keccak256(manifest bytes) }
    U->>U: hash locally, compare
    U->>C: tx with (hash, ipfs://cid)
    Note over C: chain stores hash, event carries URI
    U->>API: later: verify(cid, expectedHash from chain event)
    API->>P: GET gateway/ipfs/cid (timeout, size cap, host allow-list)
    P-->>API: bytes
    API->>API: keccak256(bytes) == expectedHash ?
    API-->>U: Verified | Mismatch (do not render) | Unavailable
```

## 5. Trust and integrity analysis

| Layer | Trusted for | Not trusted for | If it lies or fails |
|---|---|---|---|
| Smart contracts | Custody, authorization, state machine, deadlines | Truth of off-chain evidence, quality of delivery, approver/arbitrator fairness | Funds protected by invariants INV-01..19; code immutable |
| Chain RPC | Delivering canonical state and logs | Nothing beyond liveness | A wrong RPC could show false state: the wallet's own provider confirms the transaction; production uses a reputable RPC; users can verify on Etherscan |
| Indexer (Envio) | Fast queries, history, search | Anything that enables a write or moves value | UI shows stale or wrong list data at worst; every write re-reads from chain (XR-1); contract `termsHash` check defeats tampered terms |
| IPFS / Pinata | Availability of evidence while pinned | Integrity (verified by hash), privacy (public by default), permanence | Hash mismatch is detected and content not rendered; unavailable content never blocks financial actions |
| Web app / Vercel | Rendering, convenience | Authority | A malicious frontend could request harmful transactions: the wallet shows them; the contract's `termsHash` and exact-amount rules limit damage; the frontend is open source and the contracts can be used directly |
| Pinata JWT | Only server-side pinning | Must never be public | Compromise allows quota abuse and pin deletion, not fund theft; rotate the key |

Principles: (1) chain = source of truth; (2) indexer = query layer, rebuildable from logs by anyone; (3) off-chain documents are authenticated by on-chain hashes, so availability may fail but integrity cannot silently fail; (4) no component other than the contracts can move funds.

Known residual risks: evidence availability depends on pinning; approver/arbitrator honesty is a trust assumption (SECURITY_DESIGN §2); an RPC provider can censor reads; the upload route requires a wallet-signed message (ADR-028), so quota abuse is limited to signing addresses and further bounded by size and rate limits.

## 6. Failure-handling strategy

| Failure | Detection | User-visible behaviour | Recovery |
|---|---|---|---|
| RPC down or slow | viem request errors/timeouts | Error state with retry; reads fall back to a secondary public RPC if configured; writes blocked with explanation | Retry with backoff; the wallet may use its own RPC, so a send can still succeed: the app polls the receipt by hash |
| Indexer lag | Compare tx block to the indexer's latest block | "Indexing…" badge; affected entity read from chain; lists labelled "last updated at block N" | Poll with backoff; stop at 60 s with notice |
| Indexer unavailable | GraphQL errors/timeouts | Banner "limited view"; core flows continue; dashboard/history from bounded `getLogs` | Retry; hosted indexer fallback; rebuild from logs |
| Reorg | Envio rollback; UI marks the last `max_reorg_depth` blocks provisional | Provisional markers; history rows keyed by `(block, logIndex, txHash)` | Automatic re-indexing |
| IPFS gateway down / content unpinned | Fetch timeout or 404 | "Content currently unavailable" with on-chain commitment; retry; alternate gateway; re-pin instructions | Anyone with the file can re-pin; the hash proves it |
| Hash mismatch | keccak256 comparison | Loud warning, content not rendered | Escalate to dispute with the mismatch recorded |
| Pinata upload error | 4xx/5xx from SDK | Safe message, retry; transaction not sent | Retry, smaller files, check quota |
| Wallet rejection (4001) | Error code | "Transaction cancelled", form state preserved | User retries |
| Pending request already open (-32002) | Error code | "Check your wallet" | Resolve in the wallet |
| Wrong network | `chainId` mismatch | Banner, writes disabled, switch/add prompt | `wallet_switchEthereumChain` / `wallet_addEthereumChain` |
| Transaction reverted | Receipt `reverted` or simulation failure | Decoded custom error; hash link | Fix input or wait for the window |
| Transaction stuck/dropped | Receipt not found after timeout | "Still pending" with explorer link | User speeds up/cancels in wallet; app handles replacement |
| Stale cache after account switch | `accountsChanged` | Per-address query keys; immediate refetch | n/a |
| Protocol paused | `paused()` true | Banner; writes disabled except claim | Wait for unpause or auto-expiry (≤ 7 days) |

## 7. Inheritance versus composition (summary)

Full design and class diagram are in `docs/CONTRACT_DESIGN.md` §1–§2; this section only summarises for readers of the architecture.

- **Inheritance:** `EscrowGovernance` extends OpenZeppelin `AccessControlDefaultAdminRules` and `Pausable` (overriding `paused()` to add automatic expiry). `ProjectRegistry`, `MilestoneEscrow` and `DisputeResolver` extend an abstract `GovernedModule` that centralises the pause, role and timeout-grace checks. `MilestoneEscrow` also extends `ReentrancyGuardTransient`. Each contract implements its interface.
- **Composition:** modules reference one shared `EscrowGovernance` (single role registry and pause), the Escrow reads terms from the Registry, and the Resolver instructs the Escrow through write-once wired, authorized hooks. Only the Escrow holds ETH. The state-changing call graph is acyclic: Resolver → Escrow → Registry.
- **Consequence for off-chain code:** the frontend and indexer talk to four contract addresses, with ABIs from `packages/contracts`; events come from all four (CONTRACT_DESIGN §7).

## 8. Monorepo layout

Current state (D1) and planned additions. Deliverables use the master-prompt names: D1 Research, Requirements, Architecture & Foundation; D2 Core Smart Contracts & Escrow Workflows; D3 Security, Threat Model & Gas Optimization; D4 Event Indexing & Off-Chain Evidence Integration; D5 Complete Frontend & End-to-End Integration; D6 Final Deployment, Documentation, Demo & Optional Level 2.

```
.
├── apps/
│   └── web/                 Next.js 16 App Router, Tailwind v4, shadcn/ui (exists; placeholder page)
│       ├── src/app/         pages and layouts            (planned: routes per AC-WEB)
│       ├── src/lib/         utilities (format.ts exists)
│       ├── src/graphql/     typed queries                (planned, D5; schema in D4)
│       ├── src/app/api/ipfs/ nonce, upload and verify routes (D4); logic in src/lib/ipfs
│       └── e2e/             Playwright specs             (planned, D5)
├── packages/
│   └── contracts/           Hardhat 3 + Solidity (toolchain, interfaces, shared types exist; contracts planned D2)
├── services/
│   ├── indexer/             Envio HyperIndex v3          (D4: config.yaml, schema.graphql, src/lib + src/handlers, test/)
│   └── oracle/              Chainlink CRE workflow       (stub README; optional Level 2)
├── docs/                    SRS, CONTRACT_DESIGN, SECURITY_DESIGN, ARCHITECTURE, ACCEPTANCE_CRITERIA, ...
├── .github/workflows/ci.yml install, lint, typecheck, test, web build (web job and contracts job)
├── pnpm-workspace.yaml      apps/*, packages/*, services/* + shared catalog (viem)
├── context.md               append-only project history
└── README.md
```

Shared contract artefacts: `packages/contracts/deployments/<network>.json` (addresses, ABIs, start block) is the single source consumed by the web app and the indexer; no hand-copied addresses.

## 9. Deployment topology

| Environment | Chain | Contracts | Indexer | Frontend |
|---|---|---|---|---|
| Local | Hardhat node (31337) | Deployed by script | Envio in Docker/Podman inside WSL2 (RPC source), or mock-DB tests only | `next dev` |
| Sepolia | 11155111 | Deployed by Ignition; verified on Etherscan | Envio hosted (HyperSync) | Vercel (env vars incl. server-only `PINATA_JWT`) |

## 10. Level 2 — Chainlink CRE (OPTIONAL)

```mermaid
flowchart LR
    GH[GitHub REST API<br/>PR merged? CI checks green?] --> WF
    subgraph CRE
      WF[CRE workflow<br/>TypeScript, @chainlink/cre-sdk<br/>trigger: cron or HTTP]
      DON[Chainlink DON<br/>signs report]
      WF --> DON
    end
    DON -- "report + signatures" --> KF[KeystoneForwarder<br/>Sepolia]
    KF -- "onReport(metadata, report)" --> CA[CREApprover<br/>IReceiver + ERC165]
    CA -- "approveMilestone / rejectMilestone" --> ESC[MilestoneEscrow]
    SIM[cre workflow simulate<br/>MockKeystoneForwarder] -. dry run or --broadcast .-> CA
```

- **Consumer:** `CREApprover` is set as the agreement's `approver`, so core contracts are unchanged (SRS FR-24). It implements `IReceiver` and ERC165 and exposes `onReport(bytes metadata, bytes report)`.
- **Authentication chain:** the DON signs the report; `KeystoneForwarder` verifies the signatures; the consumer checks `msg.sender == forwarder` (never `address(0)`), and in production also the expected workflow id, owner and optional name (name check requires the owner check). Metadata is 64 bytes in production (62 logical bytes plus a `reportId`), so the consumer must not require length 62.
- **Replay protection:** the report carries a chain selector and a monotonic timestamp, because failed transmissions are not marked used by the forwarder.
- **Simulation vs DON:**

| | Simulation | DON deployment |
|---|---|---|
| Access | Open to everyone | Requires Early Access approval (`cre account access`); not guaranteed |
| Forwarder | `MockKeystoneForwarder` (Sepolia `0x15fC6ae953E024d975e77382eEeC56A9101f9F88`; re-verify) | `KeystoneForwarder` (Sepolia `0xF8344CFd5c43616a4366C34E3EEE75af79a74482`; re-verify) |
| Metadata | No workflow name/owner supplied: expected-id/author checks must be off | Full metadata: checks on |
| Broadcast | `--broadcast` sends a real tx; default is a dry run | Real |
| Tooling | Bun ≥ 1.2.21, `cre` CLI (use WSL2 here), throwaway `CRE_ETH_PRIVATE_KEY` | plus account and registry |

- **Plan:** deliver simulation (and optionally simulate with `--broadcast` to Sepolia) as the committed result; request DON access early; claim DON deployment only with evidence.
- **Trust:** this changes *who the approver is*, not the trust model: it proves "PR merged and CI passed" per GitHub's API at the time, not that the work is correct or that GitHub is truthful.

## D4 implementation notes (2026-11-27, Agent B)

- **Indexer location and shape:** `services/indexer` (Envio HyperIndex 3.17.1). Handler logic lives in plain functions (`src/lib/logic.ts`) behind thin `indexer.onEvent` registrations (`src/handlers`), so the logic is unit-tested without the Envio runtime (which does not run on native Windows). Config and ABIs are generated from `packages/contracts/deployments/<network>.json` by `scripts/gen-config.mjs` and committed, because Envio hosted builds from the repository. Indexed: 22 frozen events plus `RoleGranted`, `RoleRevoked`, `Paused`, `Unpaused`. Indexer status (latest block) comes from Envio's own `chain_metadata`.
- **Upload flow adds a nonce route:** `GET /api/ipfs/nonce?address=` issues a single-use 5-minute nonce and the message to sign (`personal_sign`); `POST /api/ipfs/upload` verifies it (viem `recoverMessageAddress`), validates, pins each file and then the manifest (fixed key order, no whitespace), and returns `{cid, uri, hash, size, manifest, files}`. The manifest text is returned so the client recomputes keccak256 itself and blocks the transaction on mismatch. `GET /api/ipfs/verify?uri=&hash=` returns `verified | mismatch | unavailable | invalid`.
- **Route config:** `export const runtime` is rejected by Next 16 with `cacheComponents`, so routes use the default Node.js runtime.
- **Residual risk:** the nonce store and rate limiters are in-memory per server instance. On serverless with several instances a nonce may be issued by one and consumed by another, so single-use is only guaranteed per instance. Production hardening: a shared KV (for example Vercel KV) behind the `NonceStore`/`RateLimiter` classes. Not needed for the demo with one instance.
- **Body size:** the route refuses `Content-Length` above 5 x 10 MB + 256 KB. Vercel limits function request bodies to about 4.5 MB, so larger files need the signed-upload-URL path (documented limit in AC-IPFS-01, not implemented in D4).
