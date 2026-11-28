"use client";

import * as React from "react";
import { useConnection, usePublicClient, useSwitchChain } from "wagmi";
import { appChain, chainName } from "@/lib/chain";

/** Connection + network state for the configured chain (AC-WEB-01, AC-WEB-03). */
export function useAppChain() {
  const { address, chainId, status, connector } = useConnection();
  const { switchChainAsync, isPending: switching } = useSwitchChain();
  const publicClient = usePublicClient({ chainId: appChain.id });
  const connected = status === "connected" && !!address;
  const wrongNetwork = connected && chainId !== appChain.id;
  const [switchMessage, setSwitchMessage] = React.useState<string | undefined>();

  const switchToApp = React.useCallback(async () => {
    setSwitchMessage(undefined);
    try {
      // wagmi falls back to wallet_addEthereumChain (code 4902) with the configured chain metadata.
      await switchChainAsync({ chainId: appChain.id });
    } catch (e) {
      const err = e as { code?: number; message?: string; cause?: { code?: number } };
      const code = err?.code ?? err?.cause?.code;
      setSwitchMessage(
        code === 4001 || /rejected|denied/i.test(String(err?.message))
          ? "Network not changed"
          : "Could not switch network. Switch manually in your wallet.",
      );
    }
  }, [switchChainAsync]);

  return {
    address,
    connected,
    status,
    connector,
    walletChainId: chainId,
    walletChainName: chainName(chainId),
    expectedChainName: appChain.name,
    expectedChainId: appChain.id,
    wrongNetwork,
    /** Writes are allowed only when connected on the configured chain. */
    canWrite: connected && !wrongNetwork,
    switchToApp,
    switching,
    switchMessage,
    publicClient,
  };
}
