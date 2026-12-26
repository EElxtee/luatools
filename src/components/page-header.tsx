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
    <div
      className={cn(
        "flex items-end justify-between gap-6 border-b border-border pb-4",
        className,
      )}
    >
      <div className="min-w-0">
        <div className="mb-1.5 flex items-center gap-2">
          <span className="eyebrow">{eyebrow}</span>
          <span className="h-px w-6 bg-border" />
        </div>
        <h1 className="text-[24px] leading-tight font-semibold tracking-[-0.015em] text-foreground">
          {title}
        </h1>
        {subtitle ? (
          <p className="mt-1.5 max-w-[720px] truncate text-[12.5px] text-muted-foreground">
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
      <h2 className="text-[12.5px] font-semibold tracking-[-0.005em] text-foreground">
        {title}
      </h2>
      {hint ? (
        <span className="truncate font-mono text-[10.5px] text-faint">{hint}</span>
      ) : null}
      <div className="h-px flex-1 bg-border/70" />
      {action ? (
        <button
          type="button"
          onClick={onAction}
          className="group flex cursor-pointer items-center gap-0.5 text-[11.5px] font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground"
        >
          {action}
          <ChevronRight className="size-[13px] transition-transform duration-150 group-hover:translate-x-0.5" />
        </button>
      ) : null}
    </div>
  );
}
