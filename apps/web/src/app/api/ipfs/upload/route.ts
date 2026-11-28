import { processUpload } from "@/lib/ipfs/upload";
import { createPinner, singletons } from "@/lib/ipfs/server";

/** POST /api/ipfs/upload (multipart). Requires a wallet-signed single-use nonce (ADR-028). */
export async function POST(req: Request) {
  const pinner = createPinner();
  if (!pinner) {
    console.error("ipfs upload: server is not configured"); // no values logged
    return Response.json({ error: "server-error", message: "Uploads are temporarily unavailable." }, { status: 500 });
  }
  const r = await processUpload(req, { pinner, ...singletons });
  return Response.json(r.body, { status: r.status, headers: { "cache-control": "no-store" } });
}
