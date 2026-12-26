import { Download, Search, ScrollText, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useApp } from "@/lib/app-context";
import { count } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const LEVELS = [
  { value: "all", label: "Tutti i livelli" },
  { value: "0", label: "Info" },
  { value: "1", label: "Successo" },
  { value: "3", label: "Errore" },
];

const TAG: Record<number, string> = { 0: "INF", 1: "OK", 3: "ERR" };

const TAG_COLOR: Record<number, string> = {
  0: "text-faint",
  1: "text-ok",
  3: "text-err",
};

export function LogsPage() {
  const { snap, act, t, lang } = useApp();
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState("all");

  const lines = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return snap.logs.filter((line) => {
      if (needle && !line.text.toLowerCase().includes(needle)) return false;
      if (level !== "all" && String(line.level) !== level) return false;
      return true;
    });
  }, [snap.logs, query, level]);

  return (
    <div className="flex h-full flex-col">
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4 px-6 pt-5 pb-4">
        <PageHeader
          eyebrow={t("Diagnostica")}
          title={t("Log")}
          subtitle={
            lines.length === snap.logs.length
              ? count(lang, snap.logs.length, "riga", "righe", "line", "lines")
              : `${count(lang, snap.logs.length, "riga", "righe", "line", "lines")} · ${t(
                  "{n} mostrate",
                  { n: lines.length },
                )}`
          }
          actions={
            <>
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-[12px]"
                onClick={() => void act("export_logs")}
              >
                <Download className="size-[13px]" /> {t("Esporta")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-[12px]"
                onClick={() => void act("clear_logs")}
              >
                <Trash2 className="size-[13px]" /> {t("Svuota")}
              </Button>
            </>
          }
        />

        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-[14px] -translate-y-1/2 text-faint" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("Filtra il testo dei log")}
              className="h-9 pl-9 text-[12px] placeholder:text-faint"
            />
          </div>
          <Select value={level} onValueChange={setLevel}>
            <SelectTrigger className="h-9 w-[170px] text-[12px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LEVELS.map((item) => (
                <SelectItem key={item.value} value={item.value} className="text-[12.5px]">
                  {t(item.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="mx-auto min-h-0 w-full max-w-[1400px] flex-1 px-6 pb-7">
        <Card className="h-full gap-0 overflow-hidden p-0">
          {lines.length === 0 ? (
            <EmptyState
              icon={ScrollText}
              title={t("Nessuna riga")}
              body={t(
                "Le operazioni dell'engine arrivano qui. Svuota i filtri se il log ha già contenuto.",
              )}
            />
          ) : (
            <div className="h-full overflow-y-auto py-1.5">
              {lines.map((line, index) => (
                <div
                  key={`${line.at}-${index}`}
                  className="flex h-[26px] items-center gap-3 px-4 font-mono transition-colors duration-100 hover:bg-surface-2/60"
                >
                  <span className="w-[58px] shrink-0 text-[10.5px] text-faint tabular-nums">
                    {line.at}
                  </span>
                  <span
                    className={cn(
                      "w-[28px] shrink-0 text-[10px] font-semibold tracking-[0.04em]",
                      TAG_COLOR[line.level] ?? "text-faint",
                    )}
                  >
                    {TAG[line.level] ?? "INF"}
                  </span>
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate text-[11px]",
                      line.level === 3 ? "text-err/90" : "text-muted-foreground",
                    )}
                  >
                    {line.text}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
