"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, FileText, Loader2, RefreshCw, ShieldAlert, TriangleAlert } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { HashChip } from "@/components/mx/hash-chip";
import { AddressChip } from "@/components/mx/address-chip";
import { verifyEvidence } from "@/lib/ipfs/client";
import { cidFromUri } from "@/lib/ipfs/verify";
import { qk } from "@/lib/query-keys";
import { formatTimestamp } from "@/lib/time";

const PUBLIC_GATEWAY = "https://ipfs.io/ipfs/";

/** Parse the optional `{title, description, milestones}` JSON stored in a metadata manifest note. Never throws. */
export function parseAgreementNote(note: string | undefined): { title?: string; description?: string; milestones: string[] } {
  if (!note) return { milestones: [] };
  try {
    const j = JSON.parse(note) as { v?: number; title?: unknown; description?: unknown; milestones?: unknown };
    if (j?.v !== 1) return { description: note, milestones: [] };
    return {
      title: typeof j.title === "string" ? j.title.slice(0, 120) : undefined,
      description: typeof j.description === "string" ? j.description.slice(0, 1000) : undefined,
      milestones: Array.isArray(j.milestones) ? j.milestones.map((m) => (typeof m === "string" ? m.slice(0, 80) : "")) : [],
    };
  } catch {
    return { description: note, milestones: [] };
  }
}

export function useVerifiedDocument(uri: string | null | undefined, hash: string | null | undefined) {
  const valid = !!uri && !!hash && cidFromUri(uri) !== null && /^0x[0-9a-fA-F]{64}$/.test(hash);
  return useQuery({
    queryKey: qk.public("verify", uri, hash),
    enabled: valid,
    staleTime: 5 * 60_000,
    queryFn: () => verifyEvidence(uri as string, hash as string),
  });
}

export function VerifyBadge({ status, loading }: { status?: "verified" | "mismatch" | "unavailable" | "invalid"; loading?: boolean }) {
  if (loading) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary px-2.5 py-0.5 text-caption font-medium text-secondary-foreground" data-testid="verify-state" data-state="checking">
        <Loader2 className="size-3.5 animate-spin" aria-hidden /> Checking hash
      </span>
    );
  }
  const map = {
    verified: { cls: "border-success-border bg-success-soft text-success", Icon: CheckCircle2, text: "Hash verified" },
    mismatch: { cls: "border-danger-border bg-danger-soft text-danger", Icon: ShieldAlert, text: "Hash does not match" },
    unavailable: { cls: "border-warning-border bg-warning-soft text-warning", Icon: TriangleAlert, text: "Could not check" },
    invalid: { cls: "border-warning-border bg-warning-soft text-warning", Icon: TriangleAlert, text: "No document link" },
  } as const;
  const m = map[status ?? "unavailable"];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-caption font-medium", m.cls)} data-testid="verify-state" data-state={status ?? "unavailable"}>
      <m.Icon className="size-3.5" aria-hidden /> {m.text}
    </span>
  );
}

export type EvidenceItemProps = {
  title: string;
  uri: string;
  hash: string;
  submitter?: string;
  timestamp?: bigint;
  className?: string;
  testId?: string;
};

/**
 * A committed document (evidence, reason, ruling): the on-chain hash is compared with the keccak256 of the pinned
 * manifest through `/api/ipfs/verify` (AC-IPFS-04). Links open in a new tab with noopener; content is never embedded.
 * "verified" is reserved for this hash check (AC-WEB-21).
 */
export function EvidenceItem({ title, uri, hash, submitter, timestamp, className, testId }: EvidenceItemProps) {
  const q = useVerifiedDocument(uri, hash);
  const cid = cidFromUri(uri);
  const manifest = q.data?.status === "verified" ? q.data.manifest : undefined;
  return (
    <div className={cn("rounded-xl border border-border bg-card p-4", className)} data-testid={testId ?? "evidence-item"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 font-medium">
          <FileText className="size-4 text-muted-foreground" aria-hidden /> {title}
        </p>
        <VerifyBadge status={q.data?.status} loading={q.isPending && !!cid} />
      </div>
      <dl className="mt-3 grid gap-2 text-body-sm">
        {submitter ? (
          <div className="flex flex-wrap items-center gap-2">
            <dt className="text-muted-foreground">By</dt>
            <dd>
              <AddressChip address={submitter} />
            </dd>
          </div>
        ) : null}
        {timestamp ? (
          <div className="flex flex-wrap gap-2">
            <dt className="text-muted-foreground">Submitted</dt>
            <dd>{formatTimestamp(timestamp)}</dd>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <dt className="text-muted-foreground">Hash</dt>
          <dd className="min-w-0">
            <HashChip value={hash} label="" />
          </dd>
        </div>
        {cid ? (
          <div className="flex flex-wrap items-center gap-2">
            <dt className="text-muted-foreground">Document</dt>
            <dd className="min-w-0">
              <a
                href={`${PUBLIC_GATEWAY}${cid}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex max-w-full items-center gap-1 underline underline-offset-4"
              >
                <span className="truncate font-mono text-caption">{cid.slice(0, 14)}…{cid.slice(-6)}</span>
                <ExternalLink className="size-3.5 shrink-0" aria-hidden />
                <span className="sr-only">(opens public IPFS gateway in a new tab)</span>
              </a>
            </dd>
          </div>
        ) : null}
      </dl>
      {manifest ? (
        <div className="mt-3 rounded-lg bg-secondary/60 p-3 text-body-sm">
          {manifest.note ? <p className="whitespace-pre-wrap break-words">{parseAgreementNote(manifest.note).description ?? manifest.note}</p> : null}
          {manifest.files.length > 0 ? (
            <ul className="mt-2 grid gap-1">
              {manifest.files.map((f) => (
                <li key={f.cid} className="flex min-w-0 items-center gap-2">
                  <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <a href={`${PUBLIC_GATEWAY}${f.cid}`} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate underline underline-offset-4">
                    {f.name}
                  </a>
                  <span className="shrink-0 text-caption text-muted-foreground">{(f.size / 1024).toFixed(1)} KB</span>
                </li>
              ))}
            </ul>
          ) : null}
          {manifest.encrypted ? <p className="mt-2 text-caption text-muted-foreground">Encrypted by the uploader. The key is held by them.</p> : null}
        </div>
      ) : null}
      {q.data && (q.data.status === "unavailable" || q.data.status === "mismatch") ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-body-sm">
          <span className={q.data.status === "mismatch" ? "text-danger" : "text-muted-foreground"}>
            {q.data.status === "mismatch"
              ? "The document at this link is different from what was committed on-chain. Do not rely on it."
              : "The document could not be fetched from IPFS right now. The on-chain hash is still valid."}
          </span>
          <Button size="sm" variant="outline" onClick={() => void q.refetch()} loading={q.isFetching}>
            <RefreshCw aria-hidden /> Check again
          </Button>
        </div>
      ) : null}
    </div>
  );
}
