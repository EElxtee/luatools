import {
  Download,
  Fingerprint,
  LayoutDashboard,
  Library,
  ScrollText,
  Settings2,
  Store,
  Wrench,
  type LucideIcon,
} from "lucide-react";

import type { Page } from "@/lib/app-context";

export const PAGES: Record<Page, { label: string; icon: LucideIcon }> = {
  overview: { label: "Panoramica", icon: LayoutDashboard },
  library: { label: "Libreria", icon: Library },
  store: { label: "Negozio", icon: Store },
  downloads: { label: "Download", icon: Download },
  denuvo: { label: "Fix", icon: Fingerprint },
  tools: { label: "Strumenti", icon: Wrench },
  logs: { label: "Log", icon: ScrollText },
  settings: { label: "Impostazioni", icon: Settings2 },
};

export const GROUPS: { title: string; pages: Page[] }[] = [
  { title: "Workspace", pages: ["overview", "library", "store", "downloads", "denuvo"] },
  { title: "Sistema", pages: ["tools", "logs"] },
];
