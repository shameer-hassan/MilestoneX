/**
 * Dispute payout previews (AC-WEB-13, INV-10). Integer arithmetic only; rounding is a floor on the recipient's side
 * and the remainder goes to the funder, exactly like `DisputeResolver.resolveByTimeout`.
 */
export const BPS_DENOMINATOR = 10_000n;

export function timeoutSplit(amount: bigint, timeoutRecipientBps: number): { recipient: bigint; funder: bigint } {
  const recipient = (amount * BigInt(timeoutRecipientBps)) / BPS_DENOMINATOR;
  return { recipient, funder: amount - recipient };
}

/** Arbitrator ruling preview; `recipient` is clamped to [0, amount]. */
export function rulingSplit(amount: bigint, recipient: bigint): { recipient: bigint; funder: bigint; valid: boolean } {
  const valid = recipient >= 0n && recipient <= amount;
  const r = recipient < 0n ? 0n : recipient > amount ? amount : recipient;
  return { recipient: r, funder: amount - r, valid };
}

/** Slider percent (0..100, integer) -> wei for the recipient (floor). */
export function percentOfAmount(amount: bigint, percent: number): bigint {
  const p = Math.min(100, Math.max(0, Math.round(percent)));
  return (amount * BigInt(p)) / 100n;
}

/** wei -> slider percent (floor); used to position the slider when an exact amount is typed. */
export function amountToPercent(amount: bigint, recipient: bigint): number {
  if (amount === 0n) return 0;
  return Number((recipient * 100n) / amount);
}
