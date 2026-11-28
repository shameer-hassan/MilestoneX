import { cn } from "cn";
import { formatEther } from "viem";
import { formatEth } from "@/lib/format";

export type EthAmountProps = {
  /** Amount in wei. */
  wei: bigint;
  maxDecimals?: number;
  size?: "sm" | "md" | "lg";
  className?: string;
};

/** ETH amount from a wei bigint. The exact value is exposed in the title for precision. */
export function EthAmount({ wei, maxDecimals = 4, size = "md", className }: EthAmountProps) {
  return (
    <span
      data-slot="eth-amount"
      title={`${formatEther(wei)} ETH (${wei.toString()} wei)`}
      className={cn(
        "inline-flex items-baseline gap-1 tabular-nums",
        size === "lg" && "font-display text-h2",
        size === "md" && "text-body font-medium",
        size === "sm" && "text-body-sm",
        className
      )}
    >
      <span>{formatEth(wei, { maxDecimals })}</span>
      <span className={cn("font-sans text-muted-foreground", size === "lg" ? "text-body" : "text-body-sm")}>ETH</span>
    </span>
  );
}
