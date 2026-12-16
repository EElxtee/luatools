import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  className,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-end justify-between gap-6", className)}>
      <div className="min-w-0">
        <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold tracking-[0.14em] text-primary uppercase">
          <span className="size-[4px] rounded-full bg-primary shadow-[0_0_8px_var(--primary)]" />
          {eyebrow}
        </div>
        <h1 className="text-[22px] leading-[1.15] font-semibold tracking-[-0.025em] text-foreground">
          {title}
        </h1>
        {subtitle ? (
          <p className="mt-1 truncate text-[12.5px] text-muted-foreground">
            {subtitle}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 items-center gap-2 pb-0.5">{actions}</div>
      ) : null}
    </div>
  );
}

export function SectionHeading({
  title,
  hint,
  action,
  onAction,
}: {
  title: string;
  hint?: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <h2 className="text-[13px] font-semibold tracking-[-0.005em] text-foreground">
        {title}
      </h2>
      {hint ? (
        <span className="text-[11.5px] text-faint">{hint}</span>
      ) : null}
      <div className="flex-1" />
      {action ? (
        <button
          type="button"
          onClick={onAction}
          className="group flex items-center gap-0.5 rounded-sm px-1 py-0.5 text-[11.5px] font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground"
        >
          {action}
          <ChevronRight className="size-[13px] transition-transform duration-150 group-hover:translate-x-0.5" />
        </button>
      ) : null}
    </div>
  );
}
