# Deployment guide (D6 Part A)

Prepared by Agent B. Every step that touches a public service is performed by the team; nothing here has been deployed by an agent. Test ETH and throwaway accounts only.

Known values: the Sepolia contracts are already deployed (README and `packages/contracts/deployments/sepolia.json`); the hosted indexer is `https://indexer.dev.hyperindex.xyz/ca076a1/v1/graphql`.

## 1. Push to GitHub and get the CI run URL (AC-E2E-12)

```bash
git checkout main && git merge d6-wip          # after the coordinator approves D6
git remote add origin https://github.com/<owner>/<repo>.git   # if not set
git push -u origin main
```

Open the repository Actions tab, wait for the `ci` workflow (`.github/workflows/ci.yml`) to go green (Playwright has one retry), copy the run URL and paste it into `docs/TEST_RESULTS.md` (E2E-T12) and AC-E2E-12 in `docs/ACCEPTANCE_CRITERIA.md`. No repository secrets are needed.

## 2. Vercel (frontend)

Import the GitHub repo in Vercel with these settings (also encoded in `apps/web/vercel.json`):

| Setting | Value |
|---|---|
| Framework preset | Next.js |
| Root Directory | `apps/web` (keep "Include source files outside of the Root Directory" enabled; needed for the pnpm workspace) |
| Install Command | `cd ../.. && pnpm install --frozen-lockfile` |
| Build Command | `pnpm build` |
| Node.js version | 24.x (>= 22.15) |

Contract addresses and ABIs are compiled in from the committed `apps/web/src/contracts/generated.ts`; no address variable is needed. Environment variables (Production, and Preview if wanted):

| Variable | Exposure | Secret | Required | Value |
|---|---|---|---|---|
| `NEXT_PUBLIC_CHAIN_ID` | browser | no | yes | `11155111` |
| `NEXT_PUBLIC_RPC_URL` | browser | no (never a keyed URL: it is public) | no | empty = public Sepolia RPC |
| `NEXT_PUBLIC_INDEXER_GRAPHQL_URL` | browser | no | recommended | `https://indexer.dev.hyperindex.xyz/ca076a1/v1/graphql` (empty = limited view) |
| `NEXT_PUBLIC_CONFIRMATIONS` | browser | no | no | default `1` |
| `PINATA_JWT` | server only | **YES** | for evidence upload | Pinata API JWT (mark Sensitive in Vercel) |
| `PINATA_GATEWAY` | server only | no | for evidence links | e.g. `your-name.mypinata.cloud` |
| `ADMIN_USERNAME` | server only | **YES** | for `/admin` | Admin login name (mark Sensitive) |
| `ADMIN_PASSWORD_HASH` | server only | **YES** | for `/admin` | Salted scrypt hash, never the password. Generate: `node apps/web/scripts/hash-admin-password.mjs` (prompts for the password) |
| `ADMIN_SESSION_SECRET` | server only | **YES** | for `/admin` | Random string of at least 32 characters that signs the 8-hour session cookie. Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |

Everything prefixed `NEXT_PUBLIC_` is shipped to every visitor. `PINATA_JWT` and the three `ADMIN_*` variables are secrets, read only on the server (`/api/ipfs/*`, `/api/admin/*`, `src/proxy.ts` and the admin layout). If any `ADMIN_*` value is missing or malformed, `/admin` stays locked and shows "Admin login is not configured". Changing `ADMIN_SESSION_SECRET` signs everyone out. The in-memory login attempt counter is per serverless instance on Vercel (a speed bump, not a hard limit). Redeploy after setting or changing these. Never put a deployer key, RPC key or Etherscan key in Vercel.

Deploy and record the production URL. A production build with the Sepolia values was checked locally (`pnpm --filter web build`, then `scan:bundle`: clean).

## 3. Post-deploy smoke (AC-E2E-13)

Automated and read-only (no wallet, no transactions). Run `pnpm --filter web e2e:install` once, then:

```bash
E2E_BASE_URL=https://<your-app>.vercel.app \
E2E_INDEXER_URL=https://indexer.dev.hyperindex.xyz/ca076a1/v1/graphql \
E2E_AGREEMENT_ID=1 \
pnpm --filter web e2e:smoke
```

Checks: landing over HTTPS, wallet-less agreement read from Sepolia, indexer `chain_metadata` reachable, limited-view fallback with the indexer blocked. With `E2E_BASE_URL` unset it skips cleanly.

Hosted indexer check (AC-IDX-11, read-only):

```bash
INDEXER_URL=https://indexer.dev.hyperindex.xyz/ca076a1/v1/graphql pnpm --filter web check:indexer
```

Manual checklist (SMOKE-T01), MetaMask on Sepolia, throwaway accounts: connect wallet; create a small agreement (about 0.001 ETH); fund; submit evidence (upload and verify); approve; claim; confirm the indexer shows it and Etherscan links open; confirm no secret in the deployed bundle. Save screenshots, URLs and tx hashes under `docs/evidence/` and tick SMOKE-T01 in `docs/TEST_RESULTS.md`.

## 4. Contracts (from Agent A)

No redeploy is needed. On 2026-11-27 the read-only check confirmed that the on-chain bytecode and ABIs of all 4 contracts match the current sources, and that wiring, governance and admin settings are correct (23/23 checks). Keys stay in the root `.env` (`SEPOLIA_RPC_URL`, `DEPLOYER_PRIVATE_KEY`, `ETHERSCAN_API_KEY`) or the Hardhat keystore, never in the repository.

| Step | Command | Sends transactions? |
|---|---|---|
| Read-only deployment check (safe any time) | `pnpm --filter @milestonex/contracts check:sepolia` | No |
| Live dispute re-run (replaces the failed D4 dispute run; gas is now estimated at send time with a 150% margin, fix for F-D4-01) | `pnpm --filter @milestonex/contracts smoke:sepolia` | Yes: about 15 transactions, nets about 0.0016 ETH; the deployer needs at least 0.02 Sepolia ETH |
| Etherscan verification (already done; safe to re-run) | `pnpm --filter @milestonex/contracts verify:sepolia` | No |
| Redeploy, only if `check:sepolia` ever fails | `deploy:sepolia`, then `verify:sepolia`, then `check:sepolia`; then update the indexer config and web contract addresses from the new `deployments/sepolia.json` | Yes |

The smoke run appends a new `disputeRun` to `packages/contracts/deployments/sepolia-smoke.json`. Dispute 1 from the failed D4 run is still open; anyone can close it after its timeout with `resolveByTimeout(1)`. Full detail: `docs/d6-agent-a-notes.md`.

## 4b. Admin portal (approving arbitrators)

The app has an `/admin` page (shown as "Admin" in the app menu only to wallets that hold a governance role, checked on-chain with `hasRole`). It replaces calling `grantRole` on Etherscan. On Sepolia the deployer wallet (Account 1 in the demo) holds `DEFAULT_ADMIN_ROLE`, `ARBITRATOR_MANAGER_ROLE` and `PAUSER_ROLE`, so it can use everything on the page.

1. Connect the deployer wallet on Sepolia and open `/admin`.
2. Paste the arbitrator address under "Approve arbitrator" (checksum is validated; an already approved address is blocked, your own wallet only gets a warning), press "Approve arbitrator" and confirm in the wallet.
3. After the receipt the list refreshes. The on-chain check next to each address is always current; the list itself comes from the indexer and can lag a few seconds ("Indexing your change" note). If the indexer is down the list is rebuilt from chain events (limited view).
4. "Remove" asks for confirmation first: the arbitrator can no longer rule on open disputes (the deadline then allows the agreed timeout split) and cannot be named in new agreements until approved again.
5. "Protocol pause" (pauser role only): pause lasts at most 7 days and lifts by itself; 1 day cooldown before the next pause.

From the create-agreement wizard, an admin who types an unapproved arbitrator gets a link to `/admin?approve=<address>`; everyone else is told to ask the platform admin. No contract change was needed.

## 5. Envio dashboard

Switch the Envio release branch from `d4-wip` to `main` after the merge. The Envio token stays out of the repository.

## 6. Final evidence to record

CI run URL, Vercel URL, smoke output, SMOKE-T01 evidence, Etherscan links (README table), demo video link.
