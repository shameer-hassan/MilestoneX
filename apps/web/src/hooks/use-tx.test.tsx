import * as React from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodeErrorResult } from "viem";
import { allErrorsAbi } from "@/contracts";

const ACCOUNT = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const HASH = `0x${"cd".repeat(32)}` as const;

const state = vi.hoisted(() => ({
  chainId: 11155111,
  publicClient: {
    simulateContract: vi.fn(),
    waitForTransactionReceipt: vi.fn(),
  },
  walletClient: { writeContract: vi.fn() },
}));

vi.mock("wagmi", () => ({
  useConnection: () => ({ address: ACCOUNT, chainId: state.chainId }),
  usePublicClient: () => state.publicClient,
  useWalletClient: () => ({ data: state.walletClient }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { useTx, type TxRequest } from "./use-tx";
import { getAwaitedBlock } from "@/lib/web3/tx-store";

const REQUEST: TxRequest = { contract: "escrow", functionName: "approveMilestone", args: [1n, 0n], label: "Approve", agreementId: "1" };
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

beforeEach(() => {
  state.chainId = 11155111;
  state.publicClient.simulateContract.mockReset().mockResolvedValue({ request: { address: "0x1", functionName: "approveMilestone" } });
  state.publicClient.waitForTransactionReceipt.mockReset().mockResolvedValue({ status: "success", blockNumber: 7n, logs: [] });
  state.walletClient.writeContract.mockReset().mockResolvedValue(HASH);
  localStorage.clear();
});

describe("useTx (AC-WEB-04, AC-WEB-03)", () => {
  it("WEB-T15: simulates, signs, waits for the receipt, then reports confirmed with the block", async () => {
    const onConfirmed = vi.fn();
    const { result } = renderHook(() => useTx({ onConfirmed }), { wrapper });
    await act(async () => {
      await result.current.run(async () => REQUEST);
    });
    expect(result.current.state.phase).toBe("confirmed");
    expect(result.current.state.hash).toBe(HASH);
    expect(result.current.state.blockNumber).toBe(7n);
    expect(onConfirmed).toHaveBeenCalledOnce();
    expect(getAwaitedBlock()).toBe(7n); // indexer-lag tracking starts after confirmation
    expect(JSON.parse(localStorage.getItem(`mx:tx:11155111:${ACCOUNT.toLowerCase()}`) ?? "[]")[0]).toMatchObject({ hash: HASH, status: "confirmed" });
  });

  it("F-D4-01: never sets a gas limit; viem and the wallet estimate", async () => {
    const { result } = renderHook(() => useTx(), { wrapper });
    await act(async () => {
      await result.current.run(async () => ({ ...REQUEST, value: 5n }));
    });
    const simArg = state.publicClient.simulateContract.mock.calls[0][0];
    expect(simArg).not.toHaveProperty("gas");
    expect(simArg.value).toBe(5n);
    expect(state.walletClient.writeContract.mock.calls[0][0]).not.toHaveProperty("gas");
  });

  it("WEB-T16: a wallet rejection (4001) ends in rejected without an error toast storm", async () => {
    state.walletClient.writeContract.mockRejectedValue(Object.assign(new Error("denied"), { code: 4001 }));
    const { result } = renderHook(() => useTx(), { wrapper });
    await act(async () => {
      await result.current.run(async () => REQUEST);
    });
    expect(result.current.state.phase).toBe("rejected");
    expect(result.current.state.error?.title).toBe("Transaction cancelled");
    expect(state.publicClient.waitForTransactionReceipt).not.toHaveBeenCalled();
  });

  it("WEB-T17: an on-chain revert is reported as reverted with the hash", async () => {
    state.publicClient.waitForTransactionReceipt.mockResolvedValue({ status: "reverted", blockNumber: 8n, logs: [] });
    const { result } = renderHook(() => useTx(), { wrapper });
    await act(async () => {
      await result.current.run(async () => REQUEST);
    });
    expect(result.current.state.phase).toBe("reverted");
    expect(result.current.state.hash).toBe(HASH);
  });

  it("WEB-T18: a simulation revert is decoded and the wallet is never opened", async () => {
    const data = encodeErrorResult({ abi: allErrorsAbi, errorName: "ProtocolPaused" } as never);
    state.publicClient.simulateContract.mockRejectedValue(Object.assign(new Error("reverted"), { data }));
    const { result } = renderHook(() => useTx(), { wrapper });
    await act(async () => {
      await result.current.run(async () => REQUEST);
    });
    expect(result.current.state.phase).toBe("failed-simulation");
    expect(result.current.state.error?.message).toMatch(/paused/i);
    expect(state.walletClient.writeContract).not.toHaveBeenCalled();
  });

  it("WEB-T19: a double click sends exactly one transaction", async () => {
    let release: (v: unknown) => void = () => {};
    state.walletClient.writeContract.mockReturnValue(new Promise((r) => (release = r)));
    const { result } = renderHook(() => useTx(), { wrapper });
    let first: Promise<boolean> = Promise.resolve(false);
    let second: boolean | undefined;
    await act(async () => {
      first = result.current.run(async () => REQUEST);
      second = await result.current.run(async () => REQUEST);
    });
    expect(second).toBe(false);
    await act(async () => {
      release(HASH);
      await first;
    });
    expect(state.walletClient.writeContract).toHaveBeenCalledTimes(1);
  });

  it("WEB-T13: refuses to send when the wallet is on a different chain", async () => {
    state.chainId = 1;
    const { result } = renderHook(() => useTx(), { wrapper });
    await act(async () => {
      await result.current.run(async () => REQUEST);
    });
    expect(result.current.state.error?.kind).toBe("wrong-chain");
    expect(state.publicClient.simulateContract).not.toHaveBeenCalled();
    expect(state.walletClient.writeContract).not.toHaveBeenCalled();
  });
});
