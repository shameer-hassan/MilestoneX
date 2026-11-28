"use client";

import { ErrorState } from "@/components/mx/state-boundary";

/** Global error boundary (AC-WEB-15, WEB-T59): errors never leave a blank screen. */
export default function GlobalRouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 px-4 py-10">
      <h1 className="text-h2">Something went wrong</h1>
      <ErrorState
        title="This page hit an unexpected error"
        message="Nothing was sent to the network. You can try again or go back to the dashboard."
        error={error.digest ? new Error(`Reference: ${error.digest}`) : undefined}
        onRetry={reset}
      />
      <a href="/dashboard" className="text-body-sm underline underline-offset-4">Go to the dashboard</a>
    </main>
  );
}
