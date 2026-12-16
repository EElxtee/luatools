import {
  Activity,
  Download,
  FolderOpen,
  Gamepad2,
  Package,
  Plus,
  RefreshCw,
  ScrollText,
  Server,
  Zap,
} from "lucide-react";
import { useMemo, useState } from "react";

import { AddGameDialog } from "@/components/add-game-dialog";
import { EmptyState } from "@/components/empty-state";
import { GameCard } from "@/components/game-card";
import { PageHeader, SectionHeading } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { ToneBadge } from "@/components/tone-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useApp } from "@/lib/app-context";
import { localize } from "@/lib/i18n";
import { cn } from "@/lib/utils";

function ActivityFeed() {
  const { snap, t } = useApp();

  if (snap.logs.length === 0) {
    return (
      <EmptyState
        icon={Activity}
        title={t("Nessuna attività")}
        body={t("Le operazioni su plugin, overlay e libreria compaiono qui.")}
      />
    );
  }

  return (
    <div className="stagger flex flex-col">
      {snap.logs
        .slice(-7)
        .reverse()
        .map((line, index) => (
          <div
            key={`${line.at}-${index}`}
            className="flex h-[34px] items-center gap-2.5 px-3"
          >
            <span
              className={cn(
                "flex size-[14px] shrink-0 items-center justify-center rounded-full",
                line.level === 1
                  ? "bg-ok/12"
                  : line.level === 3
                    ? "bg-err/12"
                    : "bg-white/[0.05]",
              )}
            >
              <span
                className={cn(
                  "size-[5px] rounded-full",
                  line.level === 1
                    ? "bg-ok"
                    : line.level === 3
                      ? "bg-err"
                      : "bg-muted-foreground",
                )}
              />
            </span>
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-[11.5px]",
                line.level === 3 ? "text-err/85" : "text-muted-foreground",
              )}
            >
              {line.text}
            </span>
            <span className="w-[46px] shrink-0 text-right font-mono text-[10.5px] text-faint">
              {line.at}
            </span>
          </div>
        ))}
    </div>
  );
}

export function OverviewPage() {
  const { snap, act, go, t, lang } = useApp();
  const [adding, setAdding] = useState(false);

  const withLua = snap.apps.filter((app) => app.hasLua).length;
  const recent = useMemo(() => snap.apps.slice(0, 6), [snap.apps]);

  const stats = [
    {
      label: t("Giochi installati"),
      value: String(snap.apps.length),
      hint: t("{n} con script lua", { n: withLua }),
      icon: Gamepad2,
      tone: 0,
    },
    {
      label: t("Script lua"),
      value: String(withLua),
      hint: t("pronti per l'iniezione"),
      icon: ScrollText,
      tone: withLua > 0 ? 1 : 0,
    },
    {
      label: t("Plugin"),
      value: snap.plugin.installed ? t("Attivo") : t("Assente"),
      hint: snap.plugin.installed
        ? t("v{v}", { v: snap.plugin.version || "?" })
        : t("non installato"),
      icon: Package,
      tone: snap.plugin.installed ? 1 : 2,
    },
    {
      label: t("API locale"),
      value: snap.apiOnline ? "Online" : "Offline",
      hint: `127.0.0.1:${snap.port}`,
      icon: Server,
      tone: snap.apiOnline ? 1 : 3,
    },
  ];

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-5 px-6 pt-4 pb-6">
        <PageHeader
          eyebrow="Overview"
          title={t("Panoramica")}
          subtitle={t("Steam, plugin e libreria in un unico posto.")}
          actions={
            <>
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 border-border bg-surface-2 text-[12px]"
                onClick={() => void act("refresh_all")}
              >
                <RefreshCw className="size-[13px]" /> {t("Aggiorna")}
              </Button>
              <Button
                size="sm"
                className="h-8 gap-1.5 text-[12px] font-semibold"
                onClick={() => setAdding(true)}
              >
                <Plus className="size-[13px]" /> {t("Aggiungi gioco")}
              </Button>
            </>
          }
        />

        <div className="stagger grid grid-cols-4 gap-3">
          {stats.map((stat) => (
            <StatCard key={stat.label} {...stat} />
          ))}
        </div>

        <div className="grid grid-cols-[minmax(0,1.62fr)_minmax(0,1fr)] gap-5">
          <div className="flex flex-col gap-3">
            <SectionHeading
              title={t("Aggiunti di recente")}
              hint={
                snap.apps.length > 0
                  ? t("{n} in libreria", { n: snap.apps.length })
                  : ""
              }
              action={t("Apri libreria")}
              onAction={() => go("library")}
            />

            {snap.apps.length === 0 ? (
              <Card className="h-[268px] gap-0 overflow-hidden border-border/90 bg-card p-0 shadow-none">
                <EmptyState
                  icon={Download}
                  title={t("Ancora niente qui")}
                  body={t(
                    "Aggiungi un gioco con il suo AppID: lo trovi nella libreria e sulla pagina Steam.",
                  )}
                  action={t("Aggiungi gioco")}
                  onAction={() => setAdding(true)}
                />
              </Card>
            ) : (
              <div className="stagger grid grid-cols-3 gap-3.5">
                {recent.slice(0, 3).map((game) => (
                  <GameCard
                    key={game.appid}
                    game={game}
                    version={snap.coverVersion}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-3">
            <SectionHeading
              title={t("Attività recente")}
              action={snap.logs.length > 0 ? t("Log completi") : undefined}
              onAction={() => go("logs")}
            />
            <Card className="min-h-0 flex-1 gap-0 overflow-hidden border-border/90 bg-card py-1.5 shadow-none">
              <ActivityFeed />
            </Card>
          </div>
        </div>

        <Card className="gap-0 border-border/90 bg-card p-0 shadow-none">
          <div className="flex items-center gap-3.5 px-4 py-3.5">
            <span
              className={cn(
                "flex size-[36px] shrink-0 items-center justify-center rounded-lg",
                snap.overlayOk ? "bg-ok/10" : "bg-primary/10",
              )}
            >
              <Zap
                className={cn(
                  "size-[17px]",
                  snap.overlayOk ? "text-ok" : "text-primary",
                )}
                strokeWidth={2}
              />
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-[12.5px] font-semibold text-foreground">
                  {t("Overlay su Steam")}
                </span>
                <ToneBadge
                  label={snap.overlayOk ? t("Attivo") : t("In attesa")}
                  tone={snap.overlayOk ? 1 : 2}
                />
                <ToneBadge
                  label={
                    snap.plugin.installed
                      ? t("Plugin v{v}", { v: snap.plugin.version || "?" })
                      : t("Plugin assente")
                  }
                  tone={snap.plugin.installed ? 4 : 0}
                />
              </div>
              <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
                {localize(lang, snap.overlayText)}
              </p>
            </div>

            <Button
              variant="outline"
              size="sm"
              className="h-8 shrink-0 gap-1.5 border-border bg-surface-2 text-[12px]"
              onClick={() => go("tools")}
            >
              <FolderOpen className="size-[13px]" /> {t("Dettagli")}
            </Button>
            <Button
              size="sm"
              className="h-8 shrink-0 gap-1.5 text-[12px] font-semibold"
              onClick={() => void act("inject_overlay")}
            >
              <Zap className="size-[13px]" /> {t("Inietta overlay")}
            </Button>
          </div>
        </Card>
      </div>

      <AddGameDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
}
