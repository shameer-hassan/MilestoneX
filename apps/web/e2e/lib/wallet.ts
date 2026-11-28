import type { BrowserContext, Page } from "@playwright/test";
import { hexToString, isHex, numberToHex, type Hex } from "viem";
import { CHAIN_ID, account, addressOf, rpc, sendNoWait, type Role, type ContractName } from "./chain";

/**
 * Mock EIP-1193 wallet (AC-E2E-01..02): `window.ethereum` in the page forwards every request to this Node object, which
 * holds the "wallet" state (selected account, chain, connection) and talks to the local Hardhat node. Transactions are
 * sent through `eth_sendTransaction` from the unlocked Hardhat account; personal_sign is signed locally with the public
 * Hardhat dev key, so the app's real nonce/signature upload check runs unchanged.
 */
const PAGE_SCRIPT = `(() => {
  const listeners = {};
  const eth = {
    isMetaMask: true,
    request: async ({ method, params }) => {
      const r = await window.__mxWalletRpc(method, params ?? []);
      if (r && r.__error) {
        const e = new Error(r.__error.message);
        e.code = r.__error.code;
        e.data = r.__error.data;
        throw e;
      }
      return r.result;
    },
    on(ev, fn) { (listeners[ev] ||= new Set()).add(fn); return eth; },
    removeListener(ev, fn) { listeners[ev] && listeners[ev].delete(fn); return eth; },
  };
  window.__mxEmit = (ev, payload) => { (listeners[ev] ? [...listeners[ev]] : []).forEach((fn) => fn(payload)); };
  Object.defineProperty(window, "ethereum", { value: eth, configurable: true });
})();`;

type WalletError = { code: number; message: string; data?: unknown };
const userRejected = (): WalletError => ({ code: 4001, message: "User rejected the request." });

export type SwitchBehavior = "accept" | "reject" | "unsupported";
export type SendHook = (tx: Record<string, unknown>) => Promise<void> | void;

export class MockWallet {
  role: Role = "funder";
  chainId = CHAIN_ID;
  connected = false;
  /** How `wallet_switchEthereumChain` answers: accept, 4001 reject, or a generic failure (wagmi then stays on the wrong chain). */
  switchBehavior: SwitchBehavior = "accept";
  /** Number of upcoming eth_sendTransaction requests to reject with code 4001. */
  rejectNextSends = 0;
  rejectNextSigns = 0;
  /** Runs right before the tx is forwarded (used to race a conflicting transaction). Cleared after one use. */
  beforeSend?: SendHook;
  afterSend?: () => Promise<void> | void;
  /** Every method the page asked for (debug/assertions). */
  readonly requests: string[] = [];
  readonly sentTxs: Hex[] = [];
  private pages = new Set<Page>();

  async install(context: BrowserContext, role: Role = "funder") {
    this.role = role;
    await context.exposeFunction("__mxWalletRpc", (method: string, params: unknown[]) => this.handle(method, params));
    await context.addInitScript(PAGE_SCRIPT);
    context.on("page", (p) => {
      this.pages.add(p);
      p.on("close", () => this.pages.delete(p));
    });
  }

  get address() {
    return addressOf(this.role);
  }

  private async emit(ev: string, payload: unknown) {
    await Promise.all([...this.pages].map((p) => p.evaluate(([e, d]) => (window as unknown as { __mxEmit?: (e: string, d: unknown) => void }).__mxEmit?.(e, d), [ev, payload] as const).catch(() => undefined)));
  }

  /** Switch the selected account (like picking another account in MetaMask): emits accountsChanged. */
  async switchTo(role: Role) {
    this.role = role;
    if (this.connected) await this.emit("accountsChanged", [this.address]);
  }
  /** Change the wallet network from the outside (like the user doing it in the wallet UI). */
  async setChain(chainId: number) {
    this.chainId = chainId;
    if (this.connected) await this.emit("chainChanged", numberToHex(chainId));
  }
  async disconnect() {
    this.connected = false;
    await this.emit("accountsChanged", []);
  }

  private async handle(method: string, params: unknown[]): Promise<{ result?: unknown; __error?: WalletError }> {
    this.requests.push(method);
    try {
      return { result: await this.dispatch(method, params) };
    } catch (e) {
      const err = e as { code?: number; message?: string; data?: unknown; walletError?: WalletError };
      if (process.env.E2E_DEBUG_WALLET) console.log("[mock wallet]", method, err.message);
      if (err.walletError) return { __error: err.walletError };
      return { __error: { code: typeof err.code === "number" ? err.code : -32603, message: err.message ?? "Internal error", data: err.data } };
    }
  }

  private async dispatch(method: string, params: unknown[]): Promise<unknown> {
    switch (method) {
      case "eth_requestAccounts":
        this.connected = true;
        return [this.address];
      case "eth_accounts":
        return this.connected ? [this.address] : [];
      case "eth_chainId":
        return numberToHex(this.chainId);
      case "net_version":
        return String(this.chainId);
      case "wallet_switchEthereumChain": {
        const want = Number((params[0] as { chainId: string }).chainId);
        if (this.switchBehavior === "reject") throw Object.assign(new Error("rejected"), { walletError: userRejected() });
        if (this.switchBehavior === "unsupported") throw Object.assign(new Error("unsupported"), { walletError: { code: -32603, message: "Switching is not supported by this test wallet." } });
        await this.setChain(want);
        return null;
      }
      case "wallet_addEthereumChain":
        if (this.switchBehavior !== "accept") throw Object.assign(new Error("no"), { walletError: userRejected() });
        return null;
      case "wallet_getPermissions":
      case "wallet_requestPermissions":
        return [];
      case "wallet_revokePermissions":
        return null;
      case "personal_sign": {
        if (this.rejectNextSigns > 0) {
          this.rejectNextSigns--;
          throw Object.assign(new Error("rejected"), { walletError: userRejected() });
        }
        const [data] = params as [Hex, string];
        const message = isHex(data) ? hexToString(data) : String(data);
        return account(this.role).signMessage({ message });
      }
      case "eth_sendTransaction": {
        if (this.rejectNextSends > 0) {
          this.rejectNextSends--;
          throw Object.assign(new Error("rejected"), { walletError: userRejected() });
        }
        const tx = { ...(params[0] as Record<string, unknown>), from: this.address };
        const hook = this.beforeSend;
        this.beforeSend = undefined;
        if (hook) await hook(tx);
        const hash = await rpc<Hex>("eth_sendTransaction", [tx]);
        this.sentTxs.push(hash);
        const after = this.afterSend;
        this.afterSend = undefined;
        if (after) await after();
        return hash;
      }
      default:
        return rpc(method, params);
    }
  }

}

/**
 * Race helper for AC-E2E-07b: just before the wallet forwards the user's transaction, queue a conflicting transaction
 * (automine off, higher tip) so that both land in ONE block with the conflict first; the user's transaction then reverts
 * ON CHAIN although its simulation passed. The wallet still answers with a normal transaction hash.
 */
export function raceWith(wallet: MockWallet, conflict: { role: Role; contract: ContractName; fn: string; args: unknown[] }) {
  wallet.beforeSend = async (tx) => {
    await rpc("evm_setAutomine", [false]);
    await sendNoWait(conflict.role, conflict.contract, conflict.fn, conflict.args);
    tx.gas = numberToHex(500_000n); // no estimation: it would already see the queued conflict and fail
    tx.maxPriorityFeePerGas = "0x1";
    tx.maxFeePerGas = numberToHex(2_000_000_000n);
  };
  wallet.afterSend = async () => {
    await rpc("evm_mine");
    await rpc("evm_setAutomine", [true]);
  };
}
