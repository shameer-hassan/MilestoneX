import { test as base, expect, type Page, type TestInfo } from "@playwright/test";
import { MockIpfs } from "./lib/ipfs-mock";
import { MockWallet } from "./lib/wallet";
import { encodeFunctionData, numberToHex, decodeErrorResult, type Hex } from "viem";
import { abis, allErrorsAbi } from "../src/contracts";
import { contracts, resetChain, type ContractName, type Role } from "./lib/chain";
import { INDEXER_URL } from "./lib/env";
import { join } from "node:path";

export const EVIDENCE_DIR = join(__dirname, "evidence");

type Fixtures = {
  /** Reverts the chain to the seeded base snapshot before every test (automatic). */
  chainReset: void;
  wallet: MockWallet;
  ipfs: MockIpfs;
  /** Indexer interception: `down` (default, connection refused) | `error` (HTTP 500) | `slow` (never answers within 10 s). */
  indexer: { mode: "down" | "error" | "slow" };
  /** Opens a page with a clean wallet; connects with `connect(role)`. */
  app: App;
};

export class App {
  constructor(readonly page: Page, readonly wallet: MockWallet) {}
  tid(id: string) {
    return this.page.getByTestId(id);
  }
  /** Connect the mock wallet as `role` (first connection or after a disconnect). */
  async connect(role?: Role, status: "connected" | "wrong-network" = "connected") {
    if (role) await this.wallet.switchTo(role);
    await this.tid("connect-wallet").first().click();
    await expect(this.tid("wallet-connected").first()).toHaveAttribute("data-status", status);
  }
  /** Switch to another account without leaving the page (accountsChanged). */
  async switchTo(role: Role) {
    await this.wallet.switchTo(role);
    await this.page.waitForTimeout(0);
  }
  async goto(path: string) {
    await this.page.goto(path);
  }
  /** Navigate and make sure the wallet is connected (reconnects automatically when it was connected before). */
  async open(path: string, role?: Role) {
    if (role) await this.wallet.switchTo(role);
    await this.page.goto(path);
    await this.settleWallet();
  }
  async reload() {
    await this.page.reload();
    await this.settleWallet();
  }
  async settleWallet() {
    if (this.wallet.connected) await expect(this.tid("wallet-connected").first()).toBeVisible();
    else await this.connect(undefined, this.wallet.chainId === 31337 ? "connected" : "wrong-network");
  }
  /** Mined-time boundary helpers re-read the chain, so a reload is the deterministic way to refresh the UI. */
  async agreementStatus(status: string) {
    await expect(this.tid("agreement-page")).toHaveAttribute("data-status", status);
  }
  async milestoneStatus(i: number, status: string) {
    await expect(this.tid(`milestone-card-${i}`)).toHaveAttribute("data-status", status);
  }
  /** Open the dialog of a transaction control, confirm and wait for the confirmed state. */
  async tx(testId: string, opts: { fill?: () => Promise<void>; expect?: "confirmed" | "rejected" | "reverted" | "failed-simulation" } = {}) {
    await this.tid(testId).click();
    await expect(this.tid(`${testId}-dialog`)).toBeVisible();
    if (opts.fill) await opts.fill();
    await this.tid(`${testId}-confirm`).click();
    const want = opts.expect ?? "confirmed";
    await expect(this.tid(`${testId}-dialog`).getByRole("status").first()).toHaveAttribute("data-state", want);
    if (want === "confirmed") {
      // Once the action no longer applies the control (and its dialog) unmounts by itself; otherwise close with "Done".
      await this.tid(`${testId}-done`).click({ timeout: 2_000 }).catch(() => undefined);
      await expect(this.tid(`${testId}-dialog`)).toBeHidden();
    }
  }
  /**
   * Sends a transaction straight to the contract through the page's injected provider (as the given wallet account), the
   * way a hostile or hand-written dapp would, bypassing the UI. Returns the custom error name when the call is rejected,
   * or "success" when it went through (AC-E2E-09).
   */
  async rawCall(role: Role, contract: ContractName, fn: string, args: unknown[], value?: bigint): Promise<string> {
    await this.wallet.switchTo(role);
    const data = encodeFunctionData({ abi: abis[contract], functionName: fn, args } as never);
    const res = await this.page.evaluate(
      async ({ to, data, value }) => {
        try {
          const eth = (window as unknown as { ethereum: { request: (a: unknown) => Promise<string> } }).ethereum;
          await eth.request({ method: "eth_sendTransaction", params: [{ to, data, ...(value ? { value } : {}) }] });
          return { ok: true as const };
        } catch (e) {
          const x = e as { message?: string; data?: unknown };
          return { ok: false as const, message: x.message ?? "", data: typeof x.data === "string" ? x.data : (x.data as { data?: string } | undefined)?.data };
        }
      },
      { to: contracts[contract], data, value: value ? numberToHex(value) : undefined },
    );
    if (res.ok) return "success";
    if (res.data && res.data.startsWith("0x") && res.data.length >= 10) {
      try {
        return decodeErrorResult({ abi: allErrorsAbi, data: res.data as Hex }).errorName;
      } catch { /* fall through to the message */ }
    }
    return /custom error '(\w+)\(/.exec(res.message)?.[1] ?? res.message;
  }
  async screenshot(info: TestInfo, name: string) {
    await this.page.screenshot({ path: join(EVIDENCE_DIR, `${name}.png`), fullPage: false });
    void info;
  }
}

export const test = base.extend<Fixtures>({
  chainReset: [
    async ({}, provide) => {
      await resetChain();
      await provide();
    },
    { auto: true },
  ],
  wallet: async ({}, provide) => {
    await provide(new MockWallet());
  },
  ipfs: async ({}, provide) => {
    await provide(new MockIpfs());
  },
  indexer: async ({}, provide) => {
    await provide({ mode: "down" });
  },
  page: async ({ context, wallet, ipfs, indexer }, provide) => {
    await wallet.install(context);
    await ipfs.install(context);
    await context.route(INDEXER_URL, async (route) => {
      if (indexer.mode === "error") return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ errors: [{ message: "boom" }] }) });
      if (indexer.mode === "slow") return new Promise<void>(() => undefined);
      return route.abort("connectionrefused");
    });
    const page = await context.newPage();
    await provide(page);
  },
  app: async ({ page, wallet }, provide) => {
    await provide(new App(page, wallet));
  },
});
export { expect };
