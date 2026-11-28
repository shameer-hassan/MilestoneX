# MilestoneX — Software Requirements Specification (SRS)

| Field | Value |
|---|---|
| Project | MilestoneX — Milestone-Based Escrow & Indexing Platform |
| Course | Fall 2026 Blockchain Empowerment Project |
| Document owner | Agent A (contracts). Sections marked *(Agent B)* are owned by Agent B. |
| Version | 0.1 (D1 draft), 2026-11-26 |
| Related | `docs/CONTRACT_DESIGN.md`, `docs/SECURITY_DESIGN.md`, `docs/ACCEPTANCE_CRITERIA.md`, `docs/research/contracts-research.md` |
| Networks | Local Hardhat simulated L1 (`edr-simulated`), Ethereum Sepolia testnet (chainId 11155111). **Test ETH only.** |

---

## 1. Purpose and scope

MilestoneX is a **general-purpose milestone escrow**. A *funder* locks test ETH for an *agreement* that is split into *milestones*. Typical agreements cover:
- product delivery
- software milestones
- document approval
- service payments

The *recipient* submits off-chain evidence for each milestone and commits its hash on-chain. A designated *approver* approves or rejects it. Funds become claimable via pull-based withdrawal. Either party can escalate to a predefined *arbitrator* through a dispute. All lifecycle events are indexed by Envio HyperIndex for the frontend.

**Out of scope:**
- Job listings, profiles, bidding, reputation, messaging
- ERC-20 tokens (ETH only in v1)
- Upgradeability
- Mainnet deployment
- Automatic verification of real-world delivery

**Level 1 (this scope): authorized human approval.** The chain enforces *who* may approve and *when*. It does not judge *whether* the work is good.

**Level 2 (optional, later deliverable).** A Chainlink CRE workflow produces a report that a GitHub PR was merged and CI passed. A future `CREApprover` contract would consume it. Because `approver` is just an address, that contract can be set as an agreement's approver **without changing core contracts**.

### 1.1 Why a blockchain (criterion A)

| Need | Why a smart contract helps | Why a normal web app is weaker |
|---|---|---|
| Neutral custody of funds | Funds are locked in code that neither party nor the operator can move outside the rules (INV-13) | A platform-held bank/PSP balance requires trusting the operator |
| Enforceable, transparent rules | Transitions, deadlines and authorized roles are public, deterministic, and testable | Rules live in private server code and can change silently |
| Tamper-evident evidence trail | Hash commitments and events are timestamped and immutable | Database rows can be edited |
| Credible deadlines | Timeouts (auto-approval, refunds, arbitration fallback) execute permissionlessly | They depend on the operator running cron jobs honestly |
| Open indexing / auditability | Anyone can rebuild history from events (Envio) | Only the operator has the full history |

The blockchain does **not** remove the need to trust the approver's and arbitrator's judgement, or the truth of off-chain evidence. See SECURITY_DESIGN §2.

---

## 2. Actors and roles

| Actor | How assigned | Scope | Description |
|---|---|---|---|
| **Funder** | `msg.sender` of `createAgreement` | Per agreement | Creates terms, deposits ETH, may cancel before activation, may dispute a submission during review, reclaims expired milestones, claims refunds. |
| **Recipient** | Field `recipient` in the terms | Per agreement | Accepts or declines terms, submits evidence, resubmits after rejection, disputes rejections, claims payments. |
| **Approver** | Field `approver` in the terms | Per agreement | Approves or rejects submitted milestones within the review window. May be the funder, a third party, or (Level 2) a contract. |
| **Arbitrator** | Field `arbitrator` in the terms; must hold the global `ARBITRATOR_ROLE` at creation **and** at resolution | Per agreement + global registry | Resolves disputes before the arbitration deadline: pay the recipient, refund the funder, or split. |
| **Governance admin** | Holder of `DEFAULT_ADMIN_ROLE` in `EscrowGovernance` (single holder; two-step transfer with a delay) | Global | Grants/revokes roles, wires modules once, sweeps **surplus** ETH. Cannot touch user funds. |
| **Arbitrator manager** | `ARBITRATOR_MANAGER_ROLE` | Global | Adds/removes arbitrators (`ARBITRATOR_ROLE` admin). |
| **Pauser** | `PAUSER_ROLE` | Global | Emergency pause/unpause. The pause expires automatically and never blocks claims. |
| **Anyone** | Any address | Global | Triggers time-based transitions (review timeout, arbitration timeout, agreement expiry, cancellation-refund crediting) and reads state. |

**Role-separation rules** (enforced at `createAgreement`, BR-03):
- `funder ≠ recipient`
- `approver ≠ recipient`
- `arbitrator ∉ {funder, recipient, approver}`
- All addresses are non-zero.
- `approver == funder` **is allowed** (the common case).

Role-holder accounts may take part in agreements as ordinary parties. Global roles grant no rights over specific agreements except the arbitrator's, and only when that arbitrator is named in the agreement.

### 2.1 Permissions matrix

✔ = allowed when its preconditions hold; — = always reverts for that caller. "Contract" = the module that holds the function.

| Function (contract) | Funder | Recipient | Approver | Arbitrator (named) | Gov admin | Pauser | Arb. manager | Anyone | Paused? |
|---|---|---|---|---|---|---|---|---|---|
| `createAgreement` (Registry) | ✔ (becomes funder) | — | — | — | — | — | — | ✔ (becomes funder) | blocked |
| `acceptAgreement` (Registry) | — | ✔ | — | — | — | — | — | — | blocked |
| `cancelAgreement` (Registry) | ✔ pre-Active | ✔ pre-Active (decline) | — | — | — | — | — | — | blocked |
| `expireAgreement` (Registry) | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | blocked |
| `fund` (Escrow) | ✔ | — | — | — | — | — | — | — | blocked |
| `submitMilestone` (Escrow) | — | ✔ | — | — | — | — | — | — | blocked |
| `approveMilestone` (Escrow) | ✔ only if also approver | — | ✔ | — | — | — | — | — | blocked |
| `rejectMilestone` (Escrow) | ✔ only if also approver | — | ✔ | — | — | — | — | — | blocked |
| `approveAfterReviewTimeout` (Escrow) | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | blocked |
| `reclaimExpiredMilestone` (Escrow) | ✔ | — | — | — | — | — | — | — | blocked |
| `refundCancelledAgreement` (Escrow) | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | blocked |
| `claim` / `claimTo` (Escrow) | ✔ own balance | ✔ own balance | — (has none) | — | — | — | — | — | **never blocked** |
| `openDispute` (Resolver) | ✔ on Submitted, in review window | ✔ on Rejected, in dispute window | — | — | — | — | — | — | blocked |
| `submitDisputeEvidence` (Resolver) | ✔ | ✔ | — | — | — | — | — | — | blocked |
| `resolveDispute` (Resolver) | — | — | — | ✔ before arbitration deadline | — | — | — | — | blocked |
| `resolveByTimeout` (Resolver) | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | blocked |
| `pause` / `unpause` (Governance) | — | — | — | — | — | ✔ | — | — | n/a |
| grant/revoke `ARBITRATOR_ROLE` (Governance) | — | — | — | — | — | — | ✔ | — | n/a |
| grant/revoke `PAUSER_ROLE`, `ARBITRATOR_MANAGER_ROLE` (Governance) | — | — | — | — | ✔ | — | — | — | n/a |
| `setEscrow` (Registry), `setDisputeResolver` (Escrow) — once | — | — | — | — | ✔ | — | — | — | n/a |
| `sweepSurplus` (Escrow) | — | — | — | — | ✔ (surplus only) | — | — | — | n/a |
| `onEscrowFunded`, `markCompleted` (Registry) | only `MilestoneEscrow` contract | | | | | | | | |
| `markDisputed`, `settleDispute` (Escrow) | only `DisputeResolver` contract | | | | | | | | |

---

## 3. Business rules

| ID | Rule |
|---|---|
| BR-01 | An agreement has **1 to 20** milestones (`MAX_MILESTONES = 20`). Each milestone `amount > 0` and `≤ type(uint128).max`. |
| BR-02 | `totalAmount = Σ milestone.amount` is computed and stored at creation. Funding must be **exactly** `totalAmount` in a single `fund` call. Partial funding or overfunding reverts. |
| BR-03 | Role separation: see §2. `arbitrator` must hold `ARBITRATOR_ROLE` at creation. |
| BR-04 | `activationDeadline > block.timestamp`. Every `milestone.dueDate > activationDeadline`. Due dates need not be ordered, and milestones are independent (they may be delivered in parallel). |
| BR-05 | `reviewWindow`, `disputeWindow`, `arbitrationWindow` ∈ [`MIN_WINDOW` = 10 minutes, `MAX_WINDOW` = 90 days]. The 10-minute minimum allows live Sepolia demos; real deployments would raise it. |
| BR-06 | `timeoutRecipientBps ∈ [0, 10_000]`. This is the recipient's share if the arbitrator does not rule in time. Both parties agree to it as part of the terms. |
| BR-07 | Terms are **immutable** after creation. The recipient accepts by passing the `termsHash` returned at creation. A mismatch reverts, which binds acceptance to the exact terms the UI showed. |
| BR-08 | An agreement becomes **Active** only when it is both accepted and funded, and no later than `activationDeadline`. |
| BR-09 | Milestone work (submit/approve/reject/dispute) is possible only while the agreement is **Active**. |
| BR-10 | ETH leaves the system only through `claim`/`claimTo` by the account that was credited (pull pattern). Every credit records its cause (`CreditReason`). |
| BR-11 | Each milestone settles **exactly once**, into one of the terminal states `Approved`, `Resolved`, `Refunded`. |
| BR-12 | Hashes (`metadataHash`, `specHash`, `evidenceHash`, `reasonHash`, `rulingHash`) are 32-byte commitments to off-chain content. A zero hash is rejected where content is mandatory (evidence). URIs are emitted in events and never stored. |
| BR-13 | Time comparisons use `block.timestamp`. Window semantics are half-open: an action "within window W from t" is allowed iff `t ≤ now < t + W`. A timeout action is allowed iff `now ≥ t + W` (and the post-pause grace has passed, §7.6). Deadline actions: `submit` allowed iff `now ≤ dueDate`; expiry allowed iff `now > dueDate`. |

---

## 4. Data placement (on-chain vs off-chain) — criterion C

| Data | Location | Form | Reason |
|---|---|---|---|
| Party addresses, roles, amounts, deadlines, windows, bps | On-chain storage (Registry) | Plain values | Needed for enforcement |
| Agreement / milestone status, timestamps | On-chain storage (Registry/Escrow) | Enums, `uint64` | State-machine enforcement |
| Funded / credited / claimable balances, liabilities | On-chain storage (Escrow) | `uint256`/`uint128` | Fund conservation |
| Agreement document (scope, legal text, contact info) | Off-chain (IPFS or app storage) | `metadataHash` on-chain (event + storage) | Large, possibly private; the chain only needs integrity |
| Milestone specification | Off-chain | `specHash` on-chain | Same |
| Delivery evidence (files, links, photos, PR URLs) | Off-chain (IPFS) | `evidenceHash` stored, CID/URI **emitted** in event | Integrity + discoverability; storage cost |
| Rejection reasons, dispute statements, rulings | Off-chain | `reasonHash` / `rulingHash` + URI in events | Same |
| Personal data (names, emails, addresses) | **Never on-chain** | — | Privacy; public chain is permanent (NFR-SEC-06) |
| Indexed history, search, dashboards | Envio HyperIndex DB *(Agent B)* | Derived from events | Read performance; **non-authoritative**, so the chain wins on conflict |
| Level 2 CI/PR verification | Chainlink CRE (off-chain compute → on-chain report) | Report consumed by an approver contract | Later deliverable |

**Commitment convention (confirmed in D2, ADR-021/ADR-025):** every on-chain `*Hash` is `keccak256` of the exact bytes of the pinned JSON manifest, and every `*URI` is `ipfs://<manifest CID>`, emitted in events only (CONTRACT_DESIGN §7.1).

Sensitive evidence should be **encrypted before upload**. The on-chain hash then commits to the ciphertext, or to the plaintext if the parties prefer to prove content later. *(Agent B owns the frontend upload flow.)*

---

## 5. Agreement state machine (ProjectRegistry)

```mermaid
stateDiagram-v2
    [*] --> Proposed: createAgreement (funder)
    Proposed --> Accepted: acceptAgreement (recipient)
    Proposed --> Funded: fund (funder) [via Escrow → onEscrowFunded]
    Accepted --> Active: fund (funder)
    Funded --> Active: acceptAgreement (recipient)
    Proposed --> Cancelled: cancelAgreement (funder|recipient) / expireAgreement (anyone, now > activationDeadline)
    Accepted --> Cancelled: cancelAgreement (funder|recipient) / expireAgreement
    Funded --> Cancelled: cancelAgreement (funder|recipient) / expireAgreement
    Active --> Completed: last milestone reaches terminal state [Escrow → markCompleted]
    Completed --> [*]
    Cancelled --> [*]
```

Enum: `None(0), Proposed(1), Accepted(2), Funded(3), Active(4), Completed(5), Cancelled(6)`. `Funded` means "funded, awaiting acceptance".

| # | From → To | Function | Caller | Preconditions | Effects | Events |
|---|---|---|---|---|---|---|
| A1 | None → Proposed | `Registry.createAgreement` | anyone (= funder) | not paused; BR-01..BR-07 | store terms + milestones; `termsHash`; `agreementId = ++count` | `AgreementCreated`, `MilestoneDefined` × n |
| A2 | Proposed → Accepted | `Registry.acceptAgreement` | recipient | not paused; `now ≤ activationDeadline`; `termsHash` matches | status = Accepted | `AgreementAccepted` |
| A3 | Funded → Active | `Registry.acceptAgreement` | recipient | same as A2 | status = Active, `activatedAt = now` | `AgreementAccepted`, `AgreementActivated` |
| A4 | Proposed → Funded | `Escrow.fund` → `Registry.onEscrowFunded` | funder | not paused; `msg.value == totalAmount`; `now ≤ activationDeadline`; not funded before | Escrow: `funded = totalAmount`, `totalLiabilities += value`; Registry: status = Funded | `EscrowFunded` |
| A5 | Accepted → Active | `Escrow.fund` → `Registry.onEscrowFunded` | funder | same as A4 | as A4; status = Active, `activatedAt = now` | `EscrowFunded`, `AgreementActivated` |
| A6 | Proposed/Accepted/Funded → Cancelled | `Registry.cancelAgreement` | funder or recipient | not paused | status = Cancelled; reason = `FunderCancelled` / `RecipientDeclined` | `AgreementCancelled` |
| A7 | Proposed/Accepted/Funded → Cancelled | `Registry.expireAgreement` | anyone | not paused; `now > activationDeadline`; `now ≥ governance.timeoutsEnabledAt()` (§7.6) | status = Cancelled; reason = `ActivationExpired` | `AgreementCancelled` |
| A8 | Active → Completed | `Escrow.*` (any milestone-terminal transition) → `Registry.markCompleted` | Escrow contract | `settledCount == milestoneCount` | status = Completed | `AgreementCompleted` |
| — | Cancelled (funded) → refund credited | `Escrow.refundCancelledAgreement` | anyone | Registry status Cancelled; `funded > 0`; not refunded before | `claimable[id][funder] += funded`; `cancelRefunded = true` | `FundsCredited(reason=CancellationRefund)` |

Invalid transitions revert with `InvalidAgreementStatus(agreementId, current)`. Examples: accepting a Cancelled agreement, funding an Active one, cancelling an Active one.

**Active agreements cannot be cancelled unilaterally.** Exit paths for an Active agreement are per-milestone (§7). Mutual early termination is a possible future extension (FUT-01).

---

## 6. Milestone state machine (MilestoneEscrow)

```mermaid
stateDiagram-v2
    [*] --> Pending: agreement Active (default value)
    Pending --> Submitted: submitMilestone (recipient, now ≤ dueDate)
    Rejected --> Submitted: submitMilestone (recipient resubmits, now ≤ dueDate)
    Submitted --> Approved: approveMilestone (approver)
    Submitted --> Approved: approveAfterReviewTimeout (anyone, now ≥ submittedAt + reviewWindow)
    Submitted --> Rejected: rejectMilestone (approver, now < submittedAt + reviewWindow)
    Submitted --> Disputed: openDispute (funder, now < submittedAt + reviewWindow)
    Rejected --> Disputed: openDispute (recipient, now < rejectedAt + disputeWindow)
    Pending --> Refunded: reclaimExpiredMilestone (funder, now > dueDate)
    Rejected --> Refunded: reclaimExpiredMilestone (funder, now > dueDate AND now ≥ rejectedAt + disputeWindow)
    Disputed --> Resolved: resolveDispute (arbitrator) / resolveByTimeout (anyone)
    Approved --> [*]
    Resolved --> [*]
    Refunded --> [*]
```

Enum: `Pending(0), Submitted(1), Rejected(2), Approved(3), Disputed(4), Resolved(5), Refunded(6)`. `Pending` is the zero value, so no per-milestone initialisation write is needed. Terminal states: **Approved, Resolved, Refunded**.

Let `m.t` be the timestamp of the last status change (`submittedAt` for Submitted, `rejectedAt` for Rejected). `RW`, `DW`, `AW` are the review, dispute and arbitration windows. `G = governance.timeoutsEnabledAt()` (§7.6).

| # | From → To | Function | Caller | Preconditions (all also require: not paused, agreement Active, valid `milestoneId`) | Effects | Events |
|---|---|---|---|---|---|---|
| M1 | Pending → Submitted | `submitMilestone(id, mid, evidenceHash, evidenceURI)` | recipient | `now ≤ dueDate`; `evidenceHash ≠ 0` | `m.evidenceHash = h`, `m.t = now`, `m.submissionCount++` | `MilestoneSubmitted` |
| M2 | Rejected → Submitted | same | recipient | same | same | `MilestoneSubmitted` |
| M3 | Submitted → Approved | `approveMilestone(id, mid)` | approver | — | `claimable[recipient] += amount`; `released += amount`; `settledCount++`; maybe A8 | `MilestoneApproved(autoApproved=false)`, `FundsCredited(Approval)` |
| M4 | Submitted → Approved | `approveAfterReviewTimeout(id, mid)` | anyone | `now ≥ m.t + RW`; `now ≥ G` | same as M3 | `MilestoneApproved(autoApproved=true)`, `FundsCredited(ReviewTimeout)` |
| M5 | Submitted → Rejected | `rejectMilestone(id, mid, reasonHash, reasonURI)` | approver | `now < m.t + RW`; `reasonHash ≠ 0` | `m.t = now` | `MilestoneRejected` |
| M6 | Submitted → Disputed | `Resolver.openDispute` → `Escrow.markDisputed` | funder | `now < m.t + RW` | status = Disputed; dispute record created | `DisputeOpened` |
| M7 | Rejected → Disputed | `Resolver.openDispute` → `Escrow.markDisputed` | recipient | `now < m.t + DW` | same | `DisputeOpened` |
| M8 | Pending → Refunded | `reclaimExpiredMilestone(id, mid)` | funder | `now > dueDate`; `now ≥ G` | `claimable[funder] += amount`; `refunded += amount`; `settledCount++`; maybe A8 | `MilestoneRefunded`, `FundsCredited(DeadlineRefund)` |
| M9 | Rejected → Refunded | same | funder | `now > dueDate`; `now ≥ m.t + DW`; `now ≥ G` | same as M8 | same |
| M10 | Disputed → Resolved | `Resolver.resolveDispute` / `resolveByTimeout` → `Escrow.settleDispute` | arbitrator / anyone | see §7.4 | credit `toRecipient` and `toFunder` (sum == amount); `settledCount++`; maybe A8 | `DisputeResolved`, `MilestoneSettled`, `FundsCredited` × ≤2 |

Every other (state, function) pair reverts with `InvalidMilestoneStatus(agreementId, milestoneId, current)` or a more specific error (`ReviewWindowClosed`, `ReviewWindowOpen`, `DisputeWindowOpen`, `DeadlinePassed`, `DeadlineNotReached`, …).

---

## 7. Dispute, refund, deadline, cancellation and inactivity procedures

### 7.1 Before activation (no work should start)
| Situation | Procedure | Funds |
|---|---|---|
| Recipient never accepts | Funder `cancelAgreement` at any time, or anyone `expireAgreement` after `activationDeadline` | If funded: anyone calls `refundCancelledAgreement`, then the funder `claim`s |
| Funder never funds after acceptance | Recipient or funder `cancelAgreement`, or anyone `expireAgreement` after the deadline | No funds |
| Recipient rejects the terms | Recipient `cancelAgreement` (decline) | Refund as above if funded |

Rationale: before Active the recipient has no guarantee and is not expected to work. So either side can walk away, and the funder gets 100% back.

### 7.2 Recipient inactivity (no submission by due date)
After `dueDate` passes with the milestone still `Pending` (or `Rejected` with the dispute window over), the funder may reclaim that milestone's amount (M8/M9). Other milestones are unaffected.

### 7.3 Approver inactivity (recipient protection)
**Rule: silence after the review window counts as approval.** If a `Submitted` milestone gets no approve/reject/dispute within `reviewWindow`, **anyone** may call `approveAfterReviewTimeout` (M4).

Justification:
1. The funder chose the approver and agreed the window, so the approver's unresponsiveness is the funder side's risk.
2. Without this rule, an approver could freeze the recipient's earned funds forever.
3. The funder keeps a remedy: open a dispute during the review window (M6), which stops the auto-approval.
4. Deterministic boundaries prevent a race. Reject and funder-dispute are allowed only for `now < t+RW`; auto-approve only for `now ≥ t+RW`. Exactly one side can act at any instant.

Rejected alternative: "recipient may dispute after the window". This forces the recipient into arbitration (a cost) for the approver's failure and still depends on the arbitrator's availability.

### 7.4 Disputes
- **Who/when:** the funder on a `Submitted` milestone during the review window ("I disagree with the submission / approver is compromised"). The recipient on a `Rejected` milestone during the dispute window ("the rejection is unfair"). One dispute per milestone; after the ruling the milestone is terminal.
- **Evidence:** while `Open`, funder and recipient may call `submitDisputeEvidence(disputeId, hash, uri)` any number of times. The calls are event-only (plus a counter) and carry no fund effect.
- **Ruling:** before `openedAt + arbitrationWindow`, the agreement's arbitrator (who must still hold `ARBITRATOR_ROLE`) calls `resolveDispute(disputeId, recipientAmount, rulingHash, rulingURI)`. The amount must satisfy `0 ≤ recipientAmount ≤ milestone.amount`, and the funder receives `amount − recipientAmount`.
  - `recipientAmount == amount` → pay the recipient
  - `recipientAmount == 0` → refund the funder
  - anything else → split
- **Arbitrator silence:** at `now ≥ openedAt + AW` (and `≥ G`), **anyone** may call `resolveByTimeout`. The recipient gets `amount × timeoutRecipientBps / 10_000` (floor) and the funder gets the remainder. The bps value is a term both parties agreed to, so neither gains by stalling, and an inactive arbitrator cannot freeze funds.
- **Arbitrator removed** from `ARBITRATOR_ROLE` mid-dispute: they can no longer rule. The dispute falls back to the timeout split. This is the only effect admin actions can have on an existing agreement, and its outcome is bounded by the pre-agreed bps (SECURITY_DESIGN §8).
- **No bypass:** while `Disputed`, these calls revert:
  - `approveMilestone`, `rejectMilestone`, `approveAfterReviewTimeout`, `reclaimExpiredMilestone`, `submitMilestone`
  - `settleDispute` from anyone but the Resolver

### 7.5 Refund summary (funder)
| Cause | Function | Amount |
|---|---|---|
| Cancelled/expired before activation, after funding | `refundCancelledAgreement` | `totalAmount` |
| Milestone not delivered by due date | `reclaimExpiredMilestone` | milestone amount |
| Rejected milestone not disputed/resubmitted in time | `reclaimExpiredMilestone` | milestone amount |
| Arbitrator ruling / timeout split | `resolveDispute` / `resolveByTimeout` | `amount − recipientAmount` |

### 7.6 Pause interaction with deadlines
While paused, every time-based and milestone action is blocked (only `claim`/`claimTo` work). Deadlines keep running in wall-clock time. To stop a pause from silently causing auto-approvals, refunds or timeout splits that a party could not prevent:
- Every **timeout** action also requires `now ≥ timeoutsEnabledAt`, where `timeoutsEnabledAt = lastUnpauseTime + POST_PAUSE_GRACE` (1 day). Before any pause has happened it is 0.
- A pause **expires automatically** after `MAX_PAUSE_DURATION` (7 days). The pauser cannot re-pause until `PAUSE_COOLDOWN` (1 day) after the previous pause ended. Pausing therefore cannot freeze the protocol indefinitely.
- Known residual: actions with a *closing* window (reject, dispute, submit) may lose time during a pause. This is accepted and documented (SECURITY_DESIGN R-06).

---

## 8. Functional requirements

| ID | Requirement | Contract | Priority |
|---|---|---|---|
| FR-01 | Any account can create an agreement with 1–20 milestones, a recipient, an approver, an approved arbitrator, windows, a timeout split, and a metadata hash. The function returns `agreementId` and `termsHash`. | Registry | Must |
| FR-02 | Creation validates BR-01..BR-07 and reverts with a specific custom error per violation. | Registry | Must |
| FR-03 | The recipient can accept an agreement before `activationDeadline` by providing a matching `termsHash`. | Registry | Must |
| FR-04 | The funder can fund exactly `totalAmount` once, before `activationDeadline`, in state Proposed or Accepted. | Escrow | Must |
| FR-05 | The agreement becomes Active when both accepted and funded. | Registry/Escrow | Must |
| FR-06 | The funder or recipient can cancel a non-Active, non-terminal agreement. Anyone can expire it after `activationDeadline`. | Registry | Must |
| FR-07 | A funded cancelled agreement's full deposit is credited to the funder exactly once. | Escrow | Must |
| FR-08 | The recipient can submit (and resubmit after rejection) a milestone with a non-zero evidence hash and an optional URI, up to its due date. | Escrow | Must |
| FR-09 | The approver can approve a submitted milestone, crediting its amount to the recipient. | Escrow | Must |
| FR-10 | The approver can reject a submitted milestone within the review window, with a reason hash. | Escrow | Must |
| FR-11 | Anyone can finalize approval of a submitted milestone after the review window expires. | Escrow | Must |
| FR-12 | The funder can reclaim a milestone that is past its due date and was never (successfully) submitted, subject to §7.2. | Escrow | Must |
| FR-13 | The funder (on Submitted, in the review window) or the recipient (on Rejected, in the dispute window) can open a dispute with a reason hash. | Resolver/Escrow | Must |
| FR-14 | Funder and recipient can add dispute evidence commitments while the dispute is open. | Resolver | Should |
| FR-15 | The named, still-approved arbitrator can resolve an open dispute with any split `0..amount` before the arbitration deadline. | Resolver/Escrow | Must |
| FR-16 | Anyone can resolve a dispute by the pre-agreed timeout split after the arbitration deadline. | Resolver/Escrow | Must |
| FR-17 | Credited accounts can claim their per-agreement balance to themselves (`claim`) or to another address they choose (`claimTo`). | Escrow | Must |
| FR-18 | The agreement is marked Completed when all milestones are terminal. | Escrow/Registry | Must |
| FR-19 | The pauser can pause/unpause protocol actions except claims. The pause auto-expires; re-pausing is subject to a cooldown. | Governance | Must |
| FR-20 | The arbitrator manager can add/remove approved arbitrators. | Governance | Must |
| FR-21 | The admin can wire module addresses exactly once and can sweep only ETH in excess of liabilities. | Registry/Escrow | Must |
| FR-22 | Every state change emits an event with indexed `agreementId` (+ `milestoneId`/`disputeId` and actor where applicable) sufficient for Envio to rebuild full state without storage reads. | All | Must |
| FR-23 | View functions expose agreement terms, statuses, milestone states, balances, dispute records and protocol parameters for the frontend. | All | Must |
| FR-24 | (Level 2 readiness) No core change is needed for a contract approver. `approveMilestone` / `rejectMilestone` work identically when `approver` is a contract. | Escrow | Should |
| FR-25..FR-4x | *(Agent B: frontend, indexer, off-chain storage requirements)* | — | — |

## 9. Non-functional requirements

| ID | Category | Requirement |
|---|---|---|
| NFR-SEC-01 | Security | All financial invariants INV-01..INV-19 (SECURITY_DESIGN §3) hold under unit, negative, boundary and randomized-sequence tests. |
| NFR-SEC-02 | Security | No function allows any admin role to decrease a user's locked or claimable funds. |
| NFR-SEC-03 | Security | ETH transfers only in `claim`/`claimTo`/`sweepSurplus`, all `nonReentrant` + CEI. |
| NFR-SEC-04 | Security | No upgradeability, `delegatecall`, `selfdestruct`, or `tx.origin`. |
| NFR-SEC-05 | Security | Slither (0.11.6) run in D3. Every High/Medium finding is fixed or justified in writing. |
| NFR-SEC-06 | Privacy | No personal data on-chain. Only addresses, amounts, times and hashes. |
| NFR-SEC-07 | Secrets | No private keys, mnemonics or RPC keys in the repository. Use Hardhat keystore / env vars via `configVariable`; `.env*` is git-ignored. |
| NFR-REL-01 | Reliability | Every fund path is pull-based. No loop sends ETH. A failing recipient cannot block anyone else. |
| NFR-REL-02 | Liveness | Every non-terminal state has a permissionless or counterparty exit, so funds cannot be locked forever by one inactive party (§7). |
| NFR-GAS-01 | Gas | Gas for ≥ 3 state-changing operations is measured with `hardhat test --gas-stats-json`, at baseline and after ≥ 2 optimizations (D3). |
| NFR-GAS-02 | Gas | Loops are bounded (`MAX_MILESTONES = 20`). No unbounded iteration in any state-changing function. |
| NFR-TEST-01 | Testing | Automated tests cover the normal, boundary (window edges `t−1`, `t`, `t+1`) and failure paths of every transition in §5–§6, plus the negative-authorization matrix in §2.1. |
| NFR-TEST-02 | Testing | Line coverage ≥ 95% and statement coverage ≥ 95% on `contracts/` (excluding `test-helpers/`), via `hardhat test --coverage`. Hardhat 3.22's coverage report has no branch metric (verified in D1), so branch behaviour is instead covered by the explicit boundary/negative test lists in ACCEPTANCE_CRITERIA. |
| NFR-REP-01 | Reproducibility | Exact version pins (research §1). One command each for build, test, coverage, gas and deploy. Deployment addresses recorded per network. |
| NFR-MAINT-01 | Maintainability | NatSpec on all external functions. Custom errors only. Exact pragma `0.8.38`. |
| NFR-OBS-01 | Observability | Events carry no personal data. Indexed fields: `agreementId`, `milestoneId`, `disputeId`, and the primary actor. |

## 10. Assumptions and constraints
- ETH only, on test networks only. Amounts per milestone fit in `uint128`.
- Validator timestamp manipulation (a few seconds) is negligible compared with the minimum window (10 min).
- Parties manage their own keys. Loss of the approver key is mitigated by auto-approval, and loss of the arbitrator key by the timeout split.
- Indexer and frontend are untrusted conveniences. Users can always verify state on-chain.

## 11. Future extensions (not in scope)
- FUT-01: Mutual early termination of an Active agreement (both parties sign → remaining Pending milestones refunded).
- FUT-02: ERC-20 escrow (SafeERC20; fee-on-transfer tokens excluded).
- FUT-03: Level 2 `CREApprover` consuming a Chainlink CRE report (PR merged + CI green) as the agreement's approver.
- FUT-04: Deadline extensions by mutual consent.

---

## 12. Off-chain, frontend and indexer requirements *(Agent B)*

Added in D1 phase 2 (2026-11-26). The placeholder row `FR-25..FR-4x` in §8 is superseded by this section. Acceptance criteria are in `docs/ACCEPTANCE_CRITERIA.md` (areas `AC-WEB`, `AC-IDX`, `AC-IPFS`, `AC-E2E`, `AC-L2`). Architecture is in `docs/ARCHITECTURE.md`.

### 12.1 Functional requirements

| ID | Requirement | Component | Priority | Acceptance |
|---|---|---|---|---|
| FR-25 | The web app connects an injected wallet (MetaMask via EIP-6963) with persistent, SSR-safe connection state, and handles account change and disconnect without a reload. | apps/web | Must | AC-WEB-01, -02 |
| FR-26 | The web app supports exactly one configured chain (local 31337 or Sepolia 11155111), detects any other chain, disables writes, and offers to switch or add the chain. | apps/web | Must | AC-WEB-03 |
| FR-27 | Every write shows a transaction lifecycle (simulating, awaiting signature, pending, confirmed, rejected, reverted) and decodes custom errors from the contract ABI into user messages. | apps/web | Must | AC-WEB-04, -05 |
| FR-28 | The app provides pages: landing, dashboard, create agreement, agreement details, disputes (list and detail), and transaction history. | apps/web | Must | AC-WEB-06..-09, -13, -14 |
| FR-29 | The create-agreement form validates every business rule BR-01..BR-07 client-side with Zod and shows a review step including the computed total, and shows `termsHash` after creation. | apps/web | Must | AC-WEB-08 |
| FR-30 | The recipient can accept (bound to `termsHash`) and the funder can fund the exact total from the UI, with the amount read from the chain. | apps/web | Must | AC-WEB-10 |
| FR-31 | The UI offers each milestone, dispute, cancellation, refund and claim action only to the roles and in the states allowed by SRS §2.1, §5 and §6, and explains why an action is unavailable. The contract remains the authority. | apps/web | Must | AC-WEB-11, -12, -16 |
| FR-32 | The UI reflects pause and post-pause grace, keeps claims available while paused, and shows timeout availability times. | apps/web | Must | AC-WEB-17 |
| FR-33 | Every data view implements loading, empty, error, success, pending, disabled, unauthorized, not-found, wrong-network, disconnected, paused and indexer-stale states. | apps/web | Must | AC-WEB-15 |
| FR-34 | Layouts work from 320 px to 1440 px and meet WCAG 2.1 AA, including a darker muted-text token (`#6B5F56`) replacing `#82756B` for text. | apps/web | Must | AC-WEB-18, -19 |
| FR-35 | Configuration is validated at boot, and no secret (Pinata JWT, keys) can reach the client bundle. | apps/web | Must | AC-WEB-20 |
| FR-36 | An Envio HyperIndex indexer processes every event in CONTRACT_DESIGN §7 (Registry, Escrow, Resolver, and the Governance role/pause events), producing entities for agreements, milestones, evidence, credits, claims, disputes, arbitrators and protocol state. | services/indexer | Must | AC-IDX-01..-06 |
| FR-37 | The indexer exposes the GraphQL queries the frontend needs, with deterministic ordering and pagination. | services/indexer | Must | AC-IDX-07 |
| FR-38 | Indexer handlers are deterministic and idempotent; reorgs are handled by `rollback_on_reorg` and the UI marks recent data as not final. | services/indexer, apps/web | Must | AC-IDX-08, -09 |
| FR-39 | The frontend tolerates indexer lag (indexing badge, on-chain reads for the affected entity) and indexer outage (core flows work; bounded `getLogs` fallback). | apps/web | Must | AC-IDX-12, -13 |
| server-side route uploads evidence to IPFS through Pinata; the Pinata JWT is server-only; a wallet-signed message is required (no anonymous pinning); type, size (10 MB) and count (5) limits are enforced; rate limiting is applied. | apps/web (API route) | Must | AC-IPFS-01, -02 |
| FR-41 | The `evidenceHash`/`reasonHash`/`rulingHash`/`metadataHash`/`specHash` committed on-chain equals `keccak256` of the exact JSON manifest bytes pinned at the referenced CID, and the client verifies this before sending the transaction. | apps/web | Must | AC-IPFS-03, -07 |
| FR-42 | When displaying off-chain content the app re-fetches it, recomputes the hash, and shows Verified / Mismatch / Unverified; mismatching content is never rendered. | apps/web | Must | AC-IPFS-04 |
| FR-43 | Unavailable off-chain content never blocks contract actions; the UI shows the on-chain commitment and a warning. | apps/web | Must | AC-IPFS-05 |
| FR-44 | Personal data is never sent on-chain; the upload flow warns that public IPFS is public and offers optional client-side encryption. | apps/web | Should | AC-IPFS-06 |
| FR-45 | Playwright end-to-end tests drive the real UI with funder, recipient, approver and arbitrator wallets on a local Hardhat chain, covering the happy path, rejection, disputes, time-based outcomes, wrong network, wallet rejection, reverts, pause, authorization and degraded dependencies. | apps/web/e2e | Must | AC-E2E-01..-12 |
| FR-46 | The frontend is deployed to Vercel against Sepolia and a hosted Envio indexer, with a recorded smoke test. | deployment | Must | AC-E2E-13, AC-IDX-11 |
| FR-47 | (OPTIONAL, Level 2) A Chainlink CRE TypeScript workflow verifies a GitHub PR merge and CI status and delivers a report to a consumer contract that acts as the agreement's approver, validated through the KeystoneForwarder; simulation is mandatory, DON deployment depends on access. | services/oracle | Could | AC-L2-01..-05 |
| FR-48 | Public data is readable without a wallet: anyone can open an agreement link and view terms, state and verified evidence. | apps/web | Should | AC-WEB-06, -09 |
| FR-49 | The frontend explains that Level 1 verification is authorized human approval with timeout and dispute remedies, not automatic or oracle-based verification of real-world delivery. | apps/web | Must | AC-WEB-21 |

### 12.2 Non-functional requirements

| ID | Category | Requirement |
|---|---|---|
| NFR-WEB-01 | Trust | The indexer and frontend are untrusted views. Any value used to enable a write is re-read from the chain. Chain values win on conflict (SECURITY_DESIGN §2). |
| NFR-WEB-02 | Security | No secret reaches the client: bundle scan in CI; `PINATA_JWT` only in server env; no private keys anywhere in the repository (NFR-SEC-07). |
| NFR-WEB-03 | Type safety | TypeScript `strict`; ABIs imported as `as const`; viem only (no ethers.js); a single viem version through the pnpm catalog. |
| NFR-WEB-04 | Correctness | Wei amounts are `bigint` end to end; ETH input parsed with `parseEther`; never `Number`. |
| NFR-WEB-05 | Accessibility | WCAG 2.1 AA; text contrast ≥ 4.5:1 for normal text; axe-core reports zero serious or critical violations on key pages. |
| NFR-WEB-06 | Reproducibility | Clean clone to running local stack with documented commands; lockfile committed; Node ≥ 22.15 (pinned 24). |
| NFR-WEB-07 | Test | Unit tests (Vitest), indexer mock-DB tests, and Playwright E2E run in CI; the Pinata service is mocked in tests. |
| NFR-WEB-08 | Performance | Dashboard first meaningful state within 2 s on a warm local indexer; no polling faster than 1 s; backoff when the tab is hidden. (Target, to be measured in D5.) |
| NFR-WEB-09 | Privacy | No analytics or third-party trackers; no personal data stored beyond browser `localStorage` of transaction hashes. |
| NFR-WEB-10 | Observability | The indexer exposes health and latest indexed block; the frontend surfaces lag. |

### 12.3 Interface assumptions on contracts (to be confirmed by Agent A)

1. `evidenceHash` and the other commitments are opaque `bytes32` to the contracts. Their meaning (keccak256 of the manifest bytes) is a convention defined here, so the contracts do not need to change.
2. `deployments/<network>.json` provides addresses, ABIs and the start block (CONTRACT_DESIGN §8 step 9).
3. `evidenceURI`, `reasonURI` and `rulingURI` exist only in events; the frontend therefore depends on logs (indexer or `getLogs`) to discover them.
