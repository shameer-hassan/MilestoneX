import { isAddress, keccak256, stringToBytes, type Address, type Hex } from "viem";

/**
 * Governance admin helpers (D6). Pure logic only: permissions are ALWAYS read on-chain (`hasRole`, XR-1) and passed in;
 * nothing here looks at indexer data to decide who may write. The contract enforces every role regardless.
 */
export const ARBITRATOR_MANAGER_ROLE: Hex = keccak256(stringToBytes("ARBITRATOR_MANAGER_ROLE"));
export const PAUSER_ROLE: Hex = keccak256(stringToBytes("PAUSER_ROLE"));
export const ARBITRATOR_ROLE: Hex = keccak256(stringToBytes("ARBITRATOR_ROLE"));

/** EscrowGovernance constants (immutable `constant`s in the contract). */
export const MAX_PAUSE_DURATION = 7n * 86_400n;
export const PAUSE_COOLDOWN = 86_400n;

export type AdminAccess = {
  canManageArbitrators: boolean;
  canPause: boolean;
  /** Holds at least one governance role: the Admin nav item and the write controls may show. */
  hasAny: boolean;
};

/** `undefined` role reads (not connected / still loading / failed) never grant anything. */
export function adminAccess(roles: { manager: boolean | undefined; pauser: boolean | undefined }): AdminAccess {
  const canManageArbitrators = roles.manager === true;
  const canPause = roles.pauser === true;
  return { canManageArbitrators, canPause, hasAny: canManageArbitrators || canPause };
}

export type ArbitratorInput =
  | { status: "empty" }
  | { status: "invalid"; message: string }
  | { status: "valid"; address: Address; alreadyApproved: boolean; isSelf: boolean };

/** Checksum-aware validation: all-lowercase / all-uppercase pass, mixed case must carry a correct EIP-55 checksum. */
export function validateArbitratorInput(raw: string, ctx: { approved: readonly string[]; connected?: string }): ArbitratorInput {
  const v = raw.trim();
  if (!v) return { status: "empty" };
  if (!/^0x[0-9a-fA-F]{40}$/.test(v)) return { status: "invalid", message: "Enter a 42-character address starting with 0x." };
  if (!isAddress(v, { strict: true })) return { status: "invalid", message: "The address checksum is wrong. Check for typos or paste it again." };
  if (/^0x0{40}$/.test(v)) return { status: "invalid", message: "The zero address cannot be an arbitrator." };
  const lc = v.toLowerCase();
  return {
    status: "valid",
    address: v as Address,
    alreadyApproved: ctx.approved.some((a) => a.toLowerCase() === lc),
    isSelf: !!ctx.connected && ctx.connected.toLowerCase() === lc,
  };
}

export type PauseView = {
  paused: boolean;
  /** When the current pause lapses on its own (only while paused). */
  expiresAt?: bigint;
  /** Earliest time a new pause is accepted, if the cooldown is still running. */
  cooldownUntil?: bigint;
  canPauseNow: boolean;
  canUnpauseNow: boolean;
};

/** Bounded-pause rules from EscrowGovernance: auto-expiry after 7 days, 1 day cooldown after the previous pause ended. */
export function pauseView(i: { paused: boolean; pausedAt: bigint; effectiveUnpauseTime: bigint; now: bigint | undefined }): PauseView {
  if (i.paused) {
    return { paused: true, expiresAt: i.pausedAt + MAX_PAUSE_DURATION, canPauseNow: false, canUnpauseNow: true };
  }
  const cooldownUntil = i.pausedAt !== 0n && i.effectiveUnpauseTime !== 0n ? i.effectiveUnpauseTime + PAUSE_COOLDOWN : undefined;
  const cooling = cooldownUntil !== undefined && i.now !== undefined && i.now < cooldownUntil;
  return { paused: false, cooldownUntil: cooling ? cooldownUntil : undefined, canPauseNow: !cooling, canUnpauseNow: false };
}

/** Accurate consequence of revoking ARBITRATOR_ROLE (DisputeResolver.resolve checks `isApprovedArbitrator` live). */
export const REVOKE_WARNING =
  "Agreements that name this address cannot get rulings from it until it is approved again. New agreements cannot name it. " +
  "Funds are not touched: for an already open dispute the arbitrator can no longer rule, and once the arbitration deadline passes anyone can apply the agreement's timeout split.";
