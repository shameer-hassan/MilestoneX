"use client";

import * as React from "react";
import { toast } from "sonner";
import { useConnect, useConnection, useDisconnect } from "wagmi";
import { WalletButton } from "@/components/mx/wallet-button";
import { chainName } from "@/lib/chain";
import { appChain } from "@/lib/chain";

export const METAMASK_INSTALL_URL = "https://metamask.io/download/";

/** Map connect failures to the messages required by AC-WEB-01. Exported for tests. */
export function describeConnectError(err: unknown): { message: string; installLink?: boolean } {
  const e = err as { name?: string; code?: number; message?: string; cause?: { code?: number; name?: string } };
  const code = e?.code ?? e?.cause?.code;
  const name = e?.name ?? e?.cause?.name;
  if (name === "ProviderNotFoundError" || /provider not found/i.test(e?.message ?? "")) {
    return { message: "No wallet found. Install MetaMask or another browser wallet to continue.", installLink: true };
  }
  if (code === 4001 || name === "UserRejectedRequestError") return { message: "Connection cancelled." };
  if (code === -32002 || name === "ResourceUnavailableRpcError") return { message: "Check your wallet: a connection request is already open." };
  return { message: "Could not connect to your wallet. Try again." };
}

/** Connect / disconnect / account display (AC-WEB-01, AC-WEB-02). */
export function WalletControl() {
  const { address, chainId, status } = useConnection();
  const { connectAsync, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();

  async function onConnect() {
    // Prefer MetaMask discovered through EIP-6963; fall back to the generic injected provider. Never auto-connect.
    const connector =
      connectors.find((c) => c.id === "io.metamask" || (c as { rdns?: string }).rdns === "io.metamask") ??
      connectors.find((c) => c.type === "injected") ??
      connectors[0];
    if (!connector) {
      toast.error("No wallet found. Install MetaMask or another browser wallet to continue.", {
        action: { label: "Get MetaMask", onClick: () => window.open(METAMASK_INSTALL_URL, "_blank", "noopener,noreferrer") },
      });
      return;
    }
    try {
      await connectAsync({ connector, chainId: appChain.id });
    } catch (e) {
      const d = describeConnectError(e);
      toast.error(d.message, d.installLink ? { action: { label: "Get MetaMask", onClick: () => window.open(METAMASK_INSTALL_URL, "_blank", "noopener,noreferrer") } } : undefined);
    }
  }

  const wrong = status === "connected" && chainId !== appChain.id;
  return (
    <WalletButton
      status={status === "connected" ? (wrong ? "wrong-network" : "connected") : isPending || status === "connecting" || status === "reconnecting" ? "connecting" : "disconnected"}
      address={address}
      networkName={chainName(chainId)}
      onConnect={onConnect}
      onDisconnect={() => disconnect()}
    />
  );
}
