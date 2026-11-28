# services/indexer - MilestoneX Envio HyperIndex

Indexes the four MilestoneX contracts (`ProjectRegistry`, `MilestoneEscrow`, `DisputeResolver`, `EscrowGovernance`) on **Sepolia (11155111)** and serves a GraphQL API (Hasura) to the web app. The indexer is a **non-authoritative query layer** (ADR-023): every write precondition and every balance that enables an action is re-read from the chain.

- Envio `3.17.1` (HyperIndex v3), handlers in TypeScript.
- **All 22 frozen v1.0 events** (CONTRACT_DESIGN section 7) plus 4 governance events (`RoleGranted`, `RoleRevoked`, `Paused`, `Unpaused`) = 26 registrations.
- `rollback_on_reorg: true`, `max_reorg_depth: 32` (Sepolia), `address_format: lowercase`.

## Layout

| Path | Purpose |
|---|---|
| `config.yaml` | Sepolia config (hosted). **Generated** from `packages/contracts/deployments/sepolia.json`; committed because Envio hosted builds from the repo |
| `config.localhost.yaml` | Local Hardhat (chain 31337, RPC `http://localhost:8545`), generated from `localhost.json` |
| `abis/*.json` | ABIs copied from the deployments file (single source: ADR-026) |
| `schema.graphql` | Entities (see below) |
| `src/lib/logic.ts` | All handler logic as plain async functions (deterministic, event data only, no RPC, no wall clock) |
| `src/handlers/*.ts` | Thin `indexer.onEvent` registrations that call the logic |
| `scripts/gen-config.mjs` | Regenerates config + ABIs. `pnpm --filter indexer gen:config`; `check:config` fails if stale |
| `test/unit` | Vitest tests of the logic with an in-memory store (run everywhere, no Docker, no Envio runtime) |
| `test/envio` | `createTestIndexer()` simulated-event test (needs the Envio native binary: Linux/macOS/WSL2) |

After redeploying contracts: `pnpm --filter indexer gen:config`, commit `config.yaml` and `abis/`.

## Entities

`Agreement`, `Milestone`, `Evidence` (one row per `MilestoneSubmitted`), `Rejection`, `Dispute`, `DisputeEvidence`, `Credit`, `Claim`, `Balance` (per agreement and account `claimableIndexed`), `ArbitratorRole`, `PauserRole`, `ProtocolState` (escrow/resolver addresses, explicit pause state, swept surplus), `EventLog` (append-only timeline: type, agreement, actor, txHash, block, logIndex, timestamp), `Inconsistency` (out-of-order or impossible event data is recorded, never silently accepted). Ids: agreement id; `${agreementId}-${milestoneId}`; dispute id; events `${chainId}_${blockNumber}_${logIndex}`. Amounts are `BigInt`; hashes and `ipfs://` URIs are stored exactly as emitted; the `type(uint256).max` credit sentinel becomes `agreementLevel: true` with no milestone.

Notes: a pause that auto-expires emits no event, so the UI must read `paused()` on-chain. Indexer progress (latest indexed block) is exposed by Envio's own `chain_metadata` table in GraphQL.

## Commands

```bash
pnpm --filter indexer test          # unit tests (no Docker, works on Windows)
pnpm --filter indexer typecheck     # logic + tests
pnpm --filter indexer check:config  # config/ABIs match the deployments file
# Linux / macOS / WSL2 only (Envio native binary does not load on native Windows):
pnpm --filter indexer codegen
pnpm --filter indexer test:envio    # simulated events through the real Envio runtime
pnpm --filter indexer dev           # needs Docker or Podman (local Postgres + Hasura)
```

## Hosted deployment (Envio Cloud), what to click

No Docker is required: Envio builds and runs the indexer in its cloud.

1. Push this repo (branch `main`) to GitHub (the coordinator does the push).
2. Open the Envio dashboard (envio.dev, sign in with GitHub) and install the Envio GitHub app on the repository.
3. **Add Indexer** and select the repository `AatifAli64/Blockchain-project`.
4. **Root / indexer directory:** `services/indexer`. **Config file:** `config.yaml`. **Branch:** `main` (deployments redeploy when that branch changes).
5. Create the deployment. The first sync starts at Sepolia block 12219987 (the deploy block) and takes minutes (HyperSync).
6. When it shows synced, copy the **GraphQL endpoint** and put it into `NEXT_PUBLIC_INDEXER_GRAPHQL_URL` (`apps/web/.env.local` and the Vercel project env). The endpoint is read-only public data; do not use or expose any Hasura admin secret in the browser.
7. Smoke check: query `{ Agreement(limit: 5) { id status funder recipient } }` and compare with the chain. This is test IDX-T31 (D6).

Status of this path: configuration is complete and verified against the deployments file, but a live hosted run has **not** been performed yet.

## Limits and honest caveats

- Envio's native binary does not run on Windows, and there is no Docker/WSL distribution on the dev machine, so `envio codegen` and `test:envio` were not executed locally. They run in CI (`indexer-envio` job, advisory until first green).
- Handlers are typed structurally in `src/lib/types.ts`; the thin wrappers cast Envio's generated types (`as never`). The CI codegen job checks they compile against the generated types.
- Reorg handling relies on Envio's rollback (`rollback_on_reorg: true`); the test indexer does not simulate rollbacks (IDX-T27 is covered by deterministic-replay tests and the config assertion IDX-T28).
