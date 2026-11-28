"use client";

import * as React from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TxStatus } from "@/components/mx/tx-status";
import { useAppChain } from "@/hooks/use-app-chain";
import { useTx, type TxRequest, type UseTxOptions } from "@/hooks/use-tx";
import { explorerTxUrl } from "@/lib/chain";
import { isBusy } from "@/lib/web3/tx-machine";

export type TxDialogProps = {
  /** Base for stable test ids: `${testId}` (trigger), `${testId}-confirm`, `${testId}-done`. */
  testId: string;
  /** Trigger label, e.g. "Approve". */
  label: string;
  title?: string;
  description?: React.ReactNode;
  /** Button text inside the dialog. Defaults to the trigger label. */
  confirmLabel?: string;
  /** Form fields or a summary rendered above the status. */
  children?: React.ReactNode;
  /** Builds the contract call. May upload files and sign messages first (runs in the `preparing` phase). */
  buildRequest: () => Promise<TxRequest>;
  /** Extra validity (for example a valid form). */
  canSubmit?: boolean;
  /** The action does not apply right now (role/state/time). Shown as a caption under the trigger. */
  disabledReason?: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  triggerClassName?: string;
  /** Wallet and network are required for every write; set false only for read-only previews. */
  requireWallet?: boolean;
  onConfirmed?: UseTxOptions["onConfirmed"];
  successMessage?: string;
};

/**
 * One consistent write flow (AC-WEB-04): trigger -> dialog with summary/form -> simulate -> wallet -> pending ->
 * confirmed/failed, with explorer link, decoded errors, no double submit and focus trapped in the dialog.
 */
export function TxDialog({
  testId, label, title, description, confirmLabel, children, buildRequest, canSubmit = true, disabledReason,
  variant = "default", size = "default", triggerClassName, onConfirmed, successMessage,
}: TxDialogProps) {
  const [open, setOpen] = React.useState(false);
  const { connected, canWrite, wrongNetwork, expectedChainName } = useAppChain();
  const tx = useTx({ onConfirmed, successMessage });
  const { state } = tx;
  const busy = isBusy(state);

  const [elapsed, setElapsed] = React.useState(0);
  React.useEffect(() => {
    if (state.phase !== "pending" || !state.startedAt) return;
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - (state.startedAt as number)) / 1000)), 1000);
    return () => clearInterval(t);
  }, [state.phase, state.startedAt]);

  const reason =
    disabledReason ??
    (!connected ? "Connect your wallet to continue." : wrongNetwork ? `Switch your wallet to ${expectedChainName} to continue.` : undefined);
  const disabled = !!reason;
  const reasonId = React.useId();

  function onOpenChange(next: boolean) {
    if (!next && busy && state.phase !== "pending") return; // do not drop an unsigned/simulating request
    setOpen(next);
    if (!next && !busy) tx.reset();
  }

  const done = state.phase === "confirmed";
  const hash = state.hash;

  return (
    <div className="inline-flex max-w-full flex-col items-start gap-1">
      <Button
        variant={variant}
        size={size}
        className={triggerClassName}
        disabled={disabled}
        aria-describedby={reason ? reasonId : undefined}
        data-testid={testId}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      {reason && disabledReason ? (
        <span id={reasonId} className="max-w-xs text-caption text-muted-foreground" data-testid={`${testId}-reason`}>
          {reason}
        </span>
      ) : reason ? (
        <span id={reasonId} className="max-w-xs text-caption text-muted-foreground">
          {reason}
        </span>
      ) : null}

      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg" data-testid={`${testId}-dialog`}>
          <DialogHeader>
            <DialogTitle className="font-display text-h3">{title ?? label}</DialogTitle>
            {description ? <DialogDescription>{description}</DialogDescription> : null}
          </DialogHeader>
          {children ? <div className="grid gap-4">{children}</div> : null}
          {state.phase !== "idle" ? (
            <TxStatus
              state={state.phase}
              hash={hash}
              explorerUrl={hash ? explorerTxUrl(hash) : undefined}
              reason={state.error?.message}
              elapsedSeconds={state.phase === "pending" ? elapsed : undefined}
            />
          ) : null}
          <DialogFooter>
            {done ? (
              <Button data-testid={`${testId}-done`} onClick={() => onOpenChange(false)}>
                Done
              </Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy && state.phase !== "pending"}>
                  {busy ? "Close" : "Cancel"}
                </Button>
                {state.phase === "timeout" ? (
                  <Button onClick={() => void tx.retryReceipt()} data-testid={`${testId}-retry-receipt`}>
                    Check again
                  </Button>
                ) : (
                  <Button
                    variant={variant === "destructive" ? "destructive" : "default"}
                    loading={busy}
                    disabled={!canSubmit || !canWrite || busy || tx.ready === false}
                    data-testid={`${testId}-confirm`}
                    onClick={() => void tx.run(buildRequest)}
                  >
                    {busy ? "Working…" : (confirmLabel ?? label)}
                  </Button>
                )}
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
