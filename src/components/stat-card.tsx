import { Card } from "@/components/ui/card";
import { toneColor } from "@/components/tone-badge";
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = 0,
}: {
  label: string;
  value: string;
  hint: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  tone?: number;
}) {
  return (
    <Card className="stat-card relative gap-0 overflow-hidden rounded-lg border-border/90 bg-card px-3.5 py-3 shadow-none">
      <div className="flex items-center gap-2">
        <span className="flex size-[22px] items-center justify-center rounded-md bg-surface-3/80">
          <Icon
            className={cn("size-[12.5px]", toneColor(tone || 0))}
            strokeWidth={2}
          />
        </span>
        <span className="truncate text-[11.5px] font-medium text-muted-foreground">
          {label}
        </span>
      </div>
      <div className="mt-1.5 text-[22px] leading-none font-semibold tracking-[-0.03em] text-foreground">
        {value}
      </div>
      <div className="mt-1 truncate text-[11px] text-faint">{hint}</div>
    </Card>
  );
}
