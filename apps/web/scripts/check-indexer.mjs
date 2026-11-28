// AC-IDX-11 live check (read-only). Usage: INDEXER_URL=https://.../v1/graphql node scripts/check-indexer.mjs [expectedChainId]
// Falls back to NEXT_PUBLIC_INDEXER_GRAPHQL_URL. Exits non-zero if unreachable, wrong chain, or the indexer is behind.
const url = process.env.INDEXER_URL || process.env.NEXT_PUBLIC_INDEXER_GRAPHQL_URL;
const chain = Number(process.argv[2] || 11155111);
if (!url) { console.error("Set INDEXER_URL (or NEXT_PUBLIC_INDEXER_GRAPHQL_URL)"); process.exit(2); }
const q = async (query) => {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query }) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  if (j.errors) throw new Error(JSON.stringify(j.errors));
  return j.data;
};
try {
  const { chain_metadata: m } = await q("{ chain_metadata { chain_id start_block block_height latest_processed_block num_events_processed } }");
  const row = m.find((x) => x.chain_id === chain);
  if (!row) throw new Error(`no chain_metadata row for chain ${chain}`);
  const { Agreement } = await q("{ Agreement(limit: 1000) { id } }").catch(() => ({}));
  const { Inconsistency } = await q("{ Inconsistency(limit: 5) { id } }").catch(() => ({}));
  const lag = row.block_height - row.latest_processed_block;
  console.log(JSON.stringify({ url, ...row, lagBlocks: lag, agreements: Agreement?.length ?? "n/a", inconsistencies: Inconsistency?.length ?? "n/a" }, null, 2));
  if (lag > 50) throw new Error(`indexer behind by ${lag} blocks`);
  if (Inconsistency?.length) throw new Error("Inconsistency table is not empty");
  console.log("OK");
} catch (e) { console.error("FAIL:", e.message); process.exit(1); }
