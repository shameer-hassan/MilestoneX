import { issueNonce } from "@/lib/ipfs/upload";
import { chainId, randomNonce, singletons } from "@/lib/ipfs/server";

/** GET /api/ipfs/nonce?address=0x... -> { nonce, message, expiresAt }. The wallet signs `message` (personal_sign). */
export async function GET(req: Request) {
  const r = issueNonce(req, singletons, chainId(), randomNonce);
  return Response.json(r.body, { status: r.status, headers: { "cache-control": "no-store" } });
}
