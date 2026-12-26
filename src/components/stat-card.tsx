import { toneColor } from "@/components/tone-badge";
import { cn } from "@/lib/utils";

const STATUS_DOT: Record<number, string> = {
  0: "bg-faint/50",
  1: "bg-ok",
  2: "bg-warn",
  3: "bg-err",
  4: "bg-primary",
};

/** One block of the overview stat strip. */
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
    <div className="stat-cell">
      <span
        className={cn(
          "absolute top-4 right-4 size-[6px] rounded-full",
          STATUS_DOT[tone] ?? STATUS_DOT[0],
        )}
      />
      <div className="flex items-center gap-2.5">
        <span className="flex size-[30px] shrink-0 items-center justify-center rounded-lg border border-border bg-surface-2">
          <Icon
            className={cn("size-[15px] shrink-0", toneColor(tone || 0))}
            strokeWidth={1.9}
          />
        </span>
        <span className="truncate text-[11.5px] font-medium text-muted-foreground">
          {label}
        </span>
      </div>
      <div className="tnum mt-3.5 text-[26px] leading-none font-semibold tracking-[-0.015em] text-foreground">
        {value}
      </div>
      <div className="mt-2 truncate font-mono text-[10.5px] text-faint">{hint}</div>
    </div>
  );
}
