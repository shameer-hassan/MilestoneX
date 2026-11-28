// Small fetch client for the indexer GraphQL endpoint (AC-IDX-07, AC-IDX-13). Read-only: it only ever POSTs query
// documents defined in ./queries, validates the response with the query's Zod schema, and maps every failure to an
// IndexerError the UI can render (error state, "limited view" fallback).
import type { TypedQuery } from "./queries";

export type IndexerErrorKind = "not-configured" | "timeout" | "aborted" | "network" | "http" | "graphql" | "invalid-response";

export class IndexerError extends Error {
  constructor(
    readonly kind: IndexerErrorKind,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "IndexerError";
  }
  /** True when the UI should fall back to on-chain reads (AC-IDX-13). */
  get unavailable(): boolean {
    return this.kind === "not-configured" || this.kind === "timeout" || this.kind === "network" || this.kind === "http";
  }
}

export const DEFAULT_TIMEOUT_MS = 10_000;

export interface RequestOptions {
  /** Override the endpoint (tests); defaults to NEXT_PUBLIC_INDEXER_GRAPHQL_URL. */
  url?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export function indexerUrl(override?: string): string | undefined {
  // Literal property access so Next.js inlines the NEXT_PUBLIC_ value into the client bundle.
  const url = (override ?? process.env.NEXT_PUBLIC_INDEXER_GRAPHQL_URL ?? "").trim();
  return url === "" ? undefined : url;
}

interface GraphQLErrorBody {
  message?: unknown;
}

export async function indexerRequest<V, R>(
  query: TypedQuery<V, R>,
  variables: V,
  opts: RequestOptions = {},
): Promise<R> {
  const url = indexerUrl(opts.url);
  if (url === undefined) throw new IndexerError("not-configured", "NEXT_PUBLIC_INDEXER_GRAPHQL_URL is not set");

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  if (opts.signal?.aborted) controller.abort();

  try {
    let res: Response;
    try {
      res = await (opts.fetchImpl ?? fetch)(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        // bigint variables are not JSON-serialisable; callers pass decimal strings. Guard anyway.
        body: JSON.stringify({ operationName: query.name, query: query.query, variables }, (_k, v) => (typeof v === "bigint" ? v.toString() : v)),
        signal: controller.signal,
        cache: "no-store",
        credentials: "omit",
      });
    } catch (err) {
      if (timedOut) throw new IndexerError("timeout", `indexer did not answer within ${opts.timeoutMs ?? DEFAULT_TIMEOUT_MS} ms`);
      if (opts.signal?.aborted) throw new IndexerError("aborted", "request aborted");
      throw new IndexerError("network", "could not reach the indexer", err);
    }

    if (!res.ok) throw new IndexerError("http", `indexer responded with HTTP ${res.status}`, { status: res.status });

    let body: unknown;
    try {
      body = await res.json();
    } catch (err) {
      if (timedOut) throw new IndexerError("timeout", "indexer response timed out");
      throw new IndexerError("invalid-response", "indexer response is not JSON", err);
    }
    if (typeof body !== "object" || body === null) throw new IndexerError("invalid-response", "indexer response is not an object");

    const { data, errors } = body as { data?: unknown; errors?: unknown };
    if (Array.isArray(errors) && errors.length > 0) {
      const msg = (errors as GraphQLErrorBody[]).map((e) => (typeof e?.message === "string" ? e.message : "unknown error")).join("; ");
      throw new IndexerError("graphql", msg, errors);
    }
    const parsed = query.schema.safeParse(data);
    if (!parsed.success) throw new IndexerError("invalid-response", `unexpected ${query.name} response shape`, parsed.error.issues);
    return parsed.data;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}
