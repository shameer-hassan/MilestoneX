import { Inbox, type LucideIcon } from "lucide-react";
import { cn } from "cn";

export type EmptyStateProps = {
  title: string;
  description?: string;
  icon?: LucideIcon;
  /** Action area, e.g. a Button. */
  children?: React.ReactNode;
  className?: string;
};

export function EmptyState({ title, description, icon: Icon = Inbox, children, className }: EmptyStateProps) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex flex-col items-center gap-3 rounded-xl border border-dashed border-input bg-card px-6 py-10 text-center",
        className
      )}
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
        <Icon className="size-6" aria-hidden />
      </span>
      <h3 className="font-sans text-h4 font-semibold">{title}</h3>
      {description ? <p className="max-w-md text-body-sm text-muted-foreground">{description}</p> : null}
      {children ? <div className="mt-2 flex flex-wrap justify-center gap-2">{children}</div> : null}
    </div>
  );
}
