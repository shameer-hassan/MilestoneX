# MilestoneX — Security Design

| Field | Value |
|---|---|
| Owner | Agent A |
| Version | 0.2 (D3, 2026-11-27). v0.1 (D1) design kept below unchanged except for marked corrections. **Full threat model: [`docs/THREAT_MODEL.md`](THREAT_MODEL.md)** (actors, assets, trust boundaries, access-control pathways, cross-contract authorization, STRIDE × OWASP table, ATK-01..10 results, INV-01..19 accounting review, limitations). Status: attack simulations implemented and passing; Slither re-run with `test-helpers/` excluded (no new findings); D3 audit pending. |
| Scope | `EscrowGovernance`, `ProjectRegistry`, `MilestoneEscrow`, `DisputeResolver`, `GovernedModule` |
| References | `docs/SRS.md`, `docs/CONTRACT_DESIGN.md`, OWASP SC Top 10 2026 (<https://scs.owasp.org/sctop10/>), research §5 |

---

## 1. Security objectives
1. **Custody safety:** escrowed ETH can only reach the funder or the recipient of *its own* agreement, through a rule-defined cause.
2. **Authorization:** each transition is executable only by the role the SRS permissions matrix names.
3. **Liveness:** no single inactive or malicious party can lock funds forever (SRS NFR-REL-02).
4. **Non-custodial administration:** governance roles cannot seize, redirect or freeze already-credited funds.
5. **Integrity of off-chain evidence:** commitments are immutable and attributable. Truthfulness is out of scope (§2).

## 2. Trust model — what the blockchain does and does NOT guarantee

| Aspect | Guaranteed on-chain | NOT guaranteed (trust assumption) |
|---|---|---|
| Funds | Conservation, exact funding, single settlement, pull-only payouts (INV-01..06) | That the funder chose sensible amounts or deadlines |
| Delivery | That the recipient submitted *a* commitment at time *t* | **Physical delivery, quality, completeness, or that the evidence is genuine**. The chain only stores a hash. |
| Evidence availability | The hash is permanent | That the IPFS content stays pinned and retrievable *(Agent B: pinning strategy)* |
| Approval | Only the named approver can approve/reject, and only inside its window | That the approver is honest or competent. The funder chooses and trusts the approver. The recipient is protected by disputes and auto-approval. |
| Arbitration | Only the named, still-approved arbitrator, before the deadline, within `[0, amount]` | That the ruling is fair. Bounded by the disputed amount; the timeout split is pre-agreed. |
| Identity | Addresses only | Real-world identity, KYC, legal enforceability |
| Time | `block.timestamp` monotonic, ± seconds | Exact wall-clock precision (windows ≥ 10 min make drift irrelevant) |
| Indexer / frontend | — | Envio and the web app are **untrusted views**. A wrong UI cannot move funds. `termsHash` binds acceptance to the exact on-chain terms. |
| Governance | Bounded powers (§8) | That the admin/pauser keys are not compromised. Even if compromised, the damage is bounded (§8). |

## 3. Financial and logical invariants

"Enforcement" names the code mechanism. "Verification" names the D2/D3 test type. Notation:
- `A` = per-agreement account: `funded`, `released`, `refunded`, `settledCount`
- `L` = `totalLiabilities`
- `C[a][x]` = `claimable[agreementId a][account x]`

| ID | Invariant | Enforcement | Verification |
|---|---|---|---|
| **INV-01** | **Per-agreement conservation:** `released + refunded + locked == funded`. For an Active agreement, `locked == Σ amount of non-terminal milestones`. For a Cancelled funded agreement, `locked == funded` until the cancellation refund, then 0. | Every credit path subtracts from the locked portion by exactly the milestone amount (or `funded` for a cancellation) and adds the same amount to `released` or `refunded` | Randomized action-sequence test that recomputes it after every step |
| **INV-02** | **No over-release:** `released + refunded ≤ funded ≤ totalAmount`. An agreement can never release more than it received. | Credits only happen on transitions out of non-terminal milestone states (each amount at most once). `fund` sets `funded = totalAmount` once. | Unit + sequence |
| **INV-03** | **Allocation = required funding:** `totalAmount == Σ milestone.amount` (computed at creation). `funded ∈ {0, totalAmount}`. | Computed in `createAgreement`. `fund` requires `msg.value == totalAmount` and `funded == 0`. | Unit (wrong value, second funding) |
| **INV-04** | **Solvency:** `address(escrow).balance ≥ L`, and `L == Σ_a locked(a) + Σ_{a,x} C[a][x]` | `L += msg.value` in `fund`; `L -= amount` in `claim` before the transfer; credits move value between locked and claimable without changing `L` | Sequence test + forced-ETH test |
| **INV-05** | **Single settlement:** each milestone enters exactly one terminal state (`Approved`/`Resolved`/`Refunded`) at most once, and terminal states have no outgoing transitions. Milestones cannot be paid twice. | Status checks at the start of every transition. The status is written *before* any external interaction. | Negative tests: approve twice, approve then timeout, reclaim after approve, settle twice |
| **INV-06** | **Authorized cause:** every increase of any `C[a][x]` is caused by exactly one of the `CreditReason`s (Approval, ReviewTimeout, DeadlineRefund, CancellationRefund, ArbitrationRuling, ArbitrationTimeout) and emits `FundsCredited`. Only the agreement's funder or recipient can be `x`. | Credit happens only in the internal `_credit(a, mid, x, amount, reason)`, which is called only from those six paths, with `x ∈ {funder, recipient}` | Event-sum test: `Σ FundsCredited == Σ (Payment/RefundClaimed) + Σ C` |
| **INV-07** | **Approver authority:** only `agreement.approver` can call `approveMilestone`/`rejectMilestone`. The approver ≠ the recipient (no self-approval). | `msg.sender == approver` check; BR-03 at creation | Negative-auth matrix (every other role reverts `NotApprover`) |
| **INV-08** | **Arbitrator authority:** only `agreement.arbitrator`, while holding `ARBITRATOR_ROLE`, before `deadline`, can call `resolveDispute`. `settleDispute` is callable only by `DisputeResolver`. | Resolver checks; Escrow `onlyResolver` | Negative-auth matrix; direct call to `settleDispute` reverts `CallerNotResolver` |
| **INV-09** | **Dispute containment:** a `Disputed` milestone can only become `Resolved`, and only via `settleDispute`. | Every other function requires a non-`Disputed` source state | Negative tests for each function on a Disputed milestone |
| **INV-10** | **Bounded resolution:** `toRecipient + toFunder == milestone.amount` and `recipientAmount ≤ amount`. Timeout split: `toRecipient = amount × bps / 10_000` (floor), `toFunder = amount − toRecipient`. | Resolver check (`RecipientAmountTooHigh`) + Escrow check (`InvalidSettlement`) — double-checked across the trust boundary | Boundary tests: 0, amount, amount+1, odd amounts with bps rounding |
| **INV-11** | **Valid transitions only:** every (state, function) pair not listed in SRS §5/§6 reverts. Window boundaries are half-open (BR-13), so at any instant only one of {reject/dispute, auto-approve} is possible. | Explicit status + time checks | Transition-matrix tests; boundary tests at `t−1`, `t`, `t+1` |
| **INV-12** | **No reentrant withdrawals:** a claim cannot be re-entered to withdraw twice. | `nonReentrant` (transient) on every Escrow entry point + CEI: `C[a][x] = 0` and `L -= amount` before `Address.sendValue` | ATK-01 reentrant attacker |
| **INV-13** | **Admin cannot seize funds:** no admin-only function decreases any `locked(a)` or `C[a][x]`. `sweepSurplus` transfers at most `balance − L`. | Code structure: admin functions are only `setEscrow`, `setDisputeResolver` (once), `sweepSurplus`, pause, roles | ATK-08 malicious admin |
| **INV-14** | **Pause never blocks credited withdrawals:** `claim`/`claimTo` have no pause modifier. | No `whenProtocolNotPaused` on claim | Test: pause → claim succeeds |
| **INV-15** | **Unexpected ETH safe:** plain ETH sends to any MilestoneX contract revert. Forced ETH (EIP-6780 `SELFDESTRUCT`, coinbase) only increases surplus. Accounting never reads `address(this).balance` except in `surplus()`/`sweepSurplus`. | No `receive`/`fallback`; only `fund` is payable | ATK-07 force-send test |
| **INV-16** | **Failed withdrawal isolation:** a reverting recipient cannot block other accounts or other agreements. A failed claim reverts atomically and the balance is preserved. `claimTo` lets the owner redirect. | Per-account pull; no loops that pay; `sendValue` reverts on failure | ATK-06 rejecting receiver |
| **INV-17** | **Cancellation refund at most once**, only for Cancelled + funded agreements, and always to the funder | `cancelRefunded` flag; status check via the Registry | Unit: double refund reverts |
| **INV-18** | **Terms immutability:** terms cannot change after creation. Acceptance binds to `termsHash`. | No setters for terms; `termsHash` check in `acceptAgreement` | Unit: wrong hash reverts |
| **INV-19** | **Role separation:** `funder ≠ recipient`, `approver ≠ recipient`, `arbitrator ∉ {funder, recipient, approver}`, no zero addresses | Validation in `createAgreement` | Unit per violation |

## 4. Access-control design
- **Two layers.**
  1. *Global roles* in `EscrowGovernance` (OZ `AccessControlDefaultAdminRules`): `DEFAULT_ADMIN_ROLE` (single holder, two-step transfer with delay), `PAUSER_ROLE`, `ARBITRATOR_MANAGER_ROLE` (admin of `ARBITRATOR_ROLE`), `ARBITRATOR_ROLE` (= approved-arbitrator registry).
  2. *Per-agreement roles* stored in the Registry: `funder`, `recipient`, `approver`, `arbitrator`. They are checked with `msg.sender ==` comparisons. Never use `tx.origin`.
- **Arbitrator** requires both layers: named in the agreement **and** currently approved.
- **Separation of duties:** the admin cannot approve milestones or resolve disputes. Arbitrators cannot pause or approve. The pauser cannot move funds.
- **Bootstrap:** the deployer gets all three admin-type roles, then may hand PAUSER/MANAGER to separate accounts. On Sepolia the admin delay is 1 day.

## 5. Cross-contract authorization

| Callee function | Allowed caller | Check | Failure |
|---|---|---|---|
| `ProjectRegistry.onEscrowFunded` | `MilestoneEscrow` (wired once) | `msg.sender == escrow` | `CallerNotEscrow` |
| `ProjectRegistry.markCompleted` | `MilestoneEscrow` | same | same |
| `MilestoneEscrow.markDisputed` | `DisputeResolver` (wired once) | `msg.sender == disputeResolver` | `CallerNotResolver` |
| `MilestoneEscrow.settleDispute` | `DisputeResolver` | same + `InvalidSettlement` | same |
| `ProjectRegistry.setEscrow` / `MilestoneEscrow.setDisputeResolver` | `DEFAULT_ADMIN_ROLE`, **once** | role + `== address(0)` + counterpart consistency (`escrow.registry() == this`, same governance) | `EscrowAlreadySet`, `ModuleMismatch` |

Wiring is write-once. After wiring, the admin can no longer swap in a malicious escrow or resolver. The Resolver **re-validates** everything it forwards (party, window, amount), and the Escrow re-checks state and amount independently. A bug in one layer is therefore caught by the other (defence in depth).

## 6. Reentrancy strategy
- The only external value transfer is `Address.sendValue` in `MilestoneEscrow._claim`, reached via `claim`, `claimTo` and `sweepSurplus`.
- **CEI order in `_claim`:**
  1. read `amount = C[a][msg.sender]`
  2. require `> 0`
  3. `C[a][msg.sender] = 0`
  4. `L -= amount`
  5. emit `PaymentClaimed`/`RefundClaimed`
  6. `sendValue(to, amount)`
- **Guard:** every state-changing Escrow function is `nonReentrant` (`ReentrancyGuardTransient`). While a claim's ETH transfer is in progress, a callee cannot re-enter *any* Escrow function: claim, approve, settle, and so on.
- **Cross-module reentrancy:** the Registry and Resolver never send ETH. The call graph is acyclic (Resolver → Escrow → Registry). The Registry makes no outgoing calls, and the Escrow's calls into the Registry happen to a trusted, immutable, wired contract.
- **Read-only reentrancy:** a third-party protocol reading our views during a claim callback would see `C = 0` already (CEI), so the state stays consistent. Views can use `nonReentrantView` if needed.

## 7. Pause semantics
| Aspect | Rule |
|---|---|
| What pause blocks | All NP functions: create, accept, cancel, expire, fund, submit, approve, reject, timeouts, reclaim, cancellation refund, dispute open/evidence/resolve |
| What pause **never** blocks | `claim`, `claimTo` (INV-14); view functions; governance role management |
| Max duration | Pause auto-expires after `MAX_PAUSE_DURATION = 7 days` (`paused()` override) |
| Re-pause | Not before `PAUSE_COOLDOWN = 1 day` after the previous pause ended |
| Deadline fairness | Timeout actions additionally require `now ≥ timeoutsEnabledAt = lastUnpause + POST_PAUSE_GRACE (1 day)`. Parties get time to react before any auto-approval, auto-refund or timeout split that "matured" during the pause. |
| Why not pause claims | Claims only move already-credited, rule-validated balances. Blocking them would let a pauser hold users' money hostage, which contradicts objective 4. If a bug in the credit logic is found, the pause stops new credits. Existing credits are, by design, owned by users. |

Residual risk R-06: during a pause, closing windows (reject, dispute, submit deadline) keep running. A party could lose the chance to reject or dispute. Accepted: the pause is short and rare, and extending all deadlines would need per-agreement pause accounting (gas, complexity). Documented for D3.

## 8. Admin-power limits

| Admin capability | Bound | Worst case if key compromised |
|---|---|---|
| Pause | ≤ 7 days, cooldown, claims unaffected | Protocol frozen for 7 days per 8-day cycle. No fund loss; delays only. |
| Revoke `ARBITRATOR_ROLE` | Affects new agreements, plus open disputes of that arbitrator (they fall back to the pre-agreed timeout split) | Forces the timeout split on that arbitrator's disputes, a bounded and pre-agreed outcome |
| Grant `ARBITRATOR_ROLE` | Affects only *future* agreements that *name* that arbitrator | None for existing agreements (their arbitrator is fixed in the terms) |
| Module wiring | Once only; consistency-checked | None after deployment |
| `sweepSurplus` | `≤ balance − totalLiabilities` | Loses only ETH that was force-sent / not owed to anyone |
| Upgrade / change terms / move escrow / override a ruling | **Not possible** (no such functions) | — |
| Default-admin transfer | Two-step + delay (OZ) | Visible on-chain (`DefaultAdminTransferScheduled`) before it takes effect |

## 9. Unexpected ETH and failed withdrawals
- **Plain sends:** no `receive`/`fallback` in any contract, so they revert. `fund` is the only payable function, and it requires an exact amount and an authorized funder.
- **Forced ETH** (`SELFDESTRUCT` beneficiary, which still transfers under EIP-6780; block reward recipient; ETH sent to the address before deployment): it is never counted as a deposit, never credited to anyone, and keeps INV-04 satisfied (`balance ≥ L`). It can be recovered only via `sweepSurplus`.
- **Failed withdrawals:**
  - `sendValue` forwards all gas, so smart-contract wallets with non-trivial `receive` logic work. Plain `transfer`'s 2300-gas stipend is avoided.
  - On failure the whole claim reverts, so the balance and liability are restored.
  - The owner can call `claimTo(agreementId, otherAddress)`.
  - Nothing else depends on the transfer succeeding, so there is no DoS on other parties (INV-16).
  - `sendValue` (OZ 5.6.1) does not copy return data, so a return-bomb cannot affect the caller. **[Corrected in D3, THREAT_MODEL C-01:** this holds only on success; on failure `sendValue` bubbles the receiver's revert data. Only the claimant's own transaction is affected (pull payments), so the residual risk is Low.**]**
- **Flash loans / price oracles (OWASP SC03/SC04):** not applicable. There is no price feed, no voting by balance, and no collateral ratio. Flash-borrowed ETH can only `fund` an agreement whose credits go back to the funder by rule. The Level 2 CRE report will be assessed separately (authenticity of the report signer, replay protection).

## 10. Preliminary threat list (full STRIDE-style model in D3)

| ID | Threat | Actor | Asset | Control | Invariant |
|---|---|---|---|---|---|
| T-01 | Recipient approves own milestone | Recipient | Locked funds | `approver ≠ recipient`; `msg.sender == approver` | INV-07, INV-19 |
| T-02 | Reentrant double-claim | Malicious recipient contract | Escrow balance | CEI + guard | INV-12 |
| T-03 | Approver/funder bypasses a dispute by approving/reclaiming a Disputed milestone | Funder/approver | Recipient's claim | Status checks | INV-09 |
| T-04 | Arbitrator awards more than the disputed amount, or awards funds from another milestone | Arbitrator | Other milestones' funds | Bounded settlement, per-milestone amount | INV-10 |
| T-05 | Fake module calls the hooks (`settleDispute`, `onEscrowFunded`) | Anyone | All funds / lifecycle | `onlyResolver` / `onlyEscrow`, write-once wiring | INV-08 |
| T-06 | Approver stalls forever | Approver | Recipient's payment | Review-window auto-approval | Liveness |
| T-07 | Arbitrator stalls forever | Arbitrator | Disputed funds | Timeout split | Liveness |
| T-08 | Funder front-runs auto-approval with a last-second rejection | Funder/approver | Fair timing | Half-open windows: reject only `< t+RW`, auto-approve only `≥ t+RW` | INV-11 |
| T-09 | Reverting recipient blocks the funder's refund | Recipient | Funder refund | Separate per-account pull balances | INV-16 |
| T-10 | Forced ETH breaks accounting | Anyone | Accounting | No balance-based logic | INV-15 |
| T-11 | Admin drains or freezes funds | Compromised admin | All funds | §8 bounds | INV-13/14 |
| T-12 | UI shows different terms than on-chain | Malicious frontend | Recipient consent | `termsHash` in accept | INV-18 |
| T-13 | Evidence swapped after submission | Recipient | Evidence integrity | Hash committed on-chain + event | — |
| T-14 | Griefing via many tiny agreements / gas DoS | Anyone | Liveness | No global loops; `MAX_MILESTONES`; per-agreement isolation | NFR-GAS-02 |
| T-15 | Cross-deployment replay of `termsHash` | Anyone | Consent | Hash includes chainId, contract, agreementId | INV-18 |
| T-16 | Private evidence leaked via the public URI | Parties | Privacy | Hash-only on-chain; encryption guidance (SRS §4) | NFR-SEC-06 |

## 11. Planned attack simulations for D3

Each simulation is an automated test under `test/attacks/` with an attacker contract or account, the expected revert/outcome, and the invariant checked after the attack.

| ID | MilestoneX-specific? | Scenario | Expected result |
|---|---|---|---|
| **ATK-01** | Yes | **Reentrant claim:** `ReentrantClaimer` is the recipient. Its `receive()` calls `escrow.claim(a)` again (and, in a variant, `approveAfterReviewTimeout` on another milestone). | Inner call reverts `ReentrancyGuardReentrantCall`, so `sendValue` bubbles and the whole claim reverts. With the guard alone removed (mutation test), CEI still prevents a double payout (`NothingToClaim`). INV-04 holds. |
| **ATK-02** | Yes | **Dispute bypass:** recipient disputes a rejection; then the funder calls `reclaimExpiredMilestone` after the due date, the approver calls `approveMilestone`, and a keeper calls `approveAfterReviewTimeout`. | All revert `InvalidMilestoneStatus(..., Disputed)`. Only the arbitrator ruling or the timeout settles it. |
| **ATK-03** | Yes | **Arbitrator over-allocation / cross-milestone theft:** arbitrator calls `resolveDispute(d, amount + 1)`; attacker EOA calls `escrow.settleDispute` directly with `toRecipient = total escrow balance`. | `RecipientAmountTooHigh`; `CallerNotResolver`. INV-10 holds. |
| **ATK-04** | Yes | **Self-approval / role collusion:** create with `approver == recipient`; recipient calls `approveMilestone`; funder-as-non-approver calls `approveMilestone`; revoked arbitrator calls `resolveDispute`. | `InvalidParticipants`; `NotApprover`; `NotApprover`; `ArbitratorNoLongerApproved`. |
| **ATK-05** | Yes | **Deadline race:** approver submits `rejectMilestone` at exactly `submittedAt + RW` while a keeper submits `approveAfterReviewTimeout` (simulated by ordering both in the same and in adjacent blocks with `time.setNextBlockTimestamp`). | At `t+RW` the reject reverts `ReviewWindowClosed` and the auto-approve succeeds. At `t+RW−1` the reverse. No double settlement. |
| **ATK-06** | Generic + project | **Reverting recipient:** `RejectingReceiver` is the recipient. After a split ruling, the funder's `claim` still succeeds. The recipient's `claim` reverts with the balance preserved, and `claimTo(eoa)` then succeeds. | INV-16. |
| **ATK-07** | Generic | **Forced ETH:** `ForceEtherSender` self-destructs into the escrow. | `balance > L`; all flows unaffected; `sweepSurplus` returns exactly the forced amount; a second sweep reverts `NoSurplus`. |
| **ATK-08** | Yes | **Malicious admin:** pause → users claim successfully; attempts to `setEscrow` again, call `settleDispute`, or sweep more than the surplus; pause for longer than 7 days → `paused()` becomes false automatically; re-pause during cooldown. | Claims succeed; others revert (`EscrowAlreadySet`, `CallerNotResolver`, `NoSurplus`/bounded, `PauseCooldownActive`). |
| ATK-09 | Yes | **Double settlement:** approve → `approveAfterReviewTimeout`; resolve → `resolveByTimeout`; `refundCancelledAgreement` twice; `fund` twice. | All revert. INV-05/17. |
| ATK-10 | Yes | **Stale-UI acceptance:** recipient accepts with the `termsHash` of another agreement. | `TermsHashMismatch`. |

The minimum for criterion E ("≥ 2 project-specific attack scenarios") is covered by ATK-01..05 and ATK-08..10. ATK-01, ATK-02, ATK-03 and ATK-05 are the headline demonstrations.

## 12. Tooling plan (D3)
- **Slither 0.11.6** (Hardhat 3 support via crytic-compile 0.4.x). Triage every High/Medium finding. Exclude `mocks/`. *(D3: the helpers live in `contracts/test-helpers/` and are excluded with `--filter-paths "node_modules|test-helpers"`; report `docs/security/slither-d3.txt`.)*
- **Coverage:** `hardhat test --coverage` targets from SRS NFR-TEST-02.
- **Invariant tests:** Solidity fuzz tests (forge-std) if Hardhat 3 supports stateful invariants. Otherwise TypeScript randomized action sequences (seeded PRNG, ≥ 500 steps) that re-check INV-01/02/04/05/06 after every step.
- **Secrets hygiene:** git-ignore `.env*`; use Hardhat keystore (or env) for `DEPLOYER_PRIVATE_KEY`; grep the repository for `0x[0-9a-fA-F]{64}` before every submission.

## 13. D3 status (2026-11-27, Agent A Opus 5.5 fresh instance)
- Threat model: [`THREAT_MODEL.md`](THREAT_MODEL.md). It adds threats T-17 (packing truncation/overflow), T-18 (double payment), T-19 (invalid lifecycle transition) and T-20 (return-data bomb), plus limitations L-01..L-12.
- Attack simulations ATK-01..10 and OPT-1 bound tests: `packages/contracts/test/attacks/`, all passing. Helpers in `contracts/test-helpers/` (`ReentrantClaimer`, `RejectingReceiver`, `ForgedResolver`, `ForgedEscrow`, `EscrowCEIHarness`, plus the D2 helpers) are never deployed by scripts.
- Invariants: `test/invariants/EscrowConservation.t.sol` extended (6 invariants, 512 runs × depth 750; DEC-C27).
- OPT-2 (`ReentrancyGuardTransient`) is now in the code, so §6 and INV-12 describe the implementation exactly. OPT-1 packing bounds are reviewed in THREAT_MODEL §8.
