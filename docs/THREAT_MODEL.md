# MilestoneX — Threat Model (D3)

| Field | Value |
|---|---|
| Owner | Agent A (Opus 5.5, fresh instance) |
| Version | 1.0 (D3, 2026-11-27) |
| Scope | Production contracts `EscrowGovernance`, `ProjectRegistry`, `MilestoneEscrow`, `DisputeResolver`, `GovernedModule` (packages/contracts/contracts, excluding `test-helpers/`) at the D3 optimized tree |
| Companion docs | `docs/SECURITY_DESIGN.md` (invariants INV-01..19, threats T-01..16, attack plan ATK-01..10), `docs/GAS_EVALUATION.md`, `docs/TEST_RESULTS.md` (D3) |
| Method | STRIDE per trust boundary, mapped to OWASP Smart Contract Top 10 (2026), then each threat linked to a control, an invariant and an automated test |

The off-chain parts (web app, Envio indexer, IPFS pinning) are **untrusted views** (SECURITY_DESIGN §2). They are covered here only where they could influence on-chain consent (T-12) or confidentiality (T-16). Their own threat model is Agent B's work in D4/D5.

---

## 1. Actors

| Actor | Trust | Capabilities on-chain |
|---|---|---|
| Funder | Untrusted, but owns the agreement's money | create, cancel (pre-Active), fund, reclaim expired milestones, dispute a Submitted milestone, claim refunds |
| Recipient | Untrusted | accept or decline, submit evidence, dispute a Rejected milestone, claim payments |
| Approver | Trusted **by the funder only** (funder picks it; may equal the funder) | approve or reject Submitted milestones inside the review window |
| Arbitrator | Semi-trusted: named in the terms **and** must hold `ARBITRATOR_ROLE` | rule on open disputes before the arbitration deadline, bounded by the disputed amount |
| Keeper / anyone | Untrusted | permissionless timeout actions (auto-approve, arbitration timeout, activation expiry, cancellation refund trigger) |
| Admin (`DEFAULT_ADMIN_ROLE`) | Trusted, bounded | one-time module wiring, `sweepSurplus` (surplus only), role administration, two-step admin transfer with delay |
| Pauser (`PAUSER_ROLE`) | Trusted, bounded | pause ≤ 7 days with a 1-day cooldown; cannot touch funds |
| Arbitrator manager | Trusted, bounded | grant or revoke `ARBITRATOR_ROLE` |
| External attacker | Hostile | any EOA or contract: malicious receivers (reentrancy, reverting `receive`), forged modules, forced ETH, front-running, griefing |
| Block producer | Semi-trusted | transaction ordering inside a block, timestamp drift of a few seconds |

## 2. Assets

| Asset | Where | Worst-case loss |
|---|---|---|
| A1 Escrowed ETH (locked) | `MilestoneEscrow` balance, `_accounts[a].funded − released − refunded` | Theft or permanent lock of user funds |
| A2 Credited balances | `claimable[a][account]` | Theft, double payment, blocked withdrawal |
| A3 Accounting integrity | `totalLiabilities`, `released`, `refunded`, `settledCount` | Insolvency (one user paid with another user's money) |
| A4 Lifecycle integrity | Agreement status (Registry), milestone status (Escrow), dispute status (Resolver) | Skipped dispute, double settlement, payment without approval |
| A5 Consent integrity | `termsHash`, immutable terms | Recipient bound to terms it never saw |
| A6 Evidence commitments | `evidenceHash` (latest), events with hashes and URIs | Repudiation of what was delivered |
| A7 Governance powers | Roles, pause state, wiring | Seizure, indefinite freeze |
| A8 Liveness | Windows and timeouts | Funds stuck because one party is silent |

## 3. Trust boundaries and data flow

```mermaid
flowchart LR
  subgraph OffChain["Untrusted off-chain (D4/D5)"]
    UI[Web app]:::untrusted
    IDX[Envio indexer]:::untrusted
    IPFS[(IPFS evidence)]:::untrusted
  end
  subgraph Users["External accounts (untrusted)"]
    F[Funder]:::user
    R[Recipient]:::user
    AP[Approver]:::user
    AR[Arbitrator]:::user
    K[Keeper / anyone]:::user
    X[Attacker contracts]:::hostile
  end
  subgraph Admin["Privileged, bounded"]
    AD[Admin / Pauser / Arbitrator manager]:::admin
  end
  subgraph Chain["MilestoneX contracts (trusted code)"]
    GOV[EscrowGovernance<br/>roles, pause]
    REG[ProjectRegistry<br/>terms, lifecycle]
    ESC[MilestoneEscrow<br/>ETH, accounting]
    RES[DisputeResolver<br/>disputes]
  end
  UI -- "signed tx (B1)" --> REG & ESC & RES
  F & R & AP & AR & K & X -- "tx (B1)" --> REG & ESC & RES
  AD -- "role-gated tx (B2)" --> GOV & REG & ESC
  RES -- "markDisputed / settleDispute (B3, onlyResolver)" --> ESC
  ESC -- "onEscrowFunded / markCompleted (B3, onlyEscrow)" --> REG
  REG & ESC & RES -- "view: paused, hasRole (B4)" --> GOV
  ESC -- "ETH via sendValue (B5)" --> F & R & X
  REG & ESC & RES -. "events (B6)" .-> IDX --> UI
  UI -. "hash only" .-> IPFS
  classDef untrusted fill:#f6e7d7,stroke:#a0522d
  classDef hostile fill:#f4c7c3,stroke:#b71c1c
  classDef user fill:#e8f0fe,stroke:#1a73e8
  classDef admin fill:#fff4ce,stroke:#b08900
```

| Boundary | Crossing | What is trusted on the far side | Enforcement |
|---|---|---|---|
| B1 | User transaction → module | Nothing: every argument and `msg.sender` is validated | Per-agreement role checks (`msg.sender ==`), status and window checks, non-zero commitments, exact `msg.value` |
| B2 | Admin transaction → module | The key holder, but only for bounded powers | OZ `AccessControlDefaultAdminRules`; `onlyGovernanceRole`; write-once wiring; 7-day pause cap |
| B3 | Module → module hook | Only the **wired** counterpart (immutable after wiring) | `onlyResolver`, `onlyEscrow`; the callee re-checks state and amounts (defence in depth) |
| B4 | Module → governance view | The governance contract (immutable reference) | `immutable governance`; views only |
| B5 | Escrow → ETH receiver | Nothing: the receiver may be malicious | Pull payments only; CEI; transient `nonReentrant` on every escrow entry point; per-account isolation |
| B6 | Events → indexer/UI | Nothing on-chain depends on off-chain data | The chain is authoritative (ADR-023); `termsHash` binds consent |

## 4. Access-control pathways

Every state-changing external function, who may call it, and the check that enforces it. "Anyone" means permissionless, but the outcome is fully determined by the rules (funds can only go to the agreement's own funder or recipient).

| Contract.function | Allowed caller | Enforcing check (error) | Pausable |
|---|---|---|---|
| `ProjectRegistry.createAgreement` | anyone (becomes funder) | BR-01..07 validation; arbitrator must hold `ARBITRATOR_ROLE` (`InvalidParticipants`, `ArbitratorNotApproved`, ...) | yes |
| `ProjectRegistry.acceptAgreement` | recipient | `msg.sender == recipient` (`NotAgreementParty`), `termsHash` (`TermsHashMismatch`) | yes |
| `ProjectRegistry.cancelAgreement` | funder or recipient, pre-Active | party check (`NotAgreementParty`), status (`InvalidAgreementStatus`) | yes |
| `ProjectRegistry.expireAgreement` | anyone, after activation deadline | deadline + post-pause grace | yes |
| `ProjectRegistry.onEscrowFunded`, `markCompleted` | wired escrow only | `onlyEscrow` (`CallerNotEscrow`, `EscrowNotSet`) | — |
| `ProjectRegistry.setEscrow` | admin, once | role + `== 0` + consistency (`EscrowAlreadySet`, `ModuleMismatch`) | — |
| `MilestoneEscrow.fund` | funder | `NotFunder`, exact amount, once (`AlreadyFunded`), deadline | yes |
| `MilestoneEscrow.refundCancelledAgreement` | anyone (credit always to funder) | `NotCancelled`, `NothingToRefund`, `AlreadyRefunded` | yes |
| `MilestoneEscrow.submitMilestone` | recipient | `NotRecipient`, status, due date | yes |
| `MilestoneEscrow.approveMilestone` / `rejectMilestone` | approver | `NotApprover`; reject only `< t+RW` | yes |
| `MilestoneEscrow.approveAfterReviewTimeout` | anyone, `≥ t+RW` | `ReviewWindowOpen`, post-pause grace | yes |
| `MilestoneEscrow.reclaimExpiredMilestone` | funder, after due date (and dispute window if Rejected) | `NotFunder`, `DeadlineNotReached`, `DisputeWindowOpen` | yes |
| `MilestoneEscrow.claim` / `claimTo` | the credited account itself | balance keyed by `msg.sender` (`NothingToClaim`) | **never** (INV-14) |
| `MilestoneEscrow.markDisputed` / `settleDispute` | wired resolver only | `onlyResolver` (`CallerNotResolver`, `ResolverNotSet`), `InvalidSettlement` | — |
| `MilestoneEscrow.setDisputeResolver` | admin, once | role + `== 0` + consistency (`ResolverAlreadySet`, `ModuleMismatch`) | — |
| `MilestoneEscrow.sweepSurplus` | admin | role; amount = `balance − totalLiabilities` (`NoSurplus`) | — |
| `DisputeResolver.openDispute` | funder (Submitted, in review) or recipient (Rejected, in dispute window) | `NotDisputeParty` + escrow re-check (`NotFunder`/`NotRecipient`, window errors) | yes |
| `DisputeResolver.submitDisputeEvidence` | funder or recipient | `NotDisputeParty`, `DisputeNotOpen` | yes |
| `DisputeResolver.resolveDispute` | named arbitrator still holding the role, before deadline | `NotArbitrator`, `ArbitratorNoLongerApproved`, `ArbitrationWindowClosed`, `RecipientAmountTooHigh` | yes |
| `DisputeResolver.resolveByTimeout` | anyone, after deadline | `ArbitrationWindowOpen`, post-pause grace | yes |
| `EscrowGovernance.pause` / `unpause` | pauser | OZ `onlyRole`, cooldown (`PauseCooldownActive`) | — |
| `EscrowGovernance` role management | admin / arbitrator manager | OZ role-admin hierarchy; admin transfer two-step with delay | — |

Tests: `test/access-control.negative.test.ts` (generated negative matrix, AC-SEC-01), `test/attacks/ATK-04.unauthorized.test.ts`, `test/attacks/ATK-08.admin-misuse.test.ts`.

## 5. Cross-contract authorization (who may call which hook)

| Hook | Only caller | Caller-side checks before the call | Callee-side re-checks | Test |
|---|---|---|---|---|
| `Registry.onEscrowFunded(a)` | `MilestoneEscrow` (wired) | funder, exact `msg.value`, deadline, not funded | status must be Proposed or Accepted | ATK-03 (ForgedEscrow), defence-in-depth |
| `Registry.markCompleted(a)` | `MilestoneEscrow` | `settledCount == milestoneCount` | status must be Active | ATK-03 (ForgedEscrow), defence-in-depth |
| `Escrow.markDisputed(a, m, opener)` | `DisputeResolver` (wired) | opener ∈ {funder, recipient}, non-zero reason | Active, milestone id, opener's right (Submitted → funder; Rejected → recipient), window | ATK-02, ATK-03 (ForgedResolver) |
| `Escrow.settleDispute(a, m, toR, toF, t)` | `DisputeResolver` | named + approved arbitrator, deadline, `toR ≤ amount` (or the bps formula) | Disputed, `toR ≤ amount ∧ toF == amount − toR` (`InvalidSettlement`) | ATK-03, defence-in-depth (impersonated resolver) |

The call graph is acyclic: Resolver → Escrow → Registry, and every module reads Governance. The Registry makes no outgoing calls. The Escrow's only untrusted outgoing call is the final `sendValue` in `_claim` and `sweepSurplus`. A forged module that copies the real module's getters still fails, because the hooks compare `msg.sender` with the stored wired address, not with getter results (ATK-03).

## 6. Threat table (STRIDE × OWASP Smart Contract Top 10)

Likelihood (L) and impact (I) use High, Medium and Low, rated **before** controls. Residual risk is the risk **after** the listed controls and tests. The OWASP column cites OWASP Smart Contract Top 10 **categories by name** (<https://scs.owasp.org/sctop10/>). Category numbering has changed between editions, so this document deliberately avoids SC numbers. Re-check the IDs against the current edition before quoting them.

| ID | STRIDE | OWASP | Threat | L | I | Controls | Invariants | Tests | Residual |
|---|---|---|---|---|---|---|---|---|---|
| T-01 | Elevation | Access control | Recipient approves its own milestone / role collusion at creation | M | H | `approver ≠ recipient`, arbitrator ∉ parties; `msg.sender == approver` | INV-07, INV-19 | ATK-04, access-control matrix | Low |
| T-02 | Tampering | Reentrancy | Reentrant double claim (same-function, cross-function, cross-contract, read-only) | M | H | CEI in `_claim` + `ReentrancyGuardTransient` on every escrow entry point | INV-12, INV-04 | ATK-01 (6 scenarios + mutation proof) | Low |
| T-03 | Tampering | Business logic | Dispute bypass: reclaim/approve/auto-approve a Disputed milestone | M | H | Status check `Disputed` only leaves via `settleDispute` | INV-09 | ATK-02 | Low |
| T-04 | Tampering | Business logic, arithmetic/rounding | Arbitrator over-allocation or cross-milestone/agreement award | M | H | `RecipientAmountTooHigh` in resolver + `InvalidSettlement` in escrow; per-milestone amount | INV-10 | ATK-03, packing-bounds, invariant `rule` with awards up to 2× | Low |
| T-05 | Spoofing | Access control | Forged module calls hooks (`settleDispute`, `onEscrowFunded`) | M | H | `onlyResolver` / `onlyEscrow` against the wired address; write-once wiring | INV-08 | ATK-03 (ForgedResolver, ForgedEscrow), ATK-08 | Low |
| T-06 | DoS | Business logic | Approver stalls forever | H | M | Auto-approval at `t+RW` | Liveness | ATK-05, milestones tests | Low |
| T-07 | DoS | Business logic | Arbitrator stalls or is revoked | M | M | Timeout split after the deadline; revoked arbitrator cannot rule | Liveness, INV-08 | ATK-02 (revoked fallback) | Low |
| T-08 | Tampering | Business logic | Deadline race at `t+RW` (front-running a last-second rejection / dispute) | M | M | Half-open windows: reject/dispute only `< t+RW`, auto-approve only `≥ t+RW` | INV-11 | ATK-05 (adjacent blocks and same-block, both orders) | Low (block producer chooses order only among valid txs) |
| T-09 | DoS | Unchecked external calls / DoS | Reverting recipient blocks the funder | M | M | Per-account pull; `claimTo`; atomic revert keeps balance | INV-16 | ATK-06 | Low |
| T-10 | Tampering | Business logic | Forced ETH breaks accounting | L | M | No balance-based accounting; surplus sweep only | INV-15 | ATK-07, invariant `forceEth` | Low |
| T-11 | Elevation | Access control, upgradeability | Admin drains, freezes, re-wires or upgrades | L | H | No upgrade path; write-once wiring; sweep ≤ surplus; pause ≤ 7 days, cooldown, claims never paused; admin transfer two-step + delay | INV-13, INV-14 | ATK-08 | Low–Medium (see L-03, L-04) |
| T-12 | Spoofing | Input validation | Stale or malicious UI shows other terms | M | H | `termsHash` checked in `acceptAgreement` | INV-18 | ATK-10 | Low |
| T-13 | Repudiation | — | Evidence swapped after submission | M | M | Hash committed in storage + event | — | escrow.milestones tests (event args) | Low (availability off-chain, L-06) |
| T-14 | DoS | Business logic | Griefing with many agreements / unbounded loops | M | L | No global loops; ≤ 20 milestones; per-agreement isolation | — | registry tests (`InvalidMilestoneCount`) | Low |
| T-15 | Spoofing | Input validation | Cross-deployment / cross-agreement `termsHash` replay | L | M | Hash includes chainId, registry, agreementId, funder | INV-18 | ATK-10 | Low |
| T-16 | Info. disclosure | — | Private evidence leaked through public URIs | M | M | Hash-only commitments; encryption guidance (Agent B) | — | — (off-chain) | Medium (outside contract control) |
| T-17 | Tampering | Integer overflow / arithmetic | Narrowed storage (OPT-1) truncates or overflows (e.g. `uint128 × bps`) | M | H | Bounds proven in code comments; total ≤ `uint128` enforced at creation; widened multiplication; checked arithmetic | INV-02, INV-10 | packing-bounds (uint128-max milestone through dispute + timeout), invariants | Low |
| T-18 | Tampering | Business logic | Double payment through any second settlement path | M | H | Status written before credit; terminal states have no outgoing transitions | INV-05, INV-17 | ATK-09, invariant `NoDoubleSettlement` | Low |
| T-19 | Tampering | Business logic | Invalid lifecycle transition (act before Active, after cancel or completion) | M | M | Status checks in every function | INV-11 | ATK-10, state-matrix | Low |
| T-20 | DoS | Unchecked external calls / DoS | Return-data bomb from a malicious receiver | L | L | Payments are pull-only: only the claimant's own transaction pays for the copied revert data | INV-16 | ATK-06 (bubbled `EtherRejected`) | Low (self-griefing only; see correction C-01) |
| — | — | Price oracle, flash loans | Oracle manipulation / flash loans | n/a | n/a | No price feed, no balance-weighted voting, no collateral ratio (SECURITY_DESIGN §9) | — | — | n/a |

## 7. Attack simulations (ATK-01..10) — results

All attack tests live in `packages/contracts/test/attacks/`. The helper contracts live in `packages/contracts/contracts/test-helpers/`. They are never deployed by `scripts/deploy.ts` (see `PRODUCTION_CONTRACTS` in `scripts/lib/deploy.ts`) and are excluded from Slither.

| ID | MilestoneX-specific | Helper | File | Result (2026-11-27) |
|---|---|---|---|---|
| ATK-01 | yes | `ReentrantClaimer`, `EscrowCEIHarness` | `ATK-01.reentrancy.test.ts` | PASS 8/8: same-function (bubbled and swallowed), cross-function (`claimTo`, `approveAfterReviewTimeout`, `submitMilestone`), cross-contract (via `DisputeResolver.openDispute`), read-only reentrancy, mutation proof (guard removed → `NothingToClaim`, single payout), positive control (CEI violated → double payout detected) |
| ATK-02 | yes (dispute bypass, revoked-arbitrator fallback) | — | `ATK-02.dispute-bypass.test.ts` | PASS 4/4 |
| ATK-03 | yes (over-allocation) | `ForgedResolver`, `ForgedEscrow` | `ATK-03.over-allocation.test.ts` | PASS 2/2 |
| ATK-04 | yes | — | `ATK-04.unauthorized.test.ts` | PASS 3/3 |
| ATK-05 | yes (deadline race at t+RW) | — | `ATK-05.deadline-race.test.ts` | PASS 3/3 (adjacent blocks; same block with automine off, both priority orders, at t+RW and t+RW−1) |
| ATK-06 | generic + project | `RejectingReceiver` | `ATK-06.rejecting-receiver.test.ts` | PASS 1/1 |
| ATK-07 | generic | `ForceEtherSender` | `ATK-07.forced-ether.test.ts` | PASS 2/2 |
| ATK-08 | yes | `ForgedResolver` | `ATK-08.admin-misuse.test.ts` | PASS 4/4 |
| ATK-09 | yes | — | `ATK-09.double-payment.test.ts` | PASS 4/4 (includes invalid refund allocation) |
| ATK-10 | yes | — | `ATK-10.terms-and-lifecycle.test.ts` | PASS 3/3 (includes invalid lifecycle transitions) |
| OPT-1 bounds | yes | — | `packing-bounds.test.ts` | PASS 2/2 |

### 7.1 ATK-01 mutation proof (CEI alone prevents a double payout)
Production code is not weakened. `EscrowCEIHarness` (test-only) **inherits** the production `MilestoneEscrow` and adds two entry points:
- `unguardedClaim` calls the production internal `_claim` **without** `nonReentrant`. This is the mutant "guard deleted". When `ReentrantClaimer.receive()` re-enters `unguardedClaim`, the inner call finds `claimable == 0`, because `_claim` zeroed it and reduced `totalLiabilities` before `sendValue`. It reverts with `NothingToClaim`. Swallowed, the attacker receives exactly one payout. Bubbled, the whole claim reverts. The accounting gap stays 0.
- `vulnerableClaim` is a positive control with CEI violated (send first, then zero). The same attack receives **2×** the credit, and the test's accounting check detects a gap equal to the stolen amount (agreement B's locked funds are no longer collateralised). This proves the attack test would catch a real reentrancy bug.

Reasoning: the only state the second `_claim` reads is `claimable[a][msg.sender]`, which the first `_claim` sets to 0 before its only external call. No other function writes a non-zero value to it during the callback without a guarded entry (credits only occur in guarded functions and only from non-terminal milestones). So without the guard a re-entrant claim can at most see 0. The guard adds a second, independent layer that also blocks *cross-function* re-entry into credit paths.

## 8. Escrow accounting review against INV-01..19 (D3 optimized code)

| Invariant | Holds? | Evidence in code (D3) | Verification |
|---|---|---|---|
| INV-01 conservation | Yes | `_credit` moves value from locked to claimable (`released`/`refunded` +amount) without changing `totalLiabilities`; `fund` adds `msg.value` to both | invariant `Conservation` (Σ locked + Σ claimable == L; Σ funded == L + Σ claimed) |
| INV-02 no over-release | Yes | Credits only on transitions out of non-terminal states; each milestone amount once; cancellation refund once | invariant `PerAgreementBounds`, packing-bounds |
| INV-03 exact funding | Yes | `msg.value == totalAmount`, `funded == 0`; total ≤ `uint128` (OPT-1 bound) | escrow.funding tests, ATK-09 |
| INV-04 solvency | Yes | `L -= amount` before `sendValue`; no other ETH outflow except surplus | invariant `Solvency` (balance == L + forced), ATK-01, ATK-07 |
| INV-05 single settlement | Yes | Status written before credit; terminal states have no outgoing transition | invariant `NoDoubleSettlement` (ghost counts ≤ 1, settledCount == #terminal), ATK-09 |
| INV-06 authorized cause | Yes | Only `_credit` increases `claimable`; beneficiary ∈ {funder, recipient} | invariant `ClaimableBounded` (attacker balance 0), event tests |
| INV-07 approver authority | Yes | `msg.sender == a.approver` | ATK-04, matrix |
| INV-08 arbitrator authority | Yes | named + role + deadline; `onlyResolver` | ATK-02, ATK-03 |
| INV-09 dispute containment | Yes | Disputed leaves only via `settleDispute` | ATK-02 |
| INV-10 bounded resolution | Yes | resolver `≤ amount`, escrow `toR + toF == amount`; widened `uint256(amount) × bps` | ATK-03, packing-bounds, invariant `rule` up to 2× amount |
| INV-11 valid transitions | Yes | half-open windows | ATK-05, ATK-10, state-matrix |
| INV-12 no reentrant withdrawal | Yes | CEI + transient guard | ATK-01 |
| INV-13 admin cannot seize | Yes | sweep ≤ surplus; no other admin fund path | ATK-07, ATK-08, invariant `attackerTries` (sweep) |
| INV-14 pause never blocks claims | Yes | `claim`/`claimTo` lack `whenProtocolNotPaused` | ATK-08 |
| INV-15 unexpected ETH | Yes | no `receive`/`fallback`; accounting ignores balance | ATK-07, invariant `forceEth` |
| INV-16 failed withdrawal isolation | Yes | pull per account; atomic revert; `claimTo` | ATK-06 |
| INV-17 cancellation refund once | Yes | `cancelRefunded` flag | ATK-09, invariant `createFundCancelRefund(refundTwice)` |
| INV-18 terms immutability | Yes | no setters; `termsHash` domain-separated | ATK-10 |
| INV-19 role separation | Yes | `_validateParticipants` | ATK-04, registry tests |

**OPT-1 accounting review.** The packed types change only storage widths, never arithmetic semantics:
- Every `uint128` field holds a value bounded by a milestone amount or by `totalAmount`. Both are ≤ `type(uint128).max` (registry check per milestone and on the running sum).
- Every narrowing cast is preceded by that bound.
- Additions remain checked.
- The only multiplication on a narrowed value (`amount × bps` in `resolveByTimeout`) is widened to `uint256` first. `packing-bounds.test.ts` drives a `2^128 − 1` wei milestone through funding, dispute and a 3333-bps timeout split and checks exact amounts.
- Timestamps are stored as `uint64` (good until ~5.8 × 10^11 years).
- `submissionCount` and `evidenceCount` are `uint32` with checked increments. The baseline already truncated them to `uint32` in its views and events.

**OPT-2 review.** `ReentrancyGuardTransient` keeps the same modifier name, the same error (`ReentrancyGuardReentrantCall`) and the same coverage of entry points. The lock lives in transient storage (EIP-1153), which is cleared at the end of the transaction, and OZ resets it at the end of each guarded call, so multi-call transactions behave as before. The compiler warns about transient storage in general. For reentrancy guards that warning is explicitly safe.

## 9. Known limitations (stated honestly)

| ID | Limitation | Why accepted / mitigation |
|---|---|---|
| L-01 | **Delivery truthfulness is not verified.** The chain proves that a commitment was made, not that the work is genuine or good. | By design (SECURITY_DESIGN §2). Approver judgment, disputes and the arbitrator cover it. |
| L-02 | **Approver and arbitrator honesty is assumed** within their bounds. A colluding approver can approve bad work; an arbitrator can rule unfairly up to the disputed amount. | Funder chooses the approver; the arbitrator is bounded per milestone and must hold `ARBITRATOR_ROLE`; timeout split is pre-agreed. |
| L-03 | **Deployment-time wiring trusts the admin.** Before wiring, an admin could wire a getter-perfect fake resolver (demonstrated in ATK-08). | Wiring is admin-only, one-time and emits `DisputeResolverSet`/`EscrowSet`; the deploy script verifies by read-back; users should check `deployments/<network>.json` addresses before funding. |
| L-04 | **Pause can delay (not seize) for up to 7 days per 8-day cycle**; closing windows keep running during a pause (R-06). | Claims never paused; timeouts get a 1-day post-pause grace; documented in SECURITY_DESIGN §7. |
| L-05 | **Revoking an arbitrator forces the timeout split** on its open disputes. | Bounded, pre-agreed outcome (ATK-02). |
| L-06 | **Evidence availability** depends on IPFS pinning (off-chain). | Agent B pinning strategy (D4). |
| L-07 | **Block producer ordering** within a block is not controlled; at `t+RW` only auto-approval is valid, before it only rejection. Producers cannot make an invalid transaction succeed. | Half-open windows (ATK-05). |
| L-08 | **Timestamp drift** of a few seconds. | Windows ≥ 10 minutes. |
| L-09 | **No formal verification or external audit.** Assurance comes from tests (attack simulations, 512 × 750-call invariant campaigns), coverage and Slither. | Out of scope for a university project; recommended before mainnet. |
| L-10 | **Transient storage (EIP-1153) required** by OPT-2. | Available on Ethereum mainnet and Sepolia since Cancun; not every L2 supports it. |
| L-11 | `uint32` counters (`submissionCount`, dispute `evidenceCount`) revert after 2^32 − 1 increments. | Unreachable in practice (≈4.3 billion transactions per milestone); a revert affects only that milestone's evidence submissions, never funds. |
| L-12 | Agreements whose milestone sum exceeds `2^128 − 1` wei are refused at creation (OPT-1). | Such agreements could never be funded (≈3.4 × 10^38 wei ≫ total ETH supply ≈ 1.2 × 10^26 wei). Reuses `InvalidMilestoneAmount(index)`, so the ABI is unchanged. |

## 10. Corrections to earlier documents

| ID | Earlier statement | Correction |
|---|---|---|
| C-01 | SECURITY_DESIGN §9: "`sendValue` (OZ 5.6.1) does not copy return data, so a return-bomb cannot affect the caller". | OZ 5.6.1 `Address.sendValue` uses `callNoReturn`. It skips copying on **success**, but on **failure** it bubbles the receiver's revert data (`bubbleRevert`). ATK-06 observes `EtherRejected` bubbling. Impact: only the claimant's own reverted transaction pays for the copy (pull payments), so there is no third-party DoS. Residual Low. |
| C-02 | SECURITY_DESIGN §6 / INV-12 described `ReentrancyGuardTransient` while D2 used the storage `ReentrancyGuard` (DEC-C17 baseline). | D3 applies OPT-2. The statement is now true of the code. |
