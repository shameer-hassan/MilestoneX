"use client";

import * as React from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { humanizeError } from "@/lib/web3/errors";

/** AC-WEB-15: shared error state. Non-technical message, retry, and a disclosure with the technical detail. */
export function ErrorState({
  title = "Could not load this",
  error,
  message,
  onRetry,
  retrying,
  className,
}: {
  title?: string;
  error?: unknown;
  message?: string;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}) {
  const human = error !== undefined ? humanizeError(error) : undefined;
  const raw = error instanceof Error ? error.message : error !== undefined ? String(error) : undefined;
  const details = human?.details ?? raw;
  return (
    <div
      role="alert"
      data-slot="error-state"
      data-testid="error-state"
      className={cn("flex flex-col items-start gap-3 rounded-xl border border-danger-border bg-danger-soft p-5 text-danger", className)}
    >
      <div className="flex items-center gap-2">
        <TriangleAlert className="size-5" aria-hidden />
        <p className="font-medium">{title}</p>
      </div>
      <p className="text-body-sm">{message ?? "Something went wrong while reading data. Check your connection and try again."}</p>
      {details ? (
        <details className="max-w-full text-caption">
          <summary className="cursor-pointer underline underline-offset-4">Technical details</summary>
          <pre className="mt-2 max-w-full overflow-x-auto rounded-md bg-card/70 p-2 font-mono whitespace-pre-wrap break-words text-foreground">{details}</pre>
        </details>
      ) : null}
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry} loading={retrying} data-testid="retry">
          <RefreshCw aria-hidden /> Try again
        </Button>
      ) : null}
    </div>
  );
}

export type StateBoundaryProps = {
  isPending: boolean;
  isError?: boolean;
  error?: unknown;
  /** Called by the retry button. */
  onRetry?: () => void;
  isFetching?: boolean;
  isEmpty?: boolean;
  /** Skeleton rendered while loading (must reserve the final layout height to avoid layout jump). */
  loading?: React.ReactNode;
  empty?: React.ReactNode;
  errorTitle?: string;
  children: React.ReactNode;
};

/** loading -> error -> empty -> content, in that order. Never renders a blank screen. */
export function StateBoundary({ isPending, isError, error, onRetry, isFetching, isEmpty, loading, empty, errorTitle, children }: StateBoundaryProps) {
  if (isPending) return <>{loading ?? <ListSkeleton />}</>;
  if (isError) return <ErrorState title={errorTitle} error={error} onRetry={onRetry} retrying={isFetching} />;
  if (isEmpty) return <>{empty}</>;
  return <>{children}</>;
}

/** Generic card-list skeleton. */
export function ListSkeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("grid gap-3", className)} role="status" aria-busy="true" aria-label="Loading" data-testid="loading-skeleton">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="rounded-xl border border-border bg-card p-5">
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="mt-3 h-4 w-2/3" />
          <Skeleton className="mt-2 h-4 w-1/2" />
        </div>
      ))}
    </div>
  );
}

/** Page header block used by every route: one h1, optional eyebrow/lead and actions. */
export function PageHeader({
  title,
  eyebrow,
  lead,
  actions,
  className,
}: {
  title: string;
  eyebrow?: string;
  lead?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("mb-8 flex flex-wrap items-end justify-between gap-4", className)}>
      <div className="min-w-0 max-w-2xl">
        {eyebrow ? <p className="mb-1 text-caption font-medium tracking-wide text-muted-foreground uppercase">{eyebrow}</p> : null}
        <h1 className="text-h2 sm:text-h1">{title}</h1>
        {lead ? <p className="mt-2 text-lead text-muted-foreground">{lead}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
