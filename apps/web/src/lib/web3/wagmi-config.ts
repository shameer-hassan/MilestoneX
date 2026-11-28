import { cookieStorage, createConfig, createStorage, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { rpcUrlFor, sepoliaChain, localhostChain } from "@/lib/chain";

/**
 * Wagmi configuration (AC-WEB-01). Injected wallets only (MetaMask is discovered through EIP-6963 by wagmi's
 * multi-injected-provider discovery; the generic `injected()` target is the fallback). Cookie storage keeps the
 * connection across reloads. Both supported chains are registered so a wallet on the *other* supported chain is
 * recognised and can be switched; "wrong network" is decided against NEXT_PUBLIC_CHAIN_ID in `useAppChain`.
 */
export function makeWagmiConfig() {
  return createConfig({
    chains: [sepoliaChain, localhostChain],
    connectors: [injected()],
    transports: {
      11155111: http(rpcUrlFor(11155111)),
      31337: http(rpcUrlFor(31337)),
    },
    ssr: true,
    storage: createStorage({ storage: cookieStorage }),
  });
}

export const wagmiConfig = makeWagmiConfig();
