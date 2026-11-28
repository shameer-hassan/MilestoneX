"use client";

import { Wallet } from "lucide-react";
import { EmptyState } from "@/components/mx/empty-state";
import { WalletControl } from "@/components/web3/wallet-control";

/** AC-WEB-15 "wallet-disconnected" state shared by account-specific pages. */
export function ConnectPrompt({ title = "Connect your wallet", description }: { title?: string; description?: string }) {
  return (
    <div data-testid="connect-prompt">
      <EmptyState
        icon={Wallet}
        title={title}
        description={description ?? "Connect a wallet to see the agreements and balances that belong to your account. Reading agreements by link works without a wallet."}
      >
        <WalletControl />
      </EmptyState>
    </div>
  );
}
