import type { Hex } from "viem";

export type ImmutableRefs = Record<string, { start: number; length: number }[]>;

/** Zero the immutable slots of runtime bytecode (their values are constructor-dependent) so code can be compared. */
export function maskImmutables(code: Hex, refs: ImmutableRefs | undefined): string {
  const chars = code.slice(2).toLowerCase().split("");
  for (const list of Object.values(refs ?? {}))
    for (const { start, length } of list) for (let i = start * 2; i < (start + length) * 2; i++) chars[i] = "0";
  return chars.join("");
}

/** True when the on-chain runtime code equals the compiled deployedBytecode, ignoring immutable slots. */
export function runtimeCodeMatches(onchain: Hex, compiled: Hex, refs: ImmutableRefs | undefined): boolean {
  return onchain.length === compiled.length && maskImmutables(onchain, refs) === maskImmutables(compiled, refs);
}
