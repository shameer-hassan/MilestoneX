import { formatEther } from "viem";

/** Shorten an address/hash for display: 0x1234…abcd */
export function shortenHex(value: string, head = 6, tail = 4): string {
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export type FormatEthOptions = {
  /** Maximum fraction digits shown (default 4). */
  maxDecimals?: number;
};

/**
 * Format a wei amount (bigint) as a human readable ETH string.
 * - Uses bigint arithmetic only (never Number), so no precision loss.
 * - Trims trailing zeros; groups the integer part with commas.
 * - Non-zero amounts that would round to zero are shown as "<0.0001".
 * - Rounds toward zero (truncates), so the UI never shows more than the user has.
 */
export function formatEth(wei: bigint, options: FormatEthOptions = {}): string {
  const maxDecimals = options.maxDecimals ?? 4;
  const negative = wei < 0n;
  const abs = negative ? -wei : wei;
  const [intPart, fracPart = ""] = formatEther(abs).split(".");
  const truncated = fracPart.slice(0, maxDecimals).replace(/0+$/, "");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (abs > 0n && intPart === "0" && truncated === "") {
    return `<0.${"0".repeat(Math.max(maxDecimals - 1, 0))}1`;
  }
  const body = truncated ? `${grouped}.${truncated}` : grouped;
  return negative ? `-${body}` : body;
}
