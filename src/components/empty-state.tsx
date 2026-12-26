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
        "flex h-full min-h-[220px] flex-col items-center justify-center gap-1.5 px-6 text-center",
        className,
      )}
    >
      <span className="mb-2 flex size-[42px] items-center justify-center rounded-xl border border-border bg-surface-2">
        <Icon className="size-[18px] text-faint" strokeWidth={1.7} />
      </span>
      <span className="text-[13px] font-semibold text-foreground">{title}</span>
      <span className="max-w-[320px] text-[11.5px] leading-relaxed text-muted-foreground">
        {body}
      </span>
      {action ? (
        <Button
          variant="outline"
          size="sm"
          className="mt-2 h-8 text-[12px]"
          onClick={onAction}
        >
          {action}
        </Button>
      ) : null}
    </div>
  );
}
