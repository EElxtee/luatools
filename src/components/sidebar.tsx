import { RotateCw, Settings2 } from "lucide-react";
import { useState } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useApp, type Page } from "@/lib/app-context";
import { GROUPS, PAGES } from "@/lib/nav";
import { cn } from "@/lib/utils";

// The rail collapses to a 64 px icon strip and widens on hover. The inner
// column keeps its 216 px width so the labels never reflow mid-animation —
// they fade in while the aside grows over them.
const LABEL =
  "whitespace-nowrap opacity-0 transition-opacity duration-200 group-hover/sidebar:opacity-100";
const ICON_COLUMN =
  "flex w-11 shrink-0 items-center justify-center transition-[width] duration-300 group-hover/sidebar:w-[22px]";

function NavItem({ page, badge }: { page: Page; badge?: number }) {
  const { page: current, go, t } = useApp();
  const { label, icon: Icon } = PAGES[page];
  const active = current === page;

  return (
    <button
      type="button"
      onClick={() => go(page)}
      title={t(label)}
      className={cn(
        "group relative flex h-[34px] w-full items-center rounded-md text-[12.5px] transition-colors duration-150",
        active
          ? "nav-active bg-accent text-foreground"
          : "text-muted-foreground hover:bg-accent/55 hover:text-foreground/90",
      )}
    >
      <span
        className={cn(
          "absolute left-0 h-[14px] w-[2.5px] rounded-r-full bg-primary transition-opacity duration-150",
          active ? "opacity-100" : "opacity-0",
        )}
      />
      <span className={ICON_COLUMN}>
        <Icon
          className={cn(
            "size-[15px] shrink-0",
            active ? "text-primary" : "text-faint group-hover:text-muted-foreground",
          )}
          strokeWidth={active ? 2.1 : 1.9}
        />
      </span>
      <span className={cn("truncate", LABEL, active && "font-medium")}>
        {t(label)}
      </span>
      {badge !== undefined && badge > 0 ? (
        <span
          className={cn(
            "mr-2.5 ml-auto rounded-[5px] bg-primary/15 px-1.5 py-px font-mono text-[10.5px] leading-[15px] text-primary",
            LABEL,
          )}
        >
          {badge}
        </span>
      ) : null}
    </button>
  );
}

/** The Steam row at the foot of the rail. Collapsed it is a single square
    button; on hover the rail widens and the label plus the live state slide
    in over it. */
function SteamControl() {
  const { snap, act, t } = useApp();
  const [busy, setBusy] = useState(false);

  async function restart() {
    setBusy(true);
    await act("restart_steam");
    setBusy(false);
  }

  const state = snap.steamAvailable
    ? snap.steamRunning
      ? t("in esecuzione")
      : t("chiuso")
    : t("non trovato");

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          title={t("Riavvia Steam")}
          disabled={!snap.steamAvailable || busy}
          onClick={() => void restart()}
          className={cn(
            "group/steam relative flex w-full items-center gap-2.5 overflow-hidden rounded-lg border border-transparent p-1.5 text-left",
            "transition-colors duration-150 group-hover/sidebar:border-border/80 group-hover/sidebar:bg-surface-2/45",
            "hover:border-primary/40 hover:bg-surface-2/75",
            "disabled:pointer-events-none disabled:opacity-45",
          )}
        >
          <span className="absolute inset-0 -translate-x-full bg-[linear-gradient(110deg,transparent_30%,rgba(255,255,255,0.06)_50%,transparent_70%)] transition-transform duration-700 group-hover/steam:translate-x-full" />
          <span className="relative flex size-[30px] shrink-0 items-center justify-center rounded-md bg-primary/12 ring-1 ring-primary/20">
            <RotateCw
              className={cn("size-[14px] text-primary", busy && "animate-spin")}
              strokeWidth={2}
            />
          </span>
          <span className={cn("relative min-w-0 flex-1", LABEL)}>
            <span className="block truncate text-[11.5px] font-semibold text-foreground/90">
              {busy ? t("Riavvio…") : t("Riavvia Steam")}
            </span>
            <span className="mt-px flex items-center gap-1.5 font-mono text-[10px] text-faint">
              <span
                className={cn(
                  "size-[4px] rounded-full",
                  snap.steamRunning
                    ? "bg-ok shadow-[0_0_5px_var(--ok)]"
                    : "bg-faint",
                )}
              />
              {state}
            </span>
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">
        {t("Chiude Steam e lo riapre per ricaricare plugin e dimensioni dei depot")}
      </TooltipContent>
    </Tooltip>
  );
}

export function Sidebar() {
  const { snap, page, go, t } = useApp();
  const running = snap.downloads.filter(
    (d) => d.phaseKind === 0 || d.phaseKind === 1,
  ).length;

  return (
    <aside className="group/sidebar flex w-[64px] shrink-0 flex-col overflow-hidden border-r border-border/80 bg-sidebar/40 backdrop-blur-2xl transition-[width] duration-300 ease-out hover:w-[216px]">
      <div className="flex w-[216px] flex-1 flex-col">
        <nav className="flex flex-1 flex-col gap-5 px-2.5 pt-3.5">
          {GROUPS.map((group) => (
            <div key={group.title} className="flex flex-col gap-0.5">
              <span
                className={cn(
                  "px-2.5 pb-1.5 text-[10px] font-semibold tracking-[0.12em] text-faint uppercase",
                  LABEL,
                )}
              >
                {t(group.title)}
              </span>
              {group.pages.map((item) => (
                <NavItem
                  key={item}
                  page={item}
                  badge={item === "downloads" ? running : undefined}
                />
              ))}
            </div>
          ))}
        </nav>

        <div className="px-2.5 pb-2">
          <SteamControl />
        </div>

        <div className="px-2.5 pb-2.5">
          <div className="mb-2 h-px bg-border" />
          <button
            type="button"
            onClick={() => go("settings")}
            title={t("Impostazioni")}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-lg border border-transparent text-left transition-colors duration-150",
              page === "settings"
                ? "border-border bg-accent"
                : "hover:border-border/70 hover:bg-accent/45",
            )}
          >
            <span className="flex py-2 pl-1.5 transition-[padding] duration-300 group-hover/sidebar:pl-2">
              <span className="flex size-[26px] items-center justify-center rounded-md bg-primary/12 ring-1 ring-primary/20">
                <Settings2 className="size-[13px] text-primary" strokeWidth={2} />
              </span>
            </span>
            <span className={cn("min-w-0 flex-1 py-2", LABEL)}>
              <span className="block truncate text-[12px] font-medium text-foreground/90">
                {t("Impostazioni")}
              </span>
              <span className="block truncate font-mono text-[10.5px] text-faint">
                v{snap.version || "2.2.0"}
              </span>
            </span>
          </button>
        </div>

        <div
          className={cn(
            "border-t border-border px-3.5 py-2.5",
            LABEL,
          )}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center gap-2 text-[11px] text-faint">
                <span
                  className={cn(
                    "size-[5px] rounded-full",
                    snap.plugin.installed ? "bg-ok" : "bg-faint",
                  )}
                />
                <span className="truncate">
                  {snap.plugin.installed
                    ? t("Plugin v{v}", { v: snap.plugin.version || "?" })
                    : t("Plugin assente")}
                </span>
              </div>
            </TooltipTrigger>
            <TooltipContent side="right">
              {snap.plugin.installed
                ? t("Bundle installato nella cartella Steam")
                : t("Installa il plugin dalla pagina Strumenti")}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
    </aside>
  );
}
