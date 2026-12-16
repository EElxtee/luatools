import { Minus, Square, X } from "lucide-react";

import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useApp } from "@/lib/app-context";
import { appearanceUrl } from "@/lib/api";
import { PAGES } from "@/lib/nav";
import { cn } from "@/lib/utils";

function StatusPill({
  label,
  detail,
  tone,
}: {
  label: string;
  detail: string;
  tone: "ok" | "off" | "warn";
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="flex h-[24px] items-center gap-1.5 rounded-md border border-border/80 bg-surface-2/60 px-2">
          <span
            className={cn(
              "size-[5px] rounded-full",
              tone === "ok" && "bg-ok shadow-[0_0_6px_var(--ok)]",
              tone === "warn" && "bg-warn",
              tone === "off" && "bg-faint",
            )}
          />
          <span className="text-[11px] font-medium tracking-[0.01em] text-muted-foreground">
            {label}
          </span>
        </div>
      </TooltipTrigger>
      <TooltipContent side="bottom">{detail}</TooltipContent>
    </Tooltip>
  );
}

function WindowButton({
  onClick,
  children,
  danger,
  label,
}: {
  onClick: () => void;
  children: React.ReactNode;
  danger?: boolean;
  label: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onClick={onClick}
          className={cn(
            "flex h-[30px] w-[38px] items-center justify-center rounded-md text-muted-foreground transition-colors duration-150",
            danger
              ? "hover:bg-err hover:text-white"
              : "hover:bg-accent hover:text-foreground",
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

export function TitleBar() {
  const { snap, page, act, t } = useApp();
  const logo = snap.appearance.logo
    ? appearanceUrl("logo", snap.appearance.version)
    : "/logo.png";

  return (
    <header
      data-tauri-drag-region
      className="relative flex h-[46px] shrink-0 items-center gap-3 border-b border-border/80 bg-sidebar/45 pr-2 pl-3.5 backdrop-blur-xl"
    >
      <span className="pointer-events-none absolute inset-x-0 -bottom-px h-px bg-gradient-to-r from-transparent via-primary/45 to-transparent" />
      <div className="flex items-center gap-2.5" data-tauri-drag-region>
        <img
          src={logo}
          alt=""
          data-tauri-drag-region
          data-boot-logo
          className="size-[22px] rounded-[6px] object-contain ring-1 ring-white/10 shadow-[0_8px_18px_-12px_var(--primary)]"
        />
        <span
          data-tauri-drag-region
          className="text-[13px] font-semibold tracking-[-0.01em] text-foreground"
        >
          LuaTools
        </span>
      </div>

      <Separator orientation="vertical" className="!h-4" />

      <div
        className="flex min-w-0 items-center gap-1.5 text-[12px]"
        data-tauri-drag-region
      >
        <span className="truncate font-medium text-foreground/85">
          {t(PAGES[page].label)}
        </span>
      </div>

      <div className="flex-1" data-tauri-drag-region />

      <StatusPill
        label={`API :${snap.port}`}
        detail={
          snap.apiOnline
            ? t("Endpoint locale attivo su 127.0.0.1:{port}", { port: snap.port })
            : t("Endpoint locale non raggiungibile")
        }
        tone={snap.apiOnline ? "ok" : "off"}
      />
      <StatusPill
        label="Steam"
        detail={
          snap.steamAvailable
            ? `${snap.steamRunning ? t("In esecuzione") : t("Chiuso")} · ${snap.steamRoot}`
            : t("Percorso Steam non impostato")
        }
        tone={snap.steamAvailable ? (snap.steamRunning ? "ok" : "warn") : "off"}
      />

      <Separator orientation="vertical" className="!h-4" />

      <div className="flex items-center gap-0.5">
        <WindowButton
          label={t("Riduci a icona")}
          onClick={() => void act("window_minimize")}
        >
          <Minus className="size-[15px]" strokeWidth={2} />
        </WindowButton>
        <WindowButton
          label={t("Ingrandisci")}
          onClick={() => void act("window_maximize")}
        >
          <Square className="size-[11px]" strokeWidth={2} />
        </WindowButton>
        <WindowButton
          label={t("Chiudi")}
          danger
          onClick={() => void act("window_close")}
        >
          <X className="size-[15px]" strokeWidth={2} />
        </WindowButton>
      </div>
    </header>
  );
}
