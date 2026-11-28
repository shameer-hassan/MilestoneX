import { z } from "zod";

/**
 * Public configuration, validated at boot (AC-WEB-20). Only NEXT_PUBLIC_* values exist in the browser bundle.
 * Contract addresses are NOT configured here: they come from the generated deployment file (src/contracts/generated.ts).
 * Server-only secrets (the Pinata credentials) are read exclusively in src/lib/ipfs/server.ts.
 */
const emptyToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const SUPPORTED_CHAIN_IDS = [11155111, 31337] as const;
export type SupportedChainId = (typeof SUPPORTED_CHAIN_IDS)[number];

const envSchema = z.object({
  NEXT_PUBLIC_CHAIN_ID: z.preprocess(emptyToUndefined, z.enum(["11155111", "31337"]).default("11155111")),
  NEXT_PUBLIC_RPC_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  NEXT_PUBLIC_INDEXER_GRAPHQL_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  NEXT_PUBLIC_CONFIRMATIONS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(12).optional()),
});

export type AppEnv = {
  chainId: SupportedChainId;
  rpcUrl: string | undefined;
  indexerUrl: string | undefined;
  confirmations: number;
};

/** Throws a single readable error listing every invalid variable. */
export function parseEnv(raw: Record<string, string | undefined>): AppEnv {
  const r = envSchema.safeParse(raw);
  if (!r.success) {
    const lines = r.error.issues.map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`);
    throw new Error(`Invalid MilestoneX environment configuration:\n${lines.join("\n")}\nSee apps/web/.env.example.`);
  }
  const d = r.data;
  const chainId = Number(d.NEXT_PUBLIC_CHAIN_ID) as SupportedChainId;
  return {
    chainId,
    rpcUrl: d.NEXT_PUBLIC_RPC_URL,
    indexerUrl: d.NEXT_PUBLIC_INDEXER_GRAPHQL_URL,
    // 1 confirmation locally; Sepolia default 1 as well (configurable).
    confirmations: d.NEXT_PUBLIC_CONFIRMATIONS ?? 1,
  };
}

// Literal property access: Next.js inlines NEXT_PUBLIC_* only when written like this.
export const env: AppEnv = parseEnv({
  NEXT_PUBLIC_CHAIN_ID: process.env.NEXT_PUBLIC_CHAIN_ID,
  NEXT_PUBLIC_RPC_URL: process.env.NEXT_PUBLIC_RPC_URL,
  NEXT_PUBLIC_INDEXER_GRAPHQL_URL: process.env.NEXT_PUBLIC_INDEXER_GRAPHQL_URL,
  NEXT_PUBLIC_CONFIRMATIONS: process.env.NEXT_PUBLIC_CONFIRMATIONS,
});
