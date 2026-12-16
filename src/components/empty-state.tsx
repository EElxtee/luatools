import type { LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
  onAction,
  className,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  action?: string;
  onAction?: () => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex h-full min-h-[220px] flex-col items-center justify-center gap-2.5 px-6 text-center",
        className,
      )}
    >
      <span className="flex size-[42px] items-center justify-center rounded-xl border border-border bg-surface-2">
        <Icon className="size-[18px] text-faint" strokeWidth={1.8} />
      </span>
      <span className="text-[13px] font-semibold text-foreground/85">
        {title}
      </span>
      <span className="max-w-[300px] text-[11.5px] leading-relaxed text-faint">
        {body}
      </span>
      {action ? (
        <Button
          variant="outline"
          size="sm"
          className="mt-1.5 h-8 border-border bg-surface-2/60 text-[12px]"
          onClick={onAction}
        >
          {action}
        </Button>
      ) : null}
    </div>
  );
}
