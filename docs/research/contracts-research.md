# MilestoneX — Smart-Contract Toolchain & Security Research

| Field | Value |
|---|---|
| Deliverable | D1 (phase 1: research + design) |
| Author | Agent A — Blockchain & Smart Contract Engineer |
| Research date | 2026-11-26 |
| Method | npm registry (`registry.npmjs.org/<pkg>`), PyPI JSON API, GitHub release API, official docs pages listed below. Every version below was read from the registry on the research date, not recalled from memory. |

> Rule used for pinning: pin **exact** versions (no `^`/`~`) in `packages/contracts/package.json`. Prefer the newest release that is **≥ ~2 weeks old** unless a newer release fixes a bug that affects us. Re-verify with `pnpm view <pkg> version` before installing in D2.

---

## 1. Recommended versions (exact pins)

| Component | Recommended pin | Registry "latest" on 2026-11-26 | Release date of pin | Rationale |
|---|---|---|---|---|
| Solidity compiler (`solidity.version` in Hardhat config) | **0.8.38** | 0.8.39 (2026-11-19) | 2026-10-22 | 0.8.39 is one week old and Hardhat's coverage engine (EDR) changelog lists instrumentation support only up to **0.8.36, 0.8.37 and 0.8.38**. 0.8.39's two fixes (copying a recursive storage struct into a struct that contains it; nested tuple assignment in the legacy evmasm pipeline) do not affect our design if we avoid those two constructs (coding rule CR-1 in §8). |
| `hardhat` | **3.22.0** | 3.22.0 | 2026-11-12 | Current Hardhat 3 line; `dist-tags`: `latest=3.22.0`, `hh2=2.30.0`. |
| `@nomicfoundation/hardhat-toolbox-viem` | **5.0.7** | 5.0.7 | 2026-06-04 | Official recommended toolbox (viem + Node.js test runner). |
| `viem` | **2.58.6** via pnpm `catalog:` (coordinator decision, D1 phase 2) | 2.58.7 (published on the research date) | 2026-11-24 | One version for the whole monorepo. `pnpm-workspace.yaml` → `catalog: viem: 2.58.6`. Both `apps/web` and `packages/contracts` use `"viem": "catalog:"`. Verified: the lockfile resolves only viem 2.58.6. Toolbox peer range is `^2.47.6`. |
| `@openzeppelin/contracts` | **5.6.1** | npm `latest` = 5.6.1, npm `dev` tag = 5.7.0 | 2026-02-27 | npm's `latest` tag is 5.6.1. GitHub marks v5.7.0 (2026-07-29) as "Latest", but npm publishes it under the `dev` tag. 5.7.0's changes (EIP712, ERC2771Forwarder, Governor, AccessManager, collection `at`→`pos`) do not touch any module we use, so either works. We pick the npm `latest` for reproducible `pnpm install`. **Open question Q1.** |
| Node.js | ≥ 22.13.0 (Hardhat 3 requirement); local machine has v24.11.0 | — | — | Hardhat getting-started page. |
| pnpm | local machine has 12.23.0 | — | — | Hardhat recommends pnpm. |
| `forge-std` (Solidity tests) | `github:foundry-rs/forge-std#v1.17.0` | v1.17.0 | 2026-09-30 | The guide shows v1.16.2, but the template bundled with hardhat 3.22.0 uses v1.17.0, so we follow the template. |
| `typescript` (contracts package) | **6.0.3** | 7.0.2 | 2026-04-16 | Matches the hardhat 3.22.0 template (`~6.0.3`). TS 7 (the native port) is not targeted by the Hardhat template. |
| `@types/node` (contracts package) | **24.19.2** | 24.19.4 | 2026-11 | Matches Node 24 (`.nvmrc`). |
| Slither | `slither-analyzer` **0.11.6** (PyPI) with `crytic-compile` **0.4.2** | same | 2026-07-28 | First Slither release that states Hardhat v3 support (see §6). Requires Python ≥ 3.10. |

Toolbox 5.0.7 peer dependencies (all must be installed explicitly with pnpm, because pnpm does not auto-install peers in every configuration):

| Peer | Range required by toolbox 5.0.7 | Latest on 2026-11-26 |
|---|---|---|
| `hardhat` | `^3.8.0` | 3.22.0 |
| `viem` | `^2.47.6` | 2.58.7 |
| `@nomicfoundation/hardhat-viem` | `^3.0.4` | 3.1.0 |
| `@nomicfoundation/hardhat-viem-assertions` | `^3.0.5` | 3.1.5 |
| `@nomicfoundation/hardhat-node-test-runner` | `^3.0.0` | 3.1.2 (itself needs `hardhat ^3.12.0`) |
| `@nomicfoundation/hardhat-network-helpers` | `^3.0.0` | 3.0.12 |
| `@nomicfoundation/hardhat-ignition` | `^3.0.7` | 3.1.10 |
| `@nomicfoundation/hardhat-ignition-viem` | `^3.0.7` | 3.1.6 |
| `@nomicfoundation/ignition-core` | `^3.0.7` | 3.1.11 |
| `@nomicfoundation/hardhat-keystore` | `^3.0.0` | 3.1.2 |
| `@nomicfoundation/hardhat-verify` | `^3.0.0` | 3.1.5 |

Note: the unscoped npm package `hardhat-toolbox-viem` is a reserved placeholder. The real package is the **scoped** `@nomicfoundation/hardhat-toolbox-viem`.

Sources: <https://registry.npmjs.org/hardhat>, <https://registry.npmjs.org/@nomicfoundation/hardhat-toolbox-viem>, <https://registry.npmjs.org/@openzeppelin/contracts>, <https://registry.npmjs.org/solc>, <https://registry.npmjs.org/viem>, <https://hardhat.org/docs/plugins/hardhat-toolbox-viem>, <https://hardhat.org/docs/getting-started>.

---

## 2. Solidity compiler facts relevant to us

Source: <https://soliditylang.org/blog/category/releases/>

| Version | Date | Relevance |
|---|---|---|
| 0.8.39 | 2026-11-19 | Fixes a medium-severity bug: copying a recursive storage struct over a struct that contains it could silently corrupt storage. Fixes a nested tuple-assignment miscompilation in the evmasm (legacy) pipeline. |
| 0.8.38 | 2026-10-22 | Fixes a low-severity Yul optimizer bug. **Our pin.** |
| 0.8.37 | 2026-09-10 | Three security fixes and two smaller miscompilation fixes; adds deprecation warnings ahead of 0.9.0. |
| 0.8.36 | 2026-07-09 | Two medium-severity fixes, including one in Yul optimizer call-cycle detection. |
| 0.8.34 | 2026-02-18 | High-severity fix: `delete` on a **transient** state variable in the IR pipeline. We do not declare our own transient state variables. OZ's `ReentrancyGuardTransient` uses `TransientSlot` assembly helpers, not `transient` state variables. |
| 0.8.31 | 2025-12-03 | Default EVM version becomes **osaka**. |
| 0.8.30 | 2025-05-07 | Default EVM version becomes **prague**. |

**EVM target decision:** set `settings.evmVersion: "prague"` explicitly instead of relying on the 0.8.31+ default (`osaka`).
- Prague includes EIP-1153 transient storage (from Cancun), which `ReentrancyGuardTransient` needs.
- Nothing in our design needs an Osaka-only opcode.
- An explicit setting makes bytecode deterministic across compiler and tool updates. Hardhat 3 also uses osaka as the default target for solc ≥ 0.8.31 (Hardhat changelog entry 5abcee6).
- Prague bytecode runs on Sepolia and on the Hardhat simulated L1.

**Optimizer:** `optimizer: { enabled: true, runs: 200 }` with the legacy pipeline (no `viaIR`) for the baseline. Changing `runs` or turning on `viaIR` is a D3 gas experiment (OPT-6 in CONTRACT_DESIGN).

---

## 3. Hardhat 3 — what we will rely on

### 3.1 Project scaffolding and structure
- Non-interactive init: `pnpm dlx hardhat --init --template node-test-runner-viem`. Use `hardhat --init --templates` to list templates. Source: <https://hardhat.org/docs/getting-started>.
- Default layout: `hardhat.config.ts`, `contracts/` (`*.t.sol` files there count as Solidity tests), `test/` (TypeScript tests, and Solidity tests as `.sol` or `.t.sol`), `ignition/modules/`, `scripts/`.
- Hardhat 3 projects are ESM (`"type": "module"` in package.json; the template sets it).

### 3.2 Configuration (`hardhat.config.ts`)
Source: <https://hardhat.org/docs/reference/configuration>
```ts
import { defineConfig, configVariable } from "hardhat/config";
import hardhatToolboxViem from "@nomicfoundation/hardhat-toolbox-viem";

export default defineConfig({
  plugins: [hardhatToolboxViem],
  solidity: {
    profiles: {
      default:    { version: "0.8.38", settings: { evmVersion: "prague", optimizer: { enabled: true, runs: 200 } } },
      production: { version: "0.8.38", settings: { evmVersion: "prague", optimizer: { enabled: true, runs: 200 } } },
    },
  },
  networks: {
    default: { type: "edr-simulated", chainType: "l1" },   // HH3's built-in network is named "default" (HH2: "hardhat")
    localhost: { type: "http", chainType: "l1", url: "http://127.0.0.1:8545" },
    sepolia: {
      type: "http", chainType: "l1",
      url: configVariable("SEPOLIA_RPC_URL"),
      accounts: [configVariable("DEPLOYER_PRIVATE_KEY")],
    },
  },
});
```
- `configVariable(...)` values are resolved at runtime from environment variables or from the encrypted **hardhat-keystore** (`pnpm hardhat keystore set DEPLOYER_PRIVATE_KEY`). This lets us meet "no exposed keys" (criterion G) without a plaintext `.env` holding the private key.
- Network `type`: `"edr-simulated"` (in-process) or `"http"`. `chainType`: `l1` | `op` | `generic` (default `generic`).
- Test paths: `paths.tests.nodejs` (default `./test`). Solidity test fuzz settings are under `test.solidity.profiles.<name>.fuzz.runs`.
- The actual file is `packages/contracts/hardhat.config.ts`. Both the `default` and `production` profiles use the identical compiler settings, so the profile choice cannot change bytecode (resolves Q5 for our purposes).

### 3.3 TypeScript tests (Node.js test runner + viem)
Sources: <https://hardhat.org/docs/guides/testing/using-viem>, <https://hardhat.org/docs/plugins/hardhat-viem-assertions>
```ts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { network } from "hardhat";

const { viem, networkHelpers } = await network.create();   // network.connect() is deprecated (Hardhat changelog #8116)
const [deployer, funder, recipient] = await viem.getWalletClients();
const c = await viem.deployContract("ProjectRegistry", [governance.address]);
const fixture = await networkHelpers.loadFixture(deployFixture);
```
- **`network.connect()` is deprecated in favour of `network.create()`**, which does the same thing under a clearer name (Hardhat changelog PR #8116). Older blog posts and templates still use `connect()`.
- Assertions (`viem.assertions.*`):
  - `revert(p)`
  - `revertWith(p, reason)`
  - `revertWithCustomError(p, contract, "Name")`
  - `revertWithCustomErrorWithArgs(p, contract, "Name", [args])`
  - `emit(tx, contract, "Event")`
  - `emitWithArgs(tx, contract, "Event", [args])` — for indexed `string`/`bytes` arguments it compares against the keccak hash
  - `balancesHaveChanged(tx, [{ address, amount }])`
  - The `anyValue` predicate comes from `@nomicfoundation/hardhat-toolbox-viem/predicates`.
- Impersonation: `networkHelpers.impersonateAccount(addr)` + `networkHelpers.setBalance(addr, amt)`.
- Time travel: `networkHelpers.time.increase(...)` / `time.increaseTo(...)` (the `hardhat-network-helpers` API). The viem testing guide does not show these calls, so confirm the exact names in D2.
- Commands:
  - `pnpm hardhat test` runs all tests
  - `pnpm hardhat test nodejs` runs TypeScript tests only
  - `pnpm hardhat test solidity` runs Solidity tests only
  - `pnpm hardhat test test/Escrow.ts` runs a single file

### 3.4 Solidity tests (optional, recommended for invariants/fuzz)
Source: <https://hardhat.org/docs/guides/testing/using-solidity>
- A Solidity file is a test file if it is in `test/`, or in `contracts/` with a `.t.sol` name. A contract becomes a test contract when at least one of its functions starts with `test`. `setUp()` runs before each test.
- Fuzzing is supported: a test function that takes parameters is called with random inputs.
- Cheatcodes such as `vm.prank` are available. Assertions come from `forge-std/Test.sol`.
- **Invariant (stateful) testing — VERIFIED on 2026-11-26 (resolves Q4).** The guide does not document it, but `invariant_*` functions with `targetContract(...)` run under `hardhat test solidity` (default 256 runs). Output from `test/CompilerSmoke.t.sol`: `✔ invariant_CounterIsMonotonic() (runs: 256)` and `✔ testFuzz_TimeoutSplitConserves(uint128,uint16) (runs: 256)`. Financial invariants will therefore be Solidity invariant tests with a handler contract, plus TypeScript sequence tests where viem-level assertions are clearer.

### 3.5 Gas statistics (criterion D)
Source: <https://hardhat.org/docs/guides/testing/gas-statistics>
- `pnpm hardhat test --gas-stats` prints a table. For each directly called public/external function it shows min / max / avg / median gas and the call count. For each deployment it shows deployment gas and runtime bytecode size.
- `--gas-stats-json <path>` writes a machine-readable report. Use it for before/after diffs.
- Only functions that tests call **directly** are measured; internal calls are not listed separately. Since 2026, output from several test runners is merged into one table (changelog #8036).
- For reproducible numbers we use dedicated gas scenarios (`test/gas/*.ts`) with fixed inputs. The milestone count matters because `createAgreement` loops over milestones.

### 3.6 Coverage
Source: <https://hardhat.org/docs/guides/testing/code-coverage>
- `pnpm hardhat test --coverage` prints a Markdown table and writes `coverage/html/index.html` and `coverage/lcov.info`.
- Coverage instruments sources, so gas numbers under `--coverage` are **not** valid. Never combine `--coverage` with `--gas-stats`. Under coverage Hardhat also enables `allowUnlimitedContractSize` and disables the block gas limit and transaction gas cap.
- `coverage.skipFiles` (glob list) excludes test helpers and attacker mocks.
- **VERIFIED on 2026-11-26:** `pnpm --filter @milestonex/contracts coverage` works with solc 0.8.38. It wrote `coverage/html` and `coverage/lcov.info`, and showed `CompilerSmoke.sol` at 100% line / 100% statement. **The report has only Line % and Statement % columns; there is no branch coverage.** NFR-TEST-02 was adjusted accordingly. No fallback to 0.8.35 is needed.
- Instrumentation support depends on the EDR version. EDR's changelog lists support up to Solidity 0.8.38 ("Added support for instrumentation of Solidity 0.8.36, 0.8.37 and 0.8.38"). This is the main reason for pinning 0.8.38. Source: <https://raw.githubusercontent.com/NomicFoundation/edr/main/crates/edr_napi/CHANGELOG.md>.

### 3.7 Deployment
- Hardhat Ignition (bundled): `ignition/modules/MilestoneX.ts`, deployed with `pnpm hardhat ignition deploy ignition/modules/MilestoneX.ts --network sepolia`.
- Our design needs **post-deployment wiring calls** (`registry.setEscrow`, `escrow.setDisputeResolver`) and a role grant for the arbitrator. Ignition handles these as `m.call(...)` futures.

---

## 4. OpenZeppelin Contracts 5.x — APIs we use

Sources: <https://docs.openzeppelin.com/contracts/5.x>, <https://github.com/OpenZeppelin/openzeppelin-contracts/releases>, and the source files at tag v5.6.1 under <https://github.com/OpenZeppelin/openzeppelin-contracts/tree/v5.6.1/contracts>.

| Module | Import path | Pragma (v5.6.1) | API notes |
|---|---|---|---|
| `AccessControl` | `@openzeppelin/contracts/access/AccessControl.sol` | `^0.8.20` | `hasRole`, `getRoleAdmin`, `grantRole`, `revokeRole`, `renounceRole(role, callerConfirmation)`, internal `_grantRole`/`_revokeRole` (return `bool`), `_setRoleAdmin`. Custom error `AccessControlUnauthorizedAccount(account, neededRole)`. Modifier `onlyRole(role)`. |
| `AccessControlDefaultAdminRules` | `@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol` | `^0.8.20` | `constructor(uint48 initialDelay, address initialDefaultAdmin)`. Two-step admin transfer: `beginDefaultAdminTransfer` → wait `defaultAdminDelay()` → `acceptDefaultAdminTransfer`, plus `cancelDefaultAdminTransfer` and `changeDefaultAdminDelay`. Only one `DEFAULT_ADMIN_ROLE` holder can exist, and it cannot be granted with plain `grantRole`. **Used by EscrowGovernance.** |
| `Pausable` | `@openzeppelin/contracts/utils/Pausable.sol` | `^0.8.20` | Events `Paused(address)` / `Unpaused(address)`. Errors `EnforcedPause()` / `ExpectedPause()`. Modifiers `whenNotPaused` / `whenPaused`. `paused()` is `public view virtual`, which lets us add an automatic pause expiry. Internal `_pause()` / `_unpause()`. |
| `ReentrancyGuard` | `@openzeppelin/contracts/utils/ReentrancyGuard.sol` | `^0.8.20` | `nonReentrant`, and since 5.5 also `nonReentrantView` and an overridable `_reentrancyGuardStorageSlot()`. Error `ReentrancyGuardReentrantCall()`. Uses a storage slot (SSTORE/SLOAD). |
| `ReentrancyGuardTransient` | `@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol` | `^0.8.24` | Same API, but uses EIP-1153 transient storage (TSTORE/TLOAD). The source says it "only works on networks where EIP-1153 is available". Sepolia has had Cancun since 2024, and our `evmVersion: prague` includes it. Calling one `nonReentrant` function from another is not supported (use external → private). |
| `Address.sendValue` | `@openzeppelin/contracts/utils/Address.sol` | `^0.8.20` | Forwards **all** gas. Reverts with `Errors.InsufficientBalance(balance, needed)` if the contract balance is too low. If the callee reverts, its revert data is **bubbled up**, or `Errors.FailedCall()` is thrown when there is no revert data. In 5.6.1 it uses `LowLevelCall.callNoReturn`, which does **not** copy return data, so a recipient cannot "return-bomb" the caller with a huge return payload. Docs warning: care is needed to avoid reentrancy; use CEI or `ReentrancyGuard`. |
| `Errors` | `@openzeppelin/contracts/utils/Errors.sol` | — | `InsufficientBalance(uint256 balance, uint256 needed)`, `FailedCall()`. |

Facts that shaped the design:
- **`PullPayment` and every escrow contract (`Escrow`, `ConditionalEscrow`, `RefundEscrow`) were removed in OZ 5.0** (CHANGELOG v5.0.0, "Removals"). We therefore write our own pull-payment accounting, following the Solidity "withdrawal from contracts" pattern (<https://docs.soliditylang.org/en/latest/common-patterns.html#withdrawal-from-contracts>).
- `ReentrancyGuard` and `ReentrancyGuardTransient` are "stateless" in 5.5+ and are no longer transpiled into the upgradeable package. This is irrelevant to us because we do not use upgradeability.
- OZ 5.5 raised the minimum pragma to 0.8.24 for some modules (e.g. `AccessControlEnumerable`, which we do not use). Our pin of 0.8.38 satisfies every pragma.
- We do **not** use `AccessControlEnumerable`. Arbitrator enumeration for the UI comes from `RoleGranted`/`RoleRevoked` events in the indexer.

---

## 5. OWASP Smart Contract Top 10 (2026) — mapping to MilestoneX

Source: <https://scs.owasp.org/sctop10/> (list version "2026")

| ID | Name | Relevance to MilestoneX | Where handled |
|---|---|---|---|
| SC01:2026 | Access Control Vulnerabilities | High: approver, arbitrator, module-to-module hooks, admin | SECURITY_DESIGN §4–5, INV-07/08, AC-SEC-02 |
| SC02:2026 | Business Logic Vulnerabilities | High: state machines, deadlines, dispute bypass, double settlement | SRS §5–7, INV-05/09/11 |
| SC03:2026 | Price Oracle Manipulation | N/A for Level 1 (no prices). Level 2 CRE report is an *event oracle*, not a price oracle; handled in that deliverable | SECURITY_DESIGN §9 |
| SC04:2026 | Flash Loan–Facilitated Attacks | Low: no price, voting or collateral logic. Flash-borrowed ETH cannot create claimable credit | SECURITY_DESIGN §9 |
| SC05:2026 | Lack of Input Validation | High: agreement terms, windows, bps, amounts, hashes | SRS BR-01..BR-12, AC-AGR-02 |
| SC06:2026 | Unchecked External Calls | Medium: ETH transfer in `claim` | `Address.sendValue` reverts on failure; INV-16 |
| SC07:2026 | Arithmetic Errors (Rounding & Precision) | Medium: timeout split in basis points | Floor division; remainder goes to the funder; sums checked exactly (INV-10) |
| SC08:2026 | Reentrancy Attacks | High: ETH-sending `claim` | CEI + `nonReentrant` (INV-12), ATK-01 |
| SC09:2026 | Integer Overflow and Underflow | Low: checked arithmetic in 0.8.x; `unchecked` only where proven safe | Coding rule CR-3 |
| SC10:2026 | Proxy & Upgradeability Vulnerabilities | Avoided: no proxies, no `delegatecall`, immutable module addresses | CONTRACT_DESIGN §1 |

---

## 6. Slither and Hardhat 3

- **crytic-compile 0.4.0** (2026-05-20) release notes: "This release adds support for Hardhat v3" (PR crytic/crytic-compile#631). The latest version is **0.4.2** (2026-07-28). Source: <https://github.com/crytic/crytic-compile/releases>.
- **slither-analyzer 0.11.6** (2026-07-28) release notes: "This release supports Hardhat v3 and Sourcify". It requires Python ≥ 3.10 (since 0.11.5). Source: <https://github.com/crytic/slither/releases>, <https://pypi.org/project/slither-analyzer/>.
- Planned invocation (D3), run from `packages/contracts` after `pnpm hardhat build`:
  `slither . --compile-force-framework hardhat --filter-paths "node_modules|test|mocks"`.
  Hardhat 3 stores build info under `artifacts/build-info`. If auto-detection fails, **fallback**: use `solc-select install 0.8.38` and run `slither contracts/ --solc-remaps "@openzeppelin/=node_modules/@openzeppelin/"`.
- **VERIFIED on 2026-11-26 (D1 phase 2), with one workaround.** Slither 0.11.6 + crytic-compile 0.4.2 in a Python 3.11 venv outside the repository, run on Windows against the pnpm workspace.
  - **Bug found:** crytic-compile's `process_hardhat_v3_filename` maps `project/contracts/...` and `npm/<pkg>@<ver>/...` source names, but not `project/test/...`. When build-info contains Solidity tests, Slither fails with `InvalidCompilation: Unknown file: project	est\CompilerSmoke.t.sol`.
  - **Workaround (works):**
    ```
    cd packages/contracts
    rm -rf artifacts cache && pnpm hardhat build --no-tests --quiet
    slither . --compile-force-framework hardhat --hardhat-ignore-compile --filter-paths "node_modules"
    ```
    Result: `. analyzed (8 contracts with 102 detectors), 6 result(s) found`. All six are informational `naming-convention` findings for the UPPER_CASE role/constant getters in `IEscrowGovernance` (the same style OZ uses), so they are accepted.
  - Risk R3 is reduced to "keep test build-info out of the Slither run".

---

## 7. Escrow / pull-payment patterns (design inputs)

| Pattern | Source | How we use it |
|---|---|---|
| Withdrawal (pull) pattern | Solidity docs, "Common Patterns → Withdrawal from Contracts" | Approvals, refunds and rulings only **credit** `claimable[agreementId][account]`. ETH leaves only through `claim`/`claimTo`, which the beneficiary calls. |
| Checks-Effects-Interactions | Solidity docs, "Security Considerations" | In `claim`, the balance is zeroed and the liability counter is decremented **before** `sendValue`. |
| Reentrancy guard | OZ `ReentrancyGuard(Transient)` | Defence in depth on every state-changing `MilestoneEscrow` entry point. |
| Inspection period / auto-acceptance | Common commercial escrow practice: the buyer gets a fixed inspection window, and silence counts as acceptance | Review window + permissionless `approveAfterReviewTimeout`. This protects the recipient from an approver who never responds (SRS §7.3). |
| Forced ETH | EIP-6780 (Cancun): `SELFDESTRUCT` still transfers the balance even when the code is not deleted. Coinbase rewards and pre-deployment transfers also exist | Never use `address(this).balance` for accounting. Keep the invariant `balance ≥ totalLiabilities`. The surplus can be swept but liabilities never can (INV-15). |
| No push payments in loops | General DoS guidance (OWASP SC02/SC06) | No function pays more than one party, and no function pays anyone inside a loop. |

---

## 8. Coding rules derived from this research (apply in D2)

- **CR-1**: Do not copy recursive structs storage→storage, and do not use nested tuple assignments (these are the 0.8.39-fixed bug classes; we stay on 0.8.38).
- **CR-2**: Use custom errors only, no revert strings. Every revert path is named in CONTRACT_DESIGN §6 so tests can use `revertWithCustomError`.
- **CR-3**: Use `unchecked` only for loop counters and for subtractions guarded by an explicit preceding check. Add a comment at every use.
- **CR-4**: No `tx.origin`, no `delegatecall`, no inline assembly in MilestoneX code (OZ internals excepted), and no `selfdestruct`.
- **CR-5**: All ETH transfers go through `Address.sendValue` inside `MilestoneEscrow._claim` only. No other contract holds or sends ETH.
- **CR-6**: Do not use `block.timestamp` for randomness. Use it only for coarse deadlines. Windows are ≥ 10 minutes, far above validator timestamp drift.
- **CR-7**: Pin `pragma solidity 0.8.38;` (exact) in MilestoneX sources. OZ's floating pragmas are fine.

---

## 9. Items to re-verify at install time (D2)

1. `pnpm view hardhat version`, `pnpm view @nomicfoundation/hardhat-toolbox-viem version`, `pnpm view @openzeppelin/contracts dist-tags`.
2. The generated template's `hardhat.config.ts` profile keys and whether `ignition deploy` uses the `production` profile.
3. The exact names of the time helpers (`networkHelpers.time.increase`).
4. Whether Hardhat 3 Solidity tests support `invariant_*` functions.
5. That `--coverage` works with 0.8.38. If it does not, fall back to 0.8.35, the last version explicitly listed in Hardhat's own changelog, and record the reason.
