# MilestoneX — Contract Design

| Field | Value |
|---|---|
| Owner | Agent A |
| Version | 0.1 (D1 design; implementation in D2, gas work in D3) |
| Compiler | `pragma solidity 0.8.38;` (exact), `evmVersion: "prague"`, optimizer on, 200 runs (baseline) |
| Libraries | `@openzeppelin/contracts` 5.6.1 |
| Upgradeability | **None.** No proxies, no `delegatecall`. Module addresses are immutable or set exactly once. |
| Related | `docs/SRS.md` (state machines, rules), `docs/SECURITY_DESIGN.md` (invariants), `docs/research/contracts-research.md` |

---

## 1. Modules and responsibilities

| # | Contract | Kind | Holds ETH? | Responsibilities |
|---|---|---|---|---|
| 1 | `EscrowGovernance` | Deployed, 1 instance | No | Roles (`DEFAULT_ADMIN_ROLE` with two-step delayed transfer, `PAUSER_ROLE`, `ARBITRATOR_MANAGER_ROLE`, `ARBITRATOR_ROLE`). **Approved-arbitrator registry** (`ARBITRATOR_ROLE` holders). Global emergency **pause**, with auto-expiry, cooldown and post-pause grace. Read by all modules. |
| 2 | `ProjectRegistry` | Deployed | No | Agreement terms and participants; term validation (BR-01..07); `termsHash`; acceptance; cancellation/expiry; **agreement lifecycle status**. Accepts lifecycle hooks only from the wired `MilestoneEscrow`. Never calls other modules (a leaf contract). |
| 3 | `MilestoneEscrow` | Deployed | **Yes (only one)** | Deposits; per-agreement accounting (`funded`, `released`, `refunded`); **milestone state machine** (submit/approve/reject/timeout/reclaim); claimable balances; `claim`/`claimTo`; cancellation refunds; settlement of disputes (called by the Resolver only); `totalLiabilities`; surplus sweep. |
| 4 | `DisputeResolver` | Deployed | No | Opens disputes (party + window checks via Escrow); dispute evidence commitments; arbitrator authorization (named in agreement + still approved); rulings and timeout rulings; sends **settlement instructions** to the Escrow. |
| — | `GovernedModule` | `abstract` base | — | Shared base for modules 2–4: immutable governance reference, `whenProtocolNotPaused`, `onlyGovernanceRole`, `_requireTimeoutsEnabled`. |
| — | `IEscrowGovernance`, `IProjectRegistry`, `IMilestoneEscrow`, `IDisputeResolver` | Interfaces | — | External ABI, events and errors of each module. These are the types used for cross-contract calls. |
| — | `MilestoneXTypes.sol` | File-level enums/structs | — | Shared `AgreementStatus`, `MilestoneStatus`, `DisputeStatus`, `CreditReason`, `CancelReason`, input/view structs. |

**Why four contracts rather than one** (criterion B):
- **Least privilege for funds.** Only `MilestoneEscrow` holds ETH. Registry and Resolver bugs cannot transfer ETH directly. Their only influence on funds goes through two narrow Escrow hooks that are checked for state and amount (`markDisputed`, `settleDispute`).
- **Separation of concerns.** Terms (immutable after creation) live apart from money (mutable, invariant-heavy) and from adjudication (a third-party role).
- **Independent reasoning and testing.** Each module has one state machine: agreement (Registry), milestone (Escrow), dispute (Resolver).
- **Cost:** cross-contract calls (~2,600 gas for a cold `CALL`/`STATICCALL` plus cold `SLOAD`s in the callee) on every milestone operation. D3 measures this and evaluates caching terms in the Escrow (OPT-4).

**Why not upgradeable.** OWASP SC10 is avoided entirely: the escrow holds user funds, and immutable code is the strongest guarantee to users. A bug fix means a new deployment. Old agreements finish on the old contracts, and claims are never blocked.

---

## 2. Inheritance vs composition

```mermaid
classDiagram
    direction TB
    class AccessControl { <<OZ>> }
    class AccessControlDefaultAdminRules { <<OZ>> }
    class Pausable { <<OZ>> +paused() virtual }
    class ReentrancyGuardTransient { <<OZ>> nonReentrant }

    class IEscrowGovernance { <<interface>> }
    class IProjectRegistry { <<interface>> }
    class IMilestoneEscrow { <<interface>> }
    class IDisputeResolver { <<interface>> }

    class GovernedModule {
      <<abstract>>
      +IEscrowGovernance governance (immutable)
      #whenProtocolNotPaused()
      #onlyGovernanceRole(role)
      #_requireTimeoutsEnabled()
    }
    class EscrowGovernance {
      +pause() / unpause()
      +paused() override
      +timeoutsEnabledAt()
      +isApprovedArbitrator(a)
    }
    class ProjectRegistry
    class MilestoneEscrow
    class DisputeResolver

    AccessControl <|-- AccessControlDefaultAdminRules
    AccessControlDefaultAdminRules <|-- EscrowGovernance
    Pausable <|-- EscrowGovernance
    IEscrowGovernance <|.. EscrowGovernance

    GovernedModule <|-- ProjectRegistry
    GovernedModule <|-- MilestoneEscrow
    GovernedModule <|-- DisputeResolver
    ReentrancyGuardTransient <|-- MilestoneEscrow : D3 target (D2 baseline uses ReentrancyGuard)
    IProjectRegistry <|.. ProjectRegistry
    IMilestoneEscrow <|.. MilestoneEscrow
    IDisputeResolver <|.. DisputeResolver

    GovernedModule --> IEscrowGovernance : composition (reads pause/roles)
    MilestoneEscrow --> IProjectRegistry : composition (reads terms, lifecycle hooks)
    DisputeResolver --> IProjectRegistry : composition (reads parties/windows)
    DisputeResolver --> IMilestoneEscrow : composition (markDisputed, settleDispute)
```

### 2.1 Inheritance and why it is meaningful

| Relationship | What is reused or specialised | Why inheritance (not composition) |
|---|---|---|
| `EscrowGovernance is AccessControlDefaultAdminRules` | Role storage, `onlyRole`, role-admin hierarchy (`ARBITRATOR_ROLE` administered by `ARBITRATOR_MANAGER_ROLE` via `_setRoleAdmin`), single admin with **two-step, delayed transfer** | The governance contract *is* an access-control authority. Its `hasRole` is the public API that other modules query. |
| `EscrowGovernance is Pausable` + **override `paused()`** | Pause flag, events, errors. The override adds **automatic expiry** (`MAX_PAUSE_DURATION`), so a pause can never become permanent. | It specialises OZ behaviour through a `virtual` hook. That is a real override, not just a re-export. |
| `ProjectRegistry/MilestoneEscrow/DisputeResolver is GovernedModule` | One implementation of "protocol paused?", "caller has global role?" and "timeouts enabled?" checks against the shared governance | Removes triplicated security-critical code. One place to test. Each module gets the same pause semantics. |
| `MilestoneEscrow is ReentrancyGuardTransient` | `nonReentrant` via EIP-1153 transient storage | Only the ETH-holding module needs it. The transient variant is cheaper than the storage-based one (measured in D3, OPT-2). |
| `X is IX` (interfaces) | Compiler-checked conformance between implementation and the interface other modules call | Prevents ABI drift between caller and callee. |

### 2.2 Composition (deployed-contract references) and why

| Reference | Stored as | Why composition |
|---|---|---|
| Modules → `EscrowGovernance` | `IEscrowGovernance public immutable governance` | **One** global pause and **one** role registry shared by all modules. If each module inherited `AccessControl`/`Pausable` itself, roles and pause state would be duplicated three times and could fall out of sync, e.g. the escrow paused but the resolver not. |
| `MilestoneEscrow` → `ProjectRegistry` | `IProjectRegistry public immutable registry` | Terms live in the registry. The escrow reads them and notifies the registry of funding/completion. |
| `DisputeResolver` → `ProjectRegistry`, `MilestoneEscrow` | `immutable` | The resolver adjudicates but holds no funds. It instructs the escrow through authorized hooks. |
| `ProjectRegistry` → escrow address | `address public escrow` (set once) | **Authorization only**: the registry accepts lifecycle hooks only from `escrow`. The registry never calls out. |
| `MilestoneEscrow` → resolver address | `address public disputeResolver` (set once) | Authorization only: the escrow accepts `markDisputed`/`settleDispute` only from the resolver. |

### 2.3 Cross-contract call graph (who may call whom)

```mermaid
flowchart LR
    U[EOA / contract users] --> REG[ProjectRegistry]
    U --> ESC[MilestoneEscrow]
    U --> RES[DisputeResolver]
    ADM[Gov roles] --> GOV[EscrowGovernance]
    ESC -- "view: getAgreement, getMilestoneTerms" --> REG
    ESC -- "hook: onEscrowFunded, markCompleted (onlyEscrow)" --> REG
    RES -- "view: getAgreement" --> REG
    RES -- "hook: markDisputed, settleDispute (onlyResolver)" --> ESC
    REG -- "view: paused, hasRole, timeoutsEnabledAt" --> GOV
    ESC -- view --> GOV
    RES -- view --> GOV
```
The graph is acyclic for state-changing calls: Resolver → Escrow → Registry. Registry and Governance make no outgoing state-changing calls. No module calls back into its caller, so there are no cross-module reentrancy loops by construction.

---

## 3. Shared types (`contracts/types/MilestoneXTypes.sol`)

```solidity
enum AgreementStatus { None, Proposed, Accepted, Funded, Active, Completed, Cancelled }
enum MilestoneStatus { Pending, Submitted, Rejected, Approved, Disputed, Resolved, Refunded }
enum DisputeStatus   { None, Open, Resolved }
enum CancelReason    { FunderCancelled, RecipientDeclined, ActivationExpired }
enum CreditReason    { Approval, ReviewTimeout, DeadlineRefund, CancellationRefund, ArbitrationRuling, ArbitrationTimeout }

struct AgreementParams {          // calldata input to createAgreement
    address recipient;
    address approver;
    address arbitrator;
    uint64  activationDeadline;
    uint32  reviewWindow;
    uint32  disputeWindow;
    uint32  arbitrationWindow;
    uint16  timeoutRecipientBps;
    bytes32 metadataHash;
}
struct MilestoneInput {           // calldata input, one per milestone
    uint256 amount;               // validated <= type(uint128).max
    uint64  dueDate;
    bytes32 specHash;
}
struct AgreementView { /* all Agreement fields widened to ABI-stable types; returned by getAgreement */ }
struct MilestoneView { uint256 amount; uint64 dueDate; MilestoneStatus status; uint64 lastActionAt; uint32 submissionCount; bytes32 evidenceHash; }
```
The external ABI uses stable widths (`uint256` amounts, `uint64` timestamps). The D3 storage-packing optimizations therefore **do not change the ABI**, and the frontend, indexer and tests stay valid.

---

## 4. Storage layout sketch

### 4.1 D2 baseline vs D3 optimized
D2 implements a **baseline layout** that is correct and simple: natural `uint256` fields, `ReentrancyGuard` (storage), terms read from the Registry on every operation, `specHash` stored. D3 measures it, then applies the optimizations in §9 and measures again. Both versions are tagged in git (`gas-baseline`, `gas-optimized`), so the before/after numbers can be reproduced. The packed layouts below are the **D3 target**.

### 4.2 `ProjectRegistry`
```solidity
uint256 public agreementCount;                                   // ids start at 1 (0 = none)
address public escrow;                                           // set once
mapping(uint256 => Agreement) internal _agreements;
mapping(uint256 => mapping(uint256 => MilestoneTerms)) internal _milestones; // [agreementId][index]

struct Agreement {               // packed target: 7 slots (baseline ≈ 14)
    // slot 0
    address funder;              // 20
    AgreementStatus status;      // 1
    uint8   milestoneCount;      // 1   (<= 20)
    uint16  timeoutRecipientBps; // 2
    uint32  reviewWindow;        // 4   -> 28 bytes
    // slot 1
    address recipient;           // 20
    uint64  activationDeadline;  // 8   -> 28
    // slot 2
    address approver;            // 20
    uint32  disputeWindow;       // 4
    uint32  arbitrationWindow;   // 4   -> 28
    // slot 3
    address arbitrator;          // 20
    uint64  activatedAt;         // 8   -> 28
    // slot 4
    uint128 totalAmount;         // 16
    uint64  createdAt;           // 8   -> 24
    // slot 5, 6
    bytes32 metadataHash;
    bytes32 termsHash;
}
struct MilestoneTerms {          // packed target: 1 slot (baseline: 3 incl. specHash)
    uint128 amount;
    uint64  dueDate;
}
```
`termsHash = keccak256(abi.encode(block.chainid, address(this), agreementId, msg.sender, params, milestones))`. It is domain-separated per chain/contract/agreement, so a hash cannot be replayed across deployments.

### 4.3 `MilestoneEscrow`
```solidity
IProjectRegistry public immutable registry;
address public disputeResolver;                                  // set once
uint256 public totalLiabilities;                                 // Σ funded − Σ claimed
mapping(uint256 => AgreementAccount) internal _accounts;
mapping(uint256 => mapping(uint256 => MilestoneState)) internal _milestoneStates;
mapping(uint256 => mapping(address => uint256)) public claimable; // [agreementId][account]

struct AgreementAccount {        // packed target: 2 slots
    uint128 funded;              // 0 or totalAmount
    uint128 released;            // credited to recipient
    uint128 refunded;            // credited to funder (incl. cancellation refund)
    uint8   settledCount;        // terminal milestones
    bool    cancelRefunded;
}
struct MilestoneState {          // packed target: 2 slots
    MilestoneStatus status;      // 1
    uint64  lastActionAt;        // 8  submittedAt / rejectedAt
    uint32  submissionCount;     // 4
    bytes32 evidenceHash;        // latest submission commitment
}
```
The `Pending` status is the zero value, so funding does **not** write per-milestone storage.

### 4.4 `DisputeResolver`
```solidity
IProjectRegistry public immutable registry;
IMilestoneEscrow public immutable escrow;
uint256 public disputeCount;                                       // ids start at 1
mapping(uint256 => Dispute) internal _disputes;
mapping(uint256 => mapping(uint256 => uint256)) public disputeIdOf; // [agreementId][milestoneId]

struct Dispute {                 // packed target: 4 slots
    uint256 agreementId;         // slot 0
    address openedBy;            // slot 1: 20
    uint8   milestoneId;         //         1
    DisputeStatus status;        //         1
    bool    resolvedByTimeout;   //         1
    uint32  evidenceCount;       //         4  -> 27
    uint64  openedAt;            // slot 2: 8
    uint64  deadline;            //         8  (openedAt + arbitrationWindow)
    uint128 amount;              // slot 3: 16 (milestone amount at stake)
    uint128 recipientAmount;     //         16
}
```

### 4.5 `EscrowGovernance`
OZ `AccessControlDefaultAdminRules` + `Pausable` storage, plus:
```solidity
uint64 public pausedAt;          // 0 if never paused
uint64 public lastUnpauseTime;   // explicit unpause time; expiry computed in views
```

---

## 5. External function signatures

All MilestoneX sources use `pragma solidity 0.8.38;`. "NP" = `whenProtocolNotPaused`. "NR" = `nonReentrant`.

### 5.1 `EscrowGovernance`
```solidity
bytes32 public constant PAUSER_ROLE             = keccak256("PAUSER_ROLE");
bytes32 public constant ARBITRATOR_MANAGER_ROLE = keccak256("ARBITRATOR_MANAGER_ROLE");
bytes32 public constant ARBITRATOR_ROLE         = keccak256("ARBITRATOR_ROLE");
uint64  public constant MAX_PAUSE_DURATION = 7 days;
uint64  public constant PAUSE_COOLDOWN     = 1 days;
uint64  public constant POST_PAUSE_GRACE   = 1 days;

constructor(uint48 initialAdminDelay, address initialAdmin);
    // grants DEFAULT_ADMIN_ROLE (via OZ), PAUSER_ROLE and ARBITRATOR_MANAGER_ROLE to initialAdmin;
    // _setRoleAdmin(ARBITRATOR_ROLE, ARBITRATOR_MANAGER_ROLE)
function pause() external onlyRole(PAUSER_ROLE);     // reverts PauseCooldownActive if now < effectiveUnpauseTime + PAUSE_COOLDOWN
function unpause() external onlyRole(PAUSER_ROLE);   // whenPaused (effective)
function paused() public view override returns (bool); // super.paused() && now < pausedAt + MAX_PAUSE_DURATION
function effectiveUnpauseTime() public view returns (uint64);
function timeoutsEnabledAt() external view returns (uint64); // 0 if never paused; else effectiveUnpauseTime + POST_PAUSE_GRACE (max if currently paused)
function isApprovedArbitrator(address account) external view returns (bool); // hasRole(ARBITRATOR_ROLE, account)
// inherited: hasRole, grantRole, revokeRole, renounceRole, getRoleAdmin, beginDefaultAdminTransfer,
//            acceptDefaultAdminTransfer, cancelDefaultAdminTransfer, changeDefaultAdminDelay, defaultAdmin, ...
```

### 5.2 `GovernedModule` (abstract)
```solidity
constructor(IEscrowGovernance governance_);           // reverts ZeroAddress
modifier whenProtocolNotPaused();                     // reverts ProtocolPaused()
modifier onlyGovernanceRole(bytes32 role);            // reverts UnauthorizedGovernanceCaller(msg.sender, role)
function _requireTimeoutsEnabled() internal view;     // reverts PostPauseGraceActive(enabledAt)
```

### 5.3 `ProjectRegistry`
```solidity
uint256 public constant MAX_MILESTONES = 20;
uint32  public constant MIN_WINDOW = 10 minutes;
uint32  public constant MAX_WINDOW = 90 days;
uint16  public constant BPS_DENOMINATOR = 10_000;

constructor(IEscrowGovernance governance_);

function createAgreement(AgreementParams calldata params, MilestoneInput[] calldata milestones)
    external NP returns (uint256 agreementId, bytes32 termsHash);
function acceptAgreement(uint256 agreementId, bytes32 termsHash) external NP;      // recipient
function cancelAgreement(uint256 agreementId) external NP;                         // funder | recipient, pre-Active
function expireAgreement(uint256 agreementId) external NP;                         // anyone, now > activationDeadline, pre-Active

// hooks — only `escrow`
function onEscrowFunded(uint256 agreementId) external returns (AgreementStatus newStatus); // Proposed→Funded | Accepted→Active
function markCompleted(uint256 agreementId) external;                                    // Active→Completed

// admin — once
function setEscrow(address escrow_) external onlyGovernanceRole(DEFAULT_ADMIN_ROLE);
    // reverts EscrowAlreadySet; checks IMilestoneEscrow(escrow_).registry() == this && governance matches

// views
function getAgreement(uint256 agreementId) external view returns (AgreementView memory);
function getMilestoneTerms(uint256 agreementId, uint256 milestoneId) external view returns (uint256 amount, uint64 dueDate);
function statusOf(uint256 agreementId) external view returns (AgreementStatus);
```

### 5.4 `MilestoneEscrow`
```solidity
constructor(IEscrowGovernance governance_, IProjectRegistry registry_);

// funding / cancellation
function fund(uint256 agreementId) external payable NP NR;                                  // funder
function refundCancelledAgreement(uint256 agreementId) external NP NR;                     // anyone

// milestone lifecycle
function submitMilestone(uint256 agreementId, uint256 milestoneId, bytes32 evidenceHash, string calldata evidenceURI) external NP NR; // recipient
function approveMilestone(uint256 agreementId, uint256 milestoneId) external NP NR;        // approver
function rejectMilestone(uint256 agreementId, uint256 milestoneId, bytes32 reasonHash, string calldata reasonURI) external NP NR; // approver
function approveAfterReviewTimeout(uint256 agreementId, uint256 milestoneId) external NP NR; // anyone
function reclaimExpiredMilestone(uint256 agreementId, uint256 milestoneId) external NP NR;   // funder

// withdrawals — NEVER paused
function claim(uint256 agreementId) external NR returns (uint256 amount);
function claimTo(uint256 agreementId, address payable to) external NR returns (uint256 amount); // to != 0

// hooks — only `disputeResolver`
function markDisputed(uint256 agreementId, uint256 milestoneId, address opener) external NR returns (uint256 amount);
function settleDispute(uint256 agreementId, uint256 milestoneId, uint256 toRecipient, uint256 toFunder, bool byTimeout) external NR;

// admin
function setDisputeResolver(address resolver) external onlyGovernanceRole(DEFAULT_ADMIN_ROLE); // once; checks resolver.escrow()==this, resolver.registry()==registry
function sweepSurplus(address payable to) external onlyGovernanceRole(DEFAULT_ADMIN_ROLE) NR returns (uint256 amount); // amount = balance − totalLiabilities

// views
function getMilestone(uint256 agreementId, uint256 milestoneId) external view returns (MilestoneView memory);
function getAccount(uint256 agreementId) external view returns (uint256 funded, uint256 released, uint256 refunded, uint8 settledCount, bool cancelRefunded);
function lockedOf(uint256 agreementId) external view returns (uint256);   // funded − released − refunded
function surplus() external view returns (uint256);                       // balance − totalLiabilities
// public getters: registry, disputeResolver, totalLiabilities, claimable(agreementId, account)

// NOTE: no receive() / fallback() → plain ETH transfers revert.
```

### 5.5 `DisputeResolver`
```solidity
constructor(IEscrowGovernance governance_, IProjectRegistry registry_, IMilestoneEscrow escrow_); // checks escrow_.registry()==registry_

function openDispute(uint256 agreementId, uint256 milestoneId, bytes32 reasonHash, string calldata reasonURI)
    external NP returns (uint256 disputeId);                                                   // funder | recipient
function submitDisputeEvidence(uint256 disputeId, bytes32 evidenceHash, string calldata evidenceURI) external NP; // funder | recipient
function resolveDispute(uint256 disputeId, uint256 recipientAmount, bytes32 rulingHash, string calldata rulingURI) external NP; // named + approved arbitrator, now < deadline
function resolveByTimeout(uint256 disputeId) external NP;                                      // anyone, now >= deadline, timeouts enabled

function getDispute(uint256 disputeId) external view returns (Dispute memory);
// public getters: registry, escrow, disputeCount, disputeIdOf(agreementId, milestoneId)
```

---

## 6. Custom errors

| Contract | Error | Raised when |
|---|---|---|
| GovernedModule | `ProtocolPaused()` | Any NP function while `governance.paused()` |
| GovernedModule | `UnauthorizedGovernanceCaller(address caller, bytes32 role)` | Admin-only module function called by a non-holder |
| GovernedModule | `PostPauseGraceActive(uint256 enabledAt)` | Timeout action before `timeoutsEnabledAt` |
| GovernedModule | `ZeroAddress()` | Zero address in constructor/setter/`claimTo` |
| Governance | `PauseCooldownActive(uint256 availableAt)` | `pause()` during cooldown |
| Governance | OZ `EnforcedPause()`, `ExpectedPause()`, `AccessControlUnauthorizedAccount(address,bytes32)`, `AccessControlEnforcedDefaultAdminRules()`, … | Inherited |
| Registry | `InvalidMilestoneCount(uint256 count)` | 0 or > 20 milestones |
| Registry | `InvalidMilestoneAmount(uint256 index)` | amount == 0 or > uint128 max |
| Registry | `InvalidDueDate(uint256 index)` | dueDate ≤ activationDeadline |
| Registry | `InvalidActivationDeadline()` | activationDeadline ≤ now |
| Registry | `InvalidWindow()` | any window outside [MIN_WINDOW, MAX_WINDOW] |
| Registry | `InvalidBps(uint256 bps)` | > 10,000 |
| Registry | `InvalidParticipants()` | zero address or role-separation violation (BR-03) |
| Registry | `ArbitratorNotApproved(address arbitrator)` | arbitrator lacks `ARBITRATOR_ROLE` |
| Registry | `AgreementNotFound(uint256 agreementId)` | id == 0 or > count |
| Registry | `InvalidAgreementStatus(uint256 agreementId, AgreementStatus current)` | transition not allowed from the current status |
| Registry | `NotAgreementParty(address caller)` | caller is not the required funder/recipient |
| Registry | `TermsHashMismatch()` | accept with wrong hash |
| Registry, Escrow | `ActivationDeadlinePassed(uint64 deadline)` | accept (Registry) / fund (Escrow) after the deadline |
| Registry | `ActivationDeadlineNotReached(uint64 deadline)` | expire before the deadline |
| Registry | `CallerNotEscrow(address caller)` | hook called by a non-escrow |
| Registry | `EscrowAlreadySet()` / `EscrowNotSet()` / `ModuleMismatch()` | wiring errors |
| Escrow | `IncorrectFundingAmount(uint256 expected, uint256 received)` | `msg.value != totalAmount` |
| Escrow | `InvalidAgreementStatus(uint256 agreementId, AgreementStatus current)` (same selector as the Registry error) | `fund` when the agreement is not Proposed/Accepted (added in D2) |
| Escrow, Resolver | `ModuleMismatch()` | wiring/constructor consistency check failed (added in D2) |
| Registry | `InvalidMilestoneId(uint256 agreementId, uint256 milestoneId)` | milestone index out of range in registry views (added in D2) |
| Escrow | `AlreadyFunded(uint256 agreementId)` | second `fund` |
| Escrow | `NotFunder(address)` / `NotRecipient(address)` / `NotApprover(address)` | role check failed |
| Escrow | `AgreementNotActive(uint256 agreementId, AgreementStatus current)` | milestone op on a non-Active agreement |
| Escrow | `InvalidMilestoneId(uint256 agreementId, uint256 milestoneId)` | index ≥ milestoneCount |
| Escrow | `InvalidMilestoneStatus(uint256 agreementId, uint256 milestoneId, MilestoneStatus current)` | transition not allowed |
| Escrow | `EmptyCommitment()` | zero evidence/reason hash |
| Escrow | `DeadlinePassed(uint64 dueDate)` / `DeadlineNotReached(uint64 dueDate)` | submit late / reclaim early |
| Escrow | `ReviewWindowClosed(uint256 endsAt)` / `ReviewWindowOpen(uint256 endsAt)` | reject/dispute late / auto-approve early |
| Escrow | `DisputeWindowClosed(uint256 endsAt)` / `DisputeWindowOpen(uint256 endsAt)` | recipient disputes late / funder reclaims a Rejected milestone early |
| Escrow | `NotCancelled(uint256 agreementId)` / `AlreadyRefunded(uint256 agreementId)` / `NothingToRefund(uint256 agreementId)` | cancellation refund misuse |
| Escrow | `NothingToClaim()` | claimable == 0 |
| Escrow | `CallerNotResolver(address caller)` / `ResolverAlreadySet()` / `ResolverNotSet()` | hook/wiring errors |
| Escrow | `InvalidSettlement(uint256 toRecipient, uint256 toFunder, uint256 amount)` | `toRecipient + toFunder != amount` |
| Escrow | `NoSurplus()` | sweep with zero surplus |
| Escrow | OZ `ReentrancyGuardReentrantCall()`, `Errors.FailedCall()`, `Errors.InsufficientBalance(...)` | inherited / Address |
| Resolver | `NotDisputeParty(address caller)` | evidence/open by a non-party |
| Resolver | `DisputeNotFound(uint256 disputeId)` / `DisputeNotOpen(uint256 disputeId)` | bad id / already resolved |
| Resolver | `NotArbitrator(address caller)` | caller ≠ agreement arbitrator |
| Resolver | `ArbitratorNoLongerApproved(address arbitrator)` | role revoked |
| Resolver | `ArbitrationWindowClosed(uint64 deadline)` / `ArbitrationWindowOpen(uint64 deadline)` | late ruling / early timeout |
| Resolver | `RecipientAmountTooHigh(uint256 requested, uint256 max)` | ruling > disputed amount |
| Resolver | `EmptyCommitment()` | zero reason/evidence/ruling hash |

---

## 7. Events (indexer contract — Envio) — **FROZEN v1.0 (2026-11-26, D2; ADR-024)**

The list below is the frozen event ABI. It matches `packages/contracts/contracts/interfaces/*.sol` and the compiled
ABIs in `deployments/<network>.json`. Any change after this point needs a change request and an indexer update.

**D2 freeze notes (Agent B indexer findings):**
- (a) `DisputeEvidenceSubmitted` now indexes `agreementId` and `milestoneId` (read from dispute storage, so the extra
  cost is only the topics). `party` moved to the data section because the limit is 3 indexed parameters.
- (b) `FundsCredited.milestoneId = type(uint256).max` (`AGREEMENT_LEVEL` in `MilestoneXTypes.sol`) marks an
  agreement-level credit, used only for `CreditReason.CancellationRefund`. Kept, as proposed.
- (c) A pause that **expires** automatically (7 days) emits no event, because nothing is executed. Clients must
  read `EscrowGovernance.paused()` (and `timeoutsEnabledAt()`) on-chain. `Paused`/`Unpaused` are emitted only for
  explicit calls.
- (d) The approved-arbitrator list is fully reconstructable from OZ `RoleGranted`/`RoleRevoked` where
  `role == ARBITRATOR_ROLE` (`keccak256("ARBITRATOR_ROLE")`). No custom event is needed.
- (e) `MilestoneDefined(agreementId, milestoneId, amount, dueDate, specHash)` carries the per-milestone amount and
  due date, and is emitted once per milestone in `createAgreement` right after `AgreementCreated`.


At most 3 indexed params per event. No personal data. URIs are plain strings, which are **not** indexed.

| Contract | Event | Indexed | Non-indexed |
|---|---|---|---|
| Registry | `AgreementCreated(uint256 indexed agreementId, address indexed funder, address indexed recipient, address approver, address arbitrator, uint256 totalAmount, uint8 milestoneCount, uint64 activationDeadline, uint32 reviewWindow, uint32 disputeWindow, uint32 arbitrationWindow, uint16 timeoutRecipientBps, bytes32 metadataHash, bytes32 termsHash)` | id, funder, recipient | rest |
| Registry | `MilestoneDefined(uint256 indexed agreementId, uint256 indexed milestoneId, uint256 amount, uint64 dueDate, bytes32 specHash)` | id, mid | |
| Registry | `AgreementAccepted(uint256 indexed agreementId, address indexed recipient)` | | |
| Registry | `AgreementActivated(uint256 indexed agreementId, uint64 activatedAt)` | | |
| Registry | `AgreementCancelled(uint256 indexed agreementId, address indexed caller, CancelReason reason)` | | |
| Registry | `AgreementCompleted(uint256 indexed agreementId)` | | |
| Registry | `EscrowSet(address indexed escrow)` | | |
| Escrow | `EscrowFunded(uint256 indexed agreementId, address indexed funder, uint256 amount)` | | |
| Escrow | `MilestoneSubmitted(uint256 indexed agreementId, uint256 indexed milestoneId, address indexed recipient, bytes32 evidenceHash, string evidenceURI, uint32 submissionCount)` | | |
| Escrow | `MilestoneApproved(uint256 indexed agreementId, uint256 indexed milestoneId, address indexed caller, uint256 amount, bool autoApproved)` | | caller = approver, or the keeper for a timeout |
| Escrow | `MilestoneRejected(uint256 indexed agreementId, uint256 indexed milestoneId, address indexed approver, bytes32 reasonHash, string reasonURI)` | | |
| Escrow | `MilestoneRefunded(uint256 indexed agreementId, uint256 indexed milestoneId, address indexed funder, uint256 amount)` | | |
| Escrow | `MilestoneDisputed(uint256 indexed agreementId, uint256 indexed milestoneId, address indexed opener)` | | |
| Escrow | `MilestoneSettled(uint256 indexed agreementId, uint256 indexed milestoneId, uint256 toRecipient, uint256 toFunder, bool byTimeout)` | | |
| Escrow | `FundsCredited(uint256 indexed agreementId, uint256 indexed milestoneId, address indexed account, uint256 amount, CreditReason reason)` | | `milestoneId = type(uint256).max` for agreement-level credits |
| Escrow | `PaymentClaimed(uint256 indexed agreementId, address indexed recipient, address indexed to, uint256 amount)` | | claim by the agreement's recipient |
| Escrow | `RefundClaimed(uint256 indexed agreementId, address indexed funder, address indexed to, uint256 amount)` | | claim by the agreement's funder |
| Escrow | `DisputeResolverSet(address indexed resolver)`, `SurplusSwept(address indexed to, uint256 amount)` | | |
| Resolver | `DisputeOpened(uint256 indexed disputeId, uint256 indexed agreementId, uint256 indexed milestoneId, address openedBy, uint256 amount, uint64 deadline, bytes32 reasonHash, string reasonURI)` | | |
| Resolver | `DisputeEvidenceSubmitted(uint256 indexed disputeId, uint256 indexed agreementId, uint256 indexed milestoneId, address party, bytes32 evidenceHash, string evidenceURI)` | disputeId, agreementId, milestoneId | party, hash, URI (changed in D2 freeze, finding (a)) |
| Resolver | `DisputeResolved(uint256 indexed disputeId, uint256 indexed agreementId, uint256 indexed milestoneId, address resolvedBy, uint256 recipientAmount, uint256 funderAmount, bool byTimeout, bytes32 rulingHash, string rulingURI)` | | |
| Governance | OZ `RoleGranted`, `RoleRevoked`, `RoleAdminChanged`, `Paused`, `Unpaused`, `DefaultAdminTransferScheduled`, … | | Arbitrator registry = `RoleGranted/Revoked(ARBITRATOR_ROLE)` |

Mapping to the coordinator's requested indexer names:

| Requested name | Event(s) we emit |
|---|---|
| AgreementCreated | `AgreementCreated` + `MilestoneDefined` |
| AgreementAccepted | `AgreementAccepted` |
| EscrowFunded | `EscrowFunded` |
| MilestoneSubmitted | `MilestoneSubmitted` |
| MilestoneApproved | `MilestoneApproved` |
| MilestoneRejected | `MilestoneRejected` |
| DisputeOpened | `DisputeOpened` + `MilestoneDisputed` |
| DisputeResolved | `DisputeResolved` + `MilestoneSettled` |
| PaymentClaimed | `PaymentClaimed` |
| RefundClaimed | `RefundClaimed` |

Additional events: `AgreementActivated`, `AgreementCancelled`, `AgreementCompleted`, `MilestoneRefunded`, `FundsCredited`, `DisputeEvidenceSubmitted`.

**Claim event typing:** balances are per (agreement, account). Role separation guarantees `funder ≠ recipient`, so a claim is unambiguously a payment (caller is the recipient) or a refund (caller is the funder).

---

## 7.1 Commitment (hash) convention — CONFIRMED (ADR-021 / ADR-025)

Every `bytes32` commitment is `keccak256` of the **exact bytes** of a JSON manifest pinned on IPFS:
`metadataHash`, `specHash`, `evidenceHash`, `reasonHash`, `rulingHash` and the dispute `evidenceHash`. The
matching `*URI` argument is `ipfs://<manifest CID>`. It is emitted in the event and never stored. The contracts
treat hashes as opaque and enforce only `≠ 0`, which applies to evidence, reason, ruling and dispute evidence. A zero
`metadataHash` or `specHash` is allowed. Verifiers recompute `keccak256(fetched bytes)` and compare it with the
on-chain value. The CID gives a second, independent content binding.

## 8. Deployment and wiring order

| Step | Action | Caller | Post-condition check |
|---|---|---|---|
| 1 | Deploy `EscrowGovernance(initialAdminDelay, admin)` (local: delay `0`; Sepolia: `1 days`) | deployer | `defaultAdmin() == admin`; admin holds PAUSER & ARBITRATOR_MANAGER |
| 2 | Deploy `ProjectRegistry(governance)` | deployer | `governance()` |
| 3 | Deploy `MilestoneEscrow(governance, registry)` | deployer | `registry()` |
| 4 | Deploy `DisputeResolver(governance, registry, escrow)` | deployer | constructor checks `escrow.registry()==registry` |
| 5 | `registry.setEscrow(escrow)` | admin | `EscrowSet`; second call reverts |
| 6 | `escrow.setDisputeResolver(resolver)` | admin | `DisputeResolverSet`; second call reverts |
| 7 | `governance.grantRole(ARBITRATOR_ROLE, arbitrator)` | arbitrator manager | `isApprovedArbitrator(arbitrator)` |
| 8 | (Optional) move PAUSER/MANAGER roles to separate accounts; `beginDefaultAdminTransfer(multisig)` | admin | — |
| 9 | Export addresses + ABIs + deployment block to `packages/contracts/deployments/<network>.json` for Agent B (indexer `start_block`, frontend) | script | file contains no secrets |

Until steps 5–6 are done, every function that needs the counterpart reverts (`EscrowNotSet` / `ResolverNotSet`).

**As implemented (D2):** steps 1–6 and 9 run in `scripts/lib/deploy.ts` (`deployMilestoneX`), called by
`scripts/deploy.ts`. It uses viem rather than Ignition, so the script can record every deployment tx hash and block
and read back the links in one place. Step 7 for local demos is `scripts/seed-local.ts`, which also writes
public-address labels into the JSON. `deployments/<network>.json` schema: `schemaVersion, network, chainId,
deployedAt, deployer, admin, adminDelaySeconds, deployBlock, contracts{name: {address, deploymentTxHash,
blockNumber, abi}}, wiring{setEscrowTxHash, setDisputeResolverTxHash}, labels?, seed?`.

---

## 9. Gas plan for D3 (no numbers yet — measured, not invented)

**Method:**
- `pnpm hardhat test test/gas --gas-stats-json gas/<tag>.json` on the `edr-simulated` L1 network.
- Fixed scenario: 1, 5 and 10 milestones; same values every run.
- Compare `gas-baseline` vs `gas-optimized` tags.
- Never measure under `--coverage`.
- Report the median gas per function, plus deployment gas and bytecode size.

### 9.1 Operations to benchmark (≥ 3 required)
| ID | Operation | Why |
|---|---|---|
| G-01 | `createAgreement` (n = 1, 5, 10) | Largest storage write. Scales with n. |
| G-02 | `fund` | Funding path. Cross-contract hook into the Registry. |
| G-03 | `submitMilestone` | Most frequent recipient action. Includes a string URI in calldata. |
| G-04 | `approveMilestone` | Payment-crediting path. Registry reads + possible `markCompleted`. |
| G-05 | `claim` | ETH transfer path with the reentrancy guard. |
| G-06 | `openDispute` + `resolveDispute` | Three-contract path. |

### 9.2 Optimization candidates (≥ 2 will be applied and measured)
| ID | Optimization | Expected mechanism | Trade-off to document |
|---|---|---|---|
| OPT-1 | **Storage packing** of `Agreement`, `MilestoneTerms`, `AgreementAccount`, `MilestoneState`, `Dispute` (layouts in §4) | Fewer cold `SSTORE`/`SLOAD` slots (20,000 gas per new non-zero slot, 2,100 per cold read, per EIP-2929/2200 rules) | Narrower types need explicit bound checks (`uint128` amounts, `uint64` times); slightly more complex code |
| OPT-2 | `ReentrancyGuard` → **`ReentrancyGuardTransient`** | `TSTORE`/`TLOAD` (EIP-1153) instead of `SSTORE`/`SLOAD` for the lock | Requires EIP-1153 networks (Sepolia: yes; some L2s may not) |
| OPT-3 | **Event-only commitments**: do not store `specHash` (Registry) or the previous `evidenceHash` history; keep only the latest `evidenceHash` | Removes one `SSTORE` per milestone at creation | Contracts can no longer read `specHash` on-chain; integrity is still provable from logs; the indexer must keep it |
| OPT-4 | **Cache terms in the Escrow at funding**: copy `(amount, dueDate)` and parties/windows once in `fund` | Removes 1–2 cross-contract `STATICCALL`s + cold `SLOAD`s from every submit/approve/reject/reclaim | `fund` gets more expensive; data is duplicated (consistency is guaranteed because terms are immutable). Net benefit depends on milestone count, so it is decided by the measurement. |
| OPT-5 | Calldata structs, `unchecked` loop counters, caching `milestones.length`, single `SLOAD` of a struct into memory | Lower execution gas in `createAgreement` | Needs `unchecked` justification comments (CR-3) |
| OPT-6 | Compiler settings: `runs` 200 vs 10,000; `viaIR` on/off | Trades deployment size against runtime gas | `viaIR` changes the optimizer pipeline; tests and coverage must be re-run |

Planned for D3: apply **OPT-1, OPT-2 and OPT-3** as the measured set. Evaluate OPT-4 experimentally and keep it only if the measured net effect is positive for a 5-milestone agreement. OPT-5/OPT-6 are extras.

---

## 10. Repository layout (to be created in D2 under `packages/contracts`)
```
packages/contracts/
  hardhat.config.ts
  package.json              (exact pins, "type": "module")
  contracts/
    types/MilestoneXTypes.sol
    interfaces/IEscrowGovernance.sol  IProjectRegistry.sol  IMilestoneEscrow.sol  IDisputeResolver.sol
    base/GovernedModule.sol
    governance/EscrowGovernance.sol
    registry/ProjectRegistry.sol
    escrow/MilestoneEscrow.sol
    disputes/DisputeResolver.sol
    test-helpers/  CompilerSmoke.sol (D1 toolchain probe)  ReentrantClaimer.sol  RejectingReceiver.sol  ForceEtherSender.sol  (test-only; excluded from coverage & Slither)
  test/
    CompilerSmoke.t.sol  toolchain.smoke.test.ts   (D1)
    governance.test.ts  registry.test.ts  escrow.test.ts  disputes.test.ts
    access-control.negative.test.ts  invariants.test.ts  attacks/*.test.ts  gas/*.test.ts
  ignition/modules/MilestoneX.ts
  scripts/export-deployment.ts
  deployments/<network>.json
```
