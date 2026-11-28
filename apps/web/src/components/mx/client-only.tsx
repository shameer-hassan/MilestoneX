"use client";

import * as React from "react";

const subscribe = () => () => {};

/** Renders `children` only in the browser (hydration-safe). Used for subtrees that need browser-only values. */
export function ClientOnly({ children, fallback = null }: { children: React.ReactNode; fallback?: React.ReactNode }) {
  const mounted = React.useSyncExternalStore(subscribe, () => true, () => false);
  return <>{mounted ? children : fallback}</>;
}
