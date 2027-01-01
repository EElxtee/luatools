#![allow(dead_code)] // ported engine surface: wider than this binary calls today.

// The local API the Steam frontend talks to.
//
// The route table is the one the plugin already speaks: `/has/{appid}`,
// `/add/{appid}`, `/add-status/{appid}`, `/restart-steam` and the rest. It is
// served on 127.0.0.1:6767 from a thread per connection, and every job it can
// start runs on its own thread so a slow download never stalls a request.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::{manifest, steam};

pub const PORT: u16 = 6767;

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Idle,
    Checking,
    Downloading,
    Done,
    Failed,
    Cancelled,
}

#[derive(Clone, Serialize)]
pub struct Job {
    pub appid: u32,
    pub phase: Phase,
    pub message: String,
    pub source: String,
    pub progress: f32,
    #[serde(skip)]
    pub finished_at: Option<Instant>,
    #[serde(skip)]
    pub cancel: Arc<AtomicBool>,
}

impl Job {
    fn new(appid: u32) -> Self {
        Self {
            appid,
            phase: Phase::Idle,
            message: String::new(),
            source: String::new(),
            progress: 0.0,
            finished_at: None,
            cancel: Arc::new(AtomicBool::new(false)),
        }
    }
}

#[derive(Clone, Serialize)]
pub struct LogLine {
    pub at: String,
    pub level: Level,
    pub text: String,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Info,
    Good,
    Bad,
}

fn default_accent() -> String {
    "#8b7cff".to_string()
}

fn default_true() -> bool {
    true
}

fn default_poll_ms() -> u64 {
    700
}

fn default_lang() -> String {
    "it".to_string()
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Settings {
    pub steam_override: Option<String>,
    pub theme_dark: bool,
    /// Template for the manifest archive a source hands back. `{appid}` is
    /// replaced per request; a per-source override can name another host.
    pub source_template: String,
    /// Every source the importer may try, best first. Empty means "only
    /// `source_template`", which is what an old settings.json carries.
    #[serde(default)]
    pub sources: Vec<String>,
    pub update_url: String,
    pub apis_url: String,
    pub close_to_tray: bool,
    /// Reboot Steam at the end of an import so it re-reads the depot sizes.
    #[serde(default = "default_true")]
    pub auto_restart: bool,
    /// Broadcast the current LuaTools page through Discord Rich Presence.
    #[serde(default = "default_true")]
    pub discord_rpc: bool,
    /// Accent colour the webview applies to `--primary`.
    #[serde(default = "default_accent")]
    pub accent: String,
    /// Cosmetic switches the webview reads straight off the snapshot.
    #[serde(default = "default_true")]
    pub animations: bool,
    #[serde(default = "default_true")]
    pub glass: bool,
    /// How often the webview polls the snapshot, in milliseconds.
    #[serde(default = "default_poll_ms")]
    pub poll_ms: u64,
    /// Session cookie for lua.tools, captured by the login window. Empty means
    /// the lane is off and only the archive sources are tried.
    #[serde(default)]
    pub luatools_cookie: String,
    /// Interface language: `it` or `en`.
    #[serde(default = "default_lang")]
    pub lang: String,
    /// False until the first-run picker has stored an answer.
    #[serde(default)]
    pub lang_chosen: bool,
    /// Absolute paths of the images the user picked, copied into the data dir.
    #[serde(default)]
    pub wallpaper: Option<String>,
    #[serde(default)]
    pub logo: Option<String>,
}

// Sources, best first. steamtools.games is the ManifestHub3 cache: every
// package there carries real depot keys. steamtoolsapp.com answers with a
// zero-key template for apps it has not verified, which is what the importer
// now rejects instead of installing a 0 B ghost.
pub const SOURCE_DEFAULT: &str = "https://steamtools.games/api/files/{appid}/zip";
pub const SOURCES_DEFAULT: [&str; 2] = [
    "https://steamtools.games/api/files/{appid}/zip",
    "https://steamtoolsapp.com/api/files/{appid}/zip",
];
pub(crate) const BROWSER_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/// Referer the host itself expects. Cloudflare in front of both refuses a
/// request whose referer names another site.
fn source_referer(url: &str) -> String {
    let Some(rest) = url.split_once("://").map(|(_, rest)| rest) else {
        return "https://steamtools.games/".to_string();
    };
    let host = rest.split('/').next().unwrap_or("");
    format!("https://{host}/")
}

fn host_of(url: &str) -> &str {
    url.split_once("://")
        .map(|(_, rest)| rest)
        .unwrap_or(url)
        .split('/')
        .next()
        .unwrap_or(url)
}

/// One archive fetch. The UA and the per-host referer are both required: the
/// Cloudflare in front of these hosts rejects a request that names another site.
fn download(url: &str) -> Result<Vec<u8>, String> {
    let agent = agent(Duration::from_secs(45));
    let resp = agent
        .get(url)
        .set("User-Agent", BROWSER_UA)
        .set("Referer", &source_referer(url))
        .call()
        .map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    resp.into_reader()
        .take(96 * 1024 * 1024)
        .read_to_end(&mut buf)
        .map_err(|e| format!("lettura fallita: {e}"))?;
    Ok(buf)
}

/// Keeps the caller's hint first when it names one of the templates; the rest
/// keep their configured order.
fn order_with_hint(mut templates: Vec<String>, hint: Option<String>) -> Vec<String> {
    let Some(hint) = hint else {
        return templates;
    };
    let needle = hint.to_ascii_lowercase();
    if let Some(pos) = templates
        .iter()
        .position(|template| template.to_ascii_lowercase().contains(&needle))
    {
        let chosen = templates.remove(pos);
        templates.insert(0, chosen);
    }
    templates
}

// Community depot-key cache: flat `{ "<depotid>": "<key>" }`, ~16 MB, refreshed
// daily. It is the fallback for depots no lua on this machine names.
const DEPOT_KEYS_URL: &str =
    "https://raw.githubusercontent.com/steamtools-games/ManifestHub3/main/archive/depotkeys.json";

fn depot_key_cache() -> HashMap<u64, String> {
    let dir = steam::data_dir();
    let _ = std::fs::create_dir_all(&dir);
    let path = dir.join("depotkeys.json");
    let stale = std::fs::metadata(&path)
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|time| time.elapsed().ok())
        .map(|age| age.as_secs() > 24 * 60 * 60)
        .unwrap_or(true);
    if stale {
        if let Ok(bytes) = download(DEPOT_KEYS_URL) {
            let _ = std::fs::write(&path, bytes);
        }
    }
    let Ok(text) = std::fs::read_to_string(&path) else {
        return HashMap::new();
    };
    match serde_json::from_str::<HashMap<String, String>>(&text) {
        Ok(raw) => raw
            .into_iter()
            .filter_map(|(depot, key)| Some((depot.parse().ok()?, key)))
            .collect(),
        Err(_) => HashMap::new(),
    }
}

impl Settings {
    /// Templates in the order they should be tried. An empty list falls back to
    /// the single template, so a settings.json written by an older build keeps
    /// working.
    pub fn source_list(&self) -> Vec<String> {
        let list: Vec<String> = self
            .sources
            .iter()
            .map(|source| source.trim())
            .filter(|source| source.contains("{appid}"))
            .map(|source| source.to_string())
            .collect();
        if list.is_empty() {
            return vec![self.source_template.clone()];
        }
        list
    }
}

fn agent(timeout: Duration) -> ureq::Agent {
    ureq::AgentBuilder::new().timeout(timeout).build()
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            steam_override: None,
            theme_dark: true,
            source_template: SOURCE_DEFAULT.to_string(),
            sources: SOURCES_DEFAULT.iter().map(|s| s.to_string()).collect(),
            update_url: String::new(),
            apis_url: "http://167.235.229.108/check_apis?appid={appid}".to_string(),
            close_to_tray: false,
            auto_restart: true,
            discord_rpc: true,
            accent: default_accent(),
            animations: true,
            glass: true,
            poll_ms: default_poll_ms(),
            lang: default_lang(),
            lang_chosen: false,
            luatools_cookie: String::new(),
            wallpaper: None,
            logo: None,
        }
    }
}

pub struct Core {
    pub settings: Settings,
    pub root: Option<PathBuf>,
    pub jobs: HashMap<u32, Job>,
    pub log: Vec<LogLine>,
    pub loaded: Vec<u32>,
    /// Set when the frontend asked the window to come forward.
    pub focus_settings: AtomicBool,
    pub open_app: Mutex<Option<u32>>,
    pub refresh_apps: AtomicBool,
    pub api_ok: AtomicBool,
    pub request_id: AtomicU64,
}

impl Core {
    pub fn new(settings: Settings, root: Option<PathBuf>) -> Self {
        Self {
            settings,
            root,
            jobs: HashMap::new(),
            log: Vec::new(),
            loaded: Vec::new(),
            focus_settings: AtomicBool::new(false),
            open_app: Mutex::new(None),
            refresh_apps: AtomicBool::new(false),
            api_ok: AtomicBool::new(false),
            request_id: AtomicU64::new(1),
        }
    }

    pub fn log(&mut self, level: Level, text: impl Into<String>) {
        let at = stamp();
        self.log.push(LogLine {
            at,
            level,
            text: text.into(),
        });
        if self.log.len() > 400 {
            self.log.drain(0..100);
        }
    }

    pub fn has(&self, appid: u32) -> bool {
        self.root
            .as_deref()
            .map(|r| steam::has_lua(r, appid))
            .unwrap_or(false)
    }
}

pub type Shared = Arc<Mutex<Core>>;

/// Held while an import is restarting Steam, so two finished jobs don't fight
/// over the same process tree.
static RESTARTING: AtomicBool = AtomicBool::new(false);

fn stamp() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    // Local wall clock without pulling a date crate: the console reads fine
    // with the raw session time and the log is scoped to one run.
    let h = (secs / 3600) % 24;
    let m = (secs / 60) % 60;
    let s = secs % 60;
    format!("{h:02}:{m:02}:{s:02}")
}

// -------------------------------------------------------------------------- //
// server                                                                     //
// -------------------------------------------------------------------------- //

pub fn spawn(shared: Shared) {
    std::thread::spawn(move || {
        let addr = format!("127.0.0.1:{PORT}");
        let listener = match TcpListener::bind(&addr) {
            Ok(l) => l,
            Err(e) => {
                if let Ok(mut core) = shared.lock() {
                    core.log(
                        Level::Bad,
                        format!("porta {PORT} occupata: {e} â€” chiudi l'altra istanza di LuaTools, il frontend Steam parla solo con :{PORT}"),
                    );
                }
                return;
            }
        };
        if let Ok(core) = shared.lock() {
            core.api_ok.store(true, Ordering::Relaxed);
        }
        for stream in listener.incoming().flatten() {
            let shared = shared.clone();
            std::thread::spawn(move || {
                let _ = serve(stream, shared);
            });
        }
    });
}

struct Request {
    method: String,
    path: String,
    body: String,
}

fn serve(stream: TcpStream, shared: Shared) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut line = String::new();
    if reader.read_line(&mut line)? == 0 {
        return Ok(());
    }
    let mut parts = line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let target = parts.next().unwrap_or("/").to_string();
    let path = target.split('?').next().unwrap_or("/").to_string();

    let mut length = 0usize;
    loop {
        let mut header = String::new();
        if reader.read_line(&mut header)? == 0 {
            break;
        }
        let trimmed = header.trim();
        if trimmed.is_empty() {
            break;
        }
        if let Some(rest) = trimmed.strip_prefix("Content-Length:").or_else(|| {
            trimmed
                .strip_prefix("content-length:")
                .map(|s| s)
        }) {
            length = rest.trim().parse().unwrap_or(0);
        }
    }
    let mut body = String::new();
    if length > 0 && length < 1_048_576 {
        let mut buf = vec![0u8; length];
        reader.read_exact(&mut buf)?;
        body = String::from_utf8_lossy(&buf).into_owned();
    }

    let mut stream = stream;

    // Chrome's Private Network Access preflight: a public page (the Steam store)
    // can only reach 127.0.0.1 if the preflight says so. Without this every
    // overlay fetch from store.steampowered.com fails as "Failed to fetch" and
    // the add button spins forever.
    if method == "OPTIONS" {
        stream.write_all(PREFLIGHT.as_bytes())?;
        return stream.flush();
    }

    // OpenSteamTool asks a remote mirror for a manifest by gid so it can report a
    // depot's size. Every public mirror is gone, so serve the copies Steam already
    // pulled into depotcache and point `[manifest] url` in opensteamtool.toml here.
    if let Some(gid) = path.strip_prefix("/manifest/") {
        return serve_manifest(&mut stream, &shared, gid);
    }

    let req = Request { method, path, body };
    let (code, payload) = route(req, &shared);
    let head = format!(
        "HTTP/1.1 {code} OK\r\nContent-Type: application/json\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: *\r\nAccess-Control-Allow-Private-Network: true\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        payload.len()
    );
    stream.write_all(head.as_bytes())?;
    stream.write_all(payload.as_bytes())?;
    stream.flush()
}

/// Streams a depotcache manifest to OpenSteamTool, which addresses manifests by
/// gid and needs the raw framed bytes, not JSON.
fn serve_manifest(stream: &mut TcpStream, shared: &Shared, gid: &str) -> std::io::Result<()> {
    let gid = match gid.parse::<u64>() {
        Ok(value) => value,
        Err(_) => return status(stream, 400),
    };
    let root = match shared.lock().unwrap().root.clone() {
        Some(root) => root,
        None => return status(stream, 503),
    };
    let file = match manifest::by_gid(&manifest::depot_cache(&root), gid) {
        Some(path) => path,
        None => {
            shared
                .lock()
                .unwrap()
                .log(Level::Bad, format!("manifest {gid}: non in depotcache"));
            return status(stream, 404);
        }
    };
    let size = std::fs::metadata(&file)?.len();
    shared
        .lock()
        .unwrap()
        .log(Level::Good, format!("manifest {gid}: servito a Steam ({size} B)"));
    let head = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: {size}\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(head.as_bytes())?;
    std::io::copy(&mut std::fs::File::open(&file)?, stream)?;
    stream.flush()
}

fn status(stream: &mut TcpStream, code: u16) -> std::io::Result<()> {
    stream.write_all(
        format!("HTTP/1.1 {code} Error\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes(),
    )?;
    stream.flush()
}

const PREFLIGHT: &str = "HTTP/1.1 204 No Content\r\n\
Access-Control-Allow-Origin: *\r\n\
Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n\
Access-Control-Allow-Headers: *\r\n\
Access-Control-Allow-Private-Network: true\r\n\
Access-Control-Max-Age: 600\r\n\
Content-Length: 0\r\n\
Connection: close\r\n\r\n";

fn json<T: Serialize>(value: T) -> (u16, String) {
    (200, serde_json::to_string(&value).unwrap_or_else(|_| "{}".into()))
}

fn route(req: Request, shared: &Shared) -> (u16, String) {
    let segs: Vec<&str> = req.path.trim_matches('/').split('/').collect();
    let body_json: serde_json::Value =
        serde_json::from_str(&req.body).unwrap_or(serde_json::Value::Null);

    match segs.as_slice() {
        ["has", appid] => {
            let id = appid.parse().unwrap_or(0);
            let core = shared.lock().unwrap();
            // `exists` is the key the original app answers with; both spellings
            // keep the overlay working whichever build owns the port.
            json(serde_json::json!({ "appid": id, "has": core.has(id), "exists": core.has(id) }))
        }
        ["remove", appid] => {
            let id = appid.parse().unwrap_or(0);
            let root = shared.lock().unwrap().root.clone();
            let Some(root) = root else {
                return json(serde_json::json!({ "success": false, "error": "Steam non trovato" }));
            };
            let (removed, manifest) = steam::forget_app(&root, id);
            // The library row survives the lua: Steam reads appmanifests at boot
            // and keeps the entry in memory until the next one.
            let mut restarted = false;
            if (removed || manifest)
                && steam::is_steam_running()
                && !RESTARTING.swap(true, Ordering::AcqRel)
            {
                restarted = steam::restart_steam(&root).is_ok();
                RESTARTING.store(false, Ordering::Release);
            }
            if let Ok(mut core) = shared.lock() {
                core.log(
                    Level::Good,
                    format!(
                        "rimosso {id}: lua {removed}, voce libreria {manifest}{}",
                        if restarted { ", Steam riavviato" } else { "" }
                    ),
                );
                core.loaded.retain(|&loaded| loaded != id);
            }
            json(serde_json::json!({
                "success": true,
                "removed": removed,
                "manifest": manifest,
                "restarted": restarted,
            }))
        }
        ["check-sources", appid] => {
            let id = appid.parse().unwrap_or(0);
            let template = shared.lock().unwrap().settings.apis_url.clone();
            let sources = check_sources(&template, id);
            json(serde_json::json!({ "appid": id, "sources": sources }))
        }
        ["add", appid] | ["download", appid] => {
            let id = appid.parse().unwrap_or(0);
            let asked = body_json
                .get("source")
                .and_then(|s| s.as_str())
                .map(|s| s.to_string());
            start_job(shared, id, asked);
            json(serde_json::json!({ "success": true, "appid": id }))
        }
        ["add-source", appid] => {
            let id = appid.parse().unwrap_or(0);
            let asked = body_json
                .get("source")
                .and_then(|s| s.as_str())
                .map(|s| s.to_string());
            start_job(shared, id, asked);
            json(serde_json::json!({ "success": true }))
        }
        ["add-status", appid] | ["download-status", appid] => {
            let id = appid.parse().unwrap_or(0);
            let core = shared.lock().unwrap();
            match core.jobs.get(&id) {
                Some(job) => json(serde_json::json!({
                    "appid": id,
                    "state": phase_name(job.phase),
                    "message": job.message,
                    "source": job.source,
                    "progress": job.progress,
                })),
                None => json(serde_json::json!({
                    "appid": id,
                    "state": "idle",
                    "message": "",
                    "source": "",
                    "progress": 0.0,
                })),
            }
        }
        ["cancel", appid] => {
            let id = appid.parse().unwrap_or(0);
            let core = shared.lock().unwrap();
            if let Some(job) = core.jobs.get(&id) {
                job.cancel.store(true, Ordering::Relaxed);
            }
            json(serde_json::json!({ "success": true }))
        }
        ["restart-steam"] => {
            let root = shared.lock().unwrap().root.clone();
            match root {
                Some(root) => match steam::restart_steam(&root) {
                    Ok(()) => {
                        let mut core = shared.lock().unwrap();
                        core.log(Level::Info, "Steam riavviato");
                        json(serde_json::json!({ "success": true }))
                    }
                    Err(e) => json(serde_json::json!({ "success": false, "error": e })),
                },
                None => json(serde_json::json!({ "success": false, "error": "Steam non trovato" })),
            }
        }
        ["open", "settings"] => {
            let core = shared.lock().unwrap();
            core.focus_settings.store(true, Ordering::Relaxed);
            json(serde_json::json!({ "success": true }))
        }
        ["open", "fix", appid] => {
            let id = appid.parse().unwrap_or(0);
            let core = shared.lock().unwrap();
            *core.open_app.lock().unwrap() = Some(id);
            json(serde_json::json!({ "success": true }))
        }
        ["loaded-apps"] => {
            let mut core = shared.lock().unwrap();
            match req.method.as_str() {
                "POST" => {
                    core.loaded.clear();
                    json(serde_json::json!({ "success": true }))
                }
                _ => json(serde_json::json!({ "apps": core.loaded })),
            }
        }
        ["check-updates"] => {
            let url = shared.lock().unwrap().settings.update_url.clone();
            let remote = crate::plugin::remote_tag(&url);
            let (up_to_date, remote_version, note) = crate::plugin::check_updates(remote);
            json(serde_json::json!({
                "up_to_date": up_to_date,
                "remote": remote_version,
                "note": note,
            }))
        }
        ["games-database"] => {
            let root = shared.lock().unwrap().root.clone();
            let apps = root.map(|r| steam::installed_apps(&r)).unwrap_or_default();
            json(serde_json::json!({ "apps": apps }))
        }
        ["open-url"] => {
            let url = body_json
                .get("url")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            if url.starts_with("http") || url.starts_with("steam://") {
                if url.starts_with("steam://") {
                    let root = shared.lock().unwrap().root.clone();
                    if let Some(root) = root {
                        steam::ensure_running(&root);
                    }
                }
                open_external(&url);
                json(serde_json::json!({ "success": true }))
            } else {
                json(serde_json::json!({ "success": false, "error": "url rifiutata" }))
            }
        }
        ["current-app"] => {
            let appid = crate::cef::current_appid();
            json(serde_json::json!({ "appid": appid }))
        }
        ["size", appid] => {
            let id = appid.parse().unwrap_or(0);
            let (root, has) = {
                let core = shared.lock().unwrap();
                (core.root.clone(), core.has(id))
            };
            let mut lua = String::new();
            if let Some(root) = root.as_deref() {
                for path in steam::lua_files(root, id) {
                    if let Ok(text) = std::fs::read_to_string(path) {
                        lua.push_str(&text);
                        lua.push('\n');
                    }
                }
                if lua.is_empty() {
                    let vault = steam::vault_dir().join(id.to_string());
                    if let Ok(entries) = std::fs::read_dir(vault) {
                        for entry in entries.flatten() {
                            if entry.path().extension().is_some_and(|ext| ext == "lua") {
                                if let Ok(text) = std::fs::read_to_string(entry.path()) {
                                    lua.push_str(&text);
                                    lua.push('\n');
                                }
                            }
                        }
                    }
                }
            }
            let size = match (lua.is_empty(), root.as_deref()) {
                (false, Some(root)) => manifest::required_size(id, &lua, root),
                _ => 0,
            };
            json(serde_json::json!({ "appid": id, "size": size, "lua": has }))
        }
        ["icon"] => (204, String::new()),
        _ => (404, "{\"error\":\"not found\"}".to_string()),
    }
}

fn phase_name(phase: Phase) -> &'static str {
    match phase {
        Phase::Idle => "idle",
        Phase::Checking => "checking",
        Phase::Downloading => "downloading",
        Phase::Done => "done",
        Phase::Failed => "failed",
        Phase::Cancelled => "cancelled",
    }
}

fn open_external(url: &str) {
    let _ = crate::shell_open(url);
}

// -------------------------------------------------------------------------- //
// jobs                                                                       //
// -------------------------------------------------------------------------- //

/// Overlay relay: store pages carry a CSP that blocks 127.0.0.1, so they hand
/// their calls to the app on a DOM attribute. Same routing as the HTTP server.
pub fn relay(shared: &Shared, method: &str, path: &str) -> String {
    let (_, payload) = route(
        Request {
            method: method.to_string(),
            path: path.to_string(),
            body: String::new(),
        },
        shared,
    );
    payload
}

pub fn check_sources(template: &str, appid: u32) -> serde_json::Value {
    let url = template.replace("{appid}", &appid.to_string());
    let agent = agent(Duration::from_secs(10));
    match agent.get(&url).set("User-Agent", BROWSER_UA).call() {
        Ok(resp) => match resp.into_string() {
            Ok(text) => serde_json::from_str::<serde_json::Value>(&text)
                .unwrap_or_else(|_| serde_json::json!({})),
            Err(_) => serde_json::json!({}),
        },
        Err(_) => serde_json::json!({}),
    }
}

pub fn start_job(shared: &Shared, appid: u32, asked: Option<String>) {
    {
        let mut core = shared.lock().unwrap();
        if let Some(prev) = core.jobs.get(&appid) {
            if matches!(prev.phase, Phase::Checking | Phase::Downloading) {
                return;
            }
        }
        let mut job = Job::new(appid);
        job.phase = Phase::Checking;
        job.message = "Controllo sorgentiâ€¦".to_string();
        core.jobs.insert(appid, job);
        core.log(Level::Info, format!("add {appid}: avvio"));
    }

    let shared = shared.clone();
    std::thread::spawn(move || run_job(shared, appid, asked));
}

fn set_phase(shared: &Shared, appid: u32, phase: Phase, message: impl Into<String>, progress: f32) {
    if let Ok(mut core) = shared.lock() {
        if let Some(job) = core.jobs.get_mut(&appid) {
            job.phase = phase;
            job.message = message.into();
            job.progress = progress;
            if matches!(phase, Phase::Done | Phase::Failed | Phase::Cancelled) {
                job.finished_at = Some(Instant::now());
            }
        }
    }
}

/// Counts per outcome, so the on-demand repair can say *why* an app still
/// lists 0 B instead of returning a silent success.
#[derive(Default)]
pub struct RepairReport {
    /// Pins were already on disk.
    pub ok: usize,
    /// Pins fetched and written now.
    pub fixed: usize,
    /// The lua names depots but the mirror had no manifest for any of them.
    pub no_manifest: usize,
    /// Pins exist but at least one depot has no key, so Steam can't use it.
    pub no_key: usize,
}

/// Fills in the manifests of apps that were unlocked before the manifest step
/// existed, so the library stops listing them at 0 B. Runs once per launch and
/// only touches apps whose pins are not all on disk.
pub fn repair_library(shared: &Shared) -> RepairReport {
    let mut report = RepairReport::default();
    let Some(root) = shared.lock().ok().and_then(|core| core.root.clone()) else {
        return report;
    };
    let Ok(entries) = std::fs::read_dir(root.join("config").join("stplug-in")) else {
        return report;
    };
    let cancel = AtomicBool::new(false);
    let mut repaired = 0usize;

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.extension().is_some_and(|ext| ext == "lua") {
            continue;
        }
        let Some(appid) = path
            .file_stem()
            .and_then(|stem| stem.to_string_lossy().split('_').next()?.parse::<u32>().ok())
        else {
            continue;
        };
        let Ok(lua) = std::fs::read_to_string(&path) else {
            continue;
        };
        if manifest::complete(appid, &lua, &root) {
            report.ok += 1;
            continue;
        }
        let Ok(summary) = manifest::fetch_for_app(appid, &lua, &root, &cancel, |_, _| {}) else {
            report.no_manifest += 1;
            continue;
        };
        if summary.chosen.is_empty() {
            report.no_manifest += 1;
            continue;
        }
        let mut keys = known_keys(&root, &lua, "");
        if summary.chosen.keys().any(|depot| !keys.contains_key(depot)) {
            let shared_keys = depot_key_cache();
            for depot in summary.chosen.keys() {
                if !keys.contains_key(depot) {
                    if let Some(key) = shared_keys.get(depot) {
                        keys.insert(*depot, key.clone());
                    }
                }
            }
        }
        if summary.chosen.keys().any(|depot| !keys.contains_key(depot)) {
            report.no_key += 1;
        }
        if retarget_lua(&root, appid, &summary.chosen, &keys, &summary.sizes) {
            repaired += 1;
            report.fixed += 1;
        } else {
            report.ok += 1;
        }
    }

    if repaired > 0 {
        if let Ok(mut core) = shared.lock() {
            core.log(
                Level::Info,
                format!("manifest: {repaired} lua sistemati, riavvio Steam per le dimensioni"),
            );
        }
        if steam::is_steam_running() {
            match steam::restart_steam(&root) {
                Ok(()) => {
                    if let Ok(mut core) = shared.lock() {
                        core.log(Level::Good, "Steam riavviato con i manifest attivi");
                    }
                }
                Err(e) => {
                    if let Ok(mut core) = shared.lock() {
                        core.log(Level::Bad, format!("riavvio dopo manifest: {e}"));
                    }
                }
            }
        }
    }

    report
}

fn run_job(shared: Shared, appid: u32, asked: Option<String>) {
    let (templates, auto_restart) = {
        let core = shared.lock().unwrap();
        (core.settings.source_list(), core.settings.auto_restart)
    };
    // A hint from the caller only reorders: a dead host still falls through to
    // the next template instead of failing the import.
    let templates = order_with_hint(templates, asked);

    let cancelled = {
        let core = shared.lock().unwrap();
        core.jobs
            .get(&appid)
            .map(|j| j.cancel.clone())
            .unwrap_or_default()
    };

    let root = shared.lock().unwrap().root.clone();
    let Some(root) = root else {
        set_phase(&shared, appid, Phase::Failed, "Steam non trovato", 0.0);
        return;
    };

    // Every configured source is tried in order, and the first one holding a
    // real package wins: the lua has to name depots and carry keys, otherwise
    // the game would land in the library at 0 B.
    let mut notes: Vec<String> = Vec::new();
    let mut picked: Option<(Vec<u8>, String)> = None;
    let mut direct: Option<(usize, String)> = None;

    // lua.tools hands back the lua itself, not an archive, and only to a logged
    // in session: it goes first when the user connected an account, and a lua
    // from there short-circuits the archive hosts entirely.
    let cookie = match shared.lock() {
        Ok(core) => core.settings.luatools_cookie.clone(),
        Err(_) => String::new(),
    };
    if !cookie.trim().is_empty() {
        set_phase(&shared, appid, Phase::Downloading, "Provo lua.tools…", 0.12);
        match crate::luatools::lua_for(appid, &cookie) {
            Ok(lua) if !manifest::placeholder(appid, &lua, "") => {
                match write_lua_only(&root, appid, &lua) {
                    Ok(count) => direct = Some((count, lua)),
                    Err(e) => notes.push(format!("lua.tools: {e}")),
                }
            }
            Ok(_) => notes.push("lua.tools: template placeholder, nessuna chiave".to_string()),
            Err(e) => notes.push(format!("lua.tools: {e}")),
        }
    }

    if direct.is_none() {
        for template in &templates {
            if cancelled.load(Ordering::Relaxed) {
                set_phase(&shared, appid, Phase::Cancelled, "Annullato", 0.0);
                return;
            }
            let url = template.replace("{appid}", &appid.to_string());
            let host = host_of(&url).to_string();
            set_phase(&shared, appid, Phase::Downloading, format!("Provo {host}â€¦"), 0.15);
            let bytes = match download(&url) {
                Ok(bytes) => bytes,
                Err(e) => {
                    notes.push(format!("{host}: {e}"));
                    continue;
                }
            };
            match peek_archive(&bytes) {
                Ok((lua, vdf)) => {
                    if manifest::placeholder(appid, &lua, &vdf) {
                        notes.push(format!("{host}: template placeholder, nessuna chiave"));
                        continue;
                    }
                    picked = Some((bytes, host));
                    break;
                }
                Err(e) => notes.push(format!("{host}: {e}")),
            }
        }
    }

    let (count, lua, vdf, source) = if let Some((count, lua)) = direct {
        (count, lua, String::new(), "lua.tools".to_string())
    } else {
        let Some((bytes, source)) = picked else {
            // Nothing was written yet: the existing luas stay, including a good
            // one this app may already have.
            let detail = if notes.is_empty() {
                "nessuna sorgente configurata".to_string()
            } else {
                notes.join("; ")
            };
            let message = format!("Nessuna sorgente ha un pacchetto per {appid}: {detail}");
            set_phase(&shared, appid, Phase::Failed, message.clone(), 0.0);
            if let Ok(mut core) = shared.lock() {
                core.log(Level::Bad, format!("add {appid}: {detail}"));
            }
            return;
        };

        if let Ok(mut core) = shared.lock() {
            if let Some(job) = core.jobs.get_mut(&appid) {
                job.source = source.clone();
            }
        }

        match extract_archive(&bytes, &root, appid) {
            Ok((count, lua, vdf)) => (count, lua, vdf, source),
            Err(e) => {
                set_phase(&shared, appid, Phase::Failed, e.clone(), 0.0);
                if let Ok(mut core) = shared.lock() {
                    core.log(Level::Bad, format!("add {appid}: {e}"));
                }
                return;
            }
        }
    };

    if let Ok(mut core) = shared.lock() {
        if let Some(job) = core.jobs.get_mut(&appid) {
            job.source = source.clone();
        }
        core.log(Level::Info, format!("add {appid}: sorgente scelta {source}"));
    }

    // A source without a verified package answers with its generic template: the
    // lua names only the app and the only key is the zero placeholder. Installing
    // it gives the library a 0 B entry that then fails with "Invalid content
    // configuration" â€” worse than saying it up front.
    if manifest::placeholder(appid, &lua, &vdf) {
        let _ = steam::remove_lua(&root, appid);
        let message = format!("{source} non ha un pacchetto verificato per {appid}");
        set_phase(&shared, appid, Phase::Failed, message.clone(), 0.0);
        if let Ok(mut core) = shared.lock() {
            core.log(
                Level::Bad,
                format!("add {appid}: {message} â€” la sorgente manda il template placeholder, il gioco resterebbe a 0 B"),
            );
        }
        return;
    }

    // The lua only names the depots; Steam still needs their manifests or the
    // game shows up with 0 B of content.
    set_phase(
        &shared,
        appid,
        Phase::Downloading,
        "Scarico i manifestâ€¦",
        0.6,
    );
    let summary = manifest::fetch_for_app(appid, &lua, &root, &cancelled, |done, total| {
        let share = done as f32 / total.max(1) as f32;
        set_phase(
            &shared,
            appid,
            Phase::Downloading,
            format!("Manifest {}/{}â€¦", done + 1, total),
            0.6 + 0.35 * share,
        );
    });

    let summary = match summary {
        Ok(summary) => summary,
        Err(e) => {
            set_phase(&shared, appid, Phase::Failed, e.clone(), 0.0);
            if let Ok(mut core) = shared.lock() {
                core.log(Level::Bad, format!("add {appid}: {e}"));
            }
            return;
        }
    };

    if cancelled.load(Ordering::Relaxed) {
        set_phase(&shared, appid, Phase::Cancelled, "Annullato", 0.0);
        return;
    }

    let mut keys = known_keys(&root, &lua, &vdf);
    // Last resort for depots no lua on this machine names: the community
    // depot-key cache. It is what turns a "1 depot senza key" into a game that
    // actually weighs something.
    let missing: Vec<u64> = summary
        .chosen
        .keys()
        .filter(|depot| !keys.contains_key(depot))
        .copied()
        .collect();
    if !missing.is_empty() {
        set_phase(&shared, appid, Phase::Downloading, "Cerco le chiavi mancantiâ€¦", 0.95);
        let shared_keys = depot_key_cache();
        for depot in missing {
            if let Some(key) = shared_keys.get(&depot) {
                keys.insert(depot, key.clone());
            }
        }
    }
    retarget_lua(&root, appid, &summary.chosen, &keys, &summary.sizes);
    // Depots with no key anywhere on this machine stay unpinned: pinning one
    // downloads an encrypted blob Steam then refuses to decrypt.
    let keyless = summary
        .chosen
        .keys()
        .filter(|depot| !keys.contains_key(depot))
        .count();
    // Nothing pinned means nothing to weigh: the lua would only make a ghost
    // entry in the library, so take it back out instead of leaving it at 0 B.
    let blocker = if summary.chosen.is_empty() {
        Some("nessun manifest disponibile")
    } else if keyless == summary.chosen.len() {
        Some("nessuna chiave per i suoi depot")
    } else {
        None
    };
    if let Some(reason) = blocker {
        let _ = steam::remove_lua(&root, appid);
        let message = format!("Import di {appid} annullato: {reason}, il gioco sarebbe a 0 B");
        set_phase(&shared, appid, Phase::Failed, message.clone(), 0.0);
        if let Ok(mut core) = shared.lock() {
            core.log(Level::Bad, format!("add {appid}: {reason}"));
        }
        return;
    }

    // Steam reads the depot sizes out of the lua only at boot, so a fresh
    // import into a running client keeps listing the game at 0 B until the
    // user restarts it by hand. One restart at a time: a second job that
    // arrives while this one is rebooting just rides along.
    let mut restarted = false;
    if auto_restart
        && !summary.chosen.is_empty()
        && steam::is_steam_running()
        && !RESTARTING.swap(true, Ordering::AcqRel)
    {
        restarted = match steam::restart_steam(&root) {
            Ok(()) => true,
            Err(e) => {
                if let Ok(mut core) = shared.lock() {
                    core.log(Level::Bad, format!("riavvio dopo import: {e}"));
                }
                false
            }
        };
        RESTARTING.store(false, Ordering::Release);
    }

    let mut message = format!("Aggiunto: {count} file e {} manifest", summary.chosen.len());
    if summary.failed > 0 {
        message.push_str(&format!(", {} senza manifest", summary.failed));
    }
    message.push_str(&format!(" per {appid}"));
    if keyless > 0 {
        message.push_str(&format!(", {keyless} depot senza key"));
    }
    if restarted {
        message.push_str(" â€” Steam riavviato");
    }

    set_phase(&shared, appid, Phase::Done, message.clone(), 1.0);
    let mut core = shared.lock().unwrap();
    core.log(Level::Good, message);
    if summary.failed > 0 {
        core.log(
            Level::Bad,
            format!("manifest mancanti per {appid}: il gioco potrebbe risultare da 0 B"),
        );
    }
    if keyless > 0 {
        core.log(
            Level::Bad,
            format!("{keyless} depot di {appid} senza key: la sorgente non le fornisce, restano fuori dal lua"),
        );
    }
    core.log(
        Level::Info,
        format!(
            "manifest {appid}: {} nuovi, {} gia' presenti, {} mancanti ({:.1} MB)",
            summary.written,
            summary.skipped,
            summary.failed,
            summary.bytes as f64 / (1024.0 * 1024.0)
        ),
    );
    if steam::is_steam_running() && !core.loaded.contains(&appid) {
        core.loaded.push(appid);
    }
}

/// Writes the manifest ids Steam can actually resolve back into the lua, in the
/// lua folder and in the app's vault. A stale pin means a depot of unknown size,
/// and a lua that names no depot at all is what the library shows as 0 B.
///
/// Only this app's files: the lua folder holds one file per unlocked game, and
/// appending this app's depots to the others would claim content they never had.
fn retarget_lua(
    root: &Path,
    appid: u32,
    chosen: &HashMap<u64, u64>,
    keys: &HashMap<u64, String>,
    sizes: &HashMap<u64, u64>,
) -> bool {
    if chosen.is_empty() {
        return false;
    }
    let lua_dir = root.join("config").join("stplug-in");
    let vault = steam::vault_dir().join(appid.to_string());
    let files = steam::lua_files(root, appid)
        .into_iter()
        .chain(steam::lua_files_in(&vault, appid))
        .collect::<Vec<_>>();
    let mut changed = false;
    for path in files {
        let Ok(text) = std::fs::read_to_string(&path) else {
            continue;
        };
        let patched = manifest::retarget(&text, chosen, keys, sizes);
        if patched == text || std::fs::write(&path, &patched).is_err() {
            continue;
        }
        changed = true;
        if let Some(name) = path.file_name() {
            let mirror = if path.starts_with(&lua_dir) { &vault } else { &lua_dir };
            let _ = std::fs::write(mirror.join(name), &patched);
        }
    }
    changed
}

/// Depot keys available on this machine: the source lua and its key.vdf first,
/// then every lua the loader already reads. A source that ships placeholder
/// zeros can still be completed from a game added earlier â€” shared runtime
/// depots are named by several luas, and re-adding an app reuses its own key.
fn known_keys(root: &Path, lua: &str, vdf: &str) -> HashMap<u64, String> {
    let mut keys = HashMap::new();
    for path in steam::all_lua_files(root) {
        let Ok(text) = std::fs::read_to_string(&path) else {
            continue;
        };
        for (depot, key) in manifest::key_map(&text, "") {
            keys.entry(depot).or_insert(key);
        }
    }
    // The source wins: it names the build this import is pinning.
    keys.extend(manifest::key_map(lua, vdf));
    keys
}

/// Reads the lua and key.vdf bodies out of an archive without touching disk, so
/// a source can be judged (placeholder? real keys?) before anything is written.
fn peek_archive(bytes: &[u8]) -> Result<(String, String), String> {
    let cursor = std::io::Cursor::new(bytes);
    let mut zip = zip::ZipArchive::new(cursor).map_err(|e| format!("archivio non valido: {e}"))?;
    let (mut lua, mut vdf) = (String::new(), String::new());
    for index in 0..zip.len() {
        let entry = zip.by_index(index).map_err(|e| e.to_string())?;
        let Some(name) = entry.enclosed_name() else { continue };
        let file_name = name
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let target = if file_name.ends_with(".lua") {
            &mut lua
        } else if file_name.ends_with(".vdf") {
            &mut vdf
        } else {
            continue;
        };
        if entry.size() > 4 * 1024 * 1024 {
            continue;
        }
        let _ = entry.take(4 * 1024 * 1024).read_to_string(target);
    }
    Ok((lua, vdf))
}

/// Unpacks a manifest archive into the lua folder and the app's vault.
///
/// Two guards matter here: a zip entry may try to escape the target through
/// `..`, and an archive can be much larger after expansion than on the wire.
/// Returns the file count, the lua bodies (which name the depots to fetch) and
/// the key.vdf body the source ships beside them.
pub(crate) fn extract_archive(bytes: &[u8], root: &Path, appid: u32) -> Result<(usize, String, String), String> {
    let cursor = std::io::Cursor::new(bytes);
    let mut zip = zip::ZipArchive::new(cursor).map_err(|e| format!("archivio non valido: {e}"))?;

    let lua_dir = root.join("config").join("stplug-in");
    let vault = steam::vault_dir().join(appid.to_string());
    std::fs::create_dir_all(&lua_dir).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&vault).map_err(|e| e.to_string())?;

    let mut written = 0usize;
    let mut total = 0u64;
    let mut lua = String::new();
    let mut vdf = String::new();
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index).map_err(|e| e.to_string())?;
        let Some(name) = entry.enclosed_name() else { continue };
        let file_name = name
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        if !file_name.ends_with(".lua")
            && !file_name.ends_with(".manifest")
            && !file_name.ends_with(".vdf")
        {
            continue;
        }
        if total + entry.size() > 512 * 1024 * 1024 {
            return Err("archivio troppo grande dopo l'espansione".to_string());
        }
        total += entry.size();
        let mut body = Vec::new();
        entry.read_to_end(&mut body).map_err(|e| e.to_string())?;
        if file_name.ends_with(".lua") {
            lua.push_str(&String::from_utf8_lossy(&body));
            lua.push('\n');
        } else if file_name.ends_with(".vdf") {
            vdf.push_str(&String::from_utf8_lossy(&body));
            vdf.push('\n');
        }
        std::fs::write(lua_dir.join(&file_name), &body).map_err(|e| e.to_string())?;
        std::fs::write(vault.join(&file_name), &body).map_err(|e| e.to_string())?;
        written += 1;
    }

    if written == 0 {
        return Err("l'archivio non conteneva file lua".to_string());
    }
    Ok((written, lua, vdf))
}

/// A source that hands back the lua itself (lua.tools) skips the archive path:
/// the file goes where the loader reads it, and the vault keeps the copy Steam
/// restores from. The keys travel inside the lua as `addappid(id, 1, "key")`,
/// so no key.vdf is needed.
pub(crate) fn write_lua_only(root: &Path, appid: u32, lua: &str) -> Result<usize, String> {
    let lua_dir = root.join("config").join("stplug-in");
    let vault = steam::vault_dir().join(appid.to_string());
    std::fs::create_dir_all(&lua_dir).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&vault).map_err(|e| e.to_string())?;
    let name = format!("{appid}.lua");
    std::fs::write(lua_dir.join(&name), lua).map_err(|e| e.to_string())?;
    std::fs::write(vault.join(&name), lua).map_err(|e| e.to_string())?;
    Ok(1)
}

/// Settings are written next to the log so a crash never takes them with it.
pub fn load_settings() -> Settings {
    let path = steam::data_dir().join("settings.json");
    let mut settings: Settings = std::fs::read_to_string(path)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default();
    // A settings.json written before multiple sources existed carries none, and
    // its single template points at the host that serves placeholders: seed the
    // full list so an upgrade gets the verified cache first.
    if settings.sources.is_empty() {
        settings.sources = SOURCES_DEFAULT.iter().map(|s| s.to_string()).collect();
    }
    settings
}

pub fn save_settings(settings: &Settings) {
    let dir = steam::data_dir();
    let _ = std::fs::create_dir_all(&dir);
    if let Ok(text) = serde_json::to_string_pretty(settings) {
        let _ = std::fs::write(dir.join("settings.json"), text);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_and_referer_follow_the_template() {
        let url = "https://steamtools.games/api/files/1245620/zip";
        assert_eq!(host_of(url), "steamtools.games");
        assert_eq!(source_referer(url), "https://steamtools.games/");
        assert_eq!(
            host_of("https://steamtoolsapp.com/api/files/1/zip"),
            "steamtoolsapp.com"
        );
    }

    #[test]
    fn a_source_hint_moves_that_template_to_the_front() {
        let list: Vec<String> = SOURCES_DEFAULT.iter().map(|s| s.to_string()).collect();
        let ordered = order_with_hint(list.clone(), Some("steamtoolsapp".into()));
        assert!(ordered[0].contains("steamtoolsapp.com"));
        assert_eq!(ordered.len(), list.len());
        // A hint that names nothing leaves the order alone.
        assert_eq!(order_with_hint(list.clone(), Some("nope".into())), list);
    }

    #[test]
    fn source_list_filters_lines_without_the_placeholder() {
        let mut settings = Settings::default();
        settings.sources = vec![
            " https://a.example/{appid}/zip ".into(),
            "not a template".into(),
            "https://b.example/{appid}/zip".into(),
        ];
        assert_eq!(
            settings.source_list(),
            vec![
                "https://a.example/{appid}/zip".to_string(),
                "https://b.example/{appid}/zip".to_string()
            ]
        );
    }
}
