import { gatewayHost, singletons } from "@/lib/ipfs/server";
import { clientIp } from "@/lib/ipfs/upload";
import { isCommitmentHash } from "@/lib/ipfs/manifest";
import { cidFromUri, isValidCid, verifyFromGateway } from "@/lib/ipfs/verify";

const LIMIT = { max: 120, windowMs: 10 * 60 * 1000 };

/** GET /api/ipfs/verify?uri=ipfs://CID&hash=0x... (or ?cid=). Status: verified | mismatch | unavailable | invalid. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const hash = url.searchParams.get("hash") ?? "";
  const uri = url.searchParams.get("uri");
  const cid = uri ? cidFromUri(uri) : url.searchParams.get("cid");
  if (!cid || !isValidCid(cid) || !isCommitmentHash(hash)) {
    return Response.json({ status: "invalid" }, { status: 400, headers: { "cache-control": "no-store" } });
  }
  if (!singletons.limiter.take(`verify:ip:${clientIp(req)}`, LIMIT)) {
    return Response.json({ error: "rate-limited" }, { status: 429, headers: { "cache-control": "no-store" } });
  }
  const r = await verifyFromGateway({ cid, expectedHash: hash, gatewayHost: gatewayHost() });
  // Return the schema-validated manifest (plain data) but never raw gateway bytes.
  return Response.json({ status: r.status, computedHash: r.computedHash, manifest: r.manifest }, { headers: { "cache-control": "no-store" } });
}
