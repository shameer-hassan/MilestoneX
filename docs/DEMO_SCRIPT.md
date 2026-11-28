# Demo script (5 to 8 minutes)

Setup before recording: throwaway Sepolia accounts in MetaMask for Funder, Recipient and Approver (an Arbitrator is already approved on-chain; have its account too), each with a little test ETH; app open on the Vercel URL (or `pnpm --filter web dev`); an Etherscan tab ready. If short on time, pre-create an agreement that is already in dispute.

| Time | Role / screen | Say and do |
|---|---|---|
| 0:00 to 0:40 | Landing | One sentence: milestone escrow, pay for milestones not promises. Trust model: contracts hold funds, indexer and web are untrusted, evidence hash is committed on-chain. Test ETH only. Show the contract addresses in the README and on Etherscan. |
| 0:40 to 2:00 | **Funder**, `/agreements/new` | Connect the wallet on Sepolia. Create an agreement: recipient, approver, 2 milestones (about 0.001 ETH each), deadlines, review window. Show the transaction states and confirmation. Fund the escrow. |
| 2:00 to 3:30 | **Recipient** | Switch account, accept the agreement, submit evidence for milestone 1 (upload a file, tick the consent checkbox). Show the verified-evidence badge and that the hash matches the on-chain commitment. |
| 3:30 to 4:30 | **Approver** | Approve milestone 1. The recipient claims on `/claim` (pull payment). Show the indexer-driven history and the Etherscan transaction. |
| 4:30 to 6:30 | Dispute path | Recipient submits milestone 2; Approver rejects; Recipient opens a dispute with evidence. **Arbitrator** opens `/disputes`, reads the evidence and rules a split. Mention the timeout fallback if the arbitrator stays silent. |
| 6:30 to 7:30 | Resilience | Show limited view (indexer unreachable): terms, balances and actions still work from the chain. Show the wrong-network banner. |
| 7:30 to 8:00 | Wrap-up | Tests: contract suite, 223 web tests, 28 Playwright tests, bundle secret scan. Limitations: no external audit, Chainlink CRE not done. |

## Admin portal: approve the demo arbitrator first (before 0:40)

Before the funder creates the agreement, make sure the arbitrator you will name is approved. Open `/admin/login` (a separate URL; nothing in the app menu links to it) and sign in with the admin username and password. The page then says "Signed in. To make changes, connect the wallet that holds the admin role (Account 1)." Connect Account 1 (the deployer/admin wallet), paste the arbitrator address under "Approve arbitrator", confirm the transaction and show the address in the list with "Verified on-chain". If you forget, the wizard shows "Not an approved arbitrator" and "Ask the platform admin to approve this address." Use "Sign out" when done. A signed-in session with a wallet that lacks the role sees a read-only page, which is a good one-line demonstration that permissions are enforced on-chain.

Avoid: real funds, personal keys on screen, the Pinata JWT.
