"use client";

import * as React from "react";
import { useConnection, useSignMessage } from "wagmi";
import { FileUp, X } from "lucide-react";
import { FormField } from "@/components/mx/form-field";
import { IpfsPublicNotice } from "@/components/mx/ipfs-public-notice";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ALLOWED_MIME_TYPES, MAX_FILE_BYTES, MAX_FILES, MAX_NOTE_CHARS, type ManifestKind } from "@/lib/ipfs/config";
import { uploadEvidence, type UploadedEvidence } from "@/lib/ipfs/client";

export type DocumentFieldsOptions = {
  kind: ManifestKind;
  agreementId?: string;
  milestoneId?: string;
  /** Label for the free-text note, e.g. "Describe the delivered work". */
  notelabelprop?: string;
  noteHint?: string;
  /** Files are optional; a note alone is accepted by the upload route. */
  testId: string;
};

/** Client-side pre-check mirroring the server limits (AC-IPFS-02); the server remains authoritative. */
export function validateFiles(files: File[]): string | undefined {
  if (files.length > MAX_FILES) return `Attach at most ${MAX_FILES} files.`;
  for (const f of files) {
    if (f.size === 0) return `${f.name} is empty.`;
    if (f.size > MAX_FILE_BYTES) return `${f.name} is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`;
    if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(f.type)) return `${f.name}: this file type is not allowed. Use PDF, PNG, JPEG, text, JSON or ZIP.`;
  }
  return undefined;
}

/**
 * Evidence / reason / ruling document form + upload (AC-IPFS-01, -06). Shows the public-content notice and requires an
 * explicit consent checkbox before anything leaves the browser. `upload()` runs nonce -> wallet signature -> pin and
 * verifies the returned hash locally before the transaction can be built.
 */
export function useDocumentFields(opts: DocumentFieldsOptions) {
  const { address } = useConnection();
  const { signMessageAsync } = useSignMessage();
  const [files, setFiles] = React.useState<File[]>([]);
  const [note, setNote] = React.useState("");
  const [consent, setConsent] = React.useState(false);
  const fileError = validateFiles(files);
  const noteError = note.length > MAX_NOTE_CHARS ? `Keep the note under ${MAX_NOTE_CHARS} characters.` : undefined;
  const hasContent = files.length > 0 || note.trim().length > 0;
  const valid = hasContent && consent && !fileError && !noteError;
  const inputRef = React.useRef<HTMLInputElement>(null);

  const upload = React.useCallback(async (override?: { note?: string; files?: File[] }): Promise<UploadedEvidence> => {
    if (!address) throw new Error("Connect your wallet first.");
    return uploadEvidence({
      address,
      signMessage: (message) => signMessageAsync({ message }),
      kind: opts.kind,
      files: override?.files ?? files,
      note: (override?.note ?? note).trim() || undefined,
      agreementId: opts.agreementId,
      milestoneId: opts.milestoneId,
    });
  }, [address, files, note, opts.agreementId, opts.kind, opts.milestoneId, signMessageAsync]);

  const reset = React.useCallback(() => {
    setFiles([]);
    setNote("");
    setConsent(false);
  }, []);

  const noticeAndConsent = (
    <div className="grid gap-3">
      <IpfsPublicNotice />
      <label className="flex min-h-11 cursor-pointer items-start gap-3 text-body-sm">
        <input
          type="checkbox"
          className="mt-1 size-4 accent-[var(--mx-brown)]"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          data-testid={`${opts.testId}-consent`}
        />
        <span>I understand this content will be public and permanent on IPFS, and I am happy to publish it.</span>
      </label>
    </div>
  );

  const fields = (
    <div className="grid gap-4" data-testid={`${opts.testId}-doc`}>
      <FormField label={opts.notelabelprop ?? "Note"} hint={opts.noteHint} error={noteError}>
        {(p) => <Textarea {...p} value={note} onChange={(e) => setNote(e.target.value)} rows={4} data-testid={`${opts.testId}-note`} />}
      </FormField>
      <div className="grid gap-2">
        <p className="text-body-sm font-medium">Files (optional)</p>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="sr-only"
          accept={ALLOWED_MIME_TYPES.join(",")}
          data-testid={`${opts.testId}-files`}
          aria-label="Attach files"
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? []);
            setFiles((prev) => [...prev, ...picked].slice(0, MAX_FILES + 1));
            e.target.value = "";
          }}
        />
        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
            <FileUp aria-hidden /> Choose files
          </Button>
        </div>
        {files.length > 0 ? (
          <ul className="grid gap-1.5">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded-lg bg-secondary px-3 py-1.5 text-body-sm">
                <span className="min-w-0 truncate">{f.name}</span>
                <span className="shrink-0 text-caption text-muted-foreground">{(f.size / 1024).toFixed(1)} KB</span>
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((p) => p.filter((_, j) => j !== i))} className="inline-flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-card">
                  <X className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {fileError ? <p role="alert" className="text-body-sm font-medium text-danger">{fileError}</p> : null}
      </div>
      {noticeAndConsent}
    </div>
  );

  return { fields, noticeAndConsent, valid, hasContent, consent, upload, reset, files, note };
}
