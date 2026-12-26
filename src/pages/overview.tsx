import {
  Activity,
  ChevronRight,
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
import { useApp } from "@/lib/app-context";
import { localize } from "@/lib/i18n";
import { PAGES } from "@/lib/nav";
import { cn } from "@/lib/utils";

const SHORTCUTS = ["library", "store", "denuvo", "tools"] as const;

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
    <div className="flex flex-col">
      {snap.logs
        .slice(-8)
        .reverse()
        .map((line, index) => (
          <div
            key={`${line.at}-${index}`}
            className="flex h-[38px] items-center gap-3 rounded-lg px-2 transition-colors duration-150 hover:bg-white/[0.03]"
          >
            <span
              className={cn(
                "size-[6px] shrink-0 rounded-full",
                line.level === 1
                  ? "bg-ok"
                  : line.level === 3
                    ? "bg-err"
                    : "bg-faint",
              )}
            />
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-[11.5px]",
                line.level === 3 ? "text-err/90" : "text-muted-foreground",
              )}
            >
              {line.text}
            </span>
            <span className="w-[44px] shrink-0 text-right font-mono text-[10px] text-faint tabular-nums">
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
  const recent = useMemo(() => snap.apps.slice(0, 3), [snap.apps]);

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
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4 px-6 pt-5 pb-8">
        <PageHeader
          eyebrow={t("Cruscotto")}
          title={t("Panoramica")}
          subtitle={t("Steam, plugin e libreria in un unico posto.")}
          actions={
            <>
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-[12px]"
                onClick={() => void act("refresh_all")}
              >
                <RefreshCw className="size-[13px]" /> {t("Aggiorna")}
              </Button>
              <Button
                size="sm"
                className="h-8 gap-1.5 text-[12px]"
                onClick={() => setAdding(true)}
              >
                <Plus className="size-[13px]" /> {t("Aggiungi gioco")}
              </Button>
            </>
          }
        />

        <div className="stat-strip stagger">
          {stats.map((stat) => (
            <StatCard key={stat.label} {...stat} />
          ))}
        </div>

        <div className="grid grid-cols-12 gap-4">
          <section className="panel col-span-12 flex flex-col gap-3 p-4 lg:col-span-8">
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
              <EmptyState
                icon={Download}
                title={t("Ancora niente qui")}
                body={t(
                  "Aggiungi un gioco con il suo AppID: lo trovi nella libreria e sulla pagina Steam.",
                )}
                action={t("Aggiungi gioco")}
                onAction={() => setAdding(true)}
              />
            ) : (
              <div className="stagger grid grid-cols-2 gap-4 sm:grid-cols-3">
                {recent.map((game) => (
                  <GameCard
                    key={game.appid}
                    game={game}
                    version={snap.coverVersion}
                  />
                ))}
              </div>
            )}
          </section>

          <aside className="panel col-span-12 flex min-h-[240px] flex-col gap-3 p-4 lg:col-span-4">
            <SectionHeading
              title={t("Attività recente")}
              action={snap.logs.length > 0 ? t("Log completi") : undefined}
              onAction={() => go("logs")}
            />
            <div className="min-h-0 flex-1 overflow-y-auto">
              <ActivityFeed />
            </div>
          </aside>
        </div>

        <div className="grid grid-cols-12 gap-4">
          <section className="panel col-span-12 flex items-center gap-4 px-5 py-4 lg:col-span-8">
              <span
                className={cn(
                  "flex size-[42px] shrink-0 items-center justify-center rounded-xl border",
                  snap.overlayOk
                    ? "border-ok/30 bg-ok/10 text-ok"
                    : "border-primary/30 bg-primary/10 text-primary",
                )}
              >
                <Zap
                  className={cn(
                    "size-[18px]",
                    snap.overlayOk ? "text-ok" : "text-primary",
                  )}
                  strokeWidth={1.9}
                />
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-semibold text-foreground">
                    {t("Overlay su Steam")}
                  </span>
                  <ToneBadge
                    label={snap.overlayOk ? t("Attivo") : t("In attesa")}
                    tone={snap.overlayOk ? 1 : 2}
                    dot
                  />
                  <ToneBadge
                    label={
                      snap.plugin.installed
                        ? t("Plugin v{v}", { v: snap.plugin.version || "?" })
                        : t("Plugin assente")
                    }
                    tone={snap.plugin.installed ? 4 : 0}
                    dot
                  />
                </div>
                <p className="mt-1 truncate text-[11.5px] text-muted-foreground">
                  {localize(lang, snap.overlayText)}
                </p>
              </div>

              <Button
                variant="outline"
                size="sm"
                className="h-8 shrink-0 gap-1.5 text-[12px]"
                onClick={() => go("tools")}
              >
                <FolderOpen className="size-[13px]" /> {t("Dettagli")}
              </Button>
              <Button
                size="sm"
                className="h-8 shrink-0 gap-1.5 text-[12px]"
                onClick={() => void act("inject_overlay")}
              >
                <Zap className="size-[13px]" /> {t("Inietta overlay")}
              </Button>
          </section>

          <section className="panel col-span-12 flex flex-col gap-3 p-4 lg:col-span-4">
            <SectionHeading title={t("Accesso rapido")} />
            <div className="grid grid-cols-2 gap-2">
              {SHORTCUTS.map((id) => {
                const page = PAGES[id];
                const Icon = page.icon;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => go(id)}
                    className="group flex cursor-pointer items-center gap-2.5 rounded-[10px] border border-border bg-surface-2/60 px-2.5 py-2 text-left transition-colors duration-150 hover:border-primary/40 hover:bg-surface-3"
                  >
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors duration-150 group-hover:border-primary/30 group-hover:text-primary">
                      <Icon className="size-[14px]" strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-foreground">
                      {t(page.label)}
                    </span>
                    <ChevronRight className="size-[13px] shrink-0 text-faint transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-foreground" />
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      <AddGameDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
}
