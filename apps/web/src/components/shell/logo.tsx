import { cn } from "cn";

/** Text-and-mark logo. The mark is three stacked bars: milestones. */
/** `compact` hides the wordmark below 640 px (headers on phones); it stays available to screen readers. */
export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <span aria-hidden className="flex size-8 flex-col justify-center gap-[3px] rounded-lg bg-primary px-1.5">
        <span className="h-[3px] w-full rounded-full bg-primary-foreground" />
        <span className="h-[3px] w-3/4 rounded-full bg-primary-foreground" />
        <span className="h-[3px] w-1/2 rounded-full bg-tan" />
      </span>
      <span className={cn("font-display text-h4 font-semibold tracking-tight text-foreground", compact && "max-sm:sr-only")}>MilestoneX</span>
    </span>
  );
}
