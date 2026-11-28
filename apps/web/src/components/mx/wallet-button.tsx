import { LogOut, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AddressChip } from "@/components/mx/address-chip";

export type WalletButtonProps = {
  status: "disconnected" | "connecting" | "connected" | "wrong-network";
  address?: string;
  networkName?: string;
  onConnect?: () => void;
  onDisconnect?: () => void;
};

/**
 * Wallet button. Purely presentational: `WalletControl` (components/web3) wires it to wagmi.
 */
export function WalletButton({ status, address, networkName, onConnect, onDisconnect }: WalletButtonProps) {
  if ((status === "connected" || status === "wrong-network") && address) {
    return (
      <div className="flex items-center gap-1 sm:gap-2" data-slot="wallet-button" data-status={status} data-testid="wallet-connected">
        {networkName ? (
          <span
            className={
              status === "wrong-network"
                ? "hidden rounded-full border border-warning-border bg-warning-soft px-2.5 py-1 text-caption font-medium text-warning sm:inline"
                : "hidden rounded-full border border-border bg-card px-2.5 py-1 text-caption font-medium text-muted-foreground sm:inline"
            }
          >
            {status === "wrong-network" ? `Wrong network: ${networkName}` : networkName}
          </span>
        ) : null}
        <AddressChip address={address} isYou />
        {onDisconnect ? (
          <Button variant="ghost" size="sm" onClick={onDisconnect} data-testid="disconnect-wallet" className="max-sm:size-9 max-sm:px-0">
            <LogOut className="sm:hidden" aria-hidden />
            <span className="max-sm:sr-only">Disconnect</span>
          </Button>
        ) : null}
      </div>
    );
  }
  return (
    <Button
      data-slot="wallet-button"
      data-status={status}
      data-testid="connect-wallet"
      onClick={onConnect}
      loading={status === "connecting"}
      aria-disabled={!onConnect && status !== "connecting" ? true : undefined}
    >
      <Wallet aria-hidden />
      {status === "connecting" ? "Connecting…" : "Connect wallet"}
    </Button>
  );
}
