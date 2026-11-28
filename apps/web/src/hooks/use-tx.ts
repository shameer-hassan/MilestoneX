"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { usePublicClient, useConnection, useWalletClient } from "wagmi";
import type { Abi, TransactionReceipt } from "viem";
import { abis, getContracts } from "@/contracts";
import { appChain } from "@/lib/chain";
import { env } from "@/lib/env";
import { humanizeError, WrongChainError } from "@/lib/web3/errors";
import { INITIAL_TX, isBusy, txReducer, type TxState } from "@/lib/web3/tx-machine";
import { awaitIndexerBlock, upsertLocalTx } from "@/lib/web3/tx-store";

export type ContractKey = "governance" | "registry" | "escrow" | "resolver";

export type TxRequest = {
  contract: ContractKey;
  functionName: string;
  args?: readonly unknown[];
  /** wei. Never user-editable for `fund`: the caller reads it from the chain. */
  value?: bigint;
  /** Short label for the local history ("Fund agreement #3"). */
  label: string;
  agreementId?: string;
};

export type UseTxOptions = {
  onConfirmed?: (receipt: TransactionReceipt, request: TxRequest) => void | Promise<void>;
  /** Toast text on success; defaults to "<label> confirmed". */
  successMessage?: string;
};

/**
 * Shared write hook (AC-WEB-04). Gas is NEVER set here: simulation and the wallet estimate it (finding F-D4-01:
 * Sepolia charges roughly 3x the local gas, so any fixed limit would eventually run out of gas).
 */
export function useTx(options: UseTxOptions = {}) {
  const [state, dispatch] = React.useReducer(txReducer, INITIAL_TX);
  const stateRef = React.useRef<TxState>(state);
  React.useEffect(() => {
    stateRef.current = state;
  });
  const { address, chainId: walletChainId } = useConnection();
  const publicClient = usePublicClient({ chainId: appChain.id });
  const { data: walletClient } = useWalletClient({ chainId: appChain.id });
  const qc = useQueryClient();
  const optsRef = React.useRef(options);
  React.useEffect(() => {
    optsRef.current = options;
  });
  const lastRequest = React.useRef<TxRequest | undefined>(undefined);

  // AC-WEB-02: an in-flight transaction of another account is shown as "Account changed", never as the new account's.
  React.useEffect(() => {
    const started = stateRef.current.account;
    if (started && isBusy(stateRef.current) && address?.toLowerCase() !== started) dispatch({ type: "account-changed" });
  }, [address]);

  const finish = React.useCallback(
    async (hash: `0x${string}`, request: TxRequest, account: string) => {
      if (!publicClient) return;
      const contracts = getContracts(appChain.id);
      try {
        let activeHash = hash;
        const receipt = await publicClient.waitForTransactionReceipt({
          hash,
          confirmations: env.confirmations,
          timeout: 180_000,
          onReplaced: (r) => {
            activeHash = r.transaction.hash;
            if (r.reason === "cancelled") dispatch({ type: "replaced", hash: r.transaction.hash, reason: "cancelled" });
          },
        });
        if (stateRef.current.phase === "replaced") return;
        if (receipt.status !== "success") {
          upsertLocalTx(appChain.id, account, {
            hash: activeHash, label: request.label, agreementId: request.agreementId, chainId: appChain.id,
            submittedAt: Date.now(), status: "failed", blockNumber: receipt.blockNumber.toString(),
          });
          let error = humanizeError(new Error("reverted"));
          try {
            // Best effort: replay the call on the block before the failing one to recover the custom error.
            await publicClient.simulateContract({
              account: account as `0x${string}`,
              address: contracts[request.contract],
              abi: abis[request.contract] as Abi,
              functionName: request.functionName,
              args: request.args as never,
              value: request.value,
              blockNumber: receipt.blockNumber - 1n,
            });
            error = { kind: "unknown", title: "Transaction failed", message: "The transaction was mined but reverted. No funds moved." };
          } catch (e) {
            error = humanizeError(e);
          }
          dispatch({ type: "reverted", error: { ...error, title: "Transaction failed" } });
          return;
        }
        upsertLocalTx(appChain.id, account, {
          hash: activeHash, label: request.label, agreementId: request.agreementId, chainId: appChain.id,
          submittedAt: Date.now(), status: "confirmed", blockNumber: receipt.blockNumber.toString(),
        });
        dispatch({ type: "confirmed", blockNumber: receipt.blockNumber });
        awaitIndexerBlock(receipt.blockNumber);
        // Optimistic refresh of every active on-chain read (XR-1); the indexer is polled separately until it catches up.
        void qc.invalidateQueries({ queryKey: ["mx"] });
        toast.success(optsRef.current.successMessage ?? `${request.label} confirmed`);
        await optsRef.current.onConfirmed?.(receipt, request);
      } catch (e) {
        const name = (e as { name?: string })?.name;
        if (name === "WaitForTransactionReceiptTimeoutError" || name === "TimeoutError") dispatch({ type: "timeout" });
        else dispatch({ type: "reverted", error: humanizeError(e) });
      }
    },
    [publicClient, qc],
  );

  /** `prepare` may upload files / sign messages and returns the request; it runs inside the `preparing` phase. */
  const run = React.useCallback(
    async (prepare: () => Promise<TxRequest>): Promise<boolean> => {
      if (isBusy(stateRef.current)) return false; // double click guard (WEB-T19)
      if (!address) return false;
      dispatch({ type: "start", account: address, at: Date.now() });
      stateRef.current = txReducer(stateRef.current, { type: "start", account: address, at: Date.now() });
      let request: TxRequest;
      try {
        // Chain guard (AC-WEB-03): never send to a chain other than the configured one.
        if (walletChainId !== appChain.id) throw new WrongChainError(appChain.id, walletChainId);
        request = await prepare();
        lastRequest.current = request;
      } catch (e) {
        const h = humanizeError(e);
        dispatch(h.kind === "rejected" ? { type: "rejected", error: h } : { type: "simulation-failed", error: h });
        return false;
      }
      if (!publicClient || !walletClient) {
        dispatch({ type: "simulation-failed", error: humanizeError(new Error("Wallet is not ready")) });
        return false;
      }
      const contracts = getContracts(appChain.id);
      dispatch({ type: "simulate" });
      let prepared;
      try {
        // No `gas` anywhere: viem estimates, the wallet estimates again (F-D4-01).
        prepared = await publicClient.simulateContract({
          account: address,
          address: contracts[request.contract],
          abi: abis[request.contract] as Abi,
          functionName: request.functionName,
          args: request.args as never,
          value: request.value,
        });
      } catch (e) {
        dispatch({ type: "simulation-failed", error: humanizeError(e) });
        return false;
      }
      dispatch({ type: "signature" });
      let hash: `0x${string}`;
      try {
        hash = await walletClient.writeContract(prepared.request as never);
      } catch (e) {
        const h = humanizeError(e);
        dispatch(h.kind === "rejected" ? { type: "rejected", error: h } : { type: "simulation-failed", error: h });
        return false;
      }
      dispatch({ type: "submitted", hash });
      upsertLocalTx(appChain.id, address, {
        hash, label: request.label, agreementId: request.agreementId, chainId: appChain.id, submittedAt: Date.now(), status: "pending",
      });
      await finish(hash, request, address);
      return true;
    },
    [address, finish, publicClient, walletChainId, walletClient],
  );

  /** After a receipt timeout the transaction may still succeed: poll again. */
  const retryReceipt = React.useCallback(async () => {
    const hash = stateRef.current.hash;
    const request = lastRequest.current;
    const account = stateRef.current.account;
    if (!hash || !request || !account) return;
    await finish(hash, request, account);
  }, [finish]);

  const reset = React.useCallback(() => dispatch({ type: "reset" }), []);
  // `ready`: the wallet client exists for the app chain (it is briefly missing right after a network switch).
  return { state, run, reset, retryReceipt, busy: isBusy(state), ready: !!walletClient };
}
