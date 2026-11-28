import hardhatToolboxViemPlugin from "@nomicfoundation/hardhat-toolbox-viem";
import { configVariable, defineConfig } from "hardhat/config";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Load the git-ignored root .env (../../.env) into process.env without overriding real env vars.
// Values are never printed. The private key is normalised to a 0x-prefixed form in memory only.
const rootEnv = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(rootEnv)) {
  try {
    process.loadEnvFile(rootEnv);
  } catch {
    /* unreadable .env: config variables will fail lazily only when needed */
  }
}
const pk = process.env.DEPLOYER_PRIVATE_KEY;
if (pk !== undefined && pk !== "" && !pk.startsWith("0x")) process.env.DEPLOYER_PRIVATE_KEY = `0x${pk}`;

/**
 * MilestoneX contracts configuration.
 *
 * Compiler: exact solc 0.8.38, EVM target pinned to "prague" (includes EIP-1153
 * transient storage required by OZ ReentrancyGuardTransient), legacy pipeline
 * (no viaIR) with the optimizer at 200 runs. These are the D2 gas *baseline*
 * settings; D3 compiler experiments must change them explicitly (OPT-6).
 * See docs/research/contracts-research.md §2 and docs/CONTRACT_DESIGN.md §9.
 *
 * Secrets: SEPOLIA_RPC_URL and DEPLOYER_PRIVATE_KEY are configuration
 * variables, resolved lazily (only when --network sepolia is used) from the
 * encrypted Hardhat keystore (`pnpm hardhat keystore set DEPLOYER_PRIVATE_KEY`)
 * or from environment variables. They are never written in this file.
 */
const SOLC_VERSION = "0.8.38";

const compilerSettings = {
  version: SOLC_VERSION,
  settings: {
    evmVersion: "prague",
    viaIR: false,
    optimizer: {
      enabled: true,
      runs: 200,
    },
  },
};

export default defineConfig({
  plugins: [hardhatToolboxViemPlugin],
  solidity: {
    profiles: {
      default: compilerSettings,
      production: compilerSettings,
    },
  },
  // D3 (DEC-C27): stateful fuzzing raised above the EDR defaults (fuzz 256 runs; invariant 256 runs x depth 500).
  test: {
    solidity: {
      fuzz: { runs: 1000 },
      invariant: { runs: 512, depth: 750 },
    },
  },
  // Etherscan API v2 key (one key for all chains), resolved lazily only when verifying.
  verify: {
    etherscan: {
      apiKey: configVariable("ETHERSCAN_API_KEY"),
    },
  },
  networks: {
    // Hardhat 3's built-in in-process network is named "default" (it replaces
    // Hardhat 2's "hardhat" network). It is used when no --network is given.
    default: {
      type: "edr-simulated",
      chainType: "l1",
    },
    // A node started with `pnpm --filter @milestonex/contracts node`.
    localhost: {
      type: "http",
      chainType: "l1",
      url: "http://127.0.0.1:8545",
    },
    sepolia: {
      type: "http",
      chainType: "l1",
      chainId: 11155111,
      url: configVariable("SEPOLIA_RPC_URL"),
      accounts: [configVariable("DEPLOYER_PRIVATE_KEY")],
    },
  },
});
