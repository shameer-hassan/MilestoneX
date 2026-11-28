import type { Abi, Address } from "viem";

/**
 * Gas-limit policy for live-network (Sepolia) scripts (D6, fixes F-D4-01).
 * Sepolia state-writing calls cost about 3x the local EDR gas (D4: resolveDispute estimated 593 045 on Sepolia,
 * a hard-coded 520 000 limit ran out of gas). Limits must therefore come from `eth_estimateGas` at send time
 * plus a safety margin, never from a constant guessed locally.
 */
export const GAS_MARGIN_PERCENT = 150n;

/** estimate x GAS_MARGIN_PERCENT / 100, rounded up. */
export function withGasMargin(estimate: bigint, marginPercent: bigint = GAS_MARGIN_PERCENT): bigint {
  return (estimate * marginPercent + 99n) / 100n;
}

/** Minimal shape of a viem public client needed here (keeps the helper unit-testable). */
export interface GasEstimator {
  estimateContractGas: (args: any) => Promise<bigint>;
}

/** Estimate the gas of a contract call from the CURRENT chain state and add the safety margin. */
export async function estimateWithMargin(
  client: GasEstimator,
  call: {
    address: Address;
    abi: Abi;
    functionName: string;
    args: readonly unknown[];
    account: Address | { address: Address };
    value?: bigint;
  },
  marginPercent: bigint = GAS_MARGIN_PERCENT,
): Promise<bigint> {
  const est = await client.estimateContractGas(call);
  if (est <= 0n) throw new Error(`eth_estimateGas returned ${est} for ${call.functionName}`);
  return withGasMargin(est, marginPercent);
}
