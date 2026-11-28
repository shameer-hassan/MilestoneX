import { defineChain, type Chain } from "viem";
import { sepolia } from "viem/chains";
import { env, type SupportedChainId } from "@/lib/env";

const PUBLIC_SEPOLIA_RPC = "https://ethereum-sepolia-rpc.publicnode.com";
const LOCAL_RPC = "http://127.0.0.1:8545";

export const localhostChain = defineChain({
  id: 31337,
  name: "Hardhat Local",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [LOCAL_RPC] } },
  testnet: true,
});

export const sepoliaChain = {
  ...sepolia,
  name: "Sepolia",
  rpcUrls: { default: { http: [PUBLIC_SEPOLIA_RPC] } },
} as const;

export const CHAINS: Record<SupportedChainId, Chain> = { 11155111: sepoliaChain as unknown as Chain, 31337: localhostChain };

/** The single chain this build talks to (NEXT_PUBLIC_CHAIN_ID). */
export const appChain: Chain = CHAINS[env.chainId];
export const isLocalChain = appChain.id === 31337;

/** RPC for a chain: NEXT_PUBLIC_RPC_URL applies to the configured app chain only. */
export function rpcUrlFor(chainId: number): string {
  if (chainId === appChain.id && env.rpcUrl) return env.rpcUrl;
  return CHAINS[chainId as SupportedChainId]?.rpcUrls.default.http[0] ?? PUBLIC_SEPOLIA_RPC;
}

export function chainName(chainId: number | undefined): string | undefined {
  if (chainId === undefined) return undefined;
  const known = CHAINS[chainId as SupportedChainId];
  if (known) return known.name;
  return KNOWN_NAMES[chainId] ?? `chain ${chainId}`;
}
const KNOWN_NAMES: Record<number, string> = { 1: "Ethereum Mainnet", 10: "Optimism", 137: "Polygon", 8453: "Base", 42161: "Arbitrum One", 17000: "Holesky" };

/** Block explorer URL for a transaction; undefined on the local chain. */
export function explorerTxUrl(hash: string, chainId: number = appChain.id): string | undefined {
  const base = CHAINS[chainId as SupportedChainId]?.blockExplorers?.default.url;
  return base ? `${base}/tx/${hash}` : undefined;
}
export function explorerAddressUrl(address: string, chainId: number = appChain.id): string | undefined {
  const base = CHAINS[chainId as SupportedChainId]?.blockExplorers?.default.url;
  return base ? `${base}/address/${address}` : undefined;
}
