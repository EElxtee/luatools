import { Sidebar } from "@/components/sidebar";
import { LanguageGate } from "@/components/language-gate";
import { Splash } from "@/components/splash";
import { TitleBar } from "@/components/titlebar";
import { UpdatePrompt } from "@/components/update-prompt";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppProvider, useApp } from "@/lib/app-context";
import { appearanceUrl } from "@/lib/api";
import { useEffect, useState } from "react";
import { DownloadsPage } from "@/pages/downloads";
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
    is what the translucent sidebar actually blurs. The image drifts a few
    pixels against the cursor — a parallax that never shows an edge because the
    picture is scaled up slightly. */
function Wallpaper({ version }: { version: number }) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  useEffect(() => {
    let frame = 0;
    const onMove = (event: MouseEvent) => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        setOffset({
          x: (event.clientX / window.innerWidth - 0.5) * -18,
          y: (event.clientY / window.innerHeight - 0.5) * -12,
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
      <div className="absolute inset-0 bg-background/58" />
    </div>
  );
}

/** Two slow colour fields behind everything. They give the flat dark surface a
    sense of depth and pick up the accent colour, so the whole app warms up
    when the accent changes. */
function Backdrop() {
  const { snap } = useApp();
  return (
    <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <div className="aurora aurora-a" />
      <div className="aurora aurora-b" />
      {snap.appearance.wallpaper ? (
        <Wallpaper version={snap.appearance.version} />
      ) : (
        // No custom wallpaper: the mark itself is the placeholder, far enough
        // back that no page text ever fights it.
        <div className="absolute inset-0 flex items-center justify-center">
          <img
            src="/logo.png"
            alt=""
            draggable={false}
            className="w-[min(52vmin,460px)] select-none opacity-[0.4]"
          />
        </div>
      )}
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
        <TitleBar />
        <div className="flex min-h-0 flex-1">
          <Sidebar />
          <main className="relative min-w-0 flex-1 overflow-hidden bg-background/68">
            {/* Keyed on the page so every switch replays the entrance. */}
            <div key={page} className="page-enter h-full">
              <Page />
            </div>
          </main>
        </div>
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
