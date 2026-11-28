import { appChain } from "@/lib/chain";

/**
 * TanStack Query keys. Anything that depends on the connected account embeds the (lower-cased) address in position 3,
 * so switching accounts can never serve another account's cache entry (AC-WEB-02, WEB-T08).
 */
export const qk = {
  /** Public, account-independent data. */
  public: (...parts: unknown[]) => ["mx", appChain.id, "public", ...parts] as const,
  /** Data scoped to one account. */
  user: (address: string | undefined, ...parts: unknown[]) =>
    ["mx", appChain.id, "user", (address ?? "anon").toLowerCase(), ...parts] as const,
};

export function isUserScopedKey(key: readonly unknown[], address: string): boolean {
  return key[0] === "mx" && key[2] === "user" && key[3] === address.toLowerCase();
}
