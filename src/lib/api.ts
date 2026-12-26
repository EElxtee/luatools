import { invoke } from "@tauri-apps/api/core";

export type Game = {
  appid: number;
  title: string;
  category: string;
  status: string;
  meta: string;
  hasLua: boolean;
  tone: number;
  /** `game`, `tool`, `software` … — empty while the store lookup has not run. */
  kind: string;
};

export type LogLine = {
  at: string;
  level: number;
  text: string;
};

export type Download = {
  appid: number;
  title: string;
  source: string;
  phase: string;
  phaseKind: number;
  progress: number;
  size: string;
  canStop: boolean;
  canRetry: boolean;
};

export type Settings = {
  steamOverride: string;
  sourceTemplate: string;
  sources: string;
  updateUrl: string;
  apisUrl: string;
  closeToTray: boolean;
  autoRestart: boolean;
  accent: string;
  animations: boolean;
  glass: boolean;
  pollMs: number;
  lang: "it" | "en";
  langChosen: boolean;
  luatoolsCookie: string;
};

export type Appearance = {
  wallpaper: boolean;
  logo: boolean;
  version: number;
};

export type PluginInfo = {
  installed: boolean;
  version: string;
  checkedRemote: boolean;
  upToDate: boolean;
  remoteVersion: string;
  note: string;
};

export type Nav = {
  page: string;
  search: string;
};

export type Snapshot = {
  version: string;
  steamRunning: boolean;
  steamAvailable: boolean;
  steamRoot: string;
  apiOnline: boolean;
  port: number;
  dataDir: string;
  overlayOk: boolean;
  overlayText: string;
  coverVersion: number;
  appearance: Appearance;
  apps: Game[];
  logs: LogLine[];
  downloads: Download[];
  settings: Settings;
  plugin: PluginInfo;
  /** One-shot navigation request pushed by the Steam overlay over the local API. */
  focus: Nav | null;
};

const COVER_PORT = 6768;

/** Posters are served off the loopback image server, not through the IPC bridge. */
export function coverUrl(appid: number, version: number) {
  return `http://127.0.0.1:${COVER_PORT}/cover/${appid}?v=${version}`;
}

/** Header image for a lua.tools catalogue game, cached by the loopback server. */
export function denuvoThumbUrl(appid: number) {
  return `http://127.0.0.1:${COVER_PORT}/denuvo/${appid}`;
}

/** Same server, two slots the user fills from settings. */
export function appearanceUrl(kind: "wallpaper" | "logo", version: number) {
  return `http://127.0.0.1:${COVER_PORT}/appearance/${kind}?v=${version}`;
}

export const getSnapshot = () => invoke<Snapshot>("snapshot");

export type StoreHit = { appid: number; title: string };

/** Steam's store search; the backend proxies it so the webview never has to
    deal with a cross-origin request. Throws when Steam can't be reached. */
export const searchStore = (term: string, lang: string) =>
  invoke<StoreHit[]>("store_search", { term, lang });

/** Opens the native folder picker; null when the user cancels. */
export const browseSteam = () => invoke<string | null>("browse_steam");

/**
 * Imports `.lua` files. Pass the dropped paths, or an empty array to open the
 * native picker; `restart` closes and reopens Steam once they are in place.
 */
export const importLuas = (paths: string[], restart: boolean) =>
  invoke<string>("import_luas", { paths, restart });

/**
 * Opens the lua.tools login window and returns the session cookie it kept.
 * The backend also stores it, so a successful call is enough to enable the
 * lane for every later import.
 */
export const luatoolsLogin = () => invoke<string>("luatools_login");

/**
 * App self-update. `check` returns the newer version string, or "" when this
 * build is current. `install` downloads the signed NSIS package, runs it in
 * passive mode and restarts the app, so it only resolves when there is
 * nothing left to install.
 */
export const appUpdateCheck = () => invoke<string>("app_update_check");
export const appUpdateInstall = () => invoke<string>("app_update_install");

export type DenuvoTag = {
  name: string;
  slug: string;
  color: string;
};

export type DenuvoFix = {
  id: string;
  title: string;
  description: string;
  tags: DenuvoTag[];
  hasManifest: boolean;
  hasFix: boolean;
  manifestFilename: string;
  fixFilename: string;
  createdAt: string;
  applied: boolean;
};

export type DenuvoGame = {
  appid: number;
  title: string;
  headerImage: string;
  fixCount: number;
  tags: DenuvoTag[];
  inLibrary: boolean;
  hasLua: boolean;
  installed: boolean;
  installDir: string;
  fixes: DenuvoFix[];
  error: string;
};

export type DenuvoScan = {
  loggedIn: boolean;
  totalListings: number;
  games: DenuvoGame[];
  error: string;
};

/** Intersects the local Steam library with lua.tools' Denuvo catalogue,
    including each game's fixes and applied records. */
export const denuvoScan = () => invoke<DenuvoScan>("denuvo_scan");

export const denuvoManifest = (appid: number, fixId: string) =>
  run("denuvo_manifest", { appid, fixId });

export const denuvoApplyFix = (appid: number, fixId: string) =>
  run("denuvo_apply_fix", { appid, fixId });

export const denuvoRevert = (appid: number, fixId: string) =>
  run("denuvo_revert", { appid, fixId });

/**
 * Every mutating command returns a human message on success and a human
 * message on failure, so the caller can toast either without knowing the
 * command. Commands that have nothing to say return "".
 */
export async function run(command: string, args?: Record<string, unknown>) {
  try {
    const message = await invoke<string>(command, args);
    return { ok: true as const, message };
  } catch (error) {
    return { ok: false as const, message: String(error) };
  }
}
