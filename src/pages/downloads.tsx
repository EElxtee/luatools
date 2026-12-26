import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download as DownloadIcon,
  Inbox,
  RefreshCw,
  X,
} from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { PageHeader, SectionHeading } from "@/components/page-header";
import { ToneBadge } from "@/components/tone-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { useApp } from "@/lib/app-context";
import type { Download } from "@/lib/api";
import { count, localize } from "@/lib/i18n";
import { cn } from "@/lib/utils";

function Row({ item }: { item: Download }) {
  const { act, t, lang } = useApp();
  const failed = item.phaseKind === 3;
  const done = item.phaseKind === 2;
  const queued = item.phaseKind === 1;

  return (
    <div className="flex items-center gap-3.5 px-4 py-3 transition-colors duration-150 hover:bg-surface-2/50">
      <span
        className={cn(
          "flex size-[30px] shrink-0 items-center justify-center rounded-md border",
          failed
            ? "border-err/25 bg-err/10"
            : done
              ? "border-ok/25 bg-ok/10"
              : queued
                ? "border-border bg-surface-2"
                : "border-primary/25 bg-primary/10",
        )}
      >
        {failed ? (
          <AlertTriangle className="size-[13px] text-err" />
        ) : done ? (
          <CheckCircle2 className="size-[13px] text-ok" />
        ) : queued ? (
          <Clock className="size-[13px] text-muted-foreground" />
        ) : (
          <DownloadIcon className="size-[13px] text-primary" />
        )}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-[12.5px] font-medium text-foreground">
            {item.title}
          </span>
          <ToneBadge
            label={localize(lang, item.phase)}
            tone={failed ? 3 : done ? 1 : queued ? 0 : 4}
          />
          <span className="truncate font-mono text-[10.5px] text-faint">
            {item.appid}
          </span>
        </div>

        {!queued ? (
          <div className="mt-2 flex items-center gap-2.5">
            <Progress
              value={Math.round(item.progress * 100)}
              className={cn(
                "h-[3px] max-w-[280px] bg-surface-3",
                item.phaseKind === 0 && "progress-live",
                failed && "[&>*]:bg-err",
                done && "[&>*]:bg-ok",
                !failed && !done && "[&>*]:bg-primary",
              )}
            />
            <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
              {Math.round(item.progress * 100)}%
            </span>
            {item.size ? (
              <span className="font-mono text-[10.5px] text-faint">{item.size}</span>
            ) : null}
            {item.source ? (
              <span className="truncate text-[10.5px] text-faint">
                {item.source}
              </span>
            ) : null}
          </div>
        ) : item.source ? (
          <div className="mt-1 truncate text-[10.5px] text-faint">
            {item.source}
          </div>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {item.canRetry ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-[11.5px] text-muted-foreground hover:text-foreground"
            onClick={() => void act("retry_job", { appid: item.appid })}
          >
            <RefreshCw className="size-[12px]" /> {t("Riprova")}
          </Button>
        ) : null}
        {item.canStop ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-[11.5px] text-muted-foreground hover:text-foreground"
            onClick={() => void act("cancel_job", { appid: item.appid })}
          >
            <X className="size-[12px]" />
            {item.phaseKind === 0 ? t("Annulla") : t("Rimuovi")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function Group({
  title,
  hint,
  items,
}: {
  title: string;
  hint: string;
  items: Download[];
}) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-2.5">
      <SectionHeading title={title} hint={hint} />
      <Card className="list-divided gap-0 overflow-hidden py-0">
        {items.map((item) => (
          <Row key={item.appid} item={item} />
        ))}
      </Card>
    </div>
  );
}

export function DownloadsPage() {
  const { snap, t, lang } = useApp();

  const active = snap.downloads.filter((item) => item.phaseKind === 0);
  const queued = snap.downloads.filter((item) => item.phaseKind === 1);
  const done = snap.downloads.filter((item) => item.phaseKind === 2);
  const failed = snap.downloads.filter((item) => item.phaseKind === 3);

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-6 pt-5 pb-8">
        <PageHeader
          eyebrow={t("Trasferimenti")}
          title={t("Download")}
          subtitle={
            snap.downloads.length === 0
              ? t("Nessuna operazione in corso")
              : `${count(
                  lang,
                  snap.downloads.length,
                  "operazione",
                  "operazioni",
                  "transfer",
                  "transfers",
                )}${
                  active.length > 0
                    ? ` · ${t("{n} in corso", { n: active.length })}`
                    : ""
                }`
          }
        />

        {snap.downloads.length === 0 ? (
          <Card className="h-[320px] gap-0 overflow-hidden p-0">
            <EmptyState
              icon={Inbox}
              title={t("Nessun download")}
              body={t(
                "Aggiungi un gioco dalla libreria: il trasferimento della lua compare qui con stato e avanzamento.",
              )}
            />
          </Card>
        ) : (
          <div className="stagger flex flex-col gap-6">
            <Group
              title={t("In corso")}
              hint={active.length ? t("{n} attivi", { n: active.length }) : ""}
              items={active}
            />
            <Group
              title={t("In coda")}
              hint={t("in attesa di slot")}
              items={queued}
            />
            <Group
              title={t("Completati")}
              hint={t("{n} totali", { n: done.length })}
              items={done}
            />
            <Group
              title={t("Non riusciti")}
              hint={failed.length ? t("riprova o annulla") : ""}
              items={failed}
            />
          </div>
        )}
      </div>
    </div>
  );
}
