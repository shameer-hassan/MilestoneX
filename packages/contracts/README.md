# @milestonex/contracts

MilestoneX smart contracts: Hardhat 3.22, Solidity 0.8.38 (evm `prague`, optimizer 200 runs, no viaIR), OpenZeppelin 5.6.1, viem.

| Contract | Role |
|---|---|
| `EscrowGovernance` | Roles (admin, pauser, arbitrator manager, arbitrator), pause with 7-day auto-expiry, write-once module wiring |
| `ProjectRegistry` | Agreement terms and lifecycle (create, accept, cancel, expire, complete) |
| `MilestoneEscrow` | Funds, milestone state machine, pull-payment claims |
| `DisputeResolver` | Disputes, evidence, arbitrator ruling, timeout split |

Design docs: `docs/CONTRACT_DESIGN.md`, `docs/SECURITY_DESIGN.md`. Events are FROZEN v1.0 (CONTRACT_DESIGN section 7).

## Commands (run from the repo root)

```bash
pnpm install --frozen-lockfile
pnpm --filter @milestonex/contracts build        # compile
pnpm --filter @milestonex/contracts test         # solidity + node:test suites
pnpm --filter @milestonex/contracts coverage     # line/statement/branch coverage
pnpm --filter @milestonex/contracts gas          # gas report over the whole suite (not the D3 benchmark)
pnpm --filter @milestonex/contracts typecheck
```

## Local deployment

```bash
# terminal 1: local JSON-RPC node on 127.0.0.1:8545 (Hardhat default dev accounts)
pnpm --filter @milestonex/contracts node
# terminal 2
pnpm --filter @milestonex/contracts deploy:local   # deploys + wires 4 contracts, writes deployments/localhost.json
pnpm --filter @milestonex/contracts seed:local     # labels demo accounts, grants ARBITRATOR_ROLE
```

`deployments/localhost.json` holds chainId, the four addresses, ABIs, deploy block, tx hashes and labelled demo account
addresses (public addresses only, never private keys). Demo accounts: #0 admin/deployer, #1 funder, #2 recipient,
#3 approver, #4 arbitrator, #5 outsider. The hardhat-node dev keys are public test keys and are not stored in the file.

## Sepolia (D6 Part A)

```bash
pnpm --filter @milestonex/contracts exec hardhat keystore set SEPOLIA_RPC_URL
pnpm --filter @milestonex/contracts exec hardhat keystore set DEPLOYER_PRIVATE_KEY
pnpm --filter @milestonex/contracts exec hardhat run scripts/deploy.ts --network sepolia
```

### Deployed (2026-11-27, pulled forward from D6; DEC-C30)

Ethereum Sepolia (chainId 11155111), first deployment block 12219987, deployer and DEFAULT_ADMIN `0x4648A6DF72b16cc3ce049447E069db93fEE60C59` (throwaway test wallet), admin transfer delay 86400 s. Wiring txs: [setEscrow](https://sepolia.etherscan.io/tx/0x04e11a32191e7c8e9c51fd985eefd289c2a08f9ae4a4c5ec84260bc976f3a023), [setDisputeResolver](https://sepolia.etherscan.io/tx/0x92acc757008f419fa8b25b6309b25ae299ae551bd3c41d81229919de612bea4b). All four contracts are verified on Etherscan. Machine-readable record: `deployments/sepolia.json`.

| Contract | Address (verified) | Deploy tx |
|---|---|---|
| EscrowGovernance | [0xc929b861a2e0cFfe8447887fd767FEA1F5422e2c](https://sepolia.etherscan.io/address/0xc929b861a2e0cFfe8447887fd767FEA1F5422e2c#code) | [0xf9505dff47...](https://sepolia.etherscan.io/tx/0xf9505dff470a9f42f6409219b9fc893a6d2ae60f93c54b59076960f6ea8d172c) |
| ProjectRegistry | [0x95F616403DA0516C9A48B8E0868da6f9BEfaCBf4](https://sepolia.etherscan.io/address/0x95F616403DA0516C9A48B8E0868da6f9BEfaCBf4#code) | [0x84137e1120...](https://sepolia.etherscan.io/tx/0x84137e1120f11991101b94f4e6767e6c449ec361c3968fa2c894143416b881dd) |
| MilestoneEscrow | [0xeAB67b7e5BFd3285409c4231cd5E56DEa7034773](https://sepolia.etherscan.io/address/0xeAB67b7e5BFd3285409c4231cd5E56DEa7034773#code) | [0x0d969ad862...](https://sepolia.etherscan.io/tx/0x0d969ad862865604944f5539ede1c094ecb24d894ccc0d1bb6550ab652e2bf24) |
| DisputeResolver | [0x2E2CF2a8C8558fA59ea79F46EcAF703A2c02D70d](https://sepolia.etherscan.io/address/0x2E2CF2a8C8558fA59ea79F46EcAF703A2c02D70d#code) | [0x3eda59f19a...](https://sepolia.etherscan.io/tx/0x3eda59f19a18d63ae98a0d75735fa6474e71adc0758e9d414621723203fb17d7) |

Secrets come from the git-ignored root `.env` (`SEPOLIA_RPC_URL`, `DEPLOYER_PRIVATE_KEY`, `ETHERSCAN_API_KEY`), loaded by `hardhat.config.ts`. Commands: `pnpm --filter @milestonex/contracts deploy:sepolia` and `verify:sepolia`. No seed script is run on Sepolia.

## Slither (static analysis)

Slither 0.11.6 in a Python venv (`pip install slither-analyzer==0.11.6`). Workaround for Hardhat 3 artifacts:

```bash
cd packages/contracts
rm -rf artifacts cache && pnpm hardhat build --no-tests --quiet
slither . --compile-force-framework hardhat --hardhat-ignore-compile --filter-paths "node_modules|test-helpers"
```

Rebuild with tests afterwards (`pnpm hardhat build`): `--no-tests` leaves no test artifacts.

## D3: gas benchmark, ABI check, attack tests

```bash
cd packages/contracts
# deterministic benchmark (fixed inputs, receipts); writes JSON when GAS_BENCH_OUT is set
GAS_BENCH_OUT=gas/optimized.bench.json npx hardhat test nodejs test/gas/benchmark.test.ts --gas-stats-json gas/optimized.stats.json
# ABI must equal the gas-baseline ABI (functions, events, errors)
node scripts/abi-snapshot.mjs check gas/abi-baseline.json
# attack simulations ATK-01..10
npx hardhat test nodejs test/attacks/*.test.ts
```

Results and method: `docs/GAS_EVALUATION.md`, `docs/THREAT_MODEL.md`. The invariant campaign runs 512 runs × depth 750
(`hardhat.config.ts`, DEC-C27), so `test solidity` takes about 5 minutes.
