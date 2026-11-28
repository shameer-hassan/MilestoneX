"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "cn";
import { shortenHex } from "@/lib/format";

export type AddressChipProps = {
  address: string;
  /** Optional role label, e.g. "Funder". */
  label?: string;
  /** Marks the connected account. */
  isYou?: boolean;
  className?: string;
};

/** Shortened, copyable address. The full value is available to assistive tech and on hover. */
export function AddressChip({ address, label, isYou, className }: AddressChipProps) {
  const [copied, setCopied] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <span
      data-slot="address-chip"
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-card py-0.5 pr-0.5 pl-2.5 text-body-sm",
        className
      )}
    >
      {label ? <span className="text-muted-foreground">{label}</span> : null}
      <code className="font-mono text-foreground" title={address}>
        <span className="sr-only">{address}</span>
        <span aria-hidden>{shortenHex(address)}</span>
      </code>
      {isYou ? (
        <span className="rounded-full bg-secondary px-1.5 text-caption font-medium text-secondary-foreground">you</span>
      ) : null}
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Address copied" : `Copy address ${shortenHex(address)}`}
        className="inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
      >
        {copied ? <Check className="size-3.5 text-success" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {copied ? "Address copied to clipboard" : ""}
      </span>
    </span>
  );
}
