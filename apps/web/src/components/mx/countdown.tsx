import { Clock } from "lucide-react";
import { cn } from "cn";
import { formatTimestamp, relativeTo } from "@/lib/time";

/**
 * Countdown to a block-time boundary. The visible relative text changes every second but is hidden from assistive
 * tech; screen readers get the static exact time (countdowns are never announced every second, AC-WEB-19).
 */
export function Countdown({ label, target, now, className, testId }: { label: string; target: bigint; now: bigint | undefined; className?: string; testId?: string }) {
  const passed = now !== undefined && now >= target;
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-x-1.5 text-body-sm", passed ? "text-muted-foreground" : "text-foreground", className)} data-testid={testId}>
      <Clock className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span className="text-muted-foreground">{label}</span>
      <time dateTime={new Date(Number(target) * 1000).toISOString()} className="font-medium">
        {formatTimestamp(target, { seconds: true })}
      </time>
      {now !== undefined ? (
        <span aria-hidden className="text-muted-foreground tabular-nums">
          ({relativeTo(target, now)})
        </span>
      ) : null}
    </span>
  );
}
