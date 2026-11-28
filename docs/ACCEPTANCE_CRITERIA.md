# MilestoneX — Acceptance Criteria

| Field | Value |
|---|---|
| Project | MilestoneX — Milestone-Based Escrow & Indexing Platform (Fall 2026 Blockchain Empowerment Project) |
| Version | 0.1 (D1), 2026-11-26 |
| Owners | Contract features: Agent A. Off-chain / frontend / indexer features: Agent B. Audit: coordinator. |
| Sources of truth | `docs/SRS.md` (FR/NFR, state machines), `docs/CONTRACT_DESIGN.md` (signatures, errors, events), `docs/SECURITY_DESIGN.md` (INV/ATK) |
| Status legend | ☐ not started · ◐ implemented, untested · ☑ verified (test or artefact link recorded) |

### Template (every feature uses these fields)
| Field | Meaning |
|---|---|
| **Feature ID** | `AC-<AREA>-<NN>` |
| **Description** | What the feature does |
| **Actor / role** | Who triggers it |
| **Preconditions** | State that must hold before the call |
| **Expected behavior** | Observable result on success |
| **State transition** | Agreement (A#) / milestone (M#) transition from SRS §5–§6 |
| **Authorization** | Who may call; everyone else must revert |
| **Failure conditions** | Inputs/states that must revert, with the custom error |
| **Security considerations** | Related invariants/threats |
| **Test cases** | Test IDs (implemented in D2/D3 under `packages/contracts/test/`) |
| **Expected test result** | Pass criteria |
| **Criterion** | University assignment criterion A–H |
| **Deliverable** | Where it is implemented/verified |

Criteria key:
- **A** workflows/roles/states
- **B** contracts/inheritance
- **C** hybrid/data placement
- **D** gas
- **E** security
- **F** frontend
- **G** reproducibility/tests
- **H** contribution

---

## D1 acceptance criteria (this deliverable)

| ID | Criterion | Verification | Status |
|---|---|---|---|
| AC-D1-01 | `docs/research/contracts-research.md` exists and records exact versions + sources for Solidity, Hardhat, toolbox-viem, viem, OZ, Slither, the OWASP SC Top 10 mapping | File review; every version has a registry/doc source | ◐ |
| AC-D1-02 | `docs/SRS.md` defines actors, a permissions matrix, business rules, agreement + milestone state machines (Mermaid + transition tables with caller/preconditions/effects/events), dispute/refund/deadline/cancellation/inactivity procedures, data placement, and FR/NFR with IDs | File review | ◐ |
| AC-D1-03 | `docs/SECURITY_DESIGN.md` defines invariants INV-01..INV-19, each with enforcement + verification method, plus the trust model, cross-contract authorization, reentrancy strategy, pause semantics, unexpected-ETH and failed-withdrawal handling, admin limits, a threat list, and ≥ 2 project-specific attack simulations | File review | ◐ |
| AC-D1-04 | `docs/CONTRACT_DESIGN.md` lists ≥ 3 purposeful contracts, an inheritance diagram with justification vs composition, storage layout, full external signatures, custom errors, events with indexed params, deployment order, and ≥ 3 gas benchmarks + ≥ 2 optimization candidates (no invented numbers) | File review | ◐ |
| AC-D1-05 | No secrets in the repository: no private keys, mnemonics or RPC API keys | `git grep -nE "0x[0-9a-fA-F]{64}"` and `git grep -niE "mnemonic\|private_key\s*=\|alchemy\.com/v2/[A-Za-z0-9]"` return only placeholders/hashes in docs | ☐ (coordinator) |
| AC-D1-06 | Monorepo structure verified (`packages/contracts`, `apps/web`, `services/indexer`, `services/oracle`, `docs`) and pnpm workspace valid | `pnpm -r ls` / directory listing *(Agent B creates; coordinator verifies)* | ☐ |
| AC-D1-07 | Design consistency: every function in the SRS permissions matrix exists in CONTRACT_DESIGN §5, and every revert named in SRS/SECURITY exists in CONTRACT_DESIGN §6 | Cross-check by the coordinator | ☐ |
| AC-D1-08 | Indexer event contract agreed: all events in CONTRACT_DESIGN §7 carry indexed `agreementId` (+ `milestoneId`/`disputeId`/actor) | Agent B sign-off | ☐ |

---

## Contract-side features (Agent A)

### Governance

#### AC-GOV-01 — Deployment, roles and wiring
| Field | Value |
|---|---|
| Description | Deploy the 4 modules in order; set up roles; wire Registry↔Escrow↔Resolver exactly once |
| Actor / role | Deployer / governance admin |
| Preconditions | Fresh network |
| Expected behavior | Admin holds DEFAULT_ADMIN, PAUSER and ARBITRATOR_MANAGER. `ARBITRATOR_ROLE` admin = `ARBITRATOR_MANAGER_ROLE`. `registry.escrow()` and `escrow.disputeResolver()` are set. Events `EscrowSet`, `DisputeResolverSet`. |
| State transition | n/a (configuration) |
| Authorization | `setEscrow` / `setDisputeResolver`: DEFAULT_ADMIN_ROLE only, once |
| Failure conditions | Second wiring → `EscrowAlreadySet` / `ResolverAlreadySet`; non-admin → `UnauthorizedGovernanceCaller`; mismatched module → `ModuleMismatch`; zero → `ZeroAddress`; use before wiring → `EscrowNotSet` / `ResolverNotSet` |
| Security considerations | Write-once wiring prevents module swap (T-05, INV-13) |
| Test cases | GOV-T01 deploy fixture asserts; GOV-T02 rewire reverts; GOV-T03 non-admin wire reverts; GOV-T04 mismatched registry reverts |
| Expected test result | All pass |
| Criterion | B, E, G |
| Deliverable | D2 |

#### AC-GOV-02 — Approved arbitrator registry
| Field | Value |
|---|---|
| Description | The arbitrator manager adds/removes approved arbitrators |
| Actor / role | ARBITRATOR_MANAGER_ROLE |
| Preconditions | — |
| Expected behavior | `isApprovedArbitrator(x)` reflects the grant/revoke. `RoleGranted` / `RoleRevoked` emitted. |
| State transition | n/a |
| Authorization | Only the manager. The admin alone cannot grant `ARBITRATOR_ROLE` unless they also hold the manager role. |
| Failure conditions | Non-manager → `AccessControlUnauthorizedAccount` |
| Security considerations | Revocation only affects future agreements and open disputes, via the timeout path (SECURITY §8) |
| Test cases | GOV-T05 grant/revoke; GOV-T06 unauthorized grant |
| Expected test result | All pass |
| Criterion | A, E |
| Deliverable | D2 |

#### AC-GOV-03 — Emergency pause (claims never blocked)
| Field | Value |
|---|---|
| Description | The pauser pauses/unpauses all protocol actions except claims |
| Actor / role | PAUSER_ROLE |
| Preconditions | Not paused / cooldown elapsed |
| Expected behavior | While paused, every NP function reverts `ProtocolPaused`. `claim` / `claimTo` succeed. `Paused` / `Unpaused` events. |
| State transition | n/a |
| Authorization | PAUSER_ROLE only |
| Failure conditions | Non-pauser → `AccessControlUnauthorizedAccount`; pause while paused → `EnforcedPause`; unpause while not paused → `ExpectedPause` |
| Security considerations | INV-14; objective 4 |
| Test cases | GOV-T07 each NP function reverts while paused (table-driven); GOV-T08 claim while paused succeeds; GOV-T09 unauthorized pause |
| Expected test result | All pass |
| Criterion | E |
| Deliverable | D2 |

#### AC-GOV-04 — Pause expiry, cooldown, post-pause grace
| Field | Value |
|---|---|
| Description | The pause auto-expires after 7 days. Re-pause is blocked for 1 day after a pause ends. Timeout actions are blocked until 1 day after unpause. |
| Actor / role | Pauser; anyone (timeouts) |
| Preconditions | Pause happened |
| Expected behavior | `paused()` is false at `pausedAt + 7d`. `pause()` reverts `PauseCooldownActive` before `end + 1d`. `approveAfterReviewTimeout` / `reclaimExpiredMilestone` / `resolveByTimeout` / `expireAgreement` revert `PostPauseGraceActive` before `timeoutsEnabledAt`. |
| State transition | n/a |
| Authorization | as AC-GOV-03 |
| Failure conditions | as described |
| Security considerations | Prevents permanent freeze and pause-induced unfair timeouts (R-06) |
| Test cases | GOV-T10 expiry boundary (`7d−1`, `7d`); GOV-T11 cooldown boundary; GOV-T12 grace boundary for each timeout function |
| Expected test result | All pass |
| Criterion | E, G |
| Deliverable | D2 |

#### AC-GOV-05 — Surplus sweep bounded by liabilities
| Field | Value |
|---|---|
| Description | The admin can recover only force-sent ETH |
| Actor / role | DEFAULT_ADMIN_ROLE |
| Preconditions | `balance > totalLiabilities` |
| Expected behavior | Transfers exactly `balance − totalLiabilities`. `SurplusSwept` emitted. Liabilities are unchanged. |
| State transition | n/a |
| Authorization | Admin only |
| Failure conditions | No surplus → `NoSurplus`; non-admin → `UnauthorizedGovernanceCaller`; `to == 0` → `ZeroAddress` |
| Security considerations | INV-13, INV-15 |
| Test cases | GOV-T13 sweep after a forced send; GOV-T14 sweep with only liabilities reverts |
| Expected test result | All pass |
| Criterion | E |
| Deliverable | D2 (D3 attack ATK-07) |

### Agreements (ProjectRegistry)

#### AC-AGR-01 — Create agreement
| Field | Value |
|---|---|
| Description | Funder creates an agreement with 1–20 milestones and immutable terms |
| Actor / role | Anyone (becomes the funder) |
| Preconditions | Not paused; arbitrator approved |
| Expected behavior | Returns `(agreementId, termsHash)`. Stores terms. `totalAmount = Σ amounts`. Emits `AgreementCreated` + n × `MilestoneDefined`. |
| State transition | A1 None → Proposed |
| Authorization | Any caller |
| Failure conditions | See AC-AGR-02 |
| Security considerations | INV-03, INV-18, INV-19 |
| Test cases | AGR-T01 single milestone; AGR-T02 20 milestones; AGR-T03 event fields; AGR-T04 ids increment |
| Expected test result | All pass |
| Criterion | A, C |
| Deliverable | D2 |

#### AC-AGR-02 — Term validation
| Field | Value |
|---|---|
| Description | Invalid terms are rejected with specific errors |
| Actor / role | Funder |
| Preconditions | — |
| Expected behavior | Revert with no state change |
| State transition | none |
| Authorization | — |
| Failure conditions | 0 or 21 milestones → `InvalidMilestoneCount`; amount 0 or > uint128 → `InvalidMilestoneAmount(i)`; dueDate ≤ activationDeadline → `InvalidDueDate(i)`; activationDeadline ≤ now → `InvalidActivationDeadline`; window < 10 min or > 90 d → `InvalidWindow`; bps > 10,000 → `InvalidBps`; zero address / funder == recipient / approver == recipient / arbitrator ∈ {funder, recipient, approver} → `InvalidParticipants`; unapproved arbitrator → `ArbitratorNotApproved` |
| Security considerations | OWASP SC05; INV-19 |
| Test cases | AGR-T05..T16, one per failure, with boundary values (`MIN_WINDOW−1`, `MIN_WINDOW`, `MAX_WINDOW`, `MAX_WINDOW+1`, bps 10,000 / 10,001) |
| Expected test result | Each reverts with the named error; boundary-valid values succeed |
| Criterion | E, G |
| Deliverable | D2 |

#### AC-AGR-03 — Accept agreement
| Field | Value |
|---|---|
| Description | Recipient accepts the exact terms |
| Actor / role | Recipient |
| Preconditions | Status Proposed or Funded; `now ≤ activationDeadline`; not paused |
| Expected behavior | Proposed → Accepted, or Funded → Active (`AgreementActivated`). `AgreementAccepted` emitted. |
| State transition | A2, A3 |
| Authorization | Recipient only |
| Failure conditions | Others → `NotAgreementParty`; wrong hash → `TermsHashMismatch`; late → `ActivationDeadlinePassed`; wrong status → `InvalidAgreementStatus`; unknown id → `AgreementNotFound` |
| Security considerations | INV-18, T-12, T-15 |
| Test cases | AGR-T17 accept unfunded; AGR-T18 accept funded → Active; AGR-T19..T23 failures; AGR-T24 deadline boundary |
| Expected test result | All pass |
| Criterion | A |
| Deliverable | D2 |

#### AC-AGR-04 — Cancel / decline before activation
| Field | Value |
|---|---|
| Description | Funder cancels or recipient declines a non-Active agreement |
| Actor / role | Funder, recipient |
| Preconditions | Status ∈ {Proposed, Accepted, Funded}; not paused |
| Expected behavior | Status Cancelled; `AgreementCancelled(reason)`. If funded, refund via AC-ESC-02. |
| State transition | A6 |
| Authorization | Funder or recipient only |
| Failure conditions | Third party → `NotAgreementParty`; Active/Completed/Cancelled → `InvalidAgreementStatus` |
| Security considerations | Active agreements cannot be cancelled unilaterally (protects the recipient) |
| Test cases | AGR-T25..T28 (each status × each party); AGR-T29 cancel Active reverts |
| Expected test result | All pass |
| Criterion | A |
| Deliverable | D2 |

#### AC-AGR-05 — Expire after activation deadline
| Field | Value |
|---|---|
| Description | Anyone cancels a never-activated agreement after its deadline |
| Actor / role | Anyone |
| Preconditions | Status ∈ {Proposed, Accepted, Funded}; `now > activationDeadline`; timeouts enabled |
| Expected behavior | Cancelled with reason `ActivationExpired` |
| State transition | A7 |
| Authorization | Anyone |
| Failure conditions | Early → `ActivationDeadlineNotReached`; Active → `InvalidAgreementStatus` |
| Security considerations | Liveness (NFR-REL-02) |
| Test cases | AGR-T30 boundary (`deadline`, `deadline+1`); AGR-T31 funded expiry then refund |
| Expected test result | All pass |
| Criterion | A, E |
| Deliverable | D2 |

#### AC-AGR-06 — Completion
| Field | Value |
|---|---|
| Description | The agreement becomes Completed when its last milestone is terminal |
| Actor / role | Escrow (internal hook), triggered by any terminal milestone transition |
| Preconditions | Active; `settledCount == milestoneCount` after the transition |
| Expected behavior | `AgreementCompleted`; status Completed; `released + refunded == funded` |
| State transition | A8 |
| Authorization | `markCompleted` only from the escrow |
| Failure conditions | Direct call → `CallerNotEscrow` |
| Security considerations | INV-01, T-05 |
| Test cases | AGR-T32 mixed terminal outcomes complete the agreement; AGR-T33 direct hook call reverts |
| Expected test result | All pass |
| Criterion | A, B |
| Deliverable | D2 |

### Escrow & funds (MilestoneEscrow)

#### AC-ESC-01 — Fund agreement
| Field | Value |
|---|---|
| Description | Funder deposits exactly `totalAmount` once |
| Actor / role | Funder |
| Preconditions | Status Proposed or Accepted; `now ≤ activationDeadline`; not funded; not paused |
| Expected behavior | `funded = totalAmount`; `totalLiabilities += value`; registry status Funded or Active; `EscrowFunded` (+ `AgreementActivated`) |
| State transition | A4, A5 |
| Authorization | Funder only |
| Failure conditions | Wrong value → `IncorrectFundingAmount`; second fund → `AlreadyFunded` / `InvalidAgreementStatus`; non-funder → `NotFunder`; late → `ActivationDeadlinePassed`; cancelled → `InvalidAgreementStatus`; plain ETH send to the escrow → revert (no receive) |
| Security considerations | INV-03, INV-04, INV-15 |
| Test cases | ESC-T01 fund before accept; ESC-T02 fund after accept; ESC-T03..T08 failures; ESC-T09 plain-send revert |
| Expected test result | All pass; `balancesHaveChanged` matches |
| Criterion | A, E |
| Deliverable | D2 |

#### AC-ESC-02 — Cancellation refund
| Field | Value |
|---|---|
| Description | A funded, cancelled agreement's deposit is credited to the funder |
| Actor / role | Anyone |
| Preconditions | Registry status Cancelled; `funded > 0`; not yet refunded; not paused |
| Expected behavior | `claimable[a][funder] += funded`; `refunded = funded`; `FundsCredited(CancellationRefund)` |
| State transition | post-A6/A7 accounting |
| Authorization | Anyone (funds always go to the funder) |
| Failure conditions | Not cancelled → `NotCancelled`; twice → `AlreadyRefunded`; unfunded → `NothingToRefund` |
| Security considerations | INV-17, INV-06 |
| Test cases | ESC-T10..T13 |
| Expected test result | All pass |
| Criterion | A, E |
| Deliverable | D2 |

#### AC-ESC-03 — Claim / claimTo (pull withdrawals)
| Field | Value |
|---|---|
| Description | A credited account withdraws its per-agreement balance |
| Actor / role | Recipient (payment) or funder (refund) |
| Preconditions | `claimable[a][msg.sender] > 0` (works while paused) |
| Expected behavior | Balance zeroed; `totalLiabilities -= amount`; ETH sent to `msg.sender` / `to`; `PaymentClaimed` or `RefundClaimed` |
| State transition | none (accounting) |
| Authorization | Only the balance owner (implicit: reads the `msg.sender` balance) |
| Failure conditions | Zero → `NothingToClaim`; `to == 0` → `ZeroAddress`; receiver reverts → bubbled error / `FailedCall` with state rolled back |
| Security considerations | INV-12, INV-14, INV-16; T-02, T-09 |
| Test cases | ESC-T14 claim payment; ESC-T15 claim refund; ESC-T16 claimTo; ESC-T17 double claim; ESC-T18 claim while paused; ESC-T19 rejecting receiver + claimTo |
| Expected test result | All pass; `balancesHaveChanged` exact |
| Criterion | A, E |
| Deliverable | D2 (attacks in D3) |

#### AC-ESC-04 — Solvency and conservation invariants
| Field | Value |
|---|---|
| Description | INV-01..06 hold under arbitrary valid action sequences |
| Actor / role | Test harness |
| Preconditions | Deployed fixture with several agreements |
| Expected behavior | After every step: `balance ≥ totalLiabilities`; `totalLiabilities == Σ locked + Σ claimable`; `released + refunded ≤ funded`; no milestone settled twice |
| State transition | all |
| Authorization | n/a |
| Failure conditions | Any invariant violation fails the test |
| Security considerations | INV-01..06, INV-15 |
| Test cases | INV-T01 seeded random sequences (≥ 500 steps); INV-T02 forced-ETH variant |
| Expected test result | 0 violations |
| Criterion | E, G |
| Deliverable | D2 (basic) / D3 (extended) |

### Milestones (MilestoneEscrow)

#### AC-MS-01 — Submit / resubmit evidence
| Field | Value |
|---|---|
| Description | Recipient commits an evidence hash (+ URI in the event) |
| Actor / role | Recipient |
| Preconditions | Agreement Active; milestone Pending or Rejected; `now ≤ dueDate`; not paused |
| Expected behavior | Status Submitted; `lastActionAt = now`; `submissionCount++`; `MilestoneSubmitted` |
| State transition | M1, M2 |
| Authorization | Recipient only |
| Failure conditions | Non-recipient → `NotRecipient`; zero hash → `EmptyCommitment`; late → `DeadlinePassed`; Submitted/Approved/Disputed/... → `InvalidMilestoneStatus`; bad index → `InvalidMilestoneId`; not Active → `AgreementNotActive` |
| Security considerations | T-13 (hash immutability per submission); NFR-SEC-06 |
| Test cases | MS-T01..T09 incl. dueDate boundary |
| Expected test result | All pass |
| Criterion | A, C |
| Deliverable | D2 |

#### AC-MS-02 — Approve
| Field | Value |
|---|---|
| Description | The approver accepts a submission and the amount is credited to the recipient |
| Actor / role | Approver |
| Preconditions | Milestone Submitted; agreement Active; not paused |
| Expected behavior | Status Approved; `claimable[a][recipient] += amount`; `MilestoneApproved(autoApproved=false)`, `FundsCredited(Approval)`; possibly A8 |
| State transition | M3 |
| Authorization | Approver only |
| Failure conditions | Others (incl. recipient, funder-not-approver, admin, arbitrator) → `NotApprover`; non-Submitted → `InvalidMilestoneStatus` |
| Security considerations | INV-05, INV-07, T-01 |
| Test cases | MS-T10 approve; MS-T11 negative-auth table; MS-T12 approve twice |
| Expected test result | All pass |
| Criterion | A, E |
| Deliverable | D2 |

#### AC-MS-03 — Reject
| Field | Value |
|---|---|
| Description | The approver rejects within the review window with a reason hash |
| Actor / role | Approver |
| Preconditions | Submitted; `now < submittedAt + reviewWindow` |
| Expected behavior | Status Rejected; `lastActionAt = now`; `MilestoneRejected` |
| State transition | M5 |
| Authorization | Approver only |
| Failure conditions | `NotApprover`; `EmptyCommitment`; `ReviewWindowClosed` at `≥ t+RW`; `InvalidMilestoneStatus` |
| Security considerations | INV-11, T-08 |
| Test cases | MS-T13..T16 with boundary `t+RW−1` / `t+RW` |
| Expected test result | All pass |
| Criterion | A |
| Deliverable | D2 |

#### AC-MS-04 — Auto-approval after review timeout
| Field | Value |
|---|---|
| Description | Approver silence after the review window counts as approval |
| Actor / role | Anyone |
| Preconditions | Submitted; `now ≥ submittedAt + reviewWindow`; timeouts enabled; not paused |
| Expected behavior | Same credit as AC-MS-02; `autoApproved = true`; `FundsCredited(ReviewTimeout)` |
| State transition | M4 |
| Authorization | Anyone |
| Failure conditions | Early → `ReviewWindowOpen`; Disputed / other → `InvalidMilestoneStatus`; grace → `PostPauseGraceActive` |
| Security considerations | T-06, INV-11 |
| Test cases | MS-T17..T20 with boundaries |
| Expected test result | All pass |
| Criterion | A, E |
| Deliverable | D2 |

#### AC-MS-05 — Reclaim expired milestone
| Field | Value |
|---|---|
| Description | The funder recovers a milestone that was not delivered (or whose rejection was left uncontested) by the due date |
| Actor / role | Funder |
| Preconditions | Pending and `now > dueDate`; or Rejected and `now > dueDate` and `now ≥ rejectedAt + disputeWindow`; timeouts enabled |
| Expected behavior | Status Refunded; `claimable[a][funder] += amount`; `MilestoneRefunded`, `FundsCredited(DeadlineRefund)`; possibly A8 |
| State transition | M8, M9 |
| Authorization | Funder only |
| Failure conditions | `NotFunder`; `DeadlineNotReached`; `DisputeWindowOpen`; Submitted/Disputed/terminal → `InvalidMilestoneStatus` |
| Security considerations | INV-05, INV-09 |
| Test cases | MS-T21..T26 |
| Expected test result | All pass |
| Criterion | A |
| Deliverable | D2 |

### Disputes (DisputeResolver)

#### AC-DSP-01 — Open dispute
| Field | Value |
|---|---|
| Description | The funder disputes a submission during review, or the recipient disputes a rejection during the dispute window |
| Actor / role | Funder (Submitted) / recipient (Rejected) |
| Preconditions | As stated; not paused; `reasonHash ≠ 0` |
| Expected behavior | Escrow milestone → Disputed; dispute record (amount, deadline); `DisputeOpened`, `MilestoneDisputed` |
| State transition | M6, M7 |
| Authorization | Only the matching party for the matching state |
| Failure conditions | Third party → `NotDisputeParty`; recipient on Submitted / funder on Rejected / other states → `InvalidMilestoneStatus`; late → `ReviewWindowClosed` / `DisputeWindowClosed`; direct `markDisputed` call → `CallerNotResolver` |
| Security considerations | T-05, INV-08/09 |
| Test cases | DSP-T01..T08 |
| Expected test result | All pass |
| Criterion | A, B |
| Deliverable | D2 |

#### AC-DSP-02 — Dispute evidence
| Field | Value |
|---|---|
| Description | Parties add evidence commitments while the dispute is open |
| Actor / role | Funder, recipient |
| Preconditions | Dispute Open; not paused |
| Expected behavior | `evidenceCount++`; `DisputeEvidenceSubmitted` |
| State transition | none |
| Authorization | Parties only |
| Failure conditions | `NotDisputeParty`; `DisputeNotOpen`; `EmptyCommitment`; `DisputeNotFound` |
| Security considerations | Privacy (hash-only) |
| Test cases | DSP-T09..T12 |
| Expected test result | All pass |
| Criterion | C |
| Deliverable | D2 |

#### AC-DSP-03 — Arbitrator ruling
| Field | Value |
|---|---|
| Description | The named, approved arbitrator pays the recipient, refunds the funder, or splits |
| Actor / role | Arbitrator |
| Preconditions | Dispute Open; `now < deadline`; arbitrator still has `ARBITRATOR_ROLE` |
| Expected behavior | Credits `recipientAmount` / `amount − recipientAmount`; milestone Resolved; `DisputeResolved`, `MilestoneSettled`, `FundsCredited` × ≤ 2; possibly A8 |
| State transition | M10 |
| Authorization | Agreement arbitrator only |
| Failure conditions | `NotArbitrator`; `ArbitratorNoLongerApproved`; `ArbitrationWindowClosed`; `RecipientAmountTooHigh`; `DisputeNotOpen`; `EmptyCommitment` |
| Security considerations | INV-08, INV-10, T-04 |
| Test cases | DSP-T13 full pay; DSP-T14 full refund; DSP-T15 split; DSP-T16..T21 failures; DSP-T22 amount + 1 |
| Expected test result | All pass; balances exact |
| Criterion | A, E |
| Deliverable | D2 |

#### AC-DSP-04 — Arbitration timeout
| Field | Value |
|---|---|
| Description | The pre-agreed split applies if the arbitrator does not rule in time |
| Actor / role | Anyone |
| Preconditions | Dispute Open; `now ≥ deadline`; timeouts enabled |
| Expected behavior | `toRecipient = amount × bps / 10_000` (floor), remainder to the funder; `byTimeout = true` |
| State transition | M10 |
| Authorization | Anyone |
| Failure conditions | `ArbitrationWindowOpen`; `DisputeNotOpen`; `PostPauseGraceActive` |
| Security considerations | T-07; rounding (OWASP SC07) |
| Test cases | DSP-T23 bps 0 / 5000 / 10000; DSP-T24 odd-wei rounding; DSP-T25 revoked arbitrator → timeout path |
| Expected test result | All pass |
| Criterion | A, E |
| Deliverable | D2 |

### Cross-cutting security, gas, events

#### AC-SEC-01 — Negative-authorization matrix
| Field | Value |
|---|---|
| Description | Every restricted function reverts for every non-authorized role in SRS §2.1 |
| Actor / role | Each role in turn |
| Preconditions | Fixture with all roles populated |
| Expected behavior | Table-driven test; the expected custom error per cell |
| State transition | none |
| Authorization | Per matrix |
| Failure conditions | Any unexpected success fails |
| Security considerations | OWASP SC01 |
| Test cases | SEC-T01 (generated cases, ≥ 60) |
| Expected test result | All revert as specified |
| Criterion | E, G |
| Deliverable | D2 (D3 report) |

#### AC-SEC-02 — Attack simulations
| Field | Value |
|---|---|
| Description | ATK-01..ATK-10 from SECURITY_DESIGN §11 run as automated tests |
| Actor / role | Attacker contracts / accounts |
| Preconditions | Mocks deployed |
| Expected behavior | Each attack fails as specified; invariants hold afterwards |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | Any successful exploit |
| Security considerations | E criterion: ≥ 2 project-specific scenarios (ATK-01, 02, 03, 05 headline) |
| Test cases | `test/attacks/ATK-0x.test.ts` |
| Expected test result | All pass |
| Criterion | E |
| Deliverable | D3 |

#### AC-SEC-03 — Static analysis
| Field | Value |
|---|---|
| Description | Slither 0.11.6 run; findings triaged |
| Actor / role | Agent A |
| Preconditions | Build succeeds |
| Expected behavior | Report saved under `docs/security/`; every High/Medium finding fixed or justified |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | Unjustified High/Medium |
| Security considerations | Tool limits documented |
| Test cases | SEC-T02 (CI/manual run) |
| Expected test result | 0 unjustified High/Medium |
| Criterion | E |
| Deliverable | D3 |

#### AC-GAS-01 — Gas baseline and optimizations
| Field | Value |
|---|---|
| Description | Measure G-01..G-06 at baseline and after ≥ 2 optimizations (OPT-1..3) |
| Actor / role | Agent A |
| Preconditions | `gas-baseline` git tag; fixed scenarios |
| Expected behavior | Before/after tables from `--gas-stats-json`, % change, and a trade-off discussion |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | Numbers not reproducible from the committed commands; measured under coverage |
| Security considerations | Optimizations must not change behaviour: full test suite passes on both tags |
| Test cases | GAS-T01 scenarios; full suite on both tags |
| Expected test result | Reproducible JSON reports committed |
| Criterion | D |
| Deliverable | D3 |

#### AC-EVT-01 — Indexer-ready events
| Field | Value |
|---|---|
| Description | Each state change emits the events in CONTRACT_DESIGN §7 with the correct indexed args |
| Actor / role | All |
| Preconditions | — |
| Expected behavior | `emitWithArgs` assertions for each event in each flow |
| State transition | all |
| Authorization | n/a |
| Failure conditions | Missing or wrong event |
| Security considerations | No personal data in events |
| Test cases | EVT-T01..T20 (embedded in flow tests) |
| Expected test result | All pass |
| Criterion | C, F (feeds the indexer) |
| Deliverable | D2 |

#### AC-DEP-01 — Reproducible deployment (contracts side) — **tag: D2 (local) / D6 Part A (Sepolia)**
| Field | Value |
|---|---|
| Description | One-command local and Sepolia deployment, with addresses exported |
| Actor / role | Deployer |
| Preconditions | Keystore or env has `SEPOLIA_RPC_URL`, `DEPLOYER_PRIVATE_KEY` (never committed); test ETH |
| Expected behavior | `scripts/deploy.ts` deploys and wires the four modules (one code path, `scripts/lib/deploy.ts`); `deployments/<network>.json` contains chainId, addresses, ABIs, deploy block, tx hashes and labelled demo-account addresses (never keys). Local part is delivered and tested in D2; the Sepolia run is D6 Part A |
| State transition | n/a |
| Authorization | Deployer/admin |
| Failure conditions | Secrets in the repository; manual steps not documented |
| Security considerations | NFR-SEC-07 |
| Test cases | DEP-T01 local deploy script in CI; DEP-T02 Sepolia deploy log + explorer links |
| Expected test result | Addresses verifiable on Sepolia Etherscan |
| Criterion | G |
| Deliverable | D2 (local) / D6 Part A (Sepolia) |

---

## Off-chain / Frontend / Indexer features (Agent B)

_Owner: Agent B. Version 0.1 (D1 design, 2026-11-26). Nothing in this section is implemented yet; every status is ☐ until a test or artefact link is recorded. Event names, signatures and errors come from `docs/CONTRACT_DESIGN.md` §5–§7; states and procedures from `docs/SRS.md` §5–§7. Test IDs are planned names. Area IDs used here: `AC-WEB`, `AC-IDX`, `AC-IPFS`, `AC-E2E`, `AC-L2` (the earlier placeholder names `AC-OFF`/`AC-ORC` are superseded)._

**Deliverable map (master-prompt numbering):** D4 — Event Indexing & Off-Chain Evidence Integration = AC-IDX, AC-IPFS (route, hashing, verification, limits); D5 — Complete Frontend & End-to-End Integration = AC-WEB, AC-E2E-01..12 and the UI parts of AC-IPFS and AC-IDX-12/13; D6 — Final Deployment, Documentation, Demo & Optional Level 2 = AC-E2E-13 and AC-IDX-11 (Part A), AC-L2 (Part B, optional). Unit tests: Vitest (`apps/web`), Envio mock-DB tests (`services/indexer`), Playwright (`apps/web/e2e`).

**Cross-cutting rules referenced below**
- **XR-1 (chain is truth):** the UI shows indexer data for lists and history, but every write precondition and every displayed balance used to enable an action is re-read from the contracts with viem (`getAgreement`, `getMilestone`, `claimable`, `paused`, `timeoutsEnabledAt`). A disagreement shows the chain value and a "indexer behind" notice.
- **XR-2 (contrast tokens):** the original muted text colour `#82756B` gives 4.21:1 on `#FAF8F5`, 3.85:1 on `#F5EDE3` and 4.46:1 on `#FFFFFF` (computed with the WCAG 2.x formula), so it fails AA (4.5:1) for normal text. Define `--mx-muted-text: #6B5F56`, which gives 5.83:1 on `#FAF8F5`, 6.18:1 on `#FFFFFF`, 5.33:1 on `#F5EDE3` (all pass AA). `#82756B` may remain only for non-text decoration. `#B48A64` (2.93:1 on `#FAF8F5`) is never used for text or as the only indicator of a UI component boundary or focus; the focus ring uses `#5D4037` (8.79:1). Body text `#2F2925` 13.52:1; white on `#5D4037` 9.32:1. Do not place `--mx-muted-text` on `#E8D7C3` (4.40:1); use `#2F2925` there. The current `apps/web/src/app/globals.css` still maps `--muted-foreground` to `#82756B`; changing it is part of AC-WEB-19.
- **XR-3 (no secrets in the client):** only `NEXT_PUBLIC_*` values reach the browser; `PINATA_JWT` is server-only.

### Wallet, network and transactions

#### AC-WEB-01 — Wallet connection (MetaMask via injected / EIP-6963)
| Field | Value |
|---|---|
| Description | User connects an injected wallet (MetaMask discovered through EIP-6963) with Wagmi `injected` connector. Cookie-storage SSR so a reload keeps the connection without hydration errors. |
| Actor / role | Any visitor |
| Preconditions | Browser; wallet extension installed (or absent: see failure) |
| Expected behavior | "Connect wallet" opens the wallet prompt; after approval the header shows the shortened address (`0x1234…abcd`), network name and a disconnect action. Reload keeps the session. Read-only pages (landing, public agreement view) work without a wallet. |
| State transition | n/a (client state) |
| Authorization | None; no signing at connect. No message signing or `eth_sign` is requested. |
| Failure conditions | No injected provider: show "No wallet found" with install link, no crash. User rejects (EIP-1193 code 4001): show "Connection cancelled", button re-enabled. Pending request already open (code -32002): show "Check your wallet". |
| Security considerations | No private data stored in cookies beyond the Wagmi connection state. No auto-connect to unknown providers. |
| Test cases | WEB-T01 unit: connector config; WEB-T02 e2e: connect with mock provider; WEB-T03 e2e: no provider; WEB-T04 e2e: user-rejected connect; WEB-T05 e2e: reload keeps connection |
| Expected test result | All pass; no hydration warning in console |
| Criterion | F, G |
| Deliverable | D5 |

#### AC-WEB-02 — Account change and disconnect
| Field | Value |
|---|---|
| Description | The app reacts to `accountsChanged` and wallet-side disconnect. |
| Actor / role | Connected user |
| Preconditions | Connected |
| Expected behavior | Switching account in the wallet updates the header, refetches role-dependent data and action buttons (AC-WEB-16) without a reload. Disconnect clears connection state and any cached user-specific queries (TanStack Query cache keys include the address). In-flight transaction UI for the old account is marked "Account changed" and not shown as the new account's. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | Account list becomes empty: treated as disconnect. |
| Security considerations | Never show the previous account's claimable balance or actions to the new account (stale-cache leak). |
| Test cases | WEB-T06 e2e: switch from funder to recipient updates actions; WEB-T07 e2e: disconnect clears user data; WEB-T08 unit: query keys include address |
| Expected test result | All pass |
| Criterion | F |
| Deliverable | D5 |

#### AC-WEB-03 — Wrong network detection and switching
| Field | Value |
|---|---|
| Description | The app supports exactly the chain in `NEXT_PUBLIC_CHAIN_ID` (local Hardhat 31337 or Sepolia 11155111). A wrong chain disables writes and offers a switch. |
| Actor / role | Connected user |
| Preconditions | Connected on a chain other than the configured one |
| Expected behavior | Persistent banner "Wrong network: connected to X, expected Y" with a "Switch network" button (`useSwitchChain`). Write buttons are disabled with an explanatory tooltip; read-only content still renders using the app's own RPC (`NEXT_PUBLIC_RPC_URL`). After the switch, banner disappears and state refetches. If the wallet does not know the chain (code 4902), the app requests `wallet_addEthereumChain` with the configured chain metadata. `chainChanged` is handled live. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | User rejects the switch: banner stays, message "Network not changed". Unsupported chain id in env: build-time/boot-time config error (AC-WEB-20). |
| Security considerations | A transaction is never sent to a chain other than the configured one: write helpers assert `chainId` before `writeContract`. |
| Test cases | WEB-T09 e2e: wrong chain shows banner and disables writes; WEB-T10 e2e: switch succeeds; WEB-T11 e2e: switch rejected; WEB-T12 e2e: unknown chain triggers add-chain request; WEB-T13 unit: write helper rejects wrong chain |
| Expected test result | All pass |
| Criterion | F, E |
| Deliverable | D5 |

#### AC-WEB-04 — Transaction lifecycle states
| Field | Value |
|---|---|
| Description | Every write follows one state machine shown to the user: `idle → simulating → awaiting-signature → pending (hash known) → confirmed` or `rejected` (user declined, code 4001) or `reverted` (receipt `status: reverted`) or `failed-simulation` (simulation revert before the wallet prompt) or `replaced/dropped` (wallet speed-up/cancel). |
| Actor / role | Any connected user performing a write |
| Preconditions | Connected, right network |
| Expected behavior | Before the wallet opens, `simulateContract` runs and a custom-error revert is shown as a human message (AC-WEB-05) without spending gas. After signing, the UI shows the tx hash (link to the block explorer on Sepolia), a "pending" spinner with elapsed time, then "confirmed" after `waitForTransactionReceipt` (1 confirmation locally; configurable on Sepolia). The primary button is disabled while pending (no double submit). On confirmation, affected queries are invalidated and the indexer-lag notice (AC-IDX-12) is shown until the indexer has the block. The last 20 hashes are kept in `localStorage` per address for the history page (AC-WEB-14), best-effort only. |
| State transition | Triggers the contract transition named by the action; UI mirrors A#/M# of the SRS only after confirmation. |
| Authorization | Contract enforces; UI mirrors (AC-WEB-16). |
| Failure conditions | User rejection: "Transaction cancelled", no error toast spam. Revert on-chain: "Transaction failed" plus decoded reason, hash link. RPC timeout while waiting: "Still waiting, check explorer" with a retry of the receipt query (the tx may succeed). |
| Security considerations | Never mark success before a receipt with status success. Amount to fund is read from the chain, never from editable user input (AC-WEB-10). |
| Test cases | WEB-T14 unit: state machine reducer for all transitions; WEB-T15 e2e: confirmed; WEB-T16 e2e: wallet rejection; WEB-T17 e2e: on-chain revert (mock provider forces a failing tx); WEB-T18 e2e: simulation failure shows reason with no wallet prompt; WEB-T19 e2e: double click sends one tx |
| Expected test result | All pass |
| Criterion | F, A |
| Deliverable | D5 |

#### AC-WEB-05 — Contract error decoding
| Field | Value |
|---|---|
| Description | Custom errors from `docs/CONTRACT_DESIGN.md` §6 are decoded with the ABI and mapped to messages. |
| Actor / role | Any user |
| Preconditions | ABI package from `packages/contracts` includes the errors |
| Expected behavior | A table `errorName → user message` covers every error in §6 (e.g. `IncorrectFundingAmount(expected, received)` → "Send exactly 1.5 ETH", `ProtocolPaused` → "The protocol is paused; withdrawals still work", `ReviewWindowClosed(endsAt)` → localized time). Unknown errors show a generic message plus the raw selector. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | Error missing from the map: test fails (exhaustiveness test against the ABI). |
| Security considerations | Messages never echo untrusted strings as HTML. |
| Test cases | WEB-T20 unit: every ABI error has a message; WEB-T21 unit: arguments interpolated; WEB-T22 unit: unknown selector fallback |
| Expected test result | All pass |
| Criterion | F, G |
| Deliverable | D5 |

### Pages

#### AC-WEB-06 — Landing page
| Field | Value |
|---|---|
| Description | Public page at `/` explaining what MilestoneX is (general milestone escrow, not a marketplace), the role model, the trust model in plain words, test-ETH-only notice and links to Connect / Create agreement / Dashboard. |
| Actor / role | Visitor |
| Preconditions | None |
| Expected behavior | Renders without a wallet and without the indexer. Shows a "test network, no real funds" notice and the configured network. No fabricated statistics: any counters come from the indexer or are omitted. |
| State transition | n/a |
| Authorization | Public |
| Failure conditions | Indexer down: the stats strip is hidden, page still renders. |
| Security considerations | No claims of legal enforceability or identity verification. |
| Test cases | WEB-T23 e2e: renders with no wallet; WEB-T24 e2e: renders with indexer offline; WEB-T25 a11y: axe scan |
| Expected test result | Pass; axe: zero serious/critical violations |
| Criterion | F |
| Deliverable | D5 |

#### AC-WEB-07 — Dashboard
| Field | Value |
|---|---|
| Description | `/dashboard` lists the connected account's agreements grouped by role (as funder, as recipient, as approver, as arbitrator) with status, next deadline, and "action required" badges; shows total claimable per agreement and a "Claim" shortcut. |
| Actor / role | Connected user |
| Preconditions | Wallet connected; indexer reachable (list data) |
| Expected behavior | Data comes from GraphQL filtered by address. Action-required badge examples: recipient: "Submit evidence (due in 2d)"; approver: "Review submission (window ends in 3h)"; funder: "Fund agreement"; anyone: "Auto-approval available". Sorted by urgency. Empty state for no agreements with a Create button. |
| State transition | n/a |
| Authorization | Read-only; address filter only affects the query, not access (data is public). |
| Failure conditions | Indexer unavailable: fall back to on-chain `getLogs` for `AgreementCreated` filtered by indexed funder/recipient (bounded block range, from the deployment block) and show a "limited view" notice (AC-IDX-13). Not connected: prompt to connect. |
| Security considerations | Badges are advisory; actions re-check on-chain state (XR-1). |
| Test cases | WEB-T26 e2e: shows agreements per role; WEB-T27 e2e: empty state; WEB-T28 e2e: indexer offline fallback; WEB-T29 unit: urgency sorting and badge derivation from fixtures |
| Expected test result | All pass |
| Criterion | F, C |
| Deliverable | D5 |

#### AC-WEB-08 — Create agreement
| Field | Value |
|---|---|
| Description | Form (React Hook Form + Zod) to create an agreement: recipient, approver (default: the funder), arbitrator (pick from approved arbitrators read via the indexer, validated on-chain with `isApprovedArbitrator`), activation deadline, review/dispute/arbitration windows, timeout recipient split (bps shown as %), 1–20 milestones (title, amount in ETH, due date), optional off-chain description uploaded to IPFS (AC-IPFS) to produce `metadataHash`/`specHash`. |
| Actor / role | Any connected account (becomes funder) |
| Preconditions | Connected, right network, protocol not paused |
| Expected behavior | Zod schema mirrors BR-01..BR-07 and BR-03: 1–20 milestones; amount > 0 and ≤ uint128 max; parse ETH with viem `parseEther` (no floating point); activation deadline in the future; each due date > activation deadline; windows between 10 minutes and 90 days; bps 0–10000; non-zero addresses (EIP-55 checksummed input accepted, lowercased input accepted); role separation (funder ≠ recipient, approver ≠ recipient, arbitrator ∉ {funder, recipient, approver}). A review step shows all terms, the computed total, and the windows in human units before signing. On success the UI reads `AgreementCreated` from the receipt, shows the agreement id and `termsHash`, and a shareable link for the recipient. |
| State transition | A1 (None → Proposed) |
| Authorization | Contract: anyone. UI: wallet connected. |
| Failure conditions | Each Zod violation shows an inline message; contract errors map via AC-WEB-05: `InvalidMilestoneCount`, `InvalidMilestoneAmount`, `InvalidDueDate`, `InvalidActivationDeadline`, `InvalidWindow`, `InvalidBps`, `InvalidParticipants`, `ArbitratorNotApproved`, `ProtocolPaused`. |
| Security considerations | Client validation is a convenience; the contract is authoritative. Warn if the arbitrator is not in the approved list. Do not allow personal data in on-chain-bound fields (hint text; metadata goes to IPFS, not chain). Never use `Number` for wei amounts. |
| Test cases | WEB-T30 unit: schema accepts a valid fixture; WEB-T31 unit: one test per rule violation (BR-01..BR-07, role separation); WEB-T32 unit: ETH parsing (0.000000000000000001, 1e-18 edge, too many decimals rejected); WEB-T33 e2e: create → id and termsHash displayed; WEB-T34 e2e: contract revert displayed |
| Expected test result | All pass; termsHash shown equals the chain's `AgreementCreated.termsHash` |
| Criterion | F, A |
| Deliverable | D5 |

#### AC-WEB-09 — Agreement details page
| Field | Value |
|---|---|
| Description | `/agreements/[id]` shows terms (parties with role labels and "you" marker, amounts, windows, deadlines, `termsHash`, `metadataHash` and a verified link to the off-chain document), agreement status stepper (Proposed/Accepted/Funded/Active/Completed/Cancelled), funds summary (funded, released, refunded, locked from `getAccount`/`lockedOf`), per-milestone cards with status, due date, countdown to the next window boundary, evidence list (CID, hash, verification state), and an event timeline from the indexer. |
| Actor / role | Anyone (read), parties (actions) |
| Preconditions | `agreementId` exists |
| Expected behavior | On-chain reads populate status and balances (XR-1); the timeline and evidence history come from the indexer. Unknown id: not-found state. Countdowns use the latest block timestamp, not the browser clock, and show the exact boundary semantics of BR-13 (e.g. "review window closes at 14:05:12; after that anyone can auto-approve"). |
| State transition | Reflects A1..A8, M1..M10 |
| Authorization | Public read |
| Failure conditions | `AgreementNotFound` → not-found page. RPC down → error state with retry (AC-WEB-15). |
| Security considerations | Evidence URLs are rendered as links with `rel="noopener noreferrer"`, never embedded or executed; filenames/strings from IPFS metadata are escaped. |
| Test cases | WEB-T35 e2e: all statuses render from fixtures; WEB-T36 e2e: not-found; WEB-T37 unit: countdown boundary maths against BR-13; WEB-T38 e2e: on-chain vs indexer disagreement shows chain value |
| Expected test result | All pass |
| Criterion | F, A |
| Deliverable | D5 |

#### AC-WEB-10 — Accept and fund
| Field | Value |
|---|---|
| Description | Recipient accepts by passing the `termsHash` the UI recomputed/loaded; funder funds the exact `totalAmount` in one `fund` call. |
| Actor / role | Recipient (accept), funder (fund) |
| Preconditions | Accept: status Proposed or Funded, before `activationDeadline`. Fund: status Proposed or Accepted, before the deadline, not funded. |
| Expected behavior | The accept screen shows the full terms and the hash that will be submitted, and requires an explicit checkbox "I have reviewed the terms". The fund button sends `msg.value = totalAmount` read from the chain (not editable). The agreement becomes Active when both are done; the UI shows the activation. |
| State transition | A2, A3 (accept); A4, A5 (fund) |
| Authorization | Recipient / funder only (`NotAgreementParty`, `NotFunder`) |
| Failure conditions | `TermsHashMismatch`, `ActivationDeadlinePassed`, `InvalidAgreementStatus`, `AlreadyFunded`, `IncorrectFundingAmount`, `ProtocolPaused` |
| Security considerations | Binding acceptance to `termsHash` defends against a UI or indexer showing different terms (SECURITY §2). The UI recomputes the hash from on-chain terms and warns on mismatch with the indexer. |
| Test cases | WEB-T39 e2e: accept then fund → Active; WEB-T40 e2e: fund then accept → Active; WEB-T41 e2e: wrong account sees no action; WEB-T42 unit: funding value equals chain total |
| Expected test result | All pass |
| Criterion | F, A |
| Deliverable | D5 |

#### AC-WEB-11 — Milestone workflow actions
| Field | Value |
|---|---|
| Description | Submit evidence (recipient), approve / reject (approver), approve after review timeout (anyone), reclaim expired milestone (funder), cancel / expire agreement, refund cancelled agreement. |
| Actor / role | Per SRS §2.1 |
| Preconditions | Per SRS §6 transition table (M1..M9, A6, A7) |
| Expected behavior | Each action is available only when its preconditions hold per the latest chain state and block time, with a tooltip stating why it is unavailable otherwise ("Review window ends in 2h; auto-approval opens at 14:05"). Submit calls the evidence flow (AC-IPFS-01, -03) and sends `evidenceHash` + `ipfs://CID`. Reject requires a reason uploaded the same way. Post-pause grace (`timeoutsEnabledAt`) is considered for timeout actions (AC-WEB-17). |
| State transition | M1, M2, M3, M4, M5, M8, M9, A6, A7, A8 (via events) |
| Authorization | Contract-enforced; UI mirrors the SRS matrix (AC-WEB-16) |
| Failure conditions | `DeadlinePassed`, `EmptyCommitment`, `ReviewWindowClosed`, `ReviewWindowOpen`, `DeadlineNotReached`, `DisputeWindowOpen`, `InvalidMilestoneStatus`, `NotApprover`, `NotRecipient`, `NotFunder`, `PostPauseGraceActive` |
| Security considerations | Boundary semantics follow BR-13 exactly (half-open windows); the UI never offers an action that is only valid in the next second without saying so. |
| Test cases | WEB-T43 e2e: each action happy path (with AC-E2E scenarios); WEB-T44 unit: availability function table-tested at `t-1`, `t`, `t+1` for each window; WEB-T45 unit: matches the SRS permissions matrix |
| Expected test result | All pass |
| Criterion | A, F |
| Deliverable | D5 |

#### AC-WEB-12 — Claim funds (pull withdrawal)
| Field | Value |
|---|---|
| Description | Credited accounts view `claimable(agreementId, account)` and call `claim` (to self) or `claimTo` (to another address after an explicit confirmation of the destination). |
| Actor / role | Funder or recipient with a balance |
| Preconditions | `claimable > 0` |
| Expected behavior | Claim works while the protocol is paused (UI does not disable it on `paused()`). After confirmation, balance shows 0, and `PaymentClaimed` or `RefundClaimed` appears in history. `claimTo` rejects the zero address client-side and shows the destination in full for confirmation. |
| State transition | n/a (balance only) |
| Authorization | Only the credited account (`NothingToClaim` otherwise) |
| Failure conditions | `NothingToClaim`, `ZeroAddress`, `Errors.FailedCall` (recipient contract rejects ETH: message suggests `claimTo`) |
| Security considerations | INV-14 (pause never blocks), INV-16 (failed withdrawal isolation) |
| Test cases | WEB-T46 e2e: claim after approval; WEB-T47 e2e: claim while paused succeeds; WEB-T48 unit: zero-address rejection |
| Expected test result | All pass |
| Criterion | A, F, E |
| Deliverable | D5 |

#### AC-WEB-13 — Disputes page
| Field | Value |
|---|---|
| Description | `/disputes` lists disputes relevant to the connected account (as funder, recipient, arbitrator) with state (Open, Resolved, resolved by timeout), deadline countdown and amount at stake; `/disputes/[id]` shows reason/evidence/ruling documents (verified, AC-IPFS-04), the evidence timeline, and role-specific actions: open dispute (from the milestone card), add evidence, arbitrator ruling (slider/field `0..amount`, preview of both payouts), "resolve by timeout" (shows the pre-agreed split). |
| Actor / role | Funder, recipient, named arbitrator, anyone (timeout) |
| Preconditions | Per M6, M7, M10 |
| Expected behavior | Ruling form validates `recipientAmount ≤ amount` and shows funder = amount − recipientAmount. Arbitrator action visible only to the named address that still holds `ARBITRATOR_ROLE` (read `isApprovedArbitrator`). After the deadline, the arbitrator form is replaced with the timeout action. |
| State transition | M6, M7, M10 |
| Authorization | `NotDisputeParty`, `NotArbitrator`, `ArbitratorNoLongerApproved` |
| Failure conditions | `DisputeNotOpen`, `ArbitrationWindowClosed`, `ArbitrationWindowOpen`, `RecipientAmountTooHigh`, `EmptyCommitment`, `PostPauseGraceActive` |
| Security considerations | INV-08..INV-10. The UI must show that the timeout split is the agreed `timeoutRecipientBps`, not arbitrary. |
| Test cases | WEB-T49 e2e: open, add evidence, rule; WEB-T50 e2e: timeout resolution; WEB-T51 unit: amount split preview and rounding (floor) matches INV-10; WEB-T52 e2e: non-arbitrator sees no ruling form |
| Expected test result | All pass |
| Criterion | A, F |
| Deliverable | D5 |

#### AC-WEB-14 — Transaction history page
| Field | Value |
|---|---|
| Description | `/history` lists on-chain events involving the connected account (or a pasted address) with type, agreement, amount, time, and explorer link, filterable by agreement and event type, paginated. |
| Actor / role | Connected user |
| Preconditions | Indexer reachable, else fallback |
| Expected behavior | Source is the indexer's event entities (AC-IDX). Each row shows the transaction hash and block number; timestamps are block timestamps. Credits, claims and refunds are distinguished (`FundsCredited` reason vs `PaymentClaimed`/`RefundClaimed`). Pending local transactions (not yet indexed) are shown at top with a "pending/indexing" badge, from the browser store. |
| State transition | n/a |
| Authorization | Public data |
| Failure conditions | Indexer down: show only local-pending and chain-log fallback for the last N blocks with a notice. |
| Security considerations | Local pending list is advisory, never used to enable actions. |
| Test cases | WEB-T53 e2e: history rows after a full flow; WEB-T54 e2e: filters; WEB-T55 e2e: pending badge then replaced by indexed row; WEB-T56 e2e: indexer offline |
| Expected test result | All pass |
| Criterion | F, C |
| Deliverable | D5 |

#### AC-WEB-15 — Required UI states
| Field | Value |
|---|---|
| Description | Every data-driven view implements: loading (skeletons, no layout jump), empty, error (with retry and a non-technical message plus technical detail disclosure), success feedback, pending (transaction in flight), disabled (with reason), unauthorized (role-restricted action hidden or explained), not-found, wrong-network, wallet-disconnected, protocol-paused, indexer-stale, and read-only/limited-view states. |
| Actor / role | Any |
| Preconditions | n/a |
| Expected behavior | A shared set of components (`<StateBoundary>`, `<EmptyState>`, `<ErrorState>`, `<TxStatus>`, `<DisabledReason>`) is used by all pages. A Storybook-free "states gallery" test page or Playwright fixtures render each state. Errors never leave a blank screen; a global error boundary exists. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | A page lacking one of the states fails the checklist test. |
| Security considerations | Error details do not leak server secrets (Pinata responses are mapped to safe messages). |
| Test cases | WEB-T57 e2e: per-page checklist (loading, empty, error, not-found) using route interception to force each; WEB-T58 unit: component snapshots/behaviour; WEB-T59 e2e: global error boundary |
| Expected test result | All pass |
| Criterion | F |
| Deliverable | D5 |

#### AC-WEB-16 — Role-dependent actions
| Field | Value |
|---|---|
| Description | Action visibility/enabling derives from one pure function `availableActions(state, account, now)` mirroring SRS §2.1 and §5–§6. |
| Actor / role | All roles |
| Preconditions | n/a |
| Expected behavior | Funder sees: fund, cancel, dispute (Submitted, in review window), reclaim, refund-cancelled, claim, approve/reject only if also the approver. Recipient: accept, decline, submit, resubmit, dispute (Rejected, in window), claim. Approver: approve, reject. Arbitrator: resolve. Anyone: auto-approve, resolve-by-timeout, expire, refund-cancelled. Unlisted actions are hidden, or disabled with a reason when it helps understanding. Admin/pauser/manager capabilities are not exposed in the product UI (out of scope; done via scripts). |
| State transition | n/a |
| Authorization | UI mirrors; contract enforces. A test sends each forbidden action directly to the contract and expects the revert (AC-E2E-09). |
| Failure conditions | UI shows an action the contract would reject for role reasons: test failure. |
| Security considerations | UI gating is not security; documented as such. |
| Test cases | WEB-T60 unit: full role × state × time matrix against the SRS table; WEB-T61 e2e: each role's action set on one agreement |
| Expected test result | Matrix test has no mismatch |
| Criterion | A, F |
| Deliverable | D5 |

#### AC-WEB-17 — Pause and post-pause grace awareness
| Field | Value |
|---|---|
| Description | The app reads `governance.paused()` and `timeoutsEnabledAt()`. |
| Actor / role | Any |
| Preconditions | n/a |
| Expected behavior | While paused: banner "Protocol paused — actions are disabled, withdrawals still work"; write buttons except claim disabled. During grace (`now < timeoutsEnabledAt`): timeout actions disabled with the enable time shown. Auto-expiry (7 days) is reflected because the app uses `paused()` (which includes expiry). |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | `ProtocolPaused`, `PostPauseGraceActive` mapped (AC-WEB-05) |
| Security considerations | INV-14; SRS §7.6 |
| Test cases | WEB-T62 e2e: pause via script then verify banner and claim still enabled; WEB-T63 e2e: grace window disables timeout actions; WEB-T64 e2e: pause expiry restores actions |
| Expected test result | All pass |
| Criterion | A, E, F |
| Deliverable | D5 |

#### AC-WEB-18 — Responsive layout
| Field | Value |
|---|---|
| Description | All pages usable from 320 px to 1440 px wide. |
| Actor / role | Any |
| Preconditions | n/a |
| Expected behavior | Mobile-first Tailwind layout: no horizontal page scroll at 320 px, tables become stacked cards below `md`, tap targets at least 44×44 CSS px, forms single column on mobile, sticky primary action on the agreement page. Long addresses and hashes truncate with copy buttons and never overflow. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | Horizontal overflow or clipped actions at 320, 375, 768, 1024, 1440 px. |
| Security considerations | None. |
| Test cases | WEB-T65 e2e: per-page viewport sweep asserts `scrollWidth <= clientWidth`; WEB-T66 e2e: screenshot review at 3 widths stored in `docs/evidence/` |
| Expected test result | No overflow; screenshots recorded |
| Criterion | F |
| Deliverable | D5 |

#### AC-WEB-19 — Accessibility and contrast tokens
| Field | Value |
|---|---|
| Description | WCAG 2.1 AA for text, controls and focus. Design tokens per XR-2: `--mx-muted-text: #6B5F56` replaces `#82756B` for text; focus ring `#5D4037` 2 px with offset; `#B48A64` is decorative or used only with a non-colour cue. |
| Actor / role | All users, including keyboard and screen-reader users |
| Preconditions | n/a |
| Expected behavior | Semantic landmarks, one `h1` per page, form labels bound to inputs, errors announced (`aria-live`/`aria-describedby`), status badges carry text not only colour, dialogs trap focus and restore it, all actions reachable by keyboard, `prefers-reduced-motion` respected, countdowns are not announced every second. A contrast unit test asserts each text/background token pair in `globals.css` reaches 4.5:1 (3:1 for large text and UI boundaries). |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | Any pair below threshold; axe serious/critical violation. |
| Security considerations | None. |
| Test cases | WEB-T67 unit: token contrast pairs; WEB-T68 e2e: axe-core on each page and key dialog; WEB-T69 e2e: keyboard-only create-agreement run |
| Expected test result | All pass; zero serious/critical axe violations |
| Criterion | F |
| Deliverable | D5 |

#### AC-WEB-20 — Configuration and secret hygiene
| Field | Value |
|---|---|
| Description | Environment is validated with Zod at boot: `NEXT_PUBLIC_CHAIN_ID`, `NEXT_PUBLIC_RPC_URL`, contract addresses, `NEXT_PUBLIC_INDEXER_GRAPHQL_URL`; server-only `PINATA_JWT`, `PINATA_GATEWAY`. |
| Actor / role | Developer / CI |
| Preconditions | `.env.local` or Vercel env |
| Expected behavior | Missing or malformed values fail fast with a clear message. A build-output scan test asserts the client bundle contains no `PINATA_JWT` value, no private key pattern (`0x` + 64 hex not in ABI/hash fixtures) and no RPC key. Public RPC URL is the only RPC exposed and must not embed a secret key where avoidable (use a restricted key if the provider requires one). |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | Secret detected in bundle: CI fails. |
| Security considerations | NFR-SEC-07 |
| Test cases | WEB-T70 unit: env schema; WEB-T71 CI: bundle scan after `next build`; WEB-T72 CI: secret scan over the tree |
| Expected test result | All pass |
| Criterion | E, G |
| Deliverable | D5 |

#### AC-WEB-21 — Level 1 verification explained (authorized approval, not an oracle)
| Field | Value |
|---|---|
| Description | The frontend states plainly that Level 1 verification is **authorized human approval**, not automatic verification of real-world delivery. |
| Actor / role | Any user |
| Preconditions | n/a |
| Expected behavior | The landing page, the create-agreement review step (next to the approver field) and the milestone card show a short explanation: "The approver you name decides whether a milestone is accepted. MilestoneX records who approved what and when; it does not check that the work is genuine. If the approver is silent, approval happens automatically after the review window; if you disagree, you can open a dispute." The approver field explains the consequence of choosing the funder as approver. No UI text claims automatic, oracle-based or "verified" delivery (the word "verified" is reserved for evidence hash integrity, AC-IPFS-04). |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | Copy missing on any of the three places; wording implying automatic verification |
| Security considerations | Avoids misleading users about the trust model (SECURITY_DESIGN §2) |
| Test cases | WEB-T77 e2e: explanation text present on landing, create review step and milestone card; WEB-T78 unit: copy constants referenced by all three components; WEB-T79 review: grep of UI strings for forbidden claims |
| Expected test result | Pass |
| Criterion | A, F |
| Deliverable | D5 |

### Indexer (Envio HyperIndex, `services/indexer`)

Event source of truth: `docs/CONTRACT_DESIGN.md` §7. Contracts indexed: `ProjectRegistry`, `MilestoneEscrow`, `DisputeResolver`, `EscrowGovernance` (a fourth contract entry, for role and pause events). Config: local chain 31337 through `rpc: http://localhost:8545`, `start_block` = deployment block from `deployments/<network>.json`; Sepolia through HyperSync with the Sepolia deployment block. IDs: `agreementId` as entity id; `${agreementId}-${milestoneId}` for milestones; `disputeId`; events as `${chainId}_${blockNumber}_${logIndex}`.

#### AC-IDX-01 — Schema and entities
| Field | Value |
|---|---|
| Description | `schema.graphql` defines `Agreement`, `Milestone`, `Dispute`, `DisputeEvidence`, `Evidence` (submission), `Credit`, `Claim`, `ArbitratorRole`, `ProtocolState`, and a generic append-only `EventLog` (one row per indexed event, with `txHash`, `blockNumber`, `timestamp`, `type`, `agreementId`, `actor`). Status enums mirror the contract enums (`AgreementStatus`, `MilestoneStatus`, `DisputeStatus`, `CreditReason`, `CancelReason`). Amounts are `BigInt`; hashes `String` (hex); `milestoneId = 2^256-1` sentinel from `FundsCredited` is stored as null plus a boolean `agreementLevel`. |
| Actor / role | Indexer |
| Preconditions | ABIs from `packages/contracts` |
| Expected behavior | Every field the frontend needs (AC-WEB-07, -09, -13, -14) is derivable without storage reads. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | A needed field absent from every event: raise to Agent A before D2 freezes events (see open question O-1 in the phase-2 report). |
| Security considerations | The indexer is non-authoritative (SECURITY §2). |
| Test cases | IDX-T01 schema compile (`envio codegen`); IDX-T02 field coverage check against the frontend query list |
| Expected test result | Codegen succeeds; every frontend query resolves against the schema |
| Criterion | C, F |
| Deliverable | D4 |

#### AC-IDX-02 — Registry events: creation and acceptance
| Field | Value |
|---|---|
| Description | Handlers for `AgreementCreated`, `MilestoneDefined`, `AgreementAccepted`, `AgreementActivated`, `AgreementCancelled`, `AgreementCompleted`, `EscrowSet`. |
| Actor / role | Indexer |
| Preconditions | Event emitted on the configured chain |
| Expected behavior | `AgreementCreated` creates `Agreement` (status Proposed, all terms, `termsHash`, `metadataHash`, funder, recipient, approver, arbitrator, windows, bps, `totalAmount`, `milestoneCount`). `MilestoneDefined` creates `Milestone` (Pending, amount, dueDate, `specHash`). `AgreementAccepted` sets `acceptedAt` and moves Proposed→Accepted or keeps Funded until `AgreementActivated`. `AgreementActivated` sets Active and `activatedAt`. `AgreementCancelled` sets Cancelled and `cancelReason`. `AgreementCompleted` sets Completed. `EscrowSet` stores the wired address in `ProtocolState`. |
| State transition | A1, A2, A3, A5, A6, A7, A8 |
| Authorization | n/a |
| Failure conditions | A `MilestoneDefined` before its `AgreementCreated` within one block cannot happen (same tx, ordered by log index); a handler receiving an unknown agreement logs and throws (no silent skip). |
| Security considerations | Idempotent handlers: replaying a block yields identical entities. |
| Test cases | IDX-T03 mock-DB: create agreement with 3 milestones; IDX-T04 accept before and after funding; IDX-T05 cancel reasons; IDX-T06 completion; IDX-T07 replay idempotency |
| Expected test result | Entity fields equal fixtures |
| Criterion | C, G |
| Deliverable | D4 |

#### AC-IDX-03 — Escrow events: funding and milestone lifecycle
| Field | Value |
|---|---|
| Description | Handlers for `EscrowFunded`, `MilestoneSubmitted`, `MilestoneApproved`, `MilestoneRejected`, `MilestoneRefunded`, `MilestoneDisputed`, `MilestoneSettled`. |
| Actor / role | Indexer |
| Preconditions | n/a |
| Expected behavior | `EscrowFunded` sets `funded`, status Funded (or leaves Active if `AgreementActivated` follows in the same tx). `MilestoneSubmitted` appends an `Evidence` row (hash, URI, submissionCount, submitter, time) and sets the milestone Submitted with `lastActionAt`. `MilestoneApproved` sets Approved with `autoApproved` flag and approver/keeper. `MilestoneRejected` sets Rejected with reason hash and URI. `MilestoneRefunded` sets Refunded. `MilestoneDisputed` sets Disputed. `MilestoneSettled` sets Resolved with `toRecipient`, `toFunder`, `byTimeout`. Derived `locked/released/refunded` totals on `Agreement` follow `FundsCredited`. |
| State transition | A4, A5, M1–M10 |
| Authorization | n/a |
| Failure conditions | Out-of-order status (e.g. approval for a Pending milestone) is logged as an inconsistency entity for investigation rather than silently accepted. |
| Security considerations | Status is derived only from events, never inferred from time. Time-based UI hints are computed client-side. |
| Test cases | IDX-T08 funding; IDX-T09 submit→resubmit increments `submissionCount` and keeps all evidence rows; IDX-T10 approve manual vs auto; IDX-T11 reject; IDX-T12 refund; IDX-T13 dispute and settlement; IDX-T14 inconsistency logged |
| Expected test result | As fixtures |
| Criterion | C, G, A |
| Deliverable | D4 |

#### AC-IDX-04 — Escrow events: credits and claims
| Field | Value |
|---|---|
| Description | Handlers for `FundsCredited`, `PaymentClaimed`, `RefundClaimed`, `SurplusSwept`, `DisputeResolverSet`. |
| Actor / role | Indexer |
| Preconditions | n/a |
| Expected behavior | `FundsCredited` creates a `Credit` (account, amount, reason, milestone or agreement-level) and increments the per-(agreement, account) `claimableIndexed`. `PaymentClaimed` / `RefundClaimed` create `Claim` rows and decrement `claimableIndexed`. The indexed balance must equal on-chain `claimable` when the indexer is caught up (checked by a reconciliation test and a debug query). `SurplusSwept` and `DisputeResolverSet` update `ProtocolState`. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | Negative indexed balance triggers an inconsistency entity. |
| Security considerations | The UI never enables a claim solely from the indexed balance (XR-1). |
| Test cases | IDX-T15 credit+claim sequence returns to zero; IDX-T16 cancellation refund path; IDX-T17 reconcile against a Hardhat run (integration, D4) |
| Expected test result | Indexed equals on-chain |
| Criterion | C, G |
| Deliverable | D4 |

#### AC-IDX-05 — Resolver events
| Field | Value |
|---|---|
| Description | Handlers for `DisputeOpened`, `DisputeEvidenceSubmitted`, `DisputeResolved`. |
| Actor / role | Indexer |
| Preconditions | n/a |
| Expected behavior | `DisputeOpened` creates `Dispute` (milestone link, opener, amount at stake, deadline, reason hash/URI). `DisputeEvidenceSubmitted` appends `DisputeEvidence` (it has only `disputeId`, so the handler loads the `Dispute` to attach `agreementId`). `DisputeResolved` sets Resolved with `recipientAmount`, `funderAmount`, `byTimeout`, ruling hash/URI, resolver. |
| State transition | M6, M7, M10 |
| Authorization | n/a |
| Failure conditions | Evidence for an unknown dispute: inconsistency entity |
| Security considerations | None beyond XR-1 |
| Test cases | IDX-T18 open/evidence/resolve; IDX-T19 timeout resolution flagged `byTimeout`; IDX-T20 multiple evidence submissions ordered |
| Expected test result | As fixtures |
| Criterion | C, G |
| Deliverable | D4 |

#### AC-IDX-06 — Governance events
| Field | Value |
|---|---|
| Description | Handlers for OZ `RoleGranted`/`RoleRevoked` (only `ARBITRATOR_ROLE` and `PAUSER_ROLE` stored), `Paused`/`Unpaused`. |
| Actor / role | Indexer |
| Preconditions | Governance address in config |
| Expected behavior | `ArbitratorRole` rows maintain the approved-arbitrator list used by the create form; `ProtocolState` records `pausedAt`, `pausedBy`, last unpause time. Auto-expiry of a pause has no event, so the UI never infers "paused" from the indexer alone: it reads `paused()` on-chain (AC-WEB-17). |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | Role hash constants are compared to `keccak256("ARBITRATOR_ROLE")` computed in the handler. |
| Test cases | IDX-T21 grant/revoke arbitrator; IDX-T22 pause/unpause rows |
| Expected test result | As fixtures |
| Criterion | C, G |
| Deliverable | D4 |

#### AC-IDX-07 — GraphQL query contract
| Field | Value |
|---|---|
| Description | Documented queries the frontend uses, served by Hasura: agreements by participant (funder/recipient/approver/arbitrator), agreement by id with milestones/evidence/disputes/credits, events by agreement and by actor (paginated, ordered by block and log index), disputes by participant, approved arbitrators, protocol state, indexer status (latest indexed block). |
| Actor / role | Frontend |
| Preconditions | Indexer running |
| Expected behavior | Queries live in `apps/web/src/graphql/*.ts` as typed documents with Zod-validated responses (the frontend validates what it receives). Pagination via `limit/offset` with deterministic ordering. Addresses are lower-cased consistently on write and on query. |
| State transition | n/a |
| Authorization | Read-only public data. Hasura admin secret is local-only and never shipped to the client. |
| Failure conditions | GraphQL errors surfaced as the error state (AC-WEB-15) |
| Security considerations | No mutation or admin endpoint is reachable from the browser; hosted deployment exposes the public read endpoint only. |
| Test cases | IDX-T23 query documents compile against the schema; IDX-T24 Zod response validation on fixtures; IDX-T25 integration: queries return expected rows after the E2E flow |
| Expected test result | All pass |
| Criterion | C, F |
| Deliverable | D4 |

#### AC-IDX-08 — Idempotency and derived state
| Field | Value |
|---|---|
| Description | Re-processing any range of blocks (restart, reorg rollback) yields the same state. |
| Actor / role | Indexer |
| Preconditions | n/a |
| Expected behavior | Handlers use deterministic IDs; no handler depends on wall-clock time or external calls (no RPC reads inside handlers unless explicitly Effect-API-wrapped and cached); aggregates are recomputed from event sequence only. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | Divergence after replay is a test failure |
| Security considerations | Determinism supports "anyone can rebuild history from events" (SRS §1.1). |
| Test cases | IDX-T26 replay a recorded event stream twice into a mock DB and compare snapshots |
| Expected test result | Snapshots identical |
| Criterion | C, G |
| Deliverable | D4 |

#### AC-IDX-09 — Reorg handling
| Field | Value |
|---|---|
| Description | `rollback_on_reorg: true` (explicitly set, even though current default is true) with a stated `max_reorg_depth` per chain, and the frontend treats unconfirmed data as provisional. |
| Actor / role | Indexer, frontend |
| Preconditions | Sepolia via HyperSync (detection guaranteed); local chain via RPC (detection best-effort, documented) |
| Expected behavior | After a reorg the indexer rolls back affected entities and re-indexes; the UI shows data for blocks within `max_reorg_depth` of head with a "not final" marker; the history page keys rows by `(blockNumber, logIndex, txHash)` so a replaced transaction disappears. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | RPC-based local reorg undetected: documented limitation, not required to test on Sepolia |
| Security considerations | Chain remains truth (XR-1); UI actions use on-chain reads |
| Test cases | IDX-T27 Envio mock-DB/rollback test if supported by the framework (else documented manual reorg test using Hardhat `evm_snapshot`/`evm_revert` and a restart); IDX-T28 config assertion for `rollback_on_reorg` |
| Expected test result | Entities match the post-reorg chain; or documented manual procedure with recorded output |
| Criterion | C, E, G |
| Deliverable | D4 |

#### AC-IDX-10 — Local development and CI path
| Field | Value |
|---|---|
| Description | Documented, reproducible start of the indexer against the local Hardhat node: `pnpm --filter indexer dev` with Docker (or Podman) inside WSL2 on Windows. Mock-DB tests run without Docker. |
| Actor / role | Developer, CI |
| Preconditions | Docker or Podman available for the full stack; none for mock tests |
| Expected behavior | One documented command sequence from clean clone to GraphQL at `localhost:8080/v1/graphql`. Hardhat node, deploy script, indexer start-block wiring are scripted. CI runs mock-DB tests only (no Docker). |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | Missing Docker: script prints a clear prerequisite error and points to the hosted-Envio fallback in `docs/DECISIONS.md` ADR-007 |
| Security considerations | Local Hasura admin secret (`testing`) is bound to localhost only and never used in production configuration |
| Test cases | IDX-T29 documented smoke: deploy, create agreement, query it via GraphQL; IDX-T30 CI: `pnpm --filter indexer test` |
| Expected test result | Smoke transcript recorded in `docs/TEST_RESULTS.md` |
| Criterion | G |
| Deliverable | D4 |

#### AC-IDX-11 — Sepolia / hosted configuration
| Field | Value |
|---|---|
| Description | Indexer configuration for Sepolia (chain 11155111) with the recorded deployment block, deployable to Envio's hosted service, producing the public GraphQL URL used in `NEXT_PUBLIC_INDEXER_GRAPHQL_URL`. |
| Actor / role | Deployer |
| Preconditions | Contracts deployed on Sepolia; Envio token (kept out of the repo) |
| Expected behavior | Indexer syncs from the deployment block; the frontend on Vercel reads from it. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | Wrong start block (too late) loses early events: smoke test creates an agreement then checks both chain and indexer |
| Security considerations | No token in repo; `.env*` ignored |
| Test cases | IDX-T31 Sepolia smoke (D6) |
| Expected test result | Agreement visible in GraphQL within the expected delay |
| Criterion | G, F |
| Deliverable | D6 Part A (configuration prepared in D4) |
| Status | PARTIAL (D6 Part A): live read-only check run 2026-11-27 via `pnpm --filter web check:indexer`: chain 11155111, start block 12219987, lag 0 blocks, Inconsistency empty, OK. IDX-T31 (create an agreement then compare chain and indexer) PENDING USER DEPLOYMENT/manual smoke. |

#### AC-IDX-12 — Indexer delay handling
| Field | Value |
|---|---|
| Description | After a confirmed transaction the UI waits for the indexer to reach that block. |
| Actor / role | Frontend |
| Preconditions | Confirmed transaction at block B |
| Expected behavior | The UI compares B with the indexer's latest indexed block (status query). Until reached: optimistic "Indexing…" badge, with data for the affected entity read from the chain. Polling backs off (1 s → 5 s) and stops after 60 s with "Indexer is behind; showing on-chain data". Lists show a "last updated at block N" indicator when lag exceeds 10 blocks. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | XR-1 |
| Test cases | WEB-T73 e2e: throttle the GraphQL route and assert badge then resolution; WEB-T74 unit: lag computation |
| Expected test result | Pass |
| Criterion | F, C |
| Deliverable | D4 (indexer status/data) and D5 (UI handling) |

#### AC-IDX-13 — Indexer unavailable
| Field | Value |
|---|---|
| Description | The product degrades gracefully when GraphQL is down or errors. |
| Actor / role | Frontend |
| Preconditions | Indexer endpoint unreachable, 5xx, or returning schema errors |
| Expected behavior | Core flows (create, accept, fund, submit, approve, reject, dispute, claim) continue to work because they only need chain reads and writes. Agreement detail loads from chain reads; dashboard and history use a bounded `getLogs` fallback from the deployment block with a "limited view" notice; arbitrator picker falls back to a manual address field validated by `isApprovedArbitrator`. A banner explains the degraded state. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | Both indexer and RPC down: full error state |
| Security considerations | XR-1 |
| Test cases | WEB-T75 e2e: block the GraphQL route and complete a full create→claim flow; WEB-T76 e2e: banners shown |
| Expected test result | Flow completes |
| Criterion | F, C |
| Deliverable | D4 (indexer status/data) and D5 (UI handling) |

### IPFS / off-chain evidence

**Commitment definition (proposed, needs Agent A confirmation, open question O-2):** documents are JSON manifests (schema-validated) that reference file CIDs. `evidenceHash = keccak256(raw bytes of the manifest as stored on IPFS)`; `evidenceURI = "ipfs://<manifest CID>"`. The CID already binds the bytes, and `evidenceHash` lets the contract and any non-IPFS reader bind them without CID parsing. Both are checked.

#### AC-IPFS-01 — Server upload route with server-only Pinata JWT
| Field | Value |
|---|---|
| Description | A Next.js route handler (`POST /api/ipfs/upload`) receives the file(s)/manifest, validates, pins with the `pinata` SDK, and returns `{ cid, size, mimeType, hash }`. The Pinata JWT exists only in server env (`PINATA_JWT`). |
| Actor / role | Connected user (recipient, funder, approver, party to a dispute) |
| Preconditions | Server env configured |
| Expected behavior | Request is validated (AC-IPFS-02), pinned with metadata name/keyvalues (`app=milestonex`, `agreementId` optional), response never includes the JWT or raw Pinata errors. The client never calls Pinata directly with the JWT. For files above the platform body limit the route issues a Pinata signed upload URL instead (documented limit: Next route bodies about 4 MB on Vercel). |
| State transition | n/a |
| Authorization | A wallet-signed nonce/message is REQUIRED (ADR-028): the server issues a short-lived single-use nonce, the wallet signs it (`personal_sign`, no gas), and the server verifies the signature with viem before accepting the upload. No anonymous pinning. Also rate-limited per address and per IP. |
| Failure conditions | Missing server env: 500 with a generic message and a server log; Pinata 4xx/5xx: 502 with a safe message |
| Security considerations | JWT never in client bundle (AC-WEB-20), logs, or responses; route is `runtime = nodejs`. |
| Test cases | IPFS-T01 unit: handler with mocked SDK; IPFS-T01b unit: missing, invalid, replayed or expired signature rejected (401); IPFS-T02 unit: error mapping hides secrets; IPFS-T03 CI: bundle scan; IPFS-T04 integration (manual, real Pinata test account, recorded without secrets) |
| Expected test result | Pass |
| Criterion | C, E |
| Deliverable | D4 |

#### AC-IPFS-02 — Size and type limits
| Field | Value |
|---|---|
| Description | Allowed MIME types and a maximum size enforced on the server (and mirrored on the client for UX). |
| Actor / role | Uploader |
| Preconditions | n/a |
| Expected behavior | Default allow list: `application/pdf`, `image/png`, `image/jpeg`, `text/plain`, `application/json`, `application/zip` (adjustable constant). Max 10 MB per file and 5 files per submission (ADR-029; constants in one config file). The server checks declared type and sniffs magic bytes; a mismatch is rejected. Filenames are sanitized (no path separators, length-capped). Empty files rejected. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | 413 too large, 415 type not allowed, 400 empty or malformed |
| Security considerations | Blocks executable and HTML uploads that could be rendered from a gateway under the app's origin; evidence is always downloaded or opened from the gateway origin, never inlined. |
| Test cases | IPFS-T05 unit: boundary sizes (limit, limit+1); IPFS-T06 unit: spoofed MIME (PNG header with .pdf type); IPFS-T07 unit: filename sanitisation |
| Expected test result | Pass |
| Criterion | E, C |
| Deliverable | D4 |

#### AC-IPFS-03 — Hash commitment matches uploaded content
| Field | Value |
|---|---|
| Description | The `evidenceHash` sent to `submitMilestone` equals `keccak256` of the exact manifest bytes pinned at the CID inside `evidenceURI`. |
| Actor / role | Recipient (submit); also approver (reject reason), parties (dispute reason/evidence), arbitrator (ruling) |
| Preconditions | Upload succeeded |
| Expected behavior | Client computes keccak256 locally over the bytes it uploaded (viem `keccak256`), compares with the hash returned by the server (server computes the same independently), and only then enables the transaction. A zero hash is never sent (`EmptyCommitment`). |
| State transition | M1, M2, M5, dispute reasons/evidence |
| Authorization | n/a |
| Failure conditions | Mismatch: submission blocked with "Upload integrity check failed, retry" |
| Security considerations | Commits to the exact content; later tampering at the gateway is detectable (AC-IPFS-04). |
| Test cases | IPFS-T08 unit: hash equality on fixtures; IPFS-T09 e2e: submission transaction carries the same hash as the manifest; IPFS-T10 unit: tampered upload response blocked |
| Expected test result | Pass |
| Criterion | C, E |
| Deliverable | D4 (route, hashing, verify endpoint) and D5 (submit/verify UI) |

#### AC-IPFS-04 — Integrity verification on retrieval
| Field | Value |
|---|---|
| Description | When displaying evidence the app fetches `ipfs://CID` through the configured gateway, recomputes `keccak256` and compares with the on-chain/indexed `evidenceHash`. |
| Actor / role | Any viewer |
| Preconditions | Gateway reachable |
| Expected behavior | Result badge: Verified (hash equal), Mismatch (loud warning, content not rendered), Unverified (content unavailable). A mismatch is never shown as ok. The expected hash is taken from the chain event (the indexer value only as a fallback labelled as such). Fetch uses a timeout and a size cap. Verification happens server-side (route `GET /api/ipfs/verify`) or client-side, with the same code path, tested. |
| State transition | n/a |
| Authorization | Public |
| Failure conditions | Gateway error/timeout → Unverified; malformed manifest → "Invalid document" |
| Security considerations | Treat retrieved content as untrusted: no HTML rendering, no auto-open of files. SSRF prevention: only the configured gateway host and CIDs matching a strict regex are fetched. |
| Test cases | IPFS-T11 unit: verified; IPFS-T12 unit: one flipped byte → Mismatch; IPFS-T13 unit: CID regex and SSRF rejection; IPFS-T14 e2e: mismatch warning shown |
| Expected test result | Pass |
| Criterion | C, E, F |
| Deliverable | D4 (route, hashing, verify endpoint) and D5 (submit/verify UI) |

#### AC-IPFS-05 — Unavailable content
| Field | Value |
|---|---|
| Description | Evidence that cannot be fetched does not break pages or financial actions. |
| Actor / role | Any viewer |
| Preconditions | Gateway down, CID unpinned, or offline |
| Expected behavior | Show the on-chain commitment (hash, CID, submitter, time) with "Content currently unavailable"; offer retry, an alternate public gateway, and instructions to re-pin by anyone holding the file (the hash proves the content later). Approve/reject/dispute remain possible (the approver may choose to wait), and the UI warns "approving without viewing evidence". |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | The chain guarantees the hash, not availability (SECURITY §2). Pinning is by Pinata only; documented residual risk and mitigation (users may self-pin). |
| Test cases | IPFS-T15 e2e: gateway route fails → unavailable state; IPFS-T16 e2e: actions still enabled with warning |
| Expected test result | Pass |
| Criterion | C, F |
| Deliverable | D4 (route, hashing, verify endpoint) and D5 (submit/verify UI) |

#### AC-IPFS-06 — No private data on-chain or in public pins
| Field | Value |
|---|---|
| Description | Personal or sensitive data never goes on-chain; the upload UI warns that public IPFS content is world-readable and effectively permanent, and offers optional client-side encryption (AES-GCM via Web Crypto, key shown to the user once and never sent to the server) before pinning. |
| Actor / role | Uploader |
| Preconditions | n/a |
| Expected behavior | A consent checkbox "This file contains no private data or I encrypted it" must be ticked. If encryption is chosen, the manifest records `encrypted: true`, algorithm, IV and a note; the hash commits to the ciphertext. The key is not stored by the app. Contract calls carry only hashes and CIDs. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | NFR-SEC-06; losing the key makes the content unreadable by design |
| Test cases | IPFS-T17 unit: encrypt/decrypt round trip; IPFS-T18 e2e: warning and consent required; IPFS-T19 scan: calldata contains only hash/CID |
| Expected test result | Pass |
| Criterion | E, C |
| Deliverable | D4 (route, hashing, verify endpoint) and D5 (submit/verify UI) |

#### AC-IPFS-07 — Manifest format and URI scheme
| Field | Value |
|---|---|
| Description | A versioned JSON manifest (`schemaVersion`, `kind` = `metadata`/`spec`/`evidence`/`reason`/`dispute-evidence`/`ruling`, `agreementId`, `milestoneId`, `createdAt`, `files[{name, mimeType, size, cid}]`, optional `note` ≤ 2,000 characters) validated with Zod on write and read. |
| Actor / role | Uploader, viewer |
| Preconditions | n/a |
| Expected behavior | The manifest is what gets hashed and committed. `ipfs://CID` URIs only; the gateway base is configuration. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | Schema violation on read → "Invalid document" |
| Security considerations | Schema-validated untrusted JSON; no HTML in note (rendered as text) |
| Test cases | IPFS-T20 unit: schema valid/invalid fixtures |
| Expected test result | Pass |
| Criterion | C |
| Deliverable | D4 |

### End-to-end (Playwright)

**Harness:** Playwright with a local Hardhat node, contracts deployed by the project's script, indexer mock or real as available, a mock EIP-1193 provider injected by `addInitScript` that signs with viem `privateKeyToAccount` using the well-known public Hardhat test accounts (never real keys), supporting `eth_requestAccounts`, `eth_chainId`, `wallet_switchEthereumChain`, `eth_sendTransaction`, `personal_sign` and event emitters (`accountsChanged`, `chainChanged`). Wallets: **funder**, **recipient**, **approver** (a distinct account; the funder-as-approver case is also covered), **arbitrator** (granted `ARBITRATOR_ROLE`). Time is advanced with `evm_increaseTime` + `evm_mine` through a test helper.

#### AC-E2E-01 — E2E harness and determinism
| Field | Value |
|---|---|
| Description | `pnpm --filter web e2e` boots Hardhat, deploys, seeds roles, starts the web app, and runs specs with fresh chain snapshots per spec. |
| Actor / role | CI, developer |
| Preconditions | `packages/contracts` deployed locally (D2) |
| Expected behavior | Deterministic: no sleeps based on wall clock; chain time controlled. Trace, video and screenshots kept on failure. |
| State transition | n/a |
| Authorization | Test keys are the public Hardhat dev keys only |
| Failure conditions | Flaky test fails CI after one retry and is investigated |
| Security considerations | No real keys; no network access except localhost and mocked Pinata |
| Test cases | E2E-T01 harness self-test: connect, read chain id, advance time |
| Expected test result | Pass |
| Criterion | G |
| Deliverable | D5 |
| Status | DONE (D5 phase 2): [apps/web/e2e/specs/01-harness.spec.ts](../apps/web/e2e/specs/01-harness.spec.ts). Results in `docs/TEST_RESULTS.md` "Deliverable D5 Phase 2". |

#### AC-E2E-02 — Happy path through all three wallets
| Field | Value |
|---|---|
| Description | Create (funder) → accept (recipient) → fund (funder) → submit evidence (recipient) → approve (approver) → claim (recipient) → Completed. |
| Actor / role | funder, recipient, approver |
| Preconditions | Fresh deployment |
| Expected behavior | Each step performed through the UI by switching the injected account. Final assertions: agreement Completed; recipient ETH balance increased by the amount minus gas; escrow `totalLiabilities` returns to 0; history page shows every event. |
| State transition | A1, A2, A5, M1, M3, A8 |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | Verifies the end-to-end money flow |
| Test cases | E2E-T02 |
| Expected test result | Pass; assertions above |
| Criterion | A, F, G |
| Deliverable | D5 |
| Status | DONE (D5 phase 2): [apps/web/e2e/specs/02-happy-path.spec.ts](../apps/web/e2e/specs/02-happy-path.spec.ts). Results in `docs/TEST_RESULTS.md` "Deliverable D5 Phase 2". |

#### AC-E2E-03 — Rejection and resubmission
| Field | Value |
|---|---|
| Description | Submit → reject (reason) → resubmit → approve. |
| Actor / role | recipient, approver |
| Preconditions | Active agreement |
| Expected behavior | Rejection reason document verified; `submissionCount` 2; evidence list shows both. |
| State transition | M1, M5, M2, M3 |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | n/a |
| Test cases | E2E-T03 |
| Expected test result | Pass |
| Criterion | A, F |
| Deliverable | D5 |
| Status | DONE (D5 phase 2): [apps/web/e2e/specs/03-reject-resubmit.spec.ts](../apps/web/e2e/specs/03-reject-resubmit.spec.ts). Results in `docs/TEST_RESULTS.md` "Deliverable D5 Phase 2". |

#### AC-E2E-04 — Dispute resolved by arbitrator
| Field | Value |
|---|---|
| Description | Recipient submits, approver rejects, recipient opens a dispute, both add evidence, arbitrator rules a split; both claim. |
| Actor / role | funder, recipient, approver, arbitrator |
| Preconditions | Arbitrator holds the role |
| Expected behavior | Balances match the ruling; milestone Resolved; dispute shows ruling document. |
| State transition | M1, M5, M7, M10 |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | INV-10 |
| Test cases | E2E-T04 |
| Expected test result | Pass |
| Criterion | A, F |
| Deliverable | D5 |
| Status | DONE (D5 phase 2): [apps/web/e2e/specs/04-dispute.spec.ts](../apps/web/e2e/specs/04-dispute.spec.ts). Results in `docs/TEST_RESULTS.md` "Deliverable D5 Phase 2". |

#### AC-E2E-05 — Time-based outcomes
| Field | Value |
|---|---|
| Description | With chain time advanced: auto-approval after review timeout; funder reclaim after due date; arbitration timeout split; agreement expiry before activation with cancellation refund. |
| Actor / role | anyone, funder |
| Preconditions | Time helper |
| Expected behavior | Each action unavailable one second before its boundary and available at it, in the UI. |
| State transition | M4, M8, M10 (timeout), A7 and cancellation refund |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | BR-13 boundaries |
| Test cases | E2E-T05a..d |
| Expected test result | Pass |
| Criterion | A, G |
| Deliverable | D5 |
| Status | DONE (D5 phase 2): [apps/web/e2e/specs/05-time-based.spec.ts](../apps/web/e2e/specs/05-time-based.spec.ts). Results in `docs/TEST_RESULTS.md` "Deliverable D5 Phase 2". |

#### AC-E2E-06 — Wrong network and switching
| Field | Value |
|---|---|
| Description | Provider starts on chain 1; app shows banner; switch succeeds; actions enabled. Also a rejected switch. |
| Actor / role | any |
| Preconditions | n/a |
| Expected behavior | As AC-WEB-03 |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | n/a |
| Test cases | E2E-T06 |
| Expected test result | Pass |
| Criterion | F |
| Deliverable | D5 |
| Status | DONE (D5 phase 2): [apps/web/e2e/specs/06-wrong-network.spec.ts](../apps/web/e2e/specs/06-wrong-network.spec.ts). Results in `docs/TEST_RESULTS.md` "Deliverable D5 Phase 2". |

#### AC-E2E-07 — Wallet rejection and reverted transaction
| Field | Value |
|---|---|
| Description | The mock provider rejects a request with code 4001; another test forces an on-chain revert (e.g. state changed between simulation and mining). |
| Actor / role | any |
| Preconditions | n/a |
| Expected behavior | UI shows "cancelled" and "failed" states per AC-WEB-04 and recovers (button re-enabled). |
| State transition | none |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | n/a |
| Test cases | E2E-T07a, E2E-T07b |
| Expected test result | Pass |
| Criterion | F |
| Deliverable | D5 |
| Status | DONE (D5 phase 2): [apps/web/e2e/specs/07-wallet-errors.spec.ts](../apps/web/e2e/specs/07-wallet-errors.spec.ts). Results in `docs/TEST_RESULTS.md` "Deliverable D5 Phase 2". |

#### AC-E2E-08 — Pause behaviour
| Field | Value |
|---|---|
| Description | Pauser pauses via script; UI blocks actions but allows claim; unpause; grace period blocks timeout actions until `timeoutsEnabledAt`. |
| Actor / role | pauser (script), users |
| Preconditions | n/a |
| Expected behavior | As AC-WEB-17 |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | INV-14 |
| Test cases | E2E-T08 |
| Expected test result | Pass |
| Criterion | A, E, F |
| Deliverable | D5 |
| Status | DONE (D5 phase 2): [apps/web/e2e/specs/08-pause.spec.ts](../apps/web/e2e/specs/08-pause.spec.ts). Results in `docs/TEST_RESULTS.md` "Deliverable D5 Phase 2". |

#### AC-E2E-09 — Unauthorized actions are reverted by the contract
| Field | Value |
|---|---|
| Description | For each role-restricted action, a spec sends it from a wrong account directly to the contract through the same provider and asserts the revert, and asserts the UI does not offer it. |
| Actor / role | wrong roles |
| Preconditions | n/a |
| Expected behavior | Reverts with the correct custom error; UI hides/disables action. |
| State transition | n/a |
| Authorization | Negative matrix of SRS §2.1 sampled on the web path (full matrix lives in contract tests) |
| Failure conditions | n/a |
| Security considerations | UI gating is not security |
| Test cases | E2E-T09 |
| Expected test result | Pass |
| Criterion | E, A |
| Deliverable | D5 |
| Status | DONE (D5 phase 2): [apps/web/e2e/specs/09-unauthorized.spec.ts](../apps/web/e2e/specs/09-unauthorized.spec.ts). Results in `docs/TEST_RESULTS.md` "Deliverable D5 Phase 2". |

#### AC-E2E-10 — Degraded dependencies
| Field | Value |
|---|---|
| Description | Indexer down, IPFS gateway down, RPC temporarily failing. |
| Actor / role | any |
| Preconditions | Route interception |
| Expected behavior | As AC-IDX-13, AC-IPFS-05 and an RPC error state with retry. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | n/a |
| Test cases | E2E-T10a..c |
| Expected test result | Pass |
| Criterion | F |
| Deliverable | D5 |
| Status | DONE (D5 phase 2): [apps/web/e2e/specs/10-degraded.spec.ts](../apps/web/e2e/specs/10-degraded.spec.ts). Results in `docs/TEST_RESULTS.md` "Deliverable D5 Phase 2". |

#### AC-E2E-11 — Responsive and accessibility runs
| Field | Value |
|---|---|
| Description | Viewport sweep and axe-core on every page in the happy-path run. |
| Actor / role | n/a |
| Preconditions | n/a |
| Expected behavior | As AC-WEB-18, AC-WEB-19 |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | n/a |
| Test cases | E2E-T11 |
| Expected test result | Pass |
| Criterion | F |
| Deliverable | D5 |
| Status | DONE (D5 phase 2): [apps/web/e2e/specs/11-responsive-a11y.spec.ts](../apps/web/e2e/specs/11-responsive-a11y.spec.ts). Results in `docs/TEST_RESULTS.md` "Deliverable D5 Phase 2". |

#### AC-E2E-12 — CI execution
| Field | Value |
|---|---|
| Description | GitHub Actions job runs install, lint, typecheck, unit tests, contracts tests, indexer mock tests and Playwright (headless Chromium) on every PR. |
| Actor / role | CI |
| Preconditions | Workflow file |
| Expected behavior | Green on main; Playwright report uploaded as an artifact on failure. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | No secrets needed for tests (Pinata mocked) |
| Test cases | E2E-T12 CI run URL recorded |
| Expected test result | Green run linked in `docs/TEST_RESULTS.md` |
| Criterion | G |
| Deliverable | D5 |
| Status | PARTIAL: the CI job is in [.github/workflows/ci.yml](../.github/workflows/ci.yml); no run URL until the branch is pushed (E2E-T12 stays open). PENDING USER GITHUB PUSH (docs/DEPLOYMENT.md section 1). |

#### AC-E2E-13 — Deployment smoke (Vercel + Sepolia + hosted indexer)
| Field | Value |
|---|---|
| Description | After deployment, a documented smoke test against the live URLs. |
| Actor / role | Deployer |
| Preconditions | Contracts on Sepolia, indexer hosted, Vercel project with env vars (including server-only `PINATA_JWT`) |
| Expected behavior | Landing loads over HTTPS; wallet connects on Sepolia; a small agreement is created with test ETH, evidence uploaded and verified, approved and claimed; indexer shows it; explorer links valid; no secret in the client bundle of the deployed build. Evidence (URLs, tx hashes, screenshots) stored under `docs/evidence/`. |
| State transition | Full flow |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | Only test ETH; throwaway demo accounts |
| Test cases | SMOKE-T01 manual checklist with recorded evidence; SMOKE-T02 automated Playwright run against the live URL with a funded demo account (optional) |
| Expected test result | Checklist fully ticked with links |
| Criterion | F, G |
| Deliverable | D6 Part A |
| Status | PARTIAL (D6 Part A): automated read-only smoke (`pnpm --filter web e2e:smoke`) written; 4/4 pass against a local production build with Sepolia env + hosted indexer, skips when `E2E_BASE_URL` unset. PENDING USER DEPLOYMENT: run against the live Vercel URL and complete SMOKE-T01 (docs/DEPLOYMENT.md section 3). |

### Level 2 — Chainlink CRE (OPTIONAL)

**D6 Part B was NOT DONE by user decision; every AC-L2 item below is NOT DONE.** All AC-L2 items belong to D6 Part B (optional) and are only started after D6 Part A is complete. Live DON deployment depends on Chainlink Early Access approval (not guaranteed); simulation is the committed minimum.

#### AC-L2-01 — OPTIONAL: Workflow design and trust boundaries
| Field | Value |
|---|---|
| Description | Document how a CRE TypeScript workflow verifies "GitHub PR merged and required CI checks passed" and produces a report for a consumer contract. |
| Actor / role | Workflow author |
| Preconditions | `docs/ARCHITECTURE.md` §10 |
| Expected behavior | Inputs: repo, PR number, required check names, agreement and milestone ids. Output: ABI-encoded report with agreement id, milestone id, decision, chain selector and a monotonic timestamp (replay protection). Data sources: GitHub REST API with a read-only token held as a CRE secret. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | Reports are replayable if failed transmissions are not marked used; include chain selector and monotonic timestamp |
| Test cases | L2-T01 design review |
| Expected test result | Reviewed |
| Criterion | A, E |
| Deliverable | D6 Part B (optional) |

#### AC-L2-02 — OPTIONAL: Local simulation
| Field | Value |
|---|---|
| Description | `cre workflow simulate` runs the workflow against mocked and live GitHub data without broadcasting. |
| Actor / role | Developer |
| Preconditions | Bun ≥ 1.2.21, `cre` CLI (WSL2 on this machine), throwaway `CRE_ETH_PRIVATE_KEY` |
| Expected behavior | Dry run prints the decoded report; negative cases (PR not merged, CI failing, wrong repo) produce "reject" or no report. |
| State transition | n/a |
| Authorization | n/a |
| Failure conditions | n/a |
| Security considerations | Secrets in env only |
| Test cases | L2-T02 simulation transcript with merged+green PR; L2-T03 not merged; L2-T04 failing CI; L2-T05 unit tests for decision logic |
| Expected test result | Transcripts in `docs/TEST_RESULTS.md` |
| Criterion | G |
| Deliverable | D6 Part B (optional) |

#### AC-L2-03 — OPTIONAL: Consumer (`CREApprover`) contract
| Field | Value |
|---|---|
| Description | A receiver implementing `IReceiver`/ERC165, only accepting reports from the configured forwarder (and optionally expected workflow id/owner), which then calls `approveMilestone` as the agreement's approver. |
| Actor / role | Agent A |
| Preconditions | Agreement created with `approver = CREApprover` |
| Expected behavior | A valid report approves exactly the referenced milestone once; replays revert. No change to core contracts (SRS FR-24). |
| State transition | M3 |
| Authorization | Forwarder address check; workflow id / owner checks in production (disabled in simulation because the mock forwarder supplies no name/owner) |
| Failure conditions | Wrong sender, wrong workflow id, replayed report, wrong chain selector |
| Security considerations | Metadata length 64 in production (not 62) |
| Test cases | L2-T06 Hardhat tests with a mock forwarder; L2-T07 negative tests |
| Expected test result | Pass |
| Criterion | B, E |
| Deliverable | D6 Part B (optional) |

#### AC-L2-04 — OPTIONAL: Simulation broadcast to Sepolia
| Field | Value |
|---|---|
| Description | `cre workflow simulate --broadcast` with the MockKeystoneForwarder writes a real report to a Sepolia `CREApprover`. |
| Actor / role | Developer |
| Preconditions | Test ETH; consumer deployed with the mock forwarder address from the Chainlink forwarder directory (re-verified at the time) |
| Expected behavior | The milestone is approved on Sepolia; explorer link recorded. |
| State transition | M3 |
| Authorization | as AC-L2-03 |
| Failure conditions | n/a |
| Security considerations | Throwaway key; test ETH only |
| Test cases | L2-T08 manual run with evidence |
| Expected test result | Tx hash and event recorded |
| Criterion | G |
| Deliverable | D6 Part B (optional) |

#### AC-L2-05 — OPTIONAL: DON deployment (access-dependent)
| Field | Value |
|---|---|
| Description | Deploy the workflow to a DON if Early Access is granted; otherwise document the request and keep simulation as the delivered artefact. |
| Actor / role | Developer |
| Preconditions | `cre account access` shows approval |
| Expected behavior | Consumer reconfigured with the production KeystoneForwarder and expected workflow id and owner; end-to-end run recorded. If access is denied or pending: the report states this clearly and claims only simulation. |
| State transition | M3 |
| Authorization | as AC-L2-03 |
| Failure conditions | Access not granted |
| Security considerations | Production workflow id/owner checks on |
| Test cases | L2-T09 deployment evidence or access-request screenshot |
| Expected test result | Evidence recorded, or documented "not available" |
| Criterion | G |
| Deliverable | D6 Part B (optional) |

