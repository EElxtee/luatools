import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { getSnapshot, run, type Snapshot } from "@/lib/api";
import { localize, translate, type Lang } from "@/lib/i18n";

export type Page =
  | "overview"
  | "library"
  | "store"
  | "downloads"
  | "denuvo"
  | "tools"
  | "logs"
  | "settings";

export type Tone = 1 | 2 | 3; // 1 ok, 2 warn, 3 err

type Toast = { id: number; text: string; tone: Tone };

type AppContext = {
  snap: Snapshot;
  page: Page;
  lang: Lang;
  t: (text: string, vars?: Record<string, string | number>) => string;
  go: (page: Page) => void;
  act: (command: string, args?: Record<string, unknown>) => Promise<boolean>;
  reload: () => void;
  toast: (text: string, tone?: Tone) => void;
};

const Context = createContext<AppContext | null>(null);

const EMPTY: Snapshot = {
  version: "",
  steamRunning: false,
  steamAvailable: false,
  steamRoot: "",
  apiOnline: false,
  port: 6767,
  dataDir: "",
  overlayOk: false,
  overlayText: "Overlay mai iniettato",
  coverVersion: 0,
  appearance: { wallpaper: false, logo: false, version: 0 },
  apps: [],
  logs: [],
  downloads: [],
  settings: {
    steamOverride: "",
    sourceTemplate: "",
    sources: "",
    updateUrl: "",
    apisUrl: "",
    closeToTray: false,
    autoRestart: true,
    accent: "#8b7cff",
    animations: true,
    glass: true,
    pollMs: 700,
    lang: "it",
    langChosen: false,
    luatoolsCookie: "",
  },
  plugin: {
    installed: false,
    version: "",
    checkedRemote: false,
    upToDate: false,
    remoteVersion: "",
    note: "",
  },
  focus: null,
};

/** Polls the Rust snapshot. The engine has no push channel for every field,
    so a steady read keeps the view honest without churn. The interval is a
    setting: a slow machine can stretch it, a fast one can tighten it. */
export function AppProvider({ children }: { children: ReactNode }) {
  const [snap, setSnap] = useState<Snapshot>(EMPTY);
  const [page, setPage] = useState<Page>("overview");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const busy = useRef(false);
  const nextId = useRef(1);
  const timers = useRef<number[]>([]);
  const pollMs = snap.settings.pollMs || 700;
  const lang = snap.settings.lang;
  const t = useCallback(
    (text: string, vars?: Record<string, string | number>) =>
      translate(lang, text, vars),
    [lang],
  );

  const pull = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      setSnap(await getSnapshot());
    } catch {
      // The backend answers as soon as the webview is up; a failed poll here
      // just means the first frame rendered early.
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    void pull();
    const id = window.setInterval(() => void pull(), pollMs);
    return () => window.clearInterval(id);
  }, [pull, pollMs]);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((id) => window.clearTimeout(id));
  }, []);

  // The overlay's "open settings" / "open fix" buttons come back as a one-shot
  // navigation on the snapshot; the Rust side clears the flag after sending it.
  useEffect(() => {
    const target = snap.focus?.page;
    if (target === "settings" || target === "library") setPage(target);
  }, [snap.focus]);

  const toast = useCallback((text: string, tone: Tone = 1) => {
    if (!text) return;
    const id = nextId.current++;
    setToasts((list) => [...list.slice(-2), { id, text, tone }]);
    const handle = window.setTimeout(() => {
      setToasts((list) => list.filter((t) => t.id !== id));
    }, 4200);
    timers.current.push(handle);
  }, []);

  const act = useCallback(
    async (command: string, args?: Record<string, unknown>) => {
      const result = await run(command, args);
      if (result.message) {
        toast(localize(lang, result.message), result.ok ? 1 : 3);
      }
      await pull();
      return result.ok;
    },
    [pull, toast, lang],
  );

  const value = useMemo<AppContext>(
    () => ({ snap, page, lang, t, go: setPage, act, reload: pull, toast }),
    [snap, page, lang, t, act, pull, toast],
  );

  return (
    <Context.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex w-[340px] flex-col gap-2">
        {toasts.map((item) => (
          <div
            key={item.id}
            className="toast-in rounded-lg border border-border bg-popover px-3.5 py-2.5 text-[12.5px] leading-snug text-foreground shadow-xl shadow-black/40 backdrop-blur-md"
          >
            <span
              className={
                item.tone === 1
                  ? "text-ok"
                  : item.tone === 2
                    ? "text-warn"
                    : "text-err"
              }
            >
              ●
            </span>{" "}
            {item.text}
          </div>
        ))}
      </div>
    </Context.Provider>
  );
}

export function useApp() {
  const value = useContext(Context);
  if (!value) throw new Error("useApp used outside AppProvider");
  return value;
}
