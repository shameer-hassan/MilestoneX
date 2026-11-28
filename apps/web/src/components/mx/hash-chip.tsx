"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "cn";
import { shortenHex } from "@/lib/format";

/** Truncated, copyable hash / CID. Never overflows its container (AC-WEB-18). */
export function HashChip({ value, label, className, head = 8, tail = 6 }: { value: string; label?: string; className?: string; head?: number; tail?: number }) {
  const [copied, setCopied] = React.useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1 text-body-sm", className)} data-slot="hash-chip">
      {label ? <span className="text-muted-foreground">{label}</span> : null}
      <code className="min-w-0 truncate rounded bg-secondary px-1.5 py-0.5 font-mono text-caption" title={value}>
        <span className="sr-only">{value}</span>
        <span aria-hidden>{shortenHex(value, head, tail)}</span>
      </code>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Copied" : `Copy ${label ?? "value"}`}
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
      >
        {copied ? <Check className="size-3.5 text-success" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      </button>
    </span>
  );
}
