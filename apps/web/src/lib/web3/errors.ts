import { BaseError, decodeErrorResult, formatEther, type Hex } from "viem";
import { allErrorsAbi } from "@/contracts";
import { agreementStatusName, milestoneStatusName } from "@/lib/domain/enums";
import { formatTimestamp } from "@/lib/time";

/**
 * AC-WEB-05: custom-error decoding and human messages. Messages are plain text (rendered as text nodes, never HTML).
 * Every error of the four contracts (and the OZ errors they can raise) must have an entry; an exhaustiveness test
 * walks the ABI.
 */

type Args = readonly unknown[];
const big = (v: unknown): bigint => (typeof v === "bigint" ? v : BigInt(String(v ?? 0)));
const eth = (v: unknown) => `${formatEther(big(v))} ETH`;
const when = (v: unknown) => formatTimestamp(big(v), { seconds: true });
const short = (v: unknown) => {
  const s = String(v);
  return s.length > 12 ? `${s.slice(0, 6)}…${s.slice(-4)}` : s;
};

export const ERROR_MESSAGES: Record<string, (a: Args) => string> = {
  // Governance / pause
  ProtocolPaused: () => "The protocol is paused. Actions are disabled, but withdrawals still work.",
  EnforcedPause: () => "The protocol is paused. Actions are disabled, but withdrawals still work.",
  ExpectedPause: () => "The protocol is not paused.",
  PauseCooldownActive: (a) => `The protocol cannot be paused again until ${when(a[0])}.`,
  PostPauseGraceActive: (a) => `Timeout actions resume after the post-pause grace period, at ${when(a[0])}.`,
  UnauthorizedGovernanceCaller: () => "Your account does not hold the governance role required for this action.",
  AccessControlUnauthorizedAccount: () => "Your account does not hold the role required for this action.",
  AccessControlBadConfirmation: () => "Role confirmation failed.",
  AccessControlEnforcedDefaultAdminDelay: (a) => `The admin change is delayed until ${when(a[0])}.`,
  AccessControlEnforcedDefaultAdminRules: () => "The default admin role cannot be changed this way.",
  AccessControlInvalidDefaultAdmin: () => "That address cannot become the default admin.",
  ZeroAddress: () => "The zero address is not allowed here.",
  ModuleMismatch: () => "The contract modules are not wired consistently.",
  EscrowAlreadySet: () => "The escrow is already configured.",
  EscrowNotSet: () => "The escrow is not configured yet.",
  ResolverAlreadySet: () => "The dispute resolver is already configured.",
  ResolverNotSet: () => "The dispute resolver is not configured yet.",
  CallerNotEscrow: () => "Only the escrow contract can call this function.",
  CallerNotResolver: () => "Only the dispute resolver can call this function.",
  SafeCastOverflowedUintDowncast: () => "A number is too large for this field.",
  ReentrancyGuardReentrantCall: () => "A reentrant call was blocked.",

  // Agreement creation and lifecycle
  InvalidMilestoneCount: (a) => `An agreement needs 1 to 20 milestones (you entered ${String(a[0])}).`,
  InvalidMilestoneAmount: (a) => `Milestone ${Number(big(a[0])) + 1}: the amount must be greater than zero, and the total must fit the contract limit.`,
  InvalidDueDate: (a) => `Milestone ${Number(big(a[0])) + 1}: the due date must be after the activation deadline.`,
  InvalidActivationDeadline: () => "The activation deadline must be in the future.",
  InvalidWindow: () => "Each window must be between 10 minutes and 90 days.",
  InvalidBps: (a) => `The timeout split must be between 0% and 100% (received ${String(a[0])} basis points).`,
  InvalidParticipants: () =>
    "Check the participants: the recipient must differ from the funder, the approver must differ from the recipient, and the arbitrator must be a fourth, different address.",
  ArbitratorNotApproved: (a) => `${short(a[0])} is not an approved arbitrator. Pick one from the approved list.`,
  AgreementNotFound: (a) => `Agreement #${String(a[0])} does not exist.`,
  InvalidAgreementStatus: (a) => `This is not possible while the agreement is ${agreementStatusName(Number(a[1]))}.`,
  NotAgreementParty: () => "Only a party to this agreement can do that.",
  TermsHashMismatch: () => "The terms hash does not match the agreement. Reload the page and review the terms again.",
  ActivationDeadlinePassed: (a) => `The activation deadline passed at ${when(a[0])}.`,
  ActivationDeadlineNotReached: (a) => `The activation deadline has not passed yet. It ends at ${when(a[0])}.`,
  InvalidMilestoneId: (a) => `Milestone ${Number(big(a[1])) + 1} does not exist in this agreement.`,

  // Funding and escrow
  IncorrectFundingAmount: (a) => `Send exactly ${eth(a[0])} (you sent ${eth(a[1])}).`,
  AlreadyFunded: () => "This agreement is already funded.",
  NotFunder: () => "Only the funder can do that.",
  NotRecipient: () => "Only the recipient can do that.",
  NotApprover: () => "Only the named approver can do that.",
  AgreementNotActive: (a) => `The agreement must be Active (it is ${agreementStatusName(Number(a[1]))}).`,
  InvalidMilestoneStatus: (a) => `This is not possible while the milestone is ${milestoneStatusName(Number(a[2]))}.`,
  EmptyCommitment: () => "A document hash is required. Upload the evidence first.",
  DeadlinePassed: (a) => `The due date passed at ${when(a[0])}.`,
  DeadlineNotReached: (a) => `The due date has not passed yet. It ends at ${when(a[0])}.`,
  ReviewWindowClosed: (a) => `The review window closed at ${when(a[0])}.`,
  ReviewWindowOpen: (a) => `The review window is still open until ${when(a[0])}. Auto-approval opens after that.`,
  DisputeWindowClosed: (a) => `The dispute window closed at ${when(a[0])}.`,
  DisputeWindowOpen: (a) => `The dispute window is still open until ${when(a[0])}.`,
  NotCancelled: () => "This agreement was not cancelled.",
  AlreadyRefunded: () => "The deposit was already refunded.",
  NothingToRefund: () => "There is no deposit to refund.",
  NothingToClaim: () => "There is nothing to claim for this account.",
  InvalidSettlement: () => "The ruling split does not add up to the disputed amount.",
  NoSurplus: () => "There is no surplus to sweep.",
  FailedCall: () => "The destination could not receive ETH. Withdraw to a different address with Claim to another address.",
  InsufficientBalance: () => "The contract balance is lower than the amount to send.",

  // Disputes
  NotDisputeParty: () => "Only the funder or the recipient can do that.",
  DisputeNotFound: (a) => `Dispute #${String(a[0])} does not exist.`,
  DisputeNotOpen: () => "This dispute is no longer open.",
  NotArbitrator: () => "Only the arbitrator named in this agreement can rule.",
  ArbitratorNoLongerApproved: () => "The arbitrator no longer holds the arbitrator role.",
  ArbitrationWindowClosed: (a) => `The arbitration deadline passed at ${when(a[0])}. Anyone can now apply the timeout split.`,
  ArbitrationWindowOpen: (a) => `The arbitrator can still rule until ${when(a[0])}.`,
  RecipientAmountTooHigh: (a) => `The recipient amount ${eth(a[0])} is more than the disputed amount of ${eth(a[1])}.`,
};

export type HumanError = {
  kind: "rejected" | "contract" | "wrong-chain" | "network" | "unknown";
  title: string;
  message: string;
  /** Decoded custom error name, if any. */
  errorName?: string;
  /** Raw 4-byte selector for an unknown custom error. */
  selector?: string;
  /** Technical details (for the "show details" disclosure). */
  details?: string;
};

export class WrongChainError extends Error {
  constructor(readonly expected: number, readonly actual: number | undefined) {
    super(`Wallet is on chain ${actual ?? "unknown"}, expected ${expected}`);
    this.name = "WrongChainError";
  }
}

export function isUserRejection(err: unknown): boolean {
  if (err instanceof BaseError) {
    const hit = err.walk((e) => {
      const x = e as { code?: number; name?: string };
      return x?.code === 4001 || x?.name === "UserRejectedRequestError";
    });
    if (hit) return true;
  }
  const x = err as { code?: number; name?: string; message?: string } | null;
  return x?.code === 4001 || x?.name === "UserRejectedRequestError" || /user rejected|user denied/i.test(x?.message ?? "");
}

function findRevertData(err: unknown): Hex | undefined {
  const seen = new Set<unknown>();
  const visit = (e: unknown): Hex | undefined => {
    if (!e || typeof e !== "object" || seen.has(e)) return undefined;
    seen.add(e);
    const o = e as { data?: unknown; raw?: unknown; cause?: unknown };
    for (const c of [o.raw, o.data]) {
      if (typeof c === "string" && /^0x[0-9a-fA-F]{8,}$/.test(c)) return c as Hex;
      if (c && typeof c === "object" && typeof (c as { data?: unknown }).data === "string") {
        const d = (c as { data: string }).data;
        if (/^0x[0-9a-fA-F]{8,}$/.test(d)) return d as Hex;
      }
    }
    return visit(o.cause);
  };
  return visit(err);
}

/** Decode a revert payload (4-byte selector + args) into a human message. Exported for tests. */
export function decodeRevertData(data: Hex): HumanError {
  try {
    const decoded = decodeErrorResult({ abi: allErrorsAbi as never, data });
    const fn = ERROR_MESSAGES[decoded.errorName];
    return {
      kind: "contract",
      title: "Transaction would fail",
      message: fn ? fn((decoded.args ?? []) as Args) : `The contract rejected the request (${decoded.errorName}).`,
      errorName: decoded.errorName,
      details: `${decoded.errorName}(${(decoded.args ?? []).map(String).join(", ")})`,
    };
  } catch {
    const selector = data.slice(0, 10);
    // Error(string) and Panic(uint256) are decoded by viem's default ABI, but their text is not user-facing.
    return {
      kind: "unknown",
      title: "Transaction would fail",
      message: `The contract rejected the request with an unrecognised error (selector ${selector}).`,
      selector,
      details: data.length > 400 ? `${data.slice(0, 400)}…` : data,
    };
  }
}

/** Map anything thrown by a read/simulate/write/wait to a message safe for display. */
export function humanizeError(err: unknown): HumanError {
  if (err instanceof WrongChainError) {
    return { kind: "wrong-chain", title: "Wrong network", message: "Switch your wallet to the supported network and try again." };
  }
  if (isUserRejection(err)) {
    return { kind: "rejected", title: "Transaction cancelled", message: "You declined the request in your wallet. Nothing was sent." };
  }
  const data = findRevertData(err);
  if (data) return decodeRevertData(data);

  // viem exposes a decoded name when the called ABI contained the error.
  if (err instanceof BaseError) {
    const named = err.walk((e) => typeof (e as { errorName?: unknown }).errorName === "string");
    const errorName = (named as { errorName?: string } | null)?.errorName;
    const args = (named as { args?: unknown[] } | null)?.args ?? [];
    if (errorName) {
      const fn = ERROR_MESSAGES[errorName];
      return { kind: "contract", title: "Transaction would fail", message: fn ? fn(args) : `The contract rejected the request (${errorName}).`, errorName };
    }
    const m = err.shortMessage ?? err.message;
    if (/fetch|network|timeout|HTTP request failed|ECONN/i.test(m)) {
      return { kind: "network", title: "Network problem", message: "Could not reach the network. Check your connection and try again.", details: m };
    }
    return { kind: "unknown", title: "Something went wrong", message: "The request could not be completed.", details: m };
  }
  const m = err instanceof Error ? err.message : String(err);
  return { kind: "unknown", title: "Something went wrong", message: "The request could not be completed.", details: m };
}
