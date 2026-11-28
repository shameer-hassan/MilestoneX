"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useConnection } from "wagmi";
import { isUserScopedKey } from "@/lib/query-keys";

/**
 * AC-WEB-02: when the connected account changes (switch or disconnect) every user-scoped query of the previous
 * account is dropped, so a stale claimable balance or action list can never be shown to the new account.
 */
export function AccountScope() {
  const { address } = useConnection();
  const qc = useQueryClient();
  const previous = React.useRef<string | undefined>(address?.toLowerCase());
  React.useEffect(() => {
    const prev = previous.current;
    const next = address?.toLowerCase();
    if (prev !== next) {
      if (prev) qc.removeQueries({ predicate: (q) => isUserScopedKey(q.queryKey, prev) });
      previous.current = next;
    }
  }, [address, qc]);
  return null;
}
