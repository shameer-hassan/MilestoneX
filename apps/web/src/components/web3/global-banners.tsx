"use client";

import * as React from "react";
import { Banner } from "@/components/mx/banner";
import { NetworkBanner } from "@/components/mx/network-banner";
import { useAppChain } from "@/hooks/use-app-chain";
import { useChainNow, useProtocol } from "@/hooks/use-agreement";
import { useIndexerHealth } from "@/hooks/use-indexer";
import { PAUSED_BANNER } from "@/lib/domain/copy";
import { formatTimestamp } from "@/lib/time";

/** Persistent, page-level notices: wrong network (AC-WEB-03), pause and grace (AC-WEB-17), indexer lag (AC-IDX-12). */
export function GlobalBanners() {
  const net = useAppChain();
  const protocol = useProtocol();
  const health = useIndexerHealth();
  const now = useChainNow(protocol.data?.blockTimestamp, protocol.dataUpdatedAt);
  const p = protocol.data;
  const inGrace = !!p && !p.paused && p.timeoutsEnabledAt > 0n && now !== undefined && now < p.timeoutsEnabledAt;

  const banners: React.ReactNode[] = [];
  if (net.wrongNetwork) {
    banners.push(
      <div key="net" data-testid="wrong-network-banner" className="grid gap-1">
        <NetworkBanner
          currentNetwork={net.walletChainName}
          expectedNetwork={net.expectedChainName}
          onSwitch={() => void net.switchToApp()}
          switching={net.switching}
        />
        {net.switchMessage ? (
          <p role="status" className="px-1 text-body-sm font-medium text-warning">
            {net.switchMessage}
          </p>
        ) : null}
      </div>,
    );
  }
  if (p?.paused) {
    banners.push(
      <Banner key="paused" tone="warning" title="Protocol paused" className="" >
        <span data-testid="pause-banner">{PAUSED_BANNER}</span>
      </Banner>,
    );
  } else if (inGrace && p) {
    banners.push(
      <Banner key="grace" tone="info" title="Post-pause grace period">
        <span data-testid="grace-banner">
          Timeout actions (auto-approval, reclaim, expiry and the arbitration timeout split) resume at {formatTimestamp(p.timeoutsEnabledAt)}.
        </span>
      </Banner>,
    );
  }
  if (health.state === "unavailable") {
    banners.push(
      <Banner key="idx-down" tone="info" title="Limited view">
        <span data-testid="indexer-unavailable">
          The activity index is unreachable. Lists and history use direct chain reads and may be incomplete. Agreement pages still show live chain data.
        </span>
      </Banner>,
    );
  } else if (health.awaitingTx) {
    banners.push(
      <Banner key="idx-wait" tone="info" title="Indexing your transaction">
        <span data-testid="indexer-lag">
          Your transaction is confirmed on-chain. Lists and history catch up in a few seconds
          {health.lag !== undefined ? ` (indexer is ${health.lag} block${health.lag === 1 ? "" : "s"} behind)` : ""}.
        </span>
      </Banner>,
    );
  } else if (health.state === "ready" && (health.lag ?? 0) > 50) {
    banners.push(
      <Banner key="idx-lag" tone="info" title="Activity index is catching up">
        <span data-testid="indexer-lag">Lists and history may be a little behind ({health.lag} blocks). On-chain data on agreement pages is always current.</span>
      </Banner>,
    );
  }
  if (banners.length === 0) return null;
  return <div className="grid gap-3">{banners}</div>;
}
