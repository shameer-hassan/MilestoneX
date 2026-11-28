import { isAddress, parseEther, zeroAddress, type Address, type Hex } from "viem";
import { z } from "zod";
import { localInputToUnix } from "@/lib/time";

/**
 * Create-agreement form schema (AC-WEB-08). Mirrors ProjectRegistry validation (BR-01..BR-07, BR-03 role separation).
 * Client validation is a convenience; the contract is authoritative. No floating point: ETH is parsed with viem
 * `parseEther` after a strict decimal regex.
 */
export const MAX_MILESTONES = 20;
export const MIN_WINDOW_SECONDS = 600; // 10 minutes
export const MAX_WINDOW_SECONDS = 90 * 86_400; // 90 days
export const MAX_UINT128 = (1n << 128n) - 1n;
export const WINDOW_UNITS = { minutes: 60, hours: 3_600, days: 86_400 } as const;
export type WindowUnit = keyof typeof WINDOW_UNITS;

const ETH_RE = /^\d+(\.\d{1,18})?$/;

/** "0.5" -> 500000000000000000n. Returns undefined for anything that is not a plain decimal with <= 18 fraction digits. */
export function parseEthAmount(input: string): bigint | undefined {
  const s = input.trim();
  if (!ETH_RE.test(s)) return undefined;
  try {
    return parseEther(s);
  } catch {
    return undefined;
  }
}

/** "37.5" -> 3750 basis points (two decimals allowed). */
export function percentToBps(input: string): number | undefined {
  const s = input.trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return undefined;
  const [i, f = ""] = s.split(".");
  const bps = Number(i) * 100 + Number(f.padEnd(2, "0"));
  return bps >= 0 && bps <= 10_000 ? bps : undefined;
}

export const windowSchema = z.object({
  amount: z.string(),
  unit: z.enum(["minutes", "hours", "days"]),
});
export type WindowInput = z.infer<typeof windowSchema>;

export function windowToSeconds(w: WindowInput): number | undefined {
  if (!/^\d{1,6}$/.test(w.amount.trim())) return undefined;
  return Number(w.amount.trim()) * WINDOW_UNITS[w.unit];
}

export const milestoneInputSchema = z.object({
  title: z.string().trim().max(80, "Keep the title under 80 characters"),
  amount: z.string(),
  dueDate: z.string(),
});

export const createAgreementBase = z.object({
  recipient: z.string(),
  approver: z.string(),
  arbitrator: z.string(),
  activationDeadline: z.string(),
  reviewWindow: windowSchema,
  disputeWindow: windowSchema,
  arbitrationWindow: windowSchema,
  timeoutPercent: z.string(),
  milestones: z.array(milestoneInputSchema),
  title: z.string().trim().max(120, "Keep the title under 120 characters"),
  description: z.string().trim().max(1000, "Keep the description under 1000 characters"),
});
export type CreateAgreementValues = z.infer<typeof createAgreementBase>;

export type CreateSchemaContext = {
  /** Connected account (becomes the funder). */
  funder: string | undefined;
  /** Latest block timestamp (unix seconds) or the browser clock. */
  now: bigint;
};

const lc = (s: string) => s.trim().toLowerCase();

/**
 * Builds the schema with cross-field rules. Messages are written for the person filling the form.
 * Uses `superRefine` so every violation is reported with its field path.
 */
export function makeCreateAgreementSchema(ctx: CreateSchemaContext) {
  return createAgreementBase.superRefine((v, c) => {
    const issue = (path: (string | number)[], message: string) => c.addIssue({ code: "custom", path, message });

    // --- addresses
    const addr = (field: "recipient" | "approver" | "arbitrator", label: string) => {
      const raw = v[field].trim();
      if (!raw) return issue([field], `Enter the ${label} address`);
      if (!isAddress(raw, { strict: false })) return issue([field], "Enter a valid 0x address (42 characters)");
      if (lc(raw) === zeroAddress) return issue([field], "The zero address is not allowed");
      if (isAddress(raw) === false) return issue([field], "The address checksum is invalid. Check for typos");
    };
    addr("recipient", "recipient");
    addr("approver", "approver");
    addr("arbitrator", "arbitrator");

    const r = lc(v.recipient), a = lc(v.approver), arb = lc(v.arbitrator), f = ctx.funder ? lc(ctx.funder) : undefined;
    if (f && r && r === f) issue(["recipient"], "The recipient must be a different account from you (the funder)");
    if (r && a && r === a) issue(["approver"], "The approver must be a different account from the recipient");
    if (arb && f && arb === f) issue(["arbitrator"], "The arbitrator must not be the funder");
    if (arb && r && arb === r) issue(["arbitrator"], "The arbitrator must not be the recipient");
    if (arb && a && arb === a) issue(["arbitrator"], "The arbitrator must not be the approver");

    // --- deadlines
    const activation = localInputToUnix(v.activationDeadline);
    if (activation === undefined) issue(["activationDeadline"], "Choose the activation deadline");
    else if (activation <= ctx.now) issue(["activationDeadline"], "The activation deadline must be in the future");

    // --- windows
    for (const key of ["reviewWindow", "disputeWindow", "arbitrationWindow"] as const) {
      const secs = windowToSeconds(v[key]);
      if (secs === undefined) issue([key, "amount"], "Enter a whole number");
      else if (secs < MIN_WINDOW_SECONDS || secs > MAX_WINDOW_SECONDS) issue([key, "amount"], "Choose between 10 minutes and 90 days");
    }

    // --- timeout split
    if (percentToBps(v.timeoutPercent) === undefined) issue(["timeoutPercent"], "Enter a percentage from 0 to 100 (up to two decimals)");

    // --- milestones
    if (v.milestones.length < 1) issue(["milestones"], "Add at least one milestone");
    if (v.milestones.length > MAX_MILESTONES) issue(["milestones"], `An agreement can have at most ${MAX_MILESTONES} milestones`);
    let total = 0n;
    v.milestones.forEach((m, i) => {
      const wei = parseEthAmount(m.amount);
      if (wei === undefined) issue(["milestones", i, "amount"], "Enter an amount in ETH with at most 18 decimals");
      else if (wei === 0n) issue(["milestones", i, "amount"], "The amount must be greater than zero");
      else if (wei > MAX_UINT128) issue(["milestones", i, "amount"], "The amount is too large");
      else total += wei;
      const due = localInputToUnix(m.dueDate);
      if (due === undefined) issue(["milestones", i, "dueDate"], "Choose a due date");
      else if (activation !== undefined && due <= activation) issue(["milestones", i, "dueDate"], "The due date must be after the activation deadline");
    });
    if (total > MAX_UINT128) issue(["milestones"], "The total amount is too large");
  });
}

export type ChainAgreementInput = {
  params: {
    recipient: Address;
    approver: Address;
    arbitrator: Address;
    activationDeadline: bigint;
    reviewWindow: number;
    disputeWindow: number;
    arbitrationWindow: number;
    timeoutRecipientBps: number;
    metadataHash: Hex;
  };
  milestones: Array<{ amount: bigint; dueDate: bigint; specHash: Hex }>;
  total: bigint;
};

export const ZERO_BYTES32: Hex = `0x${"0".repeat(64)}`;

/** Convert validated form values into contract arguments. Call only after the schema accepted the values. */
export function toChainInput(v: CreateAgreementValues, metadataHash: Hex = ZERO_BYTES32, specHashes: ReadonlyArray<Hex | undefined> = []): ChainAgreementInput {
  const milestones = v.milestones.map((m, i) => ({
    amount: parseEthAmount(m.amount) as bigint,
    dueDate: localInputToUnix(m.dueDate) as bigint,
    // Optional per-milestone specification upload (CONTRACT_DESIGN 7.1): the manifest hash, or zero when none.
    specHash: specHashes[i] ?? ZERO_BYTES32,
  }));
  return {
    params: {
      recipient: v.recipient.trim() as Address,
      approver: v.approver.trim() as Address,
      arbitrator: v.arbitrator.trim() as Address,
      activationDeadline: localInputToUnix(v.activationDeadline) as bigint,
      reviewWindow: windowToSeconds(v.reviewWindow) as number,
      disputeWindow: windowToSeconds(v.disputeWindow) as number,
      arbitrationWindow: windowToSeconds(v.arbitrationWindow) as number,
      timeoutRecipientBps: percentToBps(v.timeoutPercent) as number,
      metadataHash,
    },
    milestones,
    total: milestones.reduce((s, m) => s + m.amount, 0n),
  };
}
