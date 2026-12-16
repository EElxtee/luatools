import {
  Copy,
  FileUp,
  FolderOpen,
  Package,
  Power,
  RefreshCw,
  Server,
  Sparkles,
  Trash2,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";

import { PageHeader, SectionHeading } from "@/components/page-header";
import { ToneBadge } from "@/components/tone-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { useApp } from "@/lib/app-context";
import type { Snapshot } from "@/lib/api";
import { cn } from "@/lib/utils";

type T = (text: string, vars?: Record<string, string | number>) => string;

type Row = {
  id: string;
  title: string;
  description: string;
  icon: LucideIcon;
  action: string;
  ready: boolean;
  status: string;
  tone: number;
};

function buildRows(snap: Snapshot, t: T): { title: string; rows: Row[] }[] {
  const hasRoot = snap.steamAvailable;

  return [
    {
      title: t("Manutenzione"),
      rows: [
        {
          id: "repair-manifests",
          title: t("Ripara dimensioni"),
          description: t("Rimette i manifest nei lua e riavvia Steam."),
          icon: Wrench,
          action: t("Ripara"),
          ready: hasRoot,
          status: "",
          tone: 0,
        },
        {
          id: "refresh-all",
          title: t("Sincronizza libreria"),
          description: t("Rilegge gli appmanifest di ogni libreria Steam."),
          icon: RefreshCw,
          action: t("Sincronizza"),
          ready: hasRoot,
          status: t("{n} giochi", { n: snap.apps.length }),
          tone: 0,
        },
        {
          id: "clear-covers",
          title: t("Ricarica copertine"),
          description: t("Svuota la cache delle immagini e la ricostruisce."),
          icon: Trash2,
          action: t("Ricarica"),
          ready: true,
          status: "",
          tone: 0,
        },
        {
          id: "open-data",
          title: t("Cartella dati"),
          description: t("Log, impostazioni e bundle del plugin locale."),
          icon: FolderOpen,
          action: t("Apri"),
          ready: true,
          status: "",
          tone: 0,
        },
      ],
    },
    {
      title: t("Plugin"),
      rows: [
        {
          id: "install-plugin",
          title: t("Installa plugin"),
          description: t("Copia il bundle nella cartella di Steam e nel Millennium."),
          icon: Package,
          action: snap.plugin.installed ? t("Reinstalla") : t("Installa"),
          ready: hasRoot,
          status: snap.plugin.installed ? t("Installato") : t("Assente"),
          tone: snap.plugin.installed ? 1 : 2,
        },
        {
          id: "check-updates",
          title: t("Verifica aggiornamenti"),
          description: t("Confronta il bundle locale con il repository remoto."),
          icon: Sparkles,
          action: t("Controlla"),
          ready: true,
          status: snap.plugin.checkedRemote
            ? snap.plugin.upToDate
              ? t("Aggiornato")
              : snap.plugin.remoteVersion
                ? t("v{v}", { v: snap.plugin.remoteVersion })
                : t("Da aggiornare")
            : t("Mai controllato"),
          tone: snap.plugin.checkedRemote && snap.plugin.upToDate ? 1 : 0,
        },
        {
          id: "open-plugin",
          title: t("Cartella plugin"),
          description: t("Apre su disco il bundle che l'app ha installato."),
          icon: FolderOpen,
          action: t("Apri"),
          ready: true,
          status: "",
          tone: 0,
        },
      ],
    },
    {
      title: t("Sistema"),
      rows: [
        {
          id: "inject",
          title: t("Inietta overlay"),
          description: t("Aggancia la barra LuaTools alla pagina Steam via CEF."),
          icon: Zap,
          action: t("Inietta"),
          ready: hasRoot && snap.steamRunning,
          status: snap.overlayOk ? t("Agganciato") : t("In attesa"),
          tone: snap.overlayOk ? 1 : 2,
        },
        {
          id: "restart-steam",
          title: t("Riavvia Steam"),
          description: t("Chiude Steam e lo riapre per ricaricare il plugin."),
          icon: Power,
          action: t("Riavvia"),
          ready: hasRoot,
          status: snap.steamRunning ? t("In esecuzione") : t("Chiuso"),
          tone: snap.steamRunning ? 1 : 0,
        },
        {
          id: "copy-api",
          title: t("Copia indirizzo API"),
          description: t("L'endpoint locale che il frontend Steam interroga."),
          icon: Copy,
          action: t("Copia"),
          ready: true,
          status: `:${snap.port} ${snap.apiOnline ? "online" : "offline"}`,
          tone: snap.apiOnline ? 1 : 3,
        },
      ],
    },
  ];
}

function ToolRow({ row }: { row: Row }) {
  const { act } = useApp();
  const Icon = row.icon;

  return (
    <div className="flex items-center gap-3 rounded-lg border border-border/90 bg-card px-3 py-2.5 transition-colors duration-150 hover:border-border">
      <span className="flex size-[26px] shrink-0 items-center justify-center rounded-md bg-surface-3/80">
        <Icon className="size-[13px] text-muted-foreground" strokeWidth={1.9} />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-[12.5px] font-semibold text-foreground">
            {row.title}
          </span>
          <ToneBadge label={row.status} tone={row.tone} />
        </div>
        <p className="mt-0.5 truncate text-[11.5px] text-faint">{row.description}</p>
      </div>

      <Button
        variant="outline"
        size="sm"
        disabled={!row.ready}
        onClick={() => void act("run_tool", { id: row.id })}
        className="h-7 shrink-0 border-border bg-surface-2 px-2.5 text-[11.5px] disabled:opacity-40"
      >
        {row.action}
      </Button>
    </div>
  );
}

export function ToolsPage() {
  const { snap, t, act, toast } = useApp();
  const [hover, setHover] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restart, setRestart] = useState(true);
  const rows = buildRows(snap, t);

  const runImport = useCallback(
    async (paths: string[]) => {
      setBusy(true);
      try {
        const ok = await act("import_luas", { paths, restart });
        if (ok) toast(t("Importate. Steam riparte con i giochi nuovi."), 2);
      } finally {
        setBusy(false);
      }
    },
    [act, restart, t, toast],
  );

  // Tauri delivers file drops as paths, not as browser File objects: the
  // webview never sees the bytes, the backend reads them.
  useEffect(() => {
    let live = true;
    let off: (() => void) | undefined;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        const payload = event.payload;
        if (payload.type === "over" || payload.type === "enter") {
          setHover(true);
          return;
        }
        if (payload.type === "leave") {
          setHover(false);
          return;
        }
        if (payload.type !== "drop") return;
        setHover(false);
        const luas = payload.paths.filter((path) => path.toLowerCase().endsWith(".lua"));
        if (luas.length === 0) {
          toast(t("Trascina solo file .lua"), 3);
          return;
        }
        void runImport(luas);
      })
      .then((un) => {
        if (live) off = un;
        else un();
      });
    return () => {
      live = false;
      off?.();
    };
  }, [runImport, t, toast]);

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[980px] flex-col gap-5 px-6 pt-4 pb-6">
        <PageHeader
          eyebrow="Operations"
          title={t("Strumenti")}
          subtitle={
            snap.steamAvailable
              ? snap.steamRoot
              : t("Steam non trovato: imposta il percorso nelle impostazioni")
          }
          actions={
            <div className="flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 text-[11.5px] text-muted-foreground">
              <Server className="size-[13px] text-faint" />
              <span className="font-mono">127.0.0.1:{snap.port}</span>
            </div>
          }
        />

        <Card
          className={cn(
            "gap-0 border bg-card p-0 shadow-none transition-colors duration-150",
            hover ? "border-primary/70" : "border-border/90",
          )}
        >
          <div className="flex flex-col gap-4 p-4">
            <div className="flex items-start gap-3">
              <span className="flex size-[30px] shrink-0 items-center justify-center rounded-md bg-surface-3/80">
                <FileUp className="size-[15px] text-muted-foreground" strokeWidth={1.9} />
              </span>
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold text-foreground">
                  {t("Importa lua")}
                </div>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-faint">
                  {t(
                    "Trascina qui uno o più file .lua: l'app legge l'AppID, li mette in stplug-in e nel vault, poi riavvia Steam.",
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void runImport([])}
              className={cn(
                "flex h-[92px] w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-[12px] transition-colors duration-150",
                hover
                  ? "border-primary/70 bg-primary/[0.06] text-foreground"
                  : "border-border bg-surface-2/40 text-muted-foreground hover:border-muted-foreground/40 hover:bg-surface-2/70",
                busy && "opacity-60",
              )}
            >
              <FileUp className="size-[18px]" strokeWidth={1.8} />
              <span className="font-medium">
                {busy ? t("Importazione…") : t("Trascina i file qui, o clicca per sceglierli")}
              </span>
              <span className="text-[11px] text-faint">
                {t("Puoi selezionarne quanti vuoi in una volta")}
              </span>
            </button>

            <label className="flex items-center gap-2.5 text-[11.5px] text-muted-foreground">
              <Switch checked={restart} onCheckedChange={setRestart} />
              {t("Riavvia Steam dopo l'importazione")}
            </label>
          </div>
        </Card>

        {rows.map((group) => (
          <div key={group.title} className="flex flex-col gap-2">
            <SectionHeading title={group.title} />
            <div className="flex flex-col gap-2">
              {group.rows.map((row) => (
                <ToolRow key={row.id} row={row} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
