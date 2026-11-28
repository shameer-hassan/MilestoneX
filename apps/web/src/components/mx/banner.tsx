import { AlertTriangle, CheckCircle2, Info, OctagonX } from "lucide-react";
import { cn } from "cn";

export type BannerTone = "info" | "success" | "warning" | "danger";

const TONE: Record<BannerTone, { box: string; icon: typeof Info }> = {
  info: { box: "border-info-border bg-info-soft text-info", icon: Info },
  success: { box: "border-success-border bg-success-soft text-success", icon: CheckCircle2 },
  warning: { box: "border-warning-border bg-warning-soft text-warning", icon: AlertTriangle },
  danger: { box: "border-danger-border bg-danger-soft text-danger", icon: OctagonX },
};

export type BannerProps = {
  tone?: BannerTone;
  title: string;
  children?: React.ReactNode;
  /** Right-aligned action (e.g. a Button). */
  action?: React.ReactNode;
  className?: string;
};

/** Page-level or inline notice. Icon + title + text: never colour alone. */
export function Banner({ tone = "info", title, children, action, className }: BannerProps) {
  const { box, icon: Icon } = TONE[tone];
  return (
    <div
      role={tone === "danger" || tone === "warning" ? "alert" : "status"}
      data-slot="banner"
      data-tone={tone}
      className={cn("flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3", box, className)}
    >
      <Icon className="size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{title}</p>
        {children ? <div className="text-body-sm">{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
