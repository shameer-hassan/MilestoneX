# D6 Part A, Agent A notes (contracts side)

## 1. Redeploy needed? NO

`pnpm --filter @milestonex/contracts check:sepolia` (read-only, no key, no tx) was run against Sepolia on 2026-11-27:
23 checks, ALL PASSED.

- Code present at all 4 addresses in `deployments/sepolia.json`.
- On-chain runtime bytecode == current compiled `deployedBytecode` for all 4 contracts (immutable slots masked via artifact `immutableReferences`).
- ABI in `deployments/sepolia.json` == current compiled ABI for all 4.
- Wiring: `registry.escrow`, `escrow.disputeResolver`, `escrow.registry`, `resolver.escrow`, `resolver.registry` all correct; `governance` pointer correct on registry, escrow, resolver.
- `defaultAdmin` == deployment admin (0x4648...0C59), admin delay 86400 s, protocol NOT paused.
- `.sol` sources are unchanged since D3 (last contracts commit 947cfa9); deployment (block 12219987) was of the frozen D3 code.

## 2. F-D4-01 fix (gas limits)

- New `scripts/lib/gas.ts`: `withGasMargin` (x1.5, round up) and `estimateWithMargin` (calls `eth_estimateGas` on current state, rejects a zero estimate).
- `scripts/sepolia-smoke.ts`: all 13 contract writes now use `gas: await gasFor(...)` (estimate at send time, after the previous tx is confirmed). The old `G.*` table is now only a pre-funding BUDGET (unobserved entries raised from 2x to 3x local; resolve budget 600 000 from the observed Sepolia estimate 593 045). Plain ETH transfers keep fixed gas (21 000 sweeps, 270 000 top-up cap).
- Test `test/sepolia-scripts.test.ts` (5 tests): margin math (593 045 -> 889 568), estimate used on live local state and the resulting tx succeeds, zero estimate rejected, a source scan proves the smoke script has no hard-coded `gas: G.<const>` on contract calls and every `.write.*` is estimated, plus bytecode-compare helper tests (immutable masking, tamper detection).

## 3. Files changed / added (contracts package only)

- added `packages/contracts/scripts/lib/gas.ts`
- added `packages/contracts/scripts/lib/onchain-check.ts`
- added `packages/contracts/scripts/check-sepolia.ts`
- added `packages/contracts/test/sepolia-scripts.test.ts`
- edited `packages/contracts/scripts/sepolia-smoke.ts`
- edited `packages/contracts/package.json` (script `check:sepolia`; the existing `verify:sepolia` already means Etherscan verification, so the read-only check got a different name)

## 4. Regression results

- lint: the contracts package has no lint script (eslint exists only in `apps/web`); `pnpm --filter @milestonex/contracts --if-present run lint` exits 0 as a no-op.
- typecheck (`hardhat build && tsc --noEmit`): PASS.
- test: 156 passing (11 solidity, 145 nodejs), 0 failing (includes the 5 new tests).
- coverage: see section 6.

## 5. User-run commands (public Sepolia steps; keys come from the git-ignored root `.env` or the Hardhat keystore, never from files in git)

Read-only (safe any time):
```
pnpm --filter @milestonex/contracts check:sepolia
```
Redeploy (NOT needed now; only if `check:sepolia` ever fails a bytecode check):
```
pnpm --filter @milestonex/contracts deploy:sepolia
pnpm --filter @milestonex/contracts verify:sepolia
pnpm --filter @milestonex/contracts check:sepolia
```
(then update the indexer `config.yaml` addresses/start block and `apps/web` env from the new `deployments/sepolia.json`).

Live dispute re-run (sends about 15 Sepolia txs, spends about 0.0016 ETH net from the deployer, needs deployer balance >= 0.02 ETH; uses fresh in-memory ephemeral keys and sweeps back):
```
pnpm --filter @milestonex/contracts smoke:sepolia
```
Note: the script appends a new `disputeRun` to `deployments/sepolia-smoke.json`, overwriting the previous failed one. Dispute 1 (agreement 3, 0.0005 ETH) from the failed D4 run is still open; it can be closed with `resolveByTimeout(1)` once its deadline has passed (long since passed), by any caller, if the user wants the cleanup.

Etherscan verification (already done in DEC-C30; re-run is idempotent):
```
pnpm --filter @milestonex/contracts verify:sepolia
```

## 6. Coverage

`pnpm --filter @milestonex/contracts coverage`: 156 passing (11 solidity, 145 nodejs). Total 99.80% lines, 99.82% statements. All 4 production contracts (EscrowGovernance, ProjectRegistry, MilestoneEscrow, DisputeResolver) and GovernedModule at 100.00% lines and statements; the only uncovered line is test-helper `EscrowCEIHarness.sol` line 28 (83.33% lines).
