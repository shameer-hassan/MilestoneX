import { cn } from "cn";
import { CircleHelp } from "lucide-react";
import { statusMeta, TONE_CLASSES, type StatusKind } from "@/lib/status";

export type StatusPillProps = {
  kind: StatusKind;
  status: string;
  className?: string;
  size?: "sm" | "md";
};

/**
 * Status pill for agreements, milestones and disputes.
 * Always renders icon + text (never colour alone). Unknown statuses fall back to a neutral "Unknown".
 */
export function StatusPill({ kind, status, className, size = "md" }: StatusPillProps) {
  const meta = statusMeta(kind, status);
  const Icon = meta?.icon ?? CircleHelp;
  const tone = meta?.tone ?? "neutral";
  return (
    <span
      data-slot="status-pill"
      data-kind={kind}
      data-status={status}
      data-tone={tone}
      title={meta?.description}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap",
        size === "sm" ? "px-2 py-0.5 text-caption" : "px-2.5 py-1 text-body-sm",
        TONE_CLASSES[tone],
        className
      )}
    >
      <Icon className={size === "sm" ? "size-3.5" : "size-4"} aria-hidden />
      <span>{meta?.label ?? "Unknown"}</span>
    </span>
  );
}
