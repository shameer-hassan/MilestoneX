import { Check, Circle, X } from "lucide-react";
import { cn } from "cn";

export type StepState = "complete" | "current" | "upcoming" | "error";

export type StepperStep = {
  label: string;
  description?: string;
  state: StepState;
  /** Right-aligned detail, e.g. an amount or date. */
  meta?: React.ReactNode;
};

const STATE_LABEL: Record<StepState, string> = {
  complete: "Completed",
  current: "Current step",
  upcoming: "Upcoming",
  error: "Needs attention",
};

/**
 * Vertical timeline / stepper (agreement lifecycle or per-milestone progress).
 * State is announced as text (visually hidden) and shown with distinct icons.
 */
export function Stepper({
  steps,
  className,
  "aria-label": ariaLabel = "Progress",
}: {
  steps: StepperStep[];
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <ol aria-label={ariaLabel} data-slot="stepper" className={cn("grid", className)}>
      {steps.map((step, i) => {
        const last = i === steps.length - 1;
        return (
          <li
            key={`${step.label}-${i}`}
            aria-current={step.state === "current" ? "step" : undefined}
            data-state={step.state}
            className="relative flex gap-3 pb-6 last:pb-0"
          >
            {!last ? (
              <span
                aria-hidden
                className={cn(
                  "absolute top-8 bottom-0 left-4 w-0.5 -translate-x-1/2",
                  step.state === "complete" ? "bg-success" : "bg-border"
                )}
              />
            ) : null}
            <span
              className={cn(
                "relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border-2",
                step.state === "complete" && "border-success bg-success text-white",
                step.state === "current" && "border-primary bg-card text-primary",
                step.state === "upcoming" && "border-input bg-card text-muted-foreground",
                step.state === "error" && "border-danger bg-danger text-white"
              )}
            >
              {step.state === "complete" ? (
                <Check className="size-4" aria-hidden />
              ) : step.state === "error" ? (
                <X className="size-4" aria-hidden />
              ) : (
                <Circle className={cn("size-3", step.state === "current" && "fill-current")} aria-hidden />
              )}
            </span>
            <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-4 gap-y-1 pt-1">
              <div className="min-w-0">
                <p className={cn("font-medium", step.state === "upcoming" && "text-muted-foreground")}>
                  {step.label}
                  <span className="sr-only"> — {STATE_LABEL[step.state]}</span>
                </p>
                {step.description ? <p className="text-body-sm text-muted-foreground">{step.description}</p> : null}
              </div>
              {step.meta ? <div className="text-body-sm text-muted-foreground">{step.meta}</div> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
