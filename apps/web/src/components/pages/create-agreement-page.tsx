"use client";

import * as React from "react";
import Link from "next/link";
import { Controller, useFieldArray, useForm, useWatch, type FieldErrors, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { parseEventLogs, formatEther, type Address, type Hex } from "viem";
import { ArrowLeft, ArrowRight, CheckCircle2, Plus, Trash2, UserRoundCheck } from "lucide-react";
import { cn } from "cn";
import { AddressChip } from "@/components/mx/address-chip";
import { Banner } from "@/components/mx/banner";
import { EthAmount } from "@/components/mx/eth-amount";
import { FormField } from "@/components/mx/form-field";
import { HashChip } from "@/components/mx/hash-chip";
import { ClientOnly } from "@/components/mx/client-only";
import { ListSkeleton, PageHeader } from "@/components/mx/state-boundary";
import { ConnectPrompt } from "@/components/web3/connect-prompt";
import { useDocumentFields } from "@/components/web3/document-fields";
import { TxDialog } from "@/components/web3/tx-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { validateFiles } from "@/components/web3/document-fields";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { abis, getContracts } from "@/contracts";
import { APPROVED_ARBITRATORS } from "@/graphql/queries";
import { useProtocol } from "@/hooks/use-agreement";
import { useAppChain } from "@/hooks/use-app-chain";
import { useIndexerQuery } from "@/hooks/use-indexer";
import { appChain } from "@/lib/chain";
import { ALLOWED_MIME_TYPES } from "@/lib/ipfs/config";
import {
  MAX_MILESTONES, WINDOW_UNITS, makeCreateAgreementSchema, parseEthAmount, toChainInput, windowToSeconds,
  type CreateAgreementValues,
} from "@/lib/domain/create-schema";
import { APPROVER_IS_FUNDER_WARNING, APPROVER_OTHER_NOTE, LEVEL1_EXPLANATION, LEVEL1_HEADLINE, TEST_NETWORK_NOTICE } from "@/lib/domain/copy";
import { saveDocUri } from "@/lib/doc-store";
import { CREATE_AGREEMENT_RESET_EVENT } from "@/lib/create-agreement-reset";
import { formatWindow, formatTimestamp, localInputToUnix, unixToLocalInput } from "@/lib/time";
import type { TxRequest } from "@/hooks/use-tx";

const STEPS = ["Parties", "Timing", "Milestones", "Description", "Review"] as const;
const STEP_FIELDS: Array<Array<FieldPath<CreateAgreementValues>>> = [
  ["recipient", "approver", "arbitrator"],
  ["activationDeadline", "reviewWindow.amount", "disputeWindow.amount", "arbitrationWindow.amount", "timeoutPercent"],
  ["milestones"],
  ["title", "description"],
  [],
];

const EMPTY: CreateAgreementValues = {
  recipient: "", approver: "", arbitrator: "", activationDeadline: "",
  reviewWindow: { amount: "3", unit: "days" }, disputeWindow: { amount: "3", unit: "days" }, arbitrationWindow: { amount: "7", unit: "days" },
  timeoutPercent: "50",
  milestones: [{ title: "", amount: "", dueDate: "" }],
  title: "", description: "",
};

function WindowField({ name, label, hint, control, errors, testId }: {
  name: "reviewWindow" | "disputeWindow" | "arbitrationWindow"; label: string; hint: string;
  control: ReturnType<typeof useForm<CreateAgreementValues>>["control"]; errors: FieldErrors<CreateAgreementValues>; testId: string;
}) {
  const err = errors[name]?.amount?.message;
  return (
    <FormField label={label} hint={hint} error={err} required>
      {(p) => (
        <div className="flex gap-2">
          <Controller control={control} name={`${name}.amount`} render={({ field }) => <Input {...p} {...field} inputMode="numeric" className="w-28" data-testid={`${testId}-amount`} />} />
          <Controller control={control} name={`${name}.unit`} render={({ field }) => (
            <Select value={field.value} onValueChange={(v) => field.onChange(v)}>
              <SelectTrigger className="min-h-10 w-32" aria-label={`${label} unit`} data-testid={`${testId}-unit`}><SelectValue /></SelectTrigger>
              <SelectContent>{Object.keys(WINDOW_UNITS).map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent>
            </Select>
          )} />
        </div>
      )}
    </FormField>
  );
}

function ArbitratorPicker({ value, onPick, approved, loading, unavailable, onChainApproved }: {
  value: string; onPick: (a: string) => void; approved: string[]; loading: boolean; unavailable: boolean; onChainApproved: boolean | undefined;
}) {
  const lc = value.trim().toLowerCase();
  return (
    <div className="grid gap-2" data-testid="arbitrator-picker">
      <p className="text-body-sm font-medium">Approved arbitrators</p>
      {loading ? <p className="text-body-sm text-muted-foreground">Loading approved arbitrators…</p> : null}
      {unavailable ? <p className="text-body-sm text-muted-foreground">The list is unavailable right now. Paste an address; it is checked on-chain.</p> : null}
      {!loading && !unavailable && approved.length === 0 ? <p className="text-body-sm text-muted-foreground">No approved arbitrators were found. Paste an address; it is checked on-chain.</p> : null}
      <ul className="grid gap-2 sm:grid-cols-2">
        {approved.map((a) => (
          <li key={a}>
            <button
              type="button"
              onClick={() => onPick(a)}
              aria-pressed={lc === a}
              data-testid={`pick-arbitrator-${a}`}
              className={cn("flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-body-sm transition-colors hover:bg-secondary", lc === a ? "border-primary bg-secondary" : "border-border bg-card")}
            >
              <code className="truncate font-mono">{a.slice(0, 10)}…{a.slice(-6)}</code>
              {lc === a ? <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden /> : <span className="text-caption text-muted-foreground">Use</span>}
            </button>
          </li>
        ))}
      </ul>
      {lc && /^0x[0-9a-f]{40}$/.test(lc) && onChainApproved === false ? (
        <Banner tone="warning" title="Not an approved arbitrator">
          <span data-testid="arbitrator-warning">This address does not hold the arbitrator role. The contract will reject the agreement. Pick one from the approved list.</span>
          <span className="mt-1 block font-medium" data-testid="arbitrator-ask-admin">Ask the platform admin to approve this address.</span>
        </Banner>
      ) : null}
      {lc && onChainApproved === true ? <p className="flex items-center gap-1.5 text-body-sm text-success" data-testid="arbitrator-ok"><UserRoundCheck className="size-4" aria-hidden /> Approved on-chain</p> : null}
    </div>
  );
}

type CreatedAgreement = { id: string; termsHash: Hex; docCid?: string };

export function CreateAgreementPage() {
  const [created, setCreated] = React.useState<CreatedAgreement | undefined>();
  const [session, setSession] = React.useState(0);
  // Starting over bumps `session`, which remounts the form: fields, step and default dates all reset.
  const startNew = React.useCallback(() => {
    setCreated(undefined);
    setSession((s) => s + 1);
  }, []);
  // Sidebar "Create agreement" while the success screen is showing starts a fresh form.
  React.useEffect(() => {
    if (!created) return;
    window.addEventListener(CREATE_AGREEMENT_RESET_EVENT, startNew);
    return () => window.removeEventListener(CREATE_AGREEMENT_RESET_EVENT, startNew);
  }, [created, startNew]);
  return (
    <ClientOnly fallback={<ListSkeleton rows={2} />}>
      <CreateAgreementForm key={session} created={created} onCreated={setCreated} onStartNew={startNew} />
    </ClientOnly>
  );
}

function CreateAgreementForm({ created, onCreated, onStartNew }: {
  created: CreatedAgreement | undefined; onCreated: (c: CreatedAgreement) => void; onStartNew: () => void;
}) {
  const { address, connected, canWrite, publicClient } = useAppChain();
  const protocol = useProtocol();
  const [step, setStep] = React.useState(0);

  // This component only renders in the browser (ClientOnly), so reading the clock here is safe.
  const [clockNow] = React.useState(() => BigInt(Math.floor(Date.now() / 1000)));
  const nowSec = protocol.data?.blockTimestamp ?? clockNow;
  const minuteBucket = (nowSec / 60n).toString();
  const schema = React.useMemo(() => makeCreateAgreementSchema({ funder: address, now: BigInt(minuteBucket) * 60n }), [address, minuteBucket]);
  const form = useForm<CreateAgreementValues>({ resolver: zodResolver(schema), defaultValues: EMPTY, mode: "onTouched" });
  const { control, register, trigger, getValues, setValue, formState: { errors } } = form;
  const { fields, append, remove } = useFieldArray({ control, name: "milestones" });
  const values = useWatch({ control }) as CreateAgreementValues;

  // Default dates are set after mount (not during render) so server and client markup match.
  React.useEffect(() => {
    if (!getValues("activationDeadline")) {
      const base = Number(protocol.data?.blockTimestamp ?? BigInt(Math.floor(Date.now() / 1000)));
      setValue("activationDeadline", unixToLocalInput(base + 7 * 86400));
      setValue("milestones.0.dueDate", unixToLocalInput(base + 14 * 86400));
    }
  }, [getValues, setValue, protocol.data?.blockTimestamp]);
  // The funder is the default approver (AC-WEB-08); the user can change it.
  React.useEffect(() => {
    if (address && !getValues("approver")) setValue("approver", address);
  }, [address, getValues, setValue]);

  const approvedQ = useIndexerQuery(APPROVED_ARBITRATORS, { limit: 100, offset: 0 }, { enabled: connected });
  const approved = (approvedQ.data?.ArbitratorRole ?? []).map((r) => r.id);
  const arbitrator = (values.arbitrator ?? "").trim();
  const arbCheck = useQuery({
    queryKey: ["mx", appChain.id, "public", "is-approved-arbitrator", arbitrator.toLowerCase()],
    enabled: !!publicClient && /^0x[0-9a-fA-F]{40}$/.test(arbitrator),
    queryFn: () => publicClient!.readContract({ address: getContracts(appChain.id).governance, abi: abis.governance, functionName: "isApprovedArbitrator", args: [arbitrator as Address] }) as Promise<boolean>,
  });

  const doc = useDocumentFields({ kind: "metadata", notelabelprop: "Anything else the parties should know (optional)", testId: "create-doc" });
  // Optional per-milestone specification file, keyed by the field-array row id so it follows its row on remove.
  const [specFiles, setSpecFiles] = React.useState<Record<string, File>>({});
  const hasSpecs = fields.some((f) => specFiles[f.id]);
  const wantsDoc = (values.title ?? "").trim().length > 0 || (values.description ?? "").trim().length > 0;

  const total = (values.milestones ?? []).reduce((s, m) => s + (parseEthAmount(m?.amount ?? "") ?? 0n), 0n);
  const approverIsFunder = !!address && (values.approver ?? "").trim().toLowerCase() === address.toLowerCase();

  async function next() {
    const ok = await trigger(STEP_FIELDS[step]);
    if (ok) setStep((s) => Math.min(s + 1, STEPS.length - 1));
  }

  async function buildRequest(): Promise<TxRequest> {
    const v = getValues();
    const valid = await trigger();
    if (!valid) throw new Error("Some fields need attention. Go back and fix the highlighted fields.");
    let metadataHash: Hex = `0x${"0".repeat(64)}`;
    let docCid: string | undefined;
    if (wantsDoc) {
      // One public document with the title, description and milestone titles. Needs the consent given in step 4.
      const note = JSON.stringify({ v: 1, title: v.title.trim(), description: v.description.trim(), milestones: v.milestones.map((m) => m.title.trim()) });
      const up = await doc.upload({ note, files: [] });
      metadataHash = up.hash;
      docCid = up.cid;
    }
    // One upload (and one free wallet signature) per milestone that has a spec file; others keep the zero hash.
    const specHashes: Array<Hex | undefined> = [];
    for (let i = 0; i < fields.length; i++) {
      const file = specFiles[fields[i].id];
      if (!file) continue;
      const up = await doc.upload({ note: `Specification for milestone ${i + 1}`, files: [file] });
      specHashes[i] = up.hash;
    }
    const c = toChainInput(v, metadataHash, specHashes);
    // The create transaction needs the metadata link later on the success screen.
    pendingDoc.current = docCid ? { hash: metadataHash, cid: docCid } : undefined;
    return {
      contract: "registry",
      functionName: "createAgreement",
      args: [c.params, c.milestones],
      label: "Create agreement",
    };
  }
  const pendingDoc = React.useRef<{ hash: string; cid: string } | undefined>(undefined);

  if (!connected) {
    return (
      <div>
        <PageHeader eyebrow="New agreement" title="Create an agreement" lead="Set the parties, the milestones and how disputes are handled. Nothing is sent until you confirm in your wallet." />
        <ConnectPrompt description="Connect the wallet that will fund the agreement. You become the funder." />
      </div>
    );
  }

  if (created) {
    const link = `${typeof window !== "undefined" ? window.location.origin : ""}/agreements/${created.id}${created.docCid ? `?doc=${created.docCid}` : ""}`;
    return (
      <div data-testid="create-success">
        <PageHeader eyebrow="Created" title={`Agreement #${created.id} is ready`} lead="Share the link with the recipient so they can review and accept the exact terms. Then fund it to activate." />
        <div className="grid max-w-2xl gap-4 rounded-2xl border border-success-border bg-success-soft p-6 text-success">
          <p className="flex items-center gap-2 font-medium"><CheckCircle2 className="size-5" aria-hidden /> Confirmed on-chain</p>
          <div className="grid gap-3 text-foreground">
            <div><p className="text-body-sm text-muted-foreground">Agreement id</p><p className="font-display text-h2" data-testid="created-id">{created.id}</p></div>
            <div><p className="text-body-sm text-muted-foreground">Terms hash</p><span data-testid="created-terms-hash"><HashChip value={created.termsHash} /></span></div>
            <div><p className="text-body-sm text-muted-foreground">Link for the recipient</p><p className="font-mono text-body-sm break-all" data-testid="share-link">{link}</p></div>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href={`/agreements/${created.id}`} className={buttonVariants({ size: "lg" })} data-testid="open-created">Open agreement</Link>
            <Button variant="outline" size="lg" onClick={() => void navigator.clipboard?.writeText(link)}>Copy link</Button>
            <Button variant="ghost" size="lg" onClick={onStartNew} data-testid="create-another">Create another agreement</Button>
          </div>
        </div>
      </div>
    );
  }

  const milestoneErrors = errors.milestones;
  const summary = (() => {
    try {
      return toChainInput(values);
    } catch {
      return undefined;
    }
  })();

  return (
    <div data-testid="create-agreement">
      <PageHeader eyebrow="New agreement" title="Create an agreement" lead="Set the parties, the milestones and how disputes are handled. Nothing is sent until you confirm in your wallet." />
      <p className="mb-6 text-body-sm text-muted-foreground">{TEST_NETWORK_NOTICE}</p>

      <nav aria-label="Steps" className="mb-8">
        <ol className="grid grid-cols-5 gap-2">
          {STEPS.map((s, i) => (
            <li key={s} aria-current={i === step ? "step" : undefined} className="min-w-0">
              <span className={cn("block h-1.5 rounded-full transition-colors", i < step ? "bg-success" : i === step ? "bg-primary" : "bg-border")} />
              <span className={cn("mt-2 block truncate text-caption font-medium", i === step ? "text-foreground" : "text-muted-foreground")}>
                {i + 1}. {s}
                {i < step ? <span className="sr-only"> (done)</span> : null}
              </span>
            </li>
          ))}
        </ol>
      </nav>

      <form onSubmit={(e) => e.preventDefault()} noValidate className="max-w-3xl rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-8">
        {step === 0 ? (
          <fieldset className="grid gap-6">
            <legend className="mb-1 font-display text-h3">Who is involved</legend>
            <p className="text-body-sm text-muted-foreground">You are the funder: <AddressChip address={address!} isYou className="ml-1" /></p>
            <FormField label="Recipient" hint="The account that delivers the work and receives the payment." error={errors.recipient?.message} required>
              {(p) => <Input {...p} {...register("recipient")} placeholder="0x…" autoComplete="off" spellCheck={false} className="font-mono" data-testid="field-recipient" />}
            </FormField>
            <div className="grid gap-3">
              <FormField label="Approver" hint="Decides whether each milestone is accepted. Defaults to you." error={errors.approver?.message} required>
                {(p) => (
                  <div className="flex gap-2">
                    <Input {...p} {...register("approver")} placeholder="0x…" autoComplete="off" spellCheck={false} className="font-mono" data-testid="field-approver" />
                    <Button type="button" variant="outline" onClick={() => setValue("approver", address!, { shouldValidate: true })}>Use my address</Button>
                  </div>
                )}
              </FormField>
              <div className="rounded-xl border border-info-border bg-info-soft p-4 text-body-sm text-info" data-testid="level1-create">
                <p className="font-medium">{LEVEL1_HEADLINE}</p>
                <p className="mt-1">{LEVEL1_EXPLANATION}</p>
                <p className="mt-2 text-foreground">{approverIsFunder ? APPROVER_IS_FUNDER_WARNING : APPROVER_OTHER_NOTE}</p>
              </div>
            </div>
            <div className="grid gap-3">
              <FormField label="Arbitrator" hint="Resolves disputes. Must hold the arbitrator role." error={errors.arbitrator?.message} required>
                {(p) => <Input {...p} {...register("arbitrator")} placeholder="0x…" autoComplete="off" spellCheck={false} className="font-mono" data-testid="field-arbitrator" />}
              </FormField>
              <ArbitratorPicker
                value={values.arbitrator ?? ""}
                approved={approved}
                loading={approvedQ.isPending && connected}
                unavailable={approvedQ.isError}
                onChainApproved={arbCheck.data}
                onPick={(a) => setValue("arbitrator", a, { shouldValidate: true, shouldTouch: true })}
              />
            </div>
          </fieldset>
        ) : null}

        {step === 1 ? (
          <fieldset className="grid gap-6">
            <legend className="mb-1 font-display text-h3">Timing and disputes</legend>
            <FormField label="Activation deadline" hint="Both sides must accept and fund before this moment, or the agreement can be closed." error={errors.activationDeadline?.message} required>
              {(p) => <Input {...p} type="datetime-local" {...register("activationDeadline")} className="max-w-xs" data-testid="field-activation" />}
            </FormField>
            <div className="grid gap-6 sm:grid-cols-2">
              <WindowField name="reviewWindow" label="Review window" hint="How long the approver has to decide after a submission." control={control} errors={errors} testId="field-review" />
              <WindowField name="disputeWindow" label="Dispute window" hint="How long the recipient has to dispute a rejection." control={control} errors={errors} testId="field-dispute" />
              <WindowField name="arbitrationWindow" label="Arbitration window" hint="How long the arbitrator has to rule." control={control} errors={errors} testId="field-arbitration" />
              <FormField label="Timeout split to recipient (%)" hint="If the arbitrator does not rule in time, this share of the disputed amount goes to the recipient and the rest to you." error={errors.timeoutPercent?.message} required>
                {(p) => <Input {...p} {...register("timeoutPercent")} inputMode="decimal" className="w-28" data-testid="field-timeout" />}
              </FormField>
            </div>
            <p className="text-body-sm text-muted-foreground">Windows can be between 10 minutes and 90 days.</p>
          </fieldset>
        ) : null}

        {step === 2 ? (
          <fieldset className="grid gap-6">
            <legend className="mb-1 font-display text-h3">Milestones</legend>
            <p className="text-body-sm text-muted-foreground">1 to {MAX_MILESTONES} milestones. Each is paid in full or not at all.</p>
            {typeof milestoneErrors?.message === "string" ? <p role="alert" className="text-body-sm font-medium text-danger">{milestoneErrors.message}</p> : null}
            <ul className="grid gap-4">
              {fields.map((f, i) => (
                <li key={f.id} className="grid gap-4 rounded-xl border border-border bg-background p-4" data-testid={`milestone-row-${i}`}>
                  <div className="flex items-center justify-between">
                    <h3 className="font-sans text-body font-semibold">Milestone {i + 1}</h3>
                    {fields.length > 1 ? (
                      <Button type="button" variant="ghost" size="sm" onClick={() => remove(i)} data-testid={`remove-milestone-${i}`}><Trash2 aria-hidden /> Remove<span className="sr-only"> milestone {i + 1}</span></Button>
                    ) : null}
                  </div>
                  <FormField label="Title" hint="Stored in the public description, not on-chain." error={errors.milestones?.[i]?.title?.message}>
                    {(p) => <Input {...p} {...register(`milestones.${i}.title`)} data-testid={`milestone-title-${i}`} />}
                  </FormField>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField label="Amount (ETH)" error={errors.milestones?.[i]?.amount?.message} required>
                      {(p) => <Input {...p} {...register(`milestones.${i}.amount`)} inputMode="decimal" placeholder="0.05" data-testid={`milestone-amount-${i}`} />}
                    </FormField>
                    <FormField label="Due date" error={errors.milestones?.[i]?.dueDate?.message} required>
                      {(p) => <Input {...p} type="datetime-local" {...register(`milestones.${i}.dueDate`)} data-testid={`milestone-due-${i}`} />}
                    </FormField>
                  </div>
                  <SpecFileInput index={i} file={specFiles[f.id]} onChange={(file) => setSpecFiles((p) => {
                    const n = { ...p };
                    if (file) n[f.id] = file; else delete n[f.id];
                    return n;
                  })} />
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button type="button" variant="outline" disabled={fields.length >= MAX_MILESTONES} data-testid="add-milestone"
                onClick={() => {
                  const last = getValues("milestones").at(-1);
                  const lastDue = last?.dueDate ? localInputToUnix(last.dueDate) : undefined;
                  append({ title: "", amount: "", dueDate: lastDue ? unixToLocalInput(Number(lastDue) + 7 * 86400) : "" });
                }}>
                <Plus aria-hidden /> Add milestone
              </Button>
              <p className="text-body-sm" data-testid="total-amount">Total: <EthAmount wei={total} maxDecimals={18} /></p>
            </div>
          </fieldset>
        ) : null}

        {step === 3 ? (
          <fieldset className="grid gap-6">
            <legend className="mb-1 font-display text-h3">Description (optional)</legend>
            <p className="text-body-sm text-muted-foreground">A title and description help the parties understand the deal. They are published to IPFS as one public document; only its hash goes on-chain.</p>
            <FormField label="Agreement title" error={errors.title?.message}>
              {(p) => <Input {...p} {...register("title")} data-testid="field-title" />}
            </FormField>
            <FormField label="Description" error={errors.description?.message}>
              {(p) => <Textarea {...p} {...register("description")} rows={4} data-testid="field-description" />}
            </FormField>
            {wantsDoc || hasSpecs ? (
              <div className="grid gap-3" data-testid="create-doc-notice">
                <p className="text-body-sm font-medium">Publishing {wantsDoc ? "this description" : "the milestone specifications"}{wantsDoc && hasSpecs ? " and the milestone specifications" : ""}</p>
                {doc.noticeAndConsent}
              </div>
            ) : (
              <p className="text-body-sm text-muted-foreground">Leave both empty to skip the description. The agreement works without it.</p>
            )}
          </fieldset>
        ) : null}

        {step === 4 ? (
          <div className="grid gap-6" data-testid="review-step">
            <h2 className="font-display text-h3">Review the terms</h2>
            <dl className="grid gap-3 text-body-sm">
              <div className="flex flex-wrap items-center justify-between gap-2"><dt className="text-muted-foreground">Funder (you)</dt><dd><AddressChip address={address!} isYou /></dd></div>
              <div className="flex flex-wrap items-center justify-between gap-2"><dt className="text-muted-foreground">Recipient</dt><dd><AddressChip address={values.recipient || "0x0000000000000000000000000000000000000000"} /></dd></div>
              <div className="flex flex-wrap items-center justify-between gap-2"><dt className="text-muted-foreground">Approver</dt><dd><AddressChip address={values.approver || "0x0000000000000000000000000000000000000000"} isYou={approverIsFunder} /></dd></div>
              <div className="flex flex-wrap items-center justify-between gap-2"><dt className="text-muted-foreground">Arbitrator</dt><dd><AddressChip address={values.arbitrator || "0x0000000000000000000000000000000000000000"} /></dd></div>
              <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">Activation deadline</dt><dd>{values.activationDeadline ? formatTimestamp(localInputToUnix(values.activationDeadline) ?? 0n) : ""}</dd></div>
              <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">Review window</dt><dd>{formatWindow(windowToSeconds(values.reviewWindow) ?? 0)}</dd></div>
              <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">Dispute window</dt><dd>{formatWindow(windowToSeconds(values.disputeWindow) ?? 0)}</dd></div>
              <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">Arbitration window</dt><dd>{formatWindow(windowToSeconds(values.arbitrationWindow) ?? 0)}</dd></div>
              <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">Timeout split</dt><dd>{values.timeoutPercent}% recipient / {(100 - Number(values.timeoutPercent || 0)).toString()}% funder</dd></div>
            </dl>
            <div className="overflow-hidden rounded-xl border border-border">
              <ul>
                {(values.milestones ?? []).map((m, i) => (
                  <li key={i} className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 text-body-sm last:border-0">
                    <span className="min-w-0"><span className="font-medium">{i + 1}. {m.title || `Milestone ${i + 1}`}</span><span className="block text-muted-foreground">Due {m.dueDate ? formatTimestamp(localInputToUnix(m.dueDate) ?? 0n) : ""}</span></span>
                    <EthAmount wei={parseEthAmount(m.amount ?? "") ?? 0n} maxDecimals={18} />
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between bg-secondary px-4 py-3">
                <span className="font-medium">Total to fund</span>
                <span data-testid="review-total"><EthAmount wei={summary?.total ?? 0n} maxDecimals={18} size="md" /></span>
              </div>
            </div>
            <div className="rounded-xl border border-info-border bg-info-soft p-4 text-body-sm text-info" data-testid="level1-review">
              <p className="font-medium">{LEVEL1_HEADLINE}</p>
              <p className="mt-1">{LEVEL1_EXPLANATION}</p>
              <p className="mt-2 text-foreground">{approverIsFunder ? APPROVER_IS_FUNDER_WARNING : APPROVER_OTHER_NOTE}</p>
            </div>
            {hasSpecs ? <p className="text-body-sm text-muted-foreground" data-testid="spec-upload-note">Specification files are published to public IPFS first (one free wallet signature each); their hashes are recorded per milestone.</p> : null}
            {wantsDoc ? <p className="text-body-sm text-muted-foreground">Your title and description will be published to public IPFS first (your wallet asks for a free signature), then the agreement is created.</p> : null}
            <p className="text-body-sm text-muted-foreground">Creating the agreement does not move any funds. Funding is a separate step after the recipient has seen the terms.</p>
          </div>
        ) : null}

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
          <Button type="button" variant="ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0} data-testid="wizard-back">
            <ArrowLeft aria-hidden /> Back
          </Button>
          {step < STEPS.length - 1 ? (
            <Button type="button" onClick={() => void next()} size="lg" data-testid="wizard-next">
              Next <ArrowRight aria-hidden />
            </Button>
          ) : (
            <TxDialog
              testId="create-agreement-submit"
              label="Create agreement"
              size="lg"
              title="Create agreement"
              description={`Total to fund later: ${formatEther(total)} ETH. Creating costs only gas.`}
              canSubmit={canWrite && (!(wantsDoc || hasSpecs) || doc.consent)}
              buildRequest={buildRequest}
              onConfirmed={(receipt) => {
                const logs = parseEventLogs({ abi: abis.registry, eventName: "AgreementCreated", logs: receipt.logs });
                const ev = logs[0] as unknown as { args: { agreementId: bigint; termsHash: Hex } } | undefined;
                if (!ev) return;
                const pd = pendingDoc.current;
                if (pd) saveDocUri(pd.hash, `ipfs://${pd.cid}`);
                onCreated({ id: ev.args.agreementId.toString(), termsHash: ev.args.termsHash, docCid: pd?.cid });
              }}
            >
              <p className="text-body-sm text-muted-foreground">Check your wallet carefully: the terms you review here are what the contract records.</p>
            </TxDialog>
          )}
        </div>
      </form>
    </div>
  );
}

/** Optional per-milestone specification file (hash becomes the milestone's specHash; none means zero hash). */
function SpecFileInput({ index, file, onChange }: { index: number; file: File | undefined; onChange: (f: File | undefined) => void }) {
  const ref = React.useRef<HTMLInputElement>(null);
  const error = file ? validateFiles([file]) : undefined;
  return (
    <div className="grid gap-2">
      <p className="text-body-sm font-medium">Specification file (optional)</p>
      <input
        ref={ref}
        type="file"
        className="sr-only"
        accept={ALLOWED_MIME_TYPES.join(",")}
        aria-label={`Specification file for milestone ${index + 1}`}
        data-testid={`milestone-spec-${index}`}
        onChange={(e) => { onChange(e.target.files?.[0]); e.target.value = ""; }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => ref.current?.click()}>{file ? "Replace file" : "Choose file"}</Button>
        {file ? (
          <>
            <span className="min-w-0 truncate text-body-sm" data-testid={`milestone-spec-name-${index}`}>{file.name}</span>
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(undefined)} data-testid={`milestone-spec-clear-${index}`}>Remove file<span className="sr-only"> for milestone {index + 1}</span></Button>
          </>
        ) : null}
      </div>
      {error ? <p role="alert" className="text-body-sm font-medium text-danger">{error}</p> : null}
    </div>
  );
}
