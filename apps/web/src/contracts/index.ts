import type { Abi, Address } from "viem";

export type AbiErrorItem = Extract<Abi[number], { type: "error" }>;
import { abis, deployments } from "./generated";
import type { SupportedChainId } from "@/lib/env";

export { abis, deployments };

export type ContractSet = {
  chainId: SupportedChainId;
  deployBlock: bigint;
  governance: Address;
  registry: Address;
  escrow: Address;
  resolver: Address;
};

export function getContracts(chainId: number): ContractSet {
  const d = (deployments as Record<number, (typeof deployments)[SupportedChainId] | undefined>)[chainId];
  if (!d) throw new Error(`No MilestoneX deployment is configured for chain ${chainId}.`);
  return {
    chainId: d.chainId as SupportedChainId,
    deployBlock: BigInt(d.deployBlock),
    governance: d.addresses.governance as Address,
    registry: d.addresses.registry as Address,
    escrow: d.addresses.escrow as Address,
    resolver: d.addresses.resolver as Address,
  };
}

/** Every custom error of the four contracts, merged and de-duplicated (decoding is independent of the called contract). */
export const allErrorsAbi: AbiErrorItem[] = (() => {
  const seen = new Set<string>();
  const out: AbiErrorItem[] = [];
  for (const abi of Object.values(abis)) {
    for (const item of abi) {
      if (item.type !== "error") continue;
      const key = `${item.name}(${item.inputs.map((i) => i.type).join(",")})`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item as unknown as AbiErrorItem);
    }
  }
  return out;
})();
