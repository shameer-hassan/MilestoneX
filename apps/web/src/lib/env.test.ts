import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";

describe("environment validation (AC-WEB-20, WEB-T70)", () => {
  it("defaults to Sepolia with one confirmation and no optional URLs", () => {
    expect(parseEnv({})).toEqual({ chainId: 11155111, rpcUrl: undefined, indexerUrl: undefined, confirmations: 1 });
  });
  it("treats empty strings as unset", () => {
    expect(parseEnv({ NEXT_PUBLIC_RPC_URL: "", NEXT_PUBLIC_INDEXER_GRAPHQL_URL: "  ", NEXT_PUBLIC_CHAIN_ID: "" }).chainId).toBe(11155111);
  });
  it("accepts the local chain and valid URLs", () => {
    const e = parseEnv({ NEXT_PUBLIC_CHAIN_ID: "31337", NEXT_PUBLIC_RPC_URL: "http://127.0.0.1:8545", NEXT_PUBLIC_INDEXER_GRAPHQL_URL: "https://idx.example/v1/graphql", NEXT_PUBLIC_CONFIRMATIONS: "2" });
    expect(e).toEqual({ chainId: 31337, rpcUrl: "http://127.0.0.1:8545", indexerUrl: "https://idx.example/v1/graphql", confirmations: 2 });
  });
  it("fails fast with a readable message for an unsupported chain or malformed URL", () => {
    expect(() => parseEnv({ NEXT_PUBLIC_CHAIN_ID: "1" })).toThrow(/NEXT_PUBLIC_CHAIN_ID/);
    expect(() => parseEnv({ NEXT_PUBLIC_RPC_URL: "not a url" })).toThrow(/NEXT_PUBLIC_RPC_URL/);
    expect(() => parseEnv({ NEXT_PUBLIC_CONFIRMATIONS: "0" })).toThrow(/NEXT_PUBLIC_CONFIRMATIONS/);
  });
});
