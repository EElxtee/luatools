import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const TONES = {
  0: "border-border bg-surface-2 text-muted-foreground",
  1: "border-ok/25 bg-ok/10 text-ok",
  2: "border-warn/25 bg-warn/10 text-warn",
  3: "border-err/25 bg-err/10 text-err",
  4: "border-primary/30 bg-primary/12 text-primary",
} as const;

export function ToneBadge({
  label,
  tone = 0,
  dot = false,
  className,
}: {
  label: string;
  tone?: number;
  dot?: boolean;
  className?: string;
}) {
  if (!label) return null;
  return (
    <Badge
      variant="outline"
      className={cn(
        "h-[21px] gap-1.5 rounded-full px-2 py-0 font-sans text-[10.5px] font-medium tracking-[0.005em] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]",
        TONES[(tone as 0 | 1 | 2 | 3 | 4) in TONES ? (tone as 0 | 1 | 2 | 3 | 4) : 0],
        className,
      )}
    >
      {dot ? <span className="size-[6px] shrink-0 rounded-full bg-current" /> : null}
      {label}
    </Badge>
  );
}

export function toneColor(tone: number) {
  return tone === 1
    ? "text-ok"
    : tone === 2
      ? "text-warn"
      : tone === 3
        ? "text-err"
        : tone === 4
          ? "text-primary"
          : "text-muted-foreground";
}
