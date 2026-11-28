"use client";

import * as React from "react";
import { isAddress, zeroAddress, type Address } from "viem";
import { EthAmount } from "@/components/mx/eth-amount";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/mx/form-field";
import { TxDialog } from "@/components/web3/tx-dialog";
import { useAppChain } from "@/hooks/use-app-chain";

/** Validate a `claimTo` destination (AC-WEB-12, WEB-T48). The zero address is rejected client-side. */
export function validateClaimDestination(value: string, self?: string): { ok: true; address: Address } | { ok: false; message: string } {
  const v = value.trim();
  if (!v) return { ok: false, message: "Enter the destination address" };
  if (!isAddress(v, { strict: false })) return { ok: false, message: "Enter a valid 0x address (42 characters)" };
  if (v.toLowerCase() === zeroAddress) return { ok: false, message: "The zero address would burn the funds. Choose a real address" };
  if (!isAddress(v)) return { ok: false, message: "The address checksum is invalid. Check for typos" };
  if (self && v.toLowerCase() === self.toLowerCase()) return { ok: false, message: "That is your own address. Use Claim instead" };
  return { ok: true, address: v as Address };
}

/**
 * Pull-withdrawal controls. Claiming is never disabled by a protocol pause (INV-14): the only gates are wallet,
 * network and a positive balance.
 */
export function ClaimControls({ agreementId, claimable, size = "default", showAmount = true }: { agreementId: string; claimable: bigint; size?: "sm" | "default"; showAmount?: boolean }) {
  const { address } = useAppChain();
  const [dest, setDest] = React.useState("");
  const [confirmed, setConfirmed] = React.useState(false);
  const check = validateClaimDestination(dest, address);
  const none = claimable <= 0n ? "Nothing to claim" : undefined;

  return (
    <div className="flex flex-wrap items-start gap-2">
      <TxDialog
        testId={`claim-${agreementId}`}
        label="Claim"
        size={size}
        title={`Claim from agreement #${agreementId}`}
        description="Withdraw your whole balance to your own wallet."
        disabledReason={none}
        buildRequest={async () => ({ contract: "escrow", functionName: "claim", args: [BigInt(agreementId)], label: `Claim from agreement #${agreementId}`, agreementId })}
      >
        <p className="text-body">
          You will receive {showAmount ? <EthAmount wei={claimable} maxDecimals={6} /> : "your balance"} at <code className="font-mono text-body-sm break-all">{address}</code>.
        </p>
      </TxDialog>
      <TxDialog
        testId={`claim-to-${agreementId}`}
        label="Claim to another address"
        variant="outline"
        size={size}
        title="Claim to another address"
        description="Use this if your own address cannot receive ETH, for example a contract wallet."
        disabledReason={none}
        canSubmit={check.ok && confirmed}
        buildRequest={async () => {
          if (!check.ok) throw new Error(check.message);
          return { contract: "escrow", functionName: "claimTo", args: [BigInt(agreementId), check.address], label: `Claim to ${check.address.slice(0, 8)}…`, agreementId };
        }}
      >
        <FormField label="Destination address" error={dest && !check.ok ? check.message : undefined} required>
          {(p) => <Input {...p} value={dest} onChange={(e) => { setDest(e.target.value); setConfirmed(false); }} placeholder="0x…" autoComplete="off" spellCheck={false} data-testid="claim-to-address" className="font-mono" />}
        </FormField>
        {check.ok ? (
          <div className="rounded-lg border border-warning-border bg-warning-soft p-3 text-body-sm text-warning">
            <p className="font-medium">Check the full destination</p>
            <p className="mt-1 font-mono break-all text-foreground" data-testid="claim-to-full-address">{check.address}</p>
            <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-2 text-foreground">
              <input type="checkbox" className="mt-1 size-4 accent-[var(--mx-brown)]" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} data-testid="claim-to-confirm" />
              <span>I confirm that {showAmount ? <EthAmount wei={claimable} maxDecimals={6} size="sm" /> : "the funds"} should be sent to this address. Transfers cannot be undone.</span>
            </label>
          </div>
        ) : null}
      </TxDialog>
    </div>
  );
}
