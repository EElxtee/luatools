import { LanguageGate } from "@/components/language-gate";
import { Splash } from "@/components/splash";
import { TopStrip } from "@/components/top-strip";
import { UpdatePrompt } from "@/components/update-prompt";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppProvider, useApp } from "@/lib/app-context";
import { appearanceUrl } from "@/lib/api";
import { useEffect, useState } from "react";
import { DownloadsPage } from "@/pages/downloads";
import { DenuvoPage } from "@/pages/denuvo";
import { LibraryPage } from "@/pages/library";
import { LogsPage } from "@/pages/logs";
import { OverviewPage } from "@/pages/overview";
import { SettingsPage } from "@/pages/settings";
import { StorePage } from "@/pages/store";
import { ToolsPage } from "@/pages/tools";

/** Writes the cosmetic settings straight onto the document: the CSS reads
    `--primary` and the two data attributes, so no component has to know. */
function useChrome() {
  const { snap } = useApp();
  const { accent, animations, glass, lang } = snap.settings;

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--primary", accent);
    root.style.setProperty("--ring", accent);
    root.style.setProperty("--sidebar-primary", accent);
    root.dataset.motion = animations ? "on" : "off";
    root.dataset.glass = glass ? "on" : "off";
    root.lang = lang;
  }, [accent, animations, glass, lang]);
}

/** Full-window wallpaper behind the chrome. The scrim keeps text readable and
    the image drifts a few pixels against the cursor. */
function Wallpaper({ version }: { version: number }) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  useEffect(() => {
    let frame = 0;
    const onMove = (event: MouseEvent) => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        setOffset({
          x: (event.clientX / window.innerWidth - 0.5) * -14,
          y: (event.clientY / window.innerHeight - 0.5) * -10,
        });
      });
    };
    window.addEventListener("mousemove", onMove);
    return () => {
      window.removeEventListener("mousemove", onMove);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className="absolute inset-0 overflow-hidden">
      <img
        src={appearanceUrl("wallpaper", version)}
        alt=""
        className="size-full scale-[1.05] object-cover will-change-transform"
        style={{
          transform: `translate3d(${offset.x.toFixed(1)}px, ${offset.y.toFixed(1)}px, 0) scale(1.05)`,
          transition: "transform 380ms cubic-bezier(0.22, 0.61, 0.36, 1)",
        }}
      />
      <div className="absolute inset-0 bg-background/88" />
    </div>
  );
}

/** Plain matte backdrop: solid graphite canvas, optional dimmed wallpaper. */
function Backdrop() {
  const { snap } = useApp();
  return (
    <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden bg-background">
      {snap.appearance.wallpaper ? (
        <Wallpaper version={snap.appearance.version} />
      ) : null}
    </div>
  );
}

function Page() {
  const { page } = useApp();

  switch (page) {
    case "library":
      return <LibraryPage />;
    case "store":
      return <StorePage />;
    case "downloads":
      return <DownloadsPage />;
    case "denuvo":
      return <DenuvoPage />;
    case "tools":
      return <ToolsPage />;
    case "logs":
      return <LogsPage />;
    case "settings":
      return <SettingsPage />;
    default:
      return <OverviewPage />;
  }
}

function Shell() {
  useChrome();
  const { page, snap } = useApp();

  return (
    <TooltipProvider delayDuration={400}>
      <div className="app-shell relative isolate flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
        <Backdrop />
        <TopStrip />
        <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
          {/* Keyed on the page so every switch replays the entrance. */}
          <div key={page} className="page-enter h-full">
            <Page />
          </div>
        </main>
      </div>
      <Splash ready={snap.version !== ""} />
      <LanguageGate />
      <UpdatePrompt />
    </TooltipProvider>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
