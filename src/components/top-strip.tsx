import { Minus, Settings2, Square, X } from "lucide-react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useApp, type Page } from "@/lib/app-context";
import { appearanceUrl } from "@/lib/api";
import { PAGES } from "@/lib/nav";
import { cn } from "@/lib/utils";

const NAV_PAGES: Page[] = [
  "overview",
  "library",
  "store",
  "downloads",
  "denuvo",
  "tools",
  "logs",
];

function NavTab({ page }: { page: Page }) {
  const { page: current, go, t, snap } = useApp();
  const { label, icon: Icon } = PAGES[page];
  const active = current === page;
  const running =
    page === "downloads"
      ? snap.downloads.filter((d) => d.phaseKind === 0 || d.phaseKind === 1).length
      : 0;

  return (
    <button
      type="button"
      onClick={() => go(page)}
      data-active={active}
      aria-current={active ? "page" : undefined}
      className="nav-tab"
    >
      <Icon
        className={cn(
          "size-[14px] shrink-0",
          active ? "text-primary" : "text-faint",
        )}
        strokeWidth={1.9}
      />
      <span>{t(label)}</span>
      {running > 0 ? (
        <span className="flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-primary px-1 font-mono text-[9.5px] leading-none font-semibold text-primary-foreground tabular-nums">
          {running}
        </span>
      ) : null}
    </button>
  );
}

function LiveLed({
  label,
  tone,
  detail,
}: {
  label: string;
  tone: "ok" | "warn" | "off";
  detail: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="flex h-full cursor-default items-center gap-1.5 px-2">
          <span
            className={cn(
              "size-[6px] rounded-full",
              tone === "ok" && "bg-ok",
              tone === "warn" && "bg-warn",
              tone === "off" && "bg-faint",
            )}
          />
          <span className="hidden font-mono text-[9.5px] tracking-[0.08em] text-muted-foreground uppercase xl:inline">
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
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      data-danger={danger ? "true" : undefined}
      className="app-bar-btn w-[44px]"
    >
      {children}
    </button>
  );
}

/** Unified top app bar: brand, horizontal page navigation, live status,
    settings shortcut and window controls. */
export function TopStrip() {
  const { snap, page, go, act, t } = useApp();
  const logo = snap.appearance.logo
    ? appearanceUrl("logo", snap.appearance.version)
    : "/logo.png";
  const settingsActive = page === "settings";

  return (
    <header
      data-tauri-drag-region
      className="app-bar relative z-20 flex h-[48px] shrink-0 items-stretch"
    >
      <button
        type="button"
        onClick={() => go("overview")}
        className="flex shrink-0 cursor-pointer items-center gap-2 border-0 bg-transparent pr-4 pl-3.5 transition-colors duration-150 hover:bg-white/[0.04]"
      >
        <img
          src={logo}
          alt=""
          data-boot-logo
          draggable={false}
          className="size-[22px] object-contain"
        />
        <span className="text-[13.5px] font-semibold tracking-[-0.01em] text-foreground">
          LuaTools
        </span>
      </button>

      <span className="my-2.5 w-px bg-border" />

      <nav
        aria-label={t("Navigazione")}
        className="flex min-w-0 items-stretch gap-0.5 overflow-hidden"
      >
        {NAV_PAGES.map((item) => (
          <NavTab key={item} page={item} />
        ))}
      </nav>

      <div className="min-w-2 flex-1" data-tauri-drag-region />

      <div className="flex shrink-0 items-stretch border-l border-border">
        <LiveLed
          label={`API :${snap.port}`}
          detail={
            snap.apiOnline
              ? t("Endpoint locale attivo su 127.0.0.1:{port}", { port: snap.port })
              : t("Endpoint locale non raggiungibile")
          }
          tone={snap.apiOnline ? "ok" : "off"}
        />
        <LiveLed
          label="Steam"
          detail={
            snap.steamAvailable
              ? `${snap.steamRunning ? t("In esecuzione") : t("Chiuso")} · ${snap.steamRoot}`
              : t("Percorso Steam non impostato")
          }
          tone={snap.steamAvailable ? (snap.steamRunning ? "ok" : "warn") : "off"}
        />
      </div>

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => go("settings")}
            aria-label={t("Impostazioni")}
            aria-current={settingsActive ? "page" : undefined}
            className={cn(
              "app-bar-btn relative w-[42px] shrink-0 border-l border-border",
              settingsActive && "bg-white/[0.06] text-foreground",
            )}
          >
            <Settings2 className="size-[16px]" strokeWidth={1.9} />
            {settingsActive ? (
              <span className="absolute inset-x-2.5 bottom-0 h-[2px] rounded-t bg-primary" />
            ) : null}
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{t("Impostazioni")}</TooltipContent>
      </Tooltip>

      <div className="flex shrink-0 items-stretch border-l border-border">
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
          <Square className="size-[10px]" strokeWidth={2} />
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
