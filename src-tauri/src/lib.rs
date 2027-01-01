// LuaTools 2.2 — Tauri shell around the same engine the previous UI drove:
// the local HTTP API on :6767, the Steam library scan, the Millennium plugin
// bundle and the CEF overlay injector.
//
// The webview never touches the filesystem. It asks for a snapshot, renders it,
// and calls one command per action. Covers are streamed from a second tiny
// loopback server on :6768 so they stay real files instead of base64 blobs.

mod api;
mod cef;
mod denuvo;
mod discord;
mod engine;
mod luatools;
mod manifest;
mod meta;
mod plugin;
mod steam;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{Manager, State};

use api::{Core, Level, Settings, Shared};
use steam::InstalledApp;

const COVER_PORT: u16 = 6768;
const STATUS_EVERY: Duration = Duration::from_secs(2);

// ---------------------------------------------------------------- payloads --

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Game {
    appid: u32,
    title: String,
    category: String,
    status: String,
    meta: String,
    has_lua: bool,
    tone: u8,
    /// `game`, `tool`, `software` …; empty while unresolved.
    kind: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LogDto {
    at: String,
    level: u8,
    text: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Download {
    appid: u32,
    title: String,
    source: String,
    phase: String,
    phase_kind: u8,
    progress: f32,
    size: String,
    can_stop: bool,
    can_retry: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DenuvoTagDto {
    name: String,
    slug: String,
    color: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DenuvoFixDto {
    id: String,
    title: String,
    description: String,
    tags: Vec<DenuvoTagDto>,
    has_manifest: bool,
    has_fix: bool,
    manifest_filename: String,
    fix_filename: String,
    created_at: String,
    applied: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DenuvoGameDto {
    appid: u32,
    title: String,
    header_image: String,
    fix_count: u32,
    tags: Vec<DenuvoTagDto>,
    in_library: bool,
    has_lua: bool,
    installed: bool,
    install_dir: String,
    fixes: Vec<DenuvoFixDto>,
    error: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DenuvoScanDto {
    logged_in: bool,
    total_listings: usize,
    games: Vec<DenuvoGameDto>,
    error: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SettingsDto {
    steam_override: String,
    source_template: String,
    /// Every source template the importer tries, one per line.
    sources: String,
    update_url: String,
    apis_url: String,
    close_to_tray: bool,
    auto_restart: bool,
    discord_rpc: bool,
    accent: String,
    animations: bool,
    glass: bool,
    poll_ms: u64,
    lang: String,
    lang_chosen: bool,
    luatools_cookie: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PluginDto {
    installed: bool,
    version: String,
    checked_remote: bool,
    up_to_date: bool,
    remote_version: String,
    note: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppearanceDto {
    wallpaper: bool,
    logo: bool,
    /// Bumped on every pick/clear so the webview reloads the image instead of
    /// showing the previous one out of the HTTP cache.
    version: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Nav {
    page: String,
    search: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    version: String,
    steam_running: bool,
    steam_available: bool,
    steam_root: String,
    api_online: bool,
    port: u16,
    data_dir: String,
    overlay_ok: bool,
    overlay_text: String,
    cover_version: u64,
    appearance: AppearanceDto,
    apps: Vec<Game>,
    logs: Vec<LogDto>,
    downloads: Vec<Download>,
    settings: SettingsDto,
    plugin: PluginDto,
    /// One-shot request from the local API for the webview to change view.
    focus: Option<Nav>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SettingsPatch {
    steam_override: String,
    source_template: String,
    #[serde(default)]
    sources: String,
    update_url: String,
    apis_url: String,
    close_to_tray: bool,
    auto_restart: bool,
    #[serde(default = "default_true")]
    discord_rpc: bool,
    accent: String,
    animations: bool,
    glass: bool,
    poll_ms: u64,
    lang: String,
    lang_chosen: bool,
    #[serde(default)]
    luatools_cookie: String,
}

fn default_true() -> bool {
    true
}

// ------------------------------------------------------------------- state --

type Covers = Arc<Mutex<HashMap<u32, Option<PathBuf>>>>;

/// The two images the user can swap. Kept beside the cover cache so the
/// loopback image server answers straight off disk, never through the IPC.
#[derive(Clone, Default)]
struct Appearance {
    wallpaper: Option<PathBuf>,
    logo: Option<PathBuf>,
}
type SharedAppearance = Arc<Mutex<Appearance>>;

struct Inner {
    core: Shared,
    apps: Vec<InstalledApp>,
    covers: Covers,
    cover_version: u64,
    appearance: SharedAppearance,
    appearance_version: u64,
    settings: Settings,
    status: plugin::Status,
    status_at: Instant,
    remote_pending: Arc<Mutex<Option<(bool, Option<String>, Option<String>)>>>,
    injection: Option<(bool, String)>,
    apps_pending: Arc<Mutex<Option<Vec<InstalledApp>>>>,
    /// One background pass at a time for names, kinds and missing posters.
    hydrating: Arc<std::sync::atomic::AtomicBool>,
    /// Header image URLs from the last Denuvo catalogue scan, served through
    /// the loopback image server so the webview never fetches Steam directly.
    denuvo_thumbs: Arc<Mutex<HashMap<u32, String>>>,
    /// Set once in `setup`; lets the API-driven focus requests reach the window.
    handle: Option<tauri::AppHandle>,
}

struct AppState {
    inner: Mutex<Inner>,
}

impl AppState {
    fn root(&self) -> Option<PathBuf> {
        self.inner
            .lock()
            .ok()
            .and_then(|i| i.core.lock().ok().and_then(|c| c.root.clone()))
    }

    /// Re-reads the Steam manifests off the UI thread and hands the result to
    /// the next snapshot instead of stalling the command that asked for it.
    fn rescan_apps(&self) {
        let Ok(inner) = self.inner.lock() else { return };
        let pending = inner.apps_pending.clone();
        let busy = inner.hydrating.clone();
        let root = inner.core.lock().ok().and_then(|c| c.root.clone());
        std::thread::spawn(move || {
            let Some(root) = root else {
                publish(&pending, Vec::new());
                return;
            };
            let mut apps = steam::installed_apps(&root);
            // Publish what the disk knows right away; the store lookups below
            // can take seconds and nobody should wait on them to see a list.
            publish(&pending, apps.clone());
            if busy.swap(true, Ordering::AcqRel) {
                return;
            }
            let changed = hydrate(&mut apps, &root);
            busy.store(false, Ordering::Release);
            if changed {
                publish(&pending, apps);
            }
        });
    }
}

/// Replaces Steam's `appid_674940`-style names with the real titles and fills
/// in the kind, so the library can tell a game from a tool. Also pulls the
/// poster Steam never cached for a game that was licensed but never installed.
fn hydrate(apps: &mut [InstalledApp], root: &Path) -> bool {
    let mut changed = false;
    for app in apps.iter_mut() {
        let known = meta::cached(app.appid);
        // Missing kind means the store was never asked, even for an app whose
        // name Steam already wrote correctly.
        let wanted = app.lua_only || app.kind.is_empty() || meta::is_placeholder(&app.name, app.appid);
        if known.is_none() && wanted {
            if let Some(fresh) = meta::fetch(app.appid) {
                if !fresh.name.is_empty() {
                    app.name = fresh.name;
                }
                if !fresh.kind.is_empty() {
                    app.kind = fresh.kind;
                }
                changed = true;
            }
        } else if app.kind.is_empty() {
            if let Some(known) = known {
                if !known.kind.is_empty() {
                    app.kind = known.kind;
                    changed = true;
                }
            }
        }
        if app.lua_only || steam::has_lua(root, app.appid) {
            if meta::fetch_cover(app.appid) {
                changed = true;
            }
        }
        // The store answers 429 above a few requests per second.
        std::thread::sleep(Duration::from_millis(120));
    }
    changed
}

fn publish(slot: &Arc<Mutex<Option<Vec<InstalledApp>>>>, apps: Vec<InstalledApp>) {
    if let Ok(mut slot) = slot.lock() {
        *slot = Some(apps);
    }
}

// ----------------------------------------------------------------- helpers --

fn cover_path(app: &InstalledApp, root: &Path) -> Option<PathBuf> {
    let lib = PathBuf::from(&app.library);
    for base in [lib.join("appcache"), root.join("appcache")] {
        let dir = base.join("librarycache").join(app.appid.to_string());
        for name in ["library_600x900.jpg", "header.jpg"] {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    // Downloaded by `meta::fetch_cover` for games Steam never cached a poster for.
    let downloaded = steam::data_dir()
        .join("covers")
        .join(format!("{}.jpg", app.appid));
    downloaded.is_file().then_some(downloaded)
}

fn size_label(bytes: u64) -> String {
    match bytes {
        0 => String::new(),
        b if b >= 1_073_741_824 => format!("{:.1} GB", b as f64 / 1_073_741_824.0),
        b => format!("{} MB", b / 1_048_576),
    }
}

fn parse_appid(text: &str) -> Option<u32> {
    let digits: String = text
        .chars()
        .skip_while(|c| !c.is_ascii_digit())
        .take_while(|c| c.is_ascii_digit())
        .collect();
    digits.parse().ok().filter(|id| *id > 0)
}

/// Opens a URL, file or folder through the Win32 shell. `cmd /C start` used to
/// flash a console window on every call; ShellExecuteW never creates one.
pub(crate) fn shell_open(target: &str) -> bool {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;

    let file: Vec<u16> = target.encode_utf16().chain(std::iter::once(0)).collect();
    let operation: Vec<u16> = "open\0".encode_utf16().collect();
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            operation.as_ptr(),
            file.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            1, // SW_SHOWNORMAL
        )
    };
    result as isize > 32
}

fn open_external(target: &str) -> bool {
    shell_open(target)
}

fn reveal(path: &Path) {
    let _ = std::process::Command::new("explorer").arg(path).spawn();
}

fn copy_text(text: &str) {
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
    use windows_sys::Win32::System::Ole::CF_UNICODETEXT;

    let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    let bytes = wide.len() * std::mem::size_of::<u16>();
    unsafe {
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            return;
        }
        EmptyClipboard();
        let handle = GlobalAlloc(GMEM_MOVEABLE, bytes);
        if !handle.is_null() {
            let dst = GlobalLock(handle);
            if !dst.is_null() {
                std::ptr::copy_nonoverlapping(wide.as_ptr(), dst as *mut u16, wide.len());
                GlobalUnlock(handle);
                SetClipboardData(CF_UNICODETEXT as u32, handle);
            }
        }
        CloseClipboard();
    }
}

fn pick_folder(title: &str) -> Option<PathBuf> {
    use windows_sys::Win32::UI::Shell::{
        SHBrowseForFolderW, SHGetPathFromIDListW, BIF_NEWDIALOGSTYLE, BIF_RETURNONLYFSDIRS,
        BROWSEINFOW,
    };

    let title: Vec<u16> = title.encode_utf16().chain(std::iter::once(0)).collect();
    let mut display = [0u16; 260];
    let browse = BROWSEINFOW {
        hwndOwner: std::ptr::null_mut(),
        pidlRoot: std::ptr::null_mut(),
        pszDisplayName: display.as_mut_ptr(),
        lpszTitle: title.as_ptr(),
        ulFlags: BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE,
        lpfn: None,
        lParam: 0,
        iImage: 0,
    };
    unsafe {
        let id = SHBrowseForFolderW(&browse);
        if id.is_null() {
            return None;
        }
        let mut buffer = [0u16; 1024];
        if SHGetPathFromIDListW(id, buffer.as_mut_ptr()) == 0 {
            return None;
        }
        let len = buffer.iter().position(|c| *c == 0).unwrap_or(0);
        Some(PathBuf::from(String::from_utf16_lossy(&buffer[..len])))
    }
}

/// Native open-file dialog restricted to the image types the webview can paint.
fn pick_image(title: &str) -> Option<PathBuf> {
    use windows_sys::Win32::UI::Controls::Dialogs::{
        GetOpenFileNameW, OFN_EXPLORER, OFN_FILEMUSTEXIST, OFN_PATHMUSTEXIST, OPENFILENAMEW,
    };

    let title: Vec<u16> = title.encode_utf16().chain(std::iter::once(0)).collect();
    let filter: Vec<u16> =
        "Immagini\0*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp;*.avif\0Tutti i file\0*.*\0\0"
            .encode_utf16()
            .collect();
    let mut file = [0u16; 1024];

    let mut dialog: OPENFILENAMEW = unsafe { std::mem::zeroed() };
    dialog.lStructSize = std::mem::size_of::<OPENFILENAMEW>() as u32;
    dialog.lpstrFilter = filter.as_ptr();
    dialog.lpstrFile = file.as_mut_ptr();
    dialog.nMaxFile = file.len() as u32;
    dialog.lpstrTitle = title.as_ptr();
    dialog.Flags = OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_EXPLORER;

    if unsafe { GetOpenFileNameW(&mut dialog) } == 0 {
        return None;
    }
    let len = file.iter().position(|c| *c == 0).unwrap_or(0);
    Some(PathBuf::from(String::from_utf16_lossy(&file[..len])))
}

// ------------------------------------------------------------- cover server --
/// Loopback image server. The webview asks for `http://127.0.0.1:6768/cover/<id>`
/// and gets the JPEG straight out of the Steam cache, so posters never travel
/// through the IPC bridge as bytes. The same port also answers the two slots the
/// user can fill from settings: `/appearance/wallpaper` and `/appearance/logo`.
fn spawn_cover_server(
    covers: Covers,
    appearance: SharedAppearance,
    thumbs: Arc<Mutex<HashMap<u32, String>>>,
) {
    std::thread::spawn(move || {
        use std::io::{BufRead, BufReader, Write};
        use std::net::{TcpListener, TcpStream};

        let Ok(listener) = TcpListener::bind(format!("127.0.0.1:{COVER_PORT}")) else {
            return;
        };

        for stream in listener.incoming().flatten() {
            let covers = covers.clone();
            let appearance = appearance.clone();
            let thumbs = thumbs.clone();
            std::thread::spawn(move || {
                let _ = serve_image(stream, covers, appearance, thumbs);
            });
        }

        fn mime_for(path: &Path) -> &'static str {
            match path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase()
                .as_str()
            {
                "png" => "image/png",
                "webp" => "image/webp",
                "gif" => "image/gif",
                "avif" => "image/avif",
                "bmp" => "image/bmp",
                _ => "image/jpeg",
            }
        }

        fn serve_image(
            mut stream: TcpStream,
            covers: Covers,
            appearance: SharedAppearance,
            thumbs: Arc<Mutex<HashMap<u32, String>>>,
        ) -> std::io::Result<()> {
            let mut reader = BufReader::new(stream.try_clone()?);
            let mut line = String::new();
            reader.read_line(&mut line)?;

            loop {
                let mut header = String::new();
                if reader.read_line(&mut header)? == 0 {
                    break;
                }
                if header.trim().is_empty() {
                    break;
                }
            }

            let path = line
                .split_whitespace()
                .nth(1)
                .unwrap_or("/")
                .split('?')
                .next()
                .unwrap_or("/")
                .to_string();

            // Catalogue header images are fetched once and cached on disk
            // under the app data folder, keyed by appid.
            let denuvo_thumb = |id: u32| -> Option<PathBuf> {
                let dir = steam::data_dir().join("denuvo-thumbs");
                let file = dir.join(format!("{id}.jpg"));
                if file.metadata().map(|m| m.len() > 0).unwrap_or(false) {
                    return Some(file);
                }
                let url = thumbs.lock().ok()?.get(&id).cloned()?;
                let agent = ureq::AgentBuilder::new()
                    .timeout(std::time::Duration::from_secs(15))
                    .build();
                let resp = agent
                    .get(&url)
                    .set(
                        "User-Agent",
                        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                    )
                    .call()
                    .ok()?;
                let mut bytes = Vec::new();
                use std::io::Read as _;
                resp.into_reader()
                    .take(4 * 1024 * 1024)
                    .read_to_end(&mut bytes)
                    .ok()?;
                if bytes.is_empty() {
                    return None;
                }
                std::fs::create_dir_all(&dir).ok()?;
                std::fs::write(&file, &bytes).ok()?;
                Some(file)
            };

            let served: Option<(PathBuf, &'static str)> = match path.as_str() {
                "/appearance/wallpaper" => appearance
                    .lock()
                    .ok()
                    .and_then(|a| a.wallpaper.clone())
                    .map(|p| {
                        let mime = mime_for(&p);
                        (p, mime)
                    }),
                "/appearance/logo" => appearance
                    .lock()
                    .ok()
                    .and_then(|a| a.logo.clone())
                    .map(|p| {
                        let mime = mime_for(&p);
                        (p, mime)
                    }),
                _ if path.starts_with("/denuvo/") => path
                    .strip_prefix("/denuvo/")
                    .and_then(|tail| tail.parse::<u32>().ok())
                    .and_then(denuvo_thumb)
                    .map(|p| (p, "image/jpeg")),
                _ => path
                    .rsplit('/')
                    .next()
                    .and_then(|tail| tail.parse::<u32>().ok())
                    .and_then(|id| covers.lock().ok().and_then(|c| c.get(&id).cloned().flatten()))
                    .map(|p| (p, "image/jpeg")),
            };

            let body = served.and_then(|(path, mime)| {
                std::fs::read(path)
                    .ok()
                    .map(|bytes| (bytes, mime))
            });

            match body {
                Some((bytes, mime)) => {
                    let head = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nCache-Control: max-age=86400\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        bytes.len()
                    );
                    stream.write_all(head.as_bytes())?;
                    stream.write_all(&bytes)?;
                }
                None => {
                    // `no-store` keeps a poster that arrives later from being
                    // shadowed by a cached 404.
                    stream.write_all(
                        b"HTTP/1.1 404 Not Found\r\nCache-Control: no-store\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                    )?;
                }
            }
            stream.flush()
        }
    });
}

// ---------------------------------------------------------------- snapshot --

fn build_snapshot(state: &AppState) -> Snapshot {
    let Ok(mut inner) = state.inner.lock() else {
        return Snapshot {
            version: env!("CARGO_PKG_VERSION").into(),
            steam_running: false,
            steam_available: false,
            steam_root: String::new(),
            api_online: false,
            port: api::PORT,
            data_dir: String::new(),
            overlay_ok: false,
            overlay_text: "Overlay mai iniettato".into(),
            cover_version: 0,
            appearance: AppearanceDto {
                wallpaper: false,
                logo: false,
                version: 0,
            },
            apps: Vec::new(),
            logs: Vec::new(),
            downloads: Vec::new(),
            settings: SettingsDto {
                steam_override: String::new(),
                source_template: String::new(),
                sources: String::new(),
                update_url: String::new(),
                apis_url: String::new(),
                close_to_tray: false,
                auto_restart: true,
                discord_rpc: true,
                accent: "#8b7cff".into(),
                animations: true,
                glass: true,
                poll_ms: 700,
                lang: "it".into(),
                lang_chosen: false,
                luatools_cookie: String::new(),
            },
            plugin: PluginDto {
                installed: false,
                version: String::new(),
                checked_remote: false,
                up_to_date: false,
                remote_version: String::new(),
                note: String::new(),
            },
            focus: None,
        };
    };

    // Each shared slot is cloned out before locking: holding a field guard
    // while writing a sibling field would borrow all of `Inner` twice.
    let pending_apps = inner.apps_pending.clone();
    if let Some(fresh) = pending_apps.lock().ok().and_then(|mut slot| slot.take()) {
        let live: Vec<u32> = fresh.iter().map(|a| a.appid).collect();
        let covers = inner.covers.clone();
        if let Ok(mut cache) = covers.lock() {
            cache.retain(|id, _| live.contains(id));
        }
        inner.apps = fresh;
    }

    if inner.status_at.elapsed() >= STATUS_EVERY {
        let root = inner.core.lock().ok().and_then(|c| c.root.clone());
        // Installation state comes off disk, but the remote comparison is a
        // result the user already asked for — carry it across refreshes.
        let mut fresh = plugin::read_status(root.as_deref());
        fresh.checked_remote = inner.status.checked_remote;
        fresh.up_to_date = inner.status.up_to_date;
        fresh.remote_version = inner.status.remote_version.clone();
        fresh.note = inner.status.note.clone();
        inner.status = fresh;
        inner.status_at = Instant::now();
    }

    let pending_remote = inner.remote_pending.clone();
    if let Some((up_to_date, remote, note)) = pending_remote.lock().ok().and_then(|mut s| s.take()) {
        inner.status.checked_remote = true;
        inner.status.up_to_date = up_to_date;
        inner.status.remote_version = remote;
        inner.status.note = note;
    }

    let root = inner.core.lock().ok().and_then(|c| c.root.clone());
    let api_online = inner
        .core
        .lock()
        .map(|c| c.api_ok.load(Ordering::Relaxed))
        .unwrap_or(false);

    // The Steam overlay drives these three flags over the local API: bring the
    // window forward and hand the webview a one-shot navigation request.
    let mut focus: Option<Nav> = None;
    let mut rescan = false;
    if let Ok(core) = inner.core.lock() {
        let wants_settings = core.focus_settings.swap(false, Ordering::Relaxed);
        let wants_fix = core.open_app.lock().ok().and_then(|mut slot| slot.take());
        rescan = core.refresh_apps.swap(false, Ordering::Relaxed);
        if let Some(appid) = wants_fix {
            focus = Some(Nav {
                page: "library".into(),
                search: appid.to_string(),
            });
        } else if wants_settings {
            focus = Some(Nav {
                page: "settings".into(),
                search: String::new(),
            });
        }
    }

    if focus.is_some() || rescan {
        if let Some(window) = inner
            .handle
            .as_ref()
            .and_then(|h| h.get_webview_window("main"))
        {
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
        if let Some(nav) = focus.as_ref() {
            if let Ok(mut guard) = inner.core.lock() {
                guard.log(
                    Level::Info,
                    format!("richiesta dall'overlay: apri {}", nav.page),
                );
            }
        }
    }

    if rescan {
        let pending = inner.apps_pending.clone();
        let root = root.clone();
        std::thread::spawn(move || {
            let apps = root.as_deref().map(steam::installed_apps).unwrap_or_default();
            if let Ok(mut slot) = pending.lock() {
                *slot = Some(apps);
            }
        });
    }

    let mut apps = Vec::with_capacity(inner.apps.len());
    let cover_cache = inner.covers.clone();
    let mut covers = cover_cache.lock().ok();
    for app in &inner.apps {
        let has_lua = root.as_deref().map(|r| steam::has_lua(r, app.appid)).unwrap_or(false);
        if let (Some(cache), Some(root)) = (covers.as_mut(), root.as_deref()) {
            // A miss is re-checked every frame: the poster may have been
            // downloaded by the background pass since the last snapshot.
            let stale = cache.get(&app.appid).is_none_or(Option::is_none);
            if stale {
                cache.insert(app.appid, cover_path(app, root));
            }
        }
        apps.push(Game {
            appid: app.appid,
            title: app.name.clone(),
            category: if app.lua_only {
                "Lua pronta".into()
            } else if has_lua {
                "Lua".into()
            } else {
                "Vanilla".into()
            },
            status: if app.lua_only {
                "Non installata".into()
            } else if has_lua {
                "Lua attiva".into()
            } else {
                "Senza lua".into()
            },
            meta: size_label(app.size_bytes),
            has_lua,
            kind: app.kind.clone(),
            tone: if app.lua_only {
                2
            } else if has_lua {
                1
            } else {
                0
            },
        });
    }
    drop(covers);

    let mut logs = Vec::new();
    let mut downloads = Vec::new();
    if let Ok(core) = inner.core.lock() {
        for line in &core.log {
            logs.push(LogDto {
                at: line.at.clone(),
                level: match line.level {
                    Level::Info => 0,
                    Level::Good => 1,
                    Level::Bad => 3,
                },
                text: line.text.clone(),
            });
        }
        let mut jobs: Vec<_> = core.jobs.values().collect();
        jobs.sort_by_key(|j| std::cmp::Reverse(j.appid));
        for job in jobs {
            let title = inner
                .apps
                .iter()
                .find(|a| a.appid == job.appid)
                .map(|a| a.name.clone())
                .unwrap_or_else(|| format!("App {}", job.appid));
            let kind = match job.phase {
                api::Phase::Idle => 1,
                api::Phase::Checking | api::Phase::Downloading => 0,
                api::Phase::Done => 2,
                api::Phase::Failed | api::Phase::Cancelled => 3,
            };
            let phase = match job.phase {
                api::Phase::Idle => "In coda",
                api::Phase::Checking => "Controllo",
                api::Phase::Downloading => "Download",
                api::Phase::Done => "Completato",
                api::Phase::Failed => "Fallito",
                api::Phase::Cancelled => "Annullato",
            };
            let size = inner
                .apps
                .iter()
                .find(|a| a.appid == job.appid)
                .map(|a| size_label(a.size_bytes))
                .unwrap_or_default();
            downloads.push(Download {
                appid: job.appid,
                title,
                source: if job.message.is_empty() {
                    job.source.clone()
                } else {
                    job.message.clone()
                },
                phase: phase.into(),
                phase_kind: kind,
                progress: job.progress,
                size,
                can_stop: kind == 0 || kind == 1,
                can_retry: kind == 3,
            });
        }
    }

    let (overlay_ok, overlay_text) = match &inner.injection {
        Some((ok, text)) => (*ok, text.clone()),
        None => (false, "Overlay mai iniettato".to_string()),
    };

    Snapshot {
        version: env!("CARGO_PKG_VERSION").into(),
        steam_running: steam::is_steam_running(),
        steam_available: root.is_some(),
        steam_root: root
            .as_deref()
            .map(|p| p.display().to_string())
            .unwrap_or_default(),
        api_online,
        port: api::PORT,
        data_dir: steam::data_dir().display().to_string(),
        overlay_ok,
        overlay_text,
        cover_version: inner.cover_version,
        appearance: AppearanceDto {
            wallpaper: inner.settings.wallpaper.is_some(),
            logo: inner.settings.logo.is_some(),
            version: inner.appearance_version,
        },
        apps,
        logs,
        downloads,
        settings: SettingsDto {
            steam_override: inner.settings.steam_override.clone().unwrap_or_default(),
            source_template: inner.settings.source_template.clone(),
            sources: inner.settings.sources.join("\n"),
            update_url: inner.settings.update_url.clone(),
            apis_url: inner.settings.apis_url.clone(),
            close_to_tray: inner.settings.close_to_tray,
            auto_restart: inner.settings.auto_restart,
            discord_rpc: inner.settings.discord_rpc,
            accent: inner.settings.accent.clone(),
            animations: inner.settings.animations,
            glass: inner.settings.glass,
            poll_ms: inner.settings.poll_ms,
            lang: inner.settings.lang.clone(),
            lang_chosen: inner.settings.lang_chosen,
            luatools_cookie: inner.settings.luatools_cookie.clone(),
        },
        plugin: PluginDto {
            installed: inner.status.installed,
            version: inner.status.version.clone().unwrap_or_default(),
            checked_remote: inner.status.checked_remote,
            up_to_date: inner.status.up_to_date,
            remote_version: inner.status.remote_version.clone().unwrap_or_default(),
            note: inner.status.note.clone().unwrap_or_default(),
        },
        focus,
    }
}

// ---------------------------------------------------------------- commands --

type Res = Result<String, String>;

#[tauri::command]
fn snapshot(state: State<AppState>) -> Snapshot {
    build_snapshot(&state)
}

#[tauri::command]
fn refresh_all(state: State<AppState>) -> Res {
    state.rescan_apps();
    if let Ok(mut inner) = state.inner.lock() {
        inner.status_at = Instant::now() - STATUS_EVERY;
        if let Ok(mut core) = inner.core.lock() {
            core.log(Level::Info, "Sincronizzazione libreria");
        }
    }
    Ok("Sincronizzazione in corso".into())
}

#[tauri::command]
fn add_game(state: State<AppState>, input: String) -> Res {
    let Some(appid) = parse_appid(&input) else {
        return Err("Inserisci un AppID numerico o un link allo store".into());
    };
    let core = {
        let inner = state.inner.lock().map_err(|_| "stato non disponibile")?;
        inner.core.clone()
    };
    api::start_job(&core, appid, None);
    Ok(format!("Download avviato per {appid}"))
}

#[tauri::command]
fn cancel_job(state: State<AppState>, appid: u32) -> Res {
    let inner = state.inner.lock().map_err(|_| "stato non disponibile")?;
    if let Ok(core) = inner.core.lock() {
        if let Some(job) = core.jobs.get(&appid) {
            job.cancel.store(true, Ordering::Relaxed);
        }
    }
    Ok(format!("Job {appid} annullato"))
}

#[tauri::command]
fn retry_job(state: State<AppState>, appid: u32) -> Res {
    let core = {
        let inner = state.inner.lock().map_err(|_| "stato non disponibile")?;
        inner.core.clone()
    };
    api::start_job(&core, appid, None);
    Ok(format!("Nuovo tentativo per {appid}"))
}

#[tauri::command]
fn install_plugin(state: State<AppState>) -> Res {
    let root = state.root();
    if root.is_none() {
        return Err("Steam non trovato: imposta il percorso prima".into());
    }
    let dirs = plugin::install(root.as_deref())?;
    if let Ok(mut inner) = state.inner.lock() {
        inner.status_at = Instant::now() - STATUS_EVERY;
    }
    Ok(format!(
        "Plugin installato in {}",
        dirs.iter()
            .map(|d| d.display().to_string())
            .collect::<Vec<_>>()
            .join(" + ")
    ))
}

#[tauri::command]
fn uninstall_plugin(state: State<AppState>) -> Res {
    let root = state.root();
    plugin::uninstall(root.as_deref())?;
    if let Ok(mut inner) = state.inner.lock() {
        inner.status_at = Instant::now() - STATUS_EVERY;
    }
    Ok("Plugin rimosso".into())
}

#[tauri::command]
fn check_updates(state: State<AppState>) -> Res {
    let (url, pending) = {
        let inner = state.inner.lock().map_err(|_| "stato non disponibile")?;
        (
            inner.settings.update_url.clone(),
            inner.remote_pending.clone(),
        )
    };
    std::thread::spawn(move || {
        let remote = plugin::remote_tag(&url);
        let result = plugin::check_updates(remote);
        if let Ok(mut slot) = pending.lock() {
            *slot = Some(result);
        }
    });
    Ok("Controllo aggiornamenti in corso".into())
}

// App self-update: the signed manifest lives at `plugins.updater.endpoints`,
// the signature is checked against the pubkey baked into tauri.conf.json, and
// NSIS installs in passive mode so no wizard shows up.
#[tauri::command]
async fn app_update_check(app: tauri::AppHandle) -> Res {
    use tauri_plugin_updater::UpdaterExt;
    let updater = app.updater().map_err(|e| e.to_string())?;
    match updater.check().await {
        Ok(Some(update)) => Ok(update.version.clone()),
        Ok(None) => Ok(String::new()),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
async fn app_update_install(app: tauri::AppHandle) -> Res {
    use tauri_plugin_updater::UpdaterExt;
    let updater = app.updater().map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Err("nessun aggiornamento disponibile".into());
    };
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    app.restart();
}

#[tauri::command]
fn open_plugin_folder() -> Res {    let dir = plugin::plugin_dir();
    let _ = std::fs::create_dir_all(&dir);
    reveal(&dir);
    Ok(String::new())
}

#[tauri::command]
fn open_data_dir(state: State<AppState>) -> Res {
    let dir = steam::data_dir();
    let _ = std::fs::create_dir_all(&dir);
    reveal(&dir);
    let _ = state;
    Ok(String::new())
}

#[tauri::command]
fn discord_activity(page: String) {
    discord::set_activity(&page);
}

#[tauri::command]
fn inject_overlay(state: State<AppState>) -> Res {
    let Some(root) = state.root() else {
        return Err("Steam non trovato".into());
    };

    let (ok, text) = if !steam::is_steam_running() {
        let created = cef::ensure_marker(&root);
        (
            false,
            if created {
                "Steam è chiuso: debug CEF abilitato, l'overlay parte al prossimo avvio".to_string()
            } else {
                "Steam è chiuso: avvia Steam per vedere l'overlay".to_string()
            },
        )
    } else {
        cef::ensure_marker(&root);
        match cef::inject(plugin::OVERLAY_BUNDLE) {
            Ok(target) => (true, format!("Overlay iniettato in {target}")),
            Err(e) => (false, format!("Iniezione non riuscita: {e}")),
        }
    };

    if let Ok(mut inner) = state.inner.lock() {
        inner.injection = Some((ok, text.clone()));
        if let Ok(mut core) = inner.core.lock() {
            core.log(if ok { Level::Good } else { Level::Info }, text.clone());
        }
    }
    Ok(text)
}

#[tauri::command]
fn restart_steam(state: State<AppState>) -> Res {
    let Some(root) = state.root() else {
        return Err("Steam non trovato".into());
    };
    std::thread::spawn(move || {
        let _ = steam::restart_steam(&root);
    });
    Ok("Riavvio di Steam in corso".into())
}

#[tauri::command]
fn open_app(state: State<AppState>, appid: u32) -> Res {
    if let Some(root) = state.root() {
        steam::ensure_running(&root);
    }
    if !open_external(&format!("steam://rungameid/{appid}")) {
        return Err("Steam non ha risposto: avvialo e riprova".into());
    }
    Ok(String::new())
}

#[tauri::command]
fn open_store(state: State<AppState>, appid: u32) -> Res {
    if let Some(root) = state.root() {
        steam::ensure_running(&root);
    }
    if !open_external(&format!("steam://store/{appid}")) {
        return Err("Impossibile aprire lo Store: Steam non risponde".into());
    }
    Ok(String::new())
}

#[derive(Serialize)]
struct StoreHit {
    appid: u32,
    title: String,
}

/// Percent-encodes everything outside the unreserved set; the term goes into a
/// query string, so a raw `&` or space would otherwise reshape the request.
fn encode_query(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

/// Steam's own store search, so the catalogue reaches every app on the store
/// instead of the curated list. Blocking on a worker thread via Tauri's async
/// runtime keeps the UI responsive; 8 s is the ceiling for a slow CDN.
#[tauri::command]
async fn store_search(term: String, lang: Option<String>) -> Result<Vec<StoreHit>, String> {
    let term = term.trim();
    if term.is_empty() {
        return Ok(Vec::new());
    }
    let language = if lang.as_deref() == Some("en") {
        "english"
    } else {
        "italian"
    };
    let url = format!(
        "https://store.steampowered.com/api/storesearch/?term={}&l={language}&cc=IT",
        encode_query(term)
    );
    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(8))
        .build();
    let body: serde_json::Value = agent
        .get(&url)
        .call()
        .map_err(|e| format!("Ricerca non disponibile: {e}"))?
        .into_json()
        .map_err(|e| format!("Risposta non valida: {e}"))?;
    let items = body
        .get("items")
        .and_then(|v| v.as_array())
        .map(|v| v.as_slice())
        .unwrap_or_default();
    Ok(items
        .iter()
        .filter(|item| item.get("type").and_then(|v| v.as_str()) != Some("sub"))
        .filter_map(|item| {
            Some(StoreHit {
                appid: item.get("id")?.as_u64()? as u32,
                title: item.get("name")?.as_str()?.to_string(),
            })
        })
        .take(80)
        .collect())
}

/// On-demand version of the startup repair, with the reason each app is still
/// stuck at 0 B in the message the UI toasts.
#[tauri::command]
fn repair_manifests(state: State<AppState>) -> Res {
    let shared = state
        .inner
        .lock()
        .map_err(|_| "stato non disponibile")?
        .core
        .clone();
    let report = api::repair_library(&shared);
    // Always all four fields: one shape, so the EN table needs one pattern.
    Ok(format!(
        "Dimensioni: {} a posto, {} sistemati, {} senza manifest, {} senza chiave",
        report.ok, report.fixed, report.no_manifest, report.no_key
    ))
}

#[tauri::command]
fn remove_app(state: State<AppState>, appid: u32) -> Res {
    let Some(root) = state.root() else {
        return Err("Steam non trovato".into());
    };
    let (removed, manifest) = steam::forget_app(&root, appid);
    if removed || manifest {
        state.rescan_apps();
    }
    Ok(if removed || manifest {
        format!("Rimosso {appid} dalla libreria (lua {removed}, voce {manifest})")
    } else {
        format!("Nessuna traccia di {appid}")
    })
}

#[tauri::command]
fn run_tool(state: State<AppState>, id: String) -> Res {
    match id.as_str() {
        "install-plugin" => install_plugin(state),
        "check-updates" => check_updates(state),
        "open-plugin" => open_plugin_folder(),
        "refresh-all" => refresh_all(state),
        "inject" => inject_overlay(state),
        "restart-steam" => restart_steam(state),
        "repair-manifests" => repair_manifests(state),
        "copy-api" => copy_api(),
        "open-data" => open_data_dir(state),
        "clear-covers" => clear_covers(state),
        _ => Ok(String::new()),
    }
}

/// Opens the lua.tools login in its own window and keeps the session cookie
/// Discord leaves behind. `cookies()` deadlocks on Windows when it runs on a
/// command thread, so the poll lives on a thread of its own.
#[tauri::command]
async fn luatools_login(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<String, String> {
    use tauri::{WebviewUrl, WebviewWindowBuilder};

    // Replace a leftover window from an interrupted attempt so the label is free.
    if let Some(stale) = app.get_webview_window("luatools-login") {
        let _ = stale.close();
    }

    let login_url: tauri::Url = "https://lua.tools/"
        .parse()
        .map_err(|e| format!("{e:?}"))?;

    // Start blank, drop any session cookie the shared WebView2 profile kept
    // from the previous login, then load the page: otherwise the old cookie
    // passes the probe and the window closes before the page is clickable.
    let window = WebviewWindowBuilder::new(
        &app,
        "luatools-login",
        WebviewUrl::External("about:blank".parse().map_err(|e| format!("{e:?}"))?),
    )
    .title("lua.tools")
    .inner_size(560.0, 780.0)
    .build()
    .map_err(|e| e.to_string())?;

    let (tx, rx) = std::sync::mpsc::channel::<Option<String>>();
    let probe = window.clone();
    let handle = app.clone();
    std::thread::spawn(move || {
        if let Ok(cookies) = probe.cookies() {
            for cookie in cookies {
                let domain = cookie.domain().unwrap_or_default();
                if domain.contains("lua.tools") && cookie.name().contains("auth-token") {
                    let _ = probe.delete_cookie(cookie);
                }
            }
        }
        let _ = probe.navigate(login_url);

        let deadline = Instant::now() + Duration::from_secs(300);
        let mut checked = String::new();
        while Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(800));
            // The user closed the window themselves: stop waiting right away.
            if handle.get_webview_window("luatools-login").is_none() {
                let _ = tx.send(None);
                return;
            }
            let Ok(cookies) = probe.cookies() else {
                continue;
            };
            let Some(header) = session_cookie(&cookies) else {
                continue;
            };
            // A token cookie can already sit in the store (expired session,
            // PKCE verifier): only the download route proves a real login, so
            // validate before closing the window or the user never gets to try.
            if header == checked {
                continue;
            }
            checked = header.clone();
            if crate::luatools::session_ok(&header) {
                let _ = tx.send(Some(header));
                return;
            }
        }
    });

    let header = match rx.recv_timeout(Duration::from_secs(310)) {
        Ok(Some(header)) => header,
        Ok(None) => return Err("accesso non completato".to_string()),
        Err(_) => {
            let _ = window.close();
            return Err("accesso non completato".to_string());
        }
    };
    let _ = window.close();

    let mut settings = {
        let inner = state.inner.lock().map_err(|_| "stato non disponibile")?;
        inner.settings.clone()
    };
    settings.luatools_cookie = header.clone();
    api::save_settings(&settings);
    if let Ok(mut inner) = state.inner.lock() {
        inner.settings = settings.clone();
        if let Ok(mut core) = inner.core.lock() {
            core.settings = settings;
        }
    }
    Ok(header)
}

fn tag_dto(tag: &denuvo::Tag) -> DenuvoTagDto {
    DenuvoTagDto {
        name: tag.name.clone(),
        slug: tag.slug.clone(),
        color: tag.color.clone(),
    }
}

fn denuvo_fix(appid: u32, fix_id: &str) -> Result<denuvo::Fix, String> {
    if !denuvo::valid_fix_id(fix_id) {
        return Err("identificativo fix non valido".into());
    }
    let resp = denuvo::fixes(appid)?;
    resp.fixes
        .into_iter()
        .find(|f| f.id == fix_id)
        .ok_or_else(|| "fix Denuvo non trovato per questo gioco".to_string())
}

fn denuvo_context(state: &AppState) -> Result<(PathBuf, String), String> {
    let inner = state.inner.lock().map_err(|_| "stato non disponibile")?;
    let root = inner
        .core
        .lock()
        .ok()
        .and_then(|c| c.root.clone())
        .ok_or_else(|| "Steam non trovato".to_string())?;
    let cookie = inner.settings.luatools_cookie.trim().to_string();
    if cookie.is_empty() {
        return Err("accedi a lua.tools per scaricare i contenuti Denuvo".into());
    }
    Ok((root, cookie))
}

fn log_core(state: &AppState, level: Level, text: String) {
    if let Ok(inner) = state.inner.lock() {
        if let Ok(mut core) = inner.core.lock() {
            core.log(level, text);
        }
    }
}

/// Every game in the public lua.tools Denuvo catalogue, marking which ones sit
/// in the local library and loading fixes only for those matches.
#[tauri::command]
async fn denuvo_scan(state: State<'_, AppState>) -> Result<DenuvoScanDto, String> {
    let (root, apps, logged_in) = {
        let inner = state.inner.lock().map_err(|_| "stato non disponibile")?;
        let root = inner.core.lock().ok().and_then(|c| c.root.clone());
        let apps: HashMap<u32, String> = inner
            .apps
            .iter()
            .map(|a| (a.appid, a.name.clone()))
            .collect();
        let logged_in = !inner.settings.luatools_cookie.trim().is_empty();
        (root, apps, logged_in)
    };
    let Some(root) = root else {
        return Err("Steam non trovato".into());
    };

    let mut scan = DenuvoScanDto {
        logged_in,
        total_listings: 0,
        games: Vec::new(),
        error: String::new(),
    };
    let listings = match denuvo::listings() {
        Ok(listings) => listings,
        Err(e) => {
            scan.error = e;
            return Ok(scan);
        }
    };
    scan.total_listings = listings.games.len();
    if let Ok(inner) = state.inner.lock() {
        if let Ok(mut thumbs) = inner.denuvo_thumbs.lock() {
            thumbs.clear();
            for listing in &listings.games {
                if let (Ok(appid), true) = (
                    listing.appid.parse::<u32>(),
                    !listing.header_image.trim().is_empty(),
                ) {
                    thumbs.insert(appid, listing.header_image.clone());
                }
            }
        }
    }

    let mut games: Vec<(u32, DenuvoGameDto)> = listings
        .games
        .into_iter()
        .filter_map(|listing| {
            let appid = listing.appid.parse::<u32>().ok().filter(|id| *id > 0)?;
            let local_name = apps.get(&appid).cloned();
            let in_library = local_name.is_some();
            let install_dir = if in_library {
                denuvo::install_dir(&root, appid)
            } else {
                None
            };
            let game = DenuvoGameDto {
                appid,
                title: if listing.name.trim().is_empty() {
                    local_name.unwrap_or_default()
                } else {
                    listing.name.clone()
                },
                header_image: listing.header_image,
                fix_count: listing.fix_count,
                tags: listing.tags.iter().map(tag_dto).collect(),
                in_library,
                has_lua: in_library && steam::has_lua(&root, appid),
                installed: install_dir.is_some(),
                install_dir: install_dir
                    .as_ref()
                    .map(|p| p.display().to_string())
                    .unwrap_or_default(),
                fixes: Vec::new(),
                error: String::new(),
            };
            Some((appid, game))
        })
        .collect();

    for (appid, game) in games.iter_mut() {
        if !game.in_library {
            continue;
        }
        let install_dir = if game.install_dir.is_empty() {
            None
        } else {
            Some(std::path::PathBuf::from(&game.install_dir))
        };
        match denuvo::fixes(*appid) {
            Ok(resp) => {
                game.fixes = resp
                    .fixes
                    .into_iter()
                    .map(|f| DenuvoFixDto {
                        applied: install_dir
                            .as_ref()
                            .is_some_and(|d| denuvo::has_record(d, &f.id)),
                        manifest_filename: f.manifest_filename.unwrap_or_default(),
                        fix_filename: f.fix_filename.unwrap_or_default(),
                        created_at: f.created_at.unwrap_or_default(),
                        has_manifest: f.has_manifest,
                        has_fix: f.has_fix,
                        tags: f.tags.iter().map(tag_dto).collect(),
                        description: f.description.unwrap_or_default(),
                        title: f.title.unwrap_or_default(),
                        id: f.id,
                    })
                    .collect();
            }
            Err(e) => game.error = e,
        }
    }

    games.sort_by(|a, b| {
        b.1.in_library
            .cmp(&a.1.in_library)
            .then_with(|| a.1.title.to_lowercase().cmp(&b.1.title.to_lowercase()))
    });
    scan.games = games.into_iter().map(|(_, game)| game).collect();
    Ok(scan)
}

#[tauri::command]
async fn denuvo_manifest(state: State<'_, AppState>, appid: u32, fix_id: String) -> Res {
    let fix = denuvo_fix(appid, &fix_id)?;
    if !fix.has_manifest {
        return Err("questo fix non offre un manifest".into());
    }
    let (root, cookie) = denuvo_context(&state)?;
    let bytes = denuvo::download_bytes(&fix_id, "manifest", &cookie)?;
    let message = denuvo::install_manifest(&root, appid, &bytes)?;
    log_core(&state, Level::Good, format!("denuvo manifest {appid}: {message}"));
    state.rescan_apps();
    Ok(message)
}

#[tauri::command]
async fn denuvo_apply_fix(state: State<'_, AppState>, appid: u32, fix_id: String) -> Res {
    let fix = denuvo_fix(appid, &fix_id)?;
    if !fix.has_fix {
        return Err("questo fix non contiene file da applicare".into());
    }
    let (root, cookie) = denuvo_context(&state)?;
    let install_dir = denuvo::install_dir(&root, appid).ok_or_else(|| {
        "gioco non installato: installalo da Steam prima di applicare il fix".to_string()
    })?;
    let bytes = denuvo::download_bytes(&fix_id, "fix", &cookie)?;
    match denuvo::apply_fix(&install_dir, appid, &fix_id, &bytes) {
        Ok(message) => {
            log_core(&state, Level::Good, format!("denuvo fix {appid}: {message}"));
            Ok(message)
        }
        Err(e) => {
            log_core(&state, Level::Bad, format!("denuvo fix {appid}: {e}"));
            Err(e)
        }
    }
}

#[tauri::command]
fn denuvo_revert(state: State<'_, AppState>, appid: u32, fix_id: String) -> Res {
    let root = state.root().ok_or_else(|| "Steam non trovato".to_string())?;
    if !denuvo::valid_fix_id(&fix_id) {
        return Err("identificativo fix non valido".into());
    }
    let install_dir = denuvo::install_dir(&root, appid)
        .ok_or_else(|| "cartella del gioco non trovata".to_string())?;
    match denuvo::revert_fix(&install_dir, &fix_id) {
        Ok(message) => {
            log_core(&state, Level::Good, format!("denuvo revert {appid}: {message}"));
            Ok(message)
        }
        Err(e) => {
            log_core(&state, Level::Bad, format!("denuvo revert {appid}: {e}"));
            Err(e)
        }
    }
}

/// The Supabase session cookies the lua.tools webview holds, joined into one
/// `Cookie:` header. Everything else in that store (`cf_clearance` above all)
/// is a visitor's cookie and proves nothing about a login.
fn session_cookie(cookies: &[tauri::webview::Cookie<'static>]) -> Option<String> {
    let parts: Vec<String> = cookies
        .iter()
        .filter(|cookie| {
            let domain = cookie.domain().unwrap_or_default();
            domain.contains("lua.tools")
                && !domain.contains("discord")
                && cookie.name().contains("auth-token")
        })
        .map(|cookie| format!("{}={}", cookie.name(), cookie.value()))
        .collect();
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("; "))
    }
}

/// Native multi-file picker for lua imports. Windows hands back either one full
/// path, or the folder followed by the selected file names.
fn pick_luas(title: &str) -> Vec<PathBuf> {
    use windows_sys::Win32::UI::Controls::Dialogs::{
        GetOpenFileNameW, OFN_ALLOWMULTISELECT, OFN_EXPLORER, OFN_FILEMUSTEXIST,
        OFN_PATHMUSTEXIST, OPENFILENAMEW,
    };

    let title: Vec<u16> = title.encode_utf16().chain(std::iter::once(0)).collect();
    let filter: Vec<u16> = "Lua\0*.lua\0Tutti i file\0*.*\0\0".encode_utf16().collect();
    let mut file = vec![0u16; 8192];

    let mut dialog: OPENFILENAMEW = unsafe { std::mem::zeroed() };
    dialog.lStructSize = std::mem::size_of::<OPENFILENAMEW>() as u32;
    dialog.lpstrFilter = filter.as_ptr();
    dialog.lpstrFile = file.as_mut_ptr();
    dialog.nMaxFile = file.len() as u32;
    dialog.lpstrTitle = title.as_ptr();
    dialog.Flags = OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_EXPLORER | OFN_ALLOWMULTISELECT;

    if unsafe { GetOpenFileNameW(&mut dialog) } == 0 {
        return Vec::new();
    }

    let mut parts: Vec<String> = Vec::new();
    let mut start = 0;
    for at in 0..file.len() {
        if file[at] == 0 {
            if at == start {
                break;
            }
            parts.push(String::from_utf16_lossy(&file[start..at]));
            start = at + 1;
        }
    }

    match parts.split_first() {
        None => Vec::new(),
        Some((single, rest)) if rest.is_empty() => vec![PathBuf::from(single)],
        Some((dir, names)) => names.iter().map(|name| Path::new(dir).join(name)).collect(),
    }
}

/// Imports dropped or picked `.lua` files. Each one is written where the loader
/// reads it and mirrored into the vault, so a Steam repair keeps the game. The
/// zero-key template some hosts serve is refused instead of landing in the
/// library as a `0 B` entry. An empty `paths` opens the file picker.
#[tauri::command]
fn import_luas(state: State<AppState>, paths: Vec<String>, restart: bool) -> Res {
    let Some(root) = state.root() else {
        return Err("Steam non trovato".into());
    };
    let files = if paths.is_empty() {
        pick_luas("Scegli le lua da importare")
    } else {
        paths.into_iter().map(PathBuf::from).collect()
    };
    if files.is_empty() {
        return Ok(String::new());
    }

    let mut imported: Vec<u32> = Vec::new();
    let mut refused: Vec<String> = Vec::new();
    for path in files {
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("file")
            .to_string();
        let lua = match std::fs::read_to_string(&path) {
            Ok(lua) => lua,
            Err(_) => {
                refused.push(format!("{name}: non leggibile"));
                continue;
            }
        };
        let Some(appid) = manifest::lua_appid(&lua) else {
            refused.push(format!("{name}: nessun addappid"));
            continue;
        };
        if manifest::placeholder(appid, &lua, "") {
            refused.push(format!("{name}: template senza chiavi"));
            continue;
        }
        match api::write_lua_only(&root, appid, &lua) {
            Ok(_) => {
                imported.push(appid);
                if let Ok(inner) = state.inner.lock() {
                    if let Ok(mut core) = inner.core.lock() {
                        core.log(Level::Info, format!("import {appid}: {name}"));
                    }
                }
            }
            Err(e) => refused.push(format!("{name}: {e}")),
        }
    }

    state.rescan_apps();

    if imported.is_empty() {
        return Err(format!("Nessuna lua importata — {}", refused.join("; ")));
    }
    let ids = imported
        .iter()
        .map(u32::to_string)
        .collect::<Vec<_>>()
        .join(", ");
    let mut message = format!("{} lua importate: {ids}", imported.len());
    if !refused.is_empty() {
        message.push_str(&format!(" — scartate: {}", refused.join("; ")));
    }
    if restart {
        let root = root.clone();
        std::thread::spawn(move || {
            let _ = steam::restart_steam(&root);
        });
        message.push_str(". Steam sta ripartendo");
    }
    Ok(message)
}

#[tauri::command]
fn apply_settings(state: State<AppState>, patch: SettingsPatch) -> Res {
    let mut settings = {
        let inner = state.inner.lock().map_err(|_| "stato non disponibile")?;
        inner.settings.clone()
    };

    let trimmed = patch.steam_override.trim();
    settings.steam_override = if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    };
    settings.source_template = patch.source_template;
    let sources: Vec<String> = patch
        .sources
        .lines()
        .map(|line| line.trim().to_string())
        .filter(|line| line.contains("{appid}"))
        .collect();
    // Never leave the importer with nothing to try: an emptied list keeps the
    // templates it already had.
    if !sources.is_empty() {
        settings.sources = sources;
    }
    settings.update_url = patch.update_url;
    settings.apis_url = patch.apis_url;
    settings.close_to_tray = patch.close_to_tray;
    settings.auto_restart = patch.auto_restart;
    settings.discord_rpc = patch.discord_rpc;
    discord::set_enabled(settings.discord_rpc);
    let accent = patch.accent.trim().to_ascii_lowercase();
    let accent_bytes = accent.as_bytes();
    if accent_bytes.len() == 7
        && accent_bytes[0] == b'#'
        && accent_bytes[1..].iter().all(|byte| byte.is_ascii_hexdigit())
    {
        settings.accent = accent;
    }
    settings.animations = patch.animations;
    settings.glass = patch.glass;
    settings.poll_ms = patch.poll_ms.clamp(300, 5000);
    settings.lang = if patch.lang == "en" { "en" } else { "it" }.to_string();
    settings.lang_chosen = patch.lang_chosen;
    settings.luatools_cookie = patch.luatools_cookie.trim().to_string();
    api::save_settings(&settings);

    if let Ok(mut inner) = state.inner.lock() {
        inner.settings = settings.clone();
        inner.status_at = Instant::now() - STATUS_EVERY;
        if let Ok(mut core) = inner.core.lock() {
            core.settings = settings.clone();
            if let Some(path) = settings
                .steam_override
                .as_deref()
                .map(PathBuf::from)
                .filter(|p| p.exists())
            {
                core.root = Some(path);
            }
        }
    }
    state.rescan_apps();
    Ok("Impostazioni salvate".into())
}

#[tauri::command]
fn browse_steam() -> Option<String> {
    pick_folder("Seleziona la cartella di Steam").map(|p| p.display().to_string())
}

/// Copies the picked image into `<data>/appearance/<slot>.<ext>` and stores the
/// path in settings, so the wallpaper survives the original file being moved.
/// Returns "" when the dialog was dismissed.
#[tauri::command]
fn set_appearance(state: State<AppState>, kind: String) -> Res {
    let (slot, title, label) = match kind.as_str() {
        "wallpaper" => ("wallpaper", "Scegli lo sfondo", "Sfondo aggiornato"),
        "logo" => ("logo", "Scegli il logo", "Logo aggiornato"),
        _ => return Err("Tipo di immagine non riconosciuto".into()),
    };

    let Some(source) = pick_image(title) else {
        return Ok(String::new());
    };
    let ext = source
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "avif") {
        return Err("Formato non supportato: usa PNG, JPG, WEBP, GIF, BMP o AVIF".into());
    }

    let dir = steam::data_dir().join("appearance");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Cartella non creata: {e}"))?;
    let target = dir.join(format!("{slot}.{ext}"));

    // A previous pick may carry another extension: drop it so only one file per
    // slot ever exists and the server can't serve a stale copy.
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.file_stem().and_then(|s| s.to_str()) == Some(slot) && path != target {
                let _ = std::fs::remove_file(path);
            }
        }
    }
    std::fs::copy(&source, &target).map_err(|e| format!("Copia non riuscita: {e}"))?;

    if let Ok(mut inner) = state.inner.lock() {
        if slot == "wallpaper" {
            inner.settings.wallpaper = Some(target.display().to_string());
        } else {
            inner.settings.logo = Some(target.display().to_string());
        }
        api::save_settings(&inner.settings);
        if let Ok(mut shared) = inner.appearance.lock() {
            if slot == "wallpaper" {
                shared.wallpaper = Some(target.clone());
            } else {
                shared.logo = Some(target.clone());
            }
        }
        inner.appearance_version += 1;
        let settings = inner.settings.clone();
        if let Ok(mut core) = inner.core.lock() {
            core.settings = settings;
            core.log(Level::Info, label.to_string());
        }
    }
    Ok(label.to_string())
}

#[tauri::command]
fn clear_appearance(state: State<AppState>, kind: String) -> Res {
    let (slot, label) = match kind.as_str() {
        "wallpaper" => ("wallpaper", "Sfondo ripristinato"),
        "logo" => ("logo", "Logo ripristinato"),
        _ => return Err("Tipo di immagine non riconosciuto".into()),
    };

    if let Ok(mut inner) = state.inner.lock() {
        let path = if slot == "wallpaper" {
            inner.settings.wallpaper.take()
        } else {
            inner.settings.logo.take()
        };
        if let Some(path) = path {
            let _ = std::fs::remove_file(path);
        }
        api::save_settings(&inner.settings);
        if let Ok(mut shared) = inner.appearance.lock() {
            if slot == "wallpaper" {
                shared.wallpaper = None;
            } else {
                shared.logo = None;
            }
        }
        inner.appearance_version += 1;
        let settings = inner.settings.clone();
        if let Ok(mut core) = inner.core.lock() {
            core.settings = settings;
            core.log(Level::Info, label.to_string());
        }
    }
    Ok(label.to_string())
}

#[tauri::command]
fn clear_covers(state: State<AppState>) -> Res {
    let count = if let Ok(mut inner) = state.inner.lock() {
        let count = inner.covers.lock().map(|c| c.len()).unwrap_or(0);
        if let Ok(mut covers) = inner.covers.lock() {
            covers.clear();
        }
        inner.cover_version += 1;
        count
    } else {
        0
    };
    // Drop the "no art" markers too, otherwise the reload would skip exactly
    // the games the user is asking to retry.
    let covers = steam::data_dir().join("covers");
    if let Ok(entries) = std::fs::read_dir(&covers) {
        for entry in entries.flatten() {
            if entry.path().extension().is_some_and(|ext| ext == "miss") {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
    state.rescan_apps();
    Ok(format!("Cache copertine svuotata ({count} voci)"))
}

#[tauri::command]
fn clear_logs(state: State<AppState>) -> Res {
    if let Ok(inner) = state.inner.lock() {
        if let Ok(mut core) = inner.core.lock() {
            core.log.clear();
        }
    }
    Ok("Log svuotati".into())
}

#[tauri::command]
fn export_logs(state: State<AppState>) -> Res {
    let dir = steam::data_dir();
    let _ = std::fs::create_dir_all(&dir);
    let path = dir.join("luatools-log.txt");

    let mut body = String::new();
    if let Ok(inner) = state.inner.lock() {
        if let Ok(core) = inner.core.lock() {
            for line in &core.log {
                let tag = match line.level {
                    Level::Info => "INFO",
                    Level::Good => "OK  ",
                    Level::Bad => "ERR ",
                };
                body.push_str(&format!("{} {tag} {}\n", line.at, line.text));
            }
        }
    }
    std::fs::write(&path, body).map_err(|e| format!("Export non riuscito: {e}"))?;
    reveal(&path);
    Ok(format!("Log esportati in {}", path.display()))
}

#[tauri::command]
fn copy_api() -> Res {
    copy_text(&format!("http://127.0.0.1:{}", api::PORT));
    Ok("Indirizzo API copiato".into())
}

#[tauri::command]
fn window_minimize(window: tauri::Window) -> Res {
    window.minimize().map_err(|e| e.to_string())?;
    Ok(String::new())
}

#[tauri::command]
fn window_maximize(window: tauri::Window) -> Res {
    let maximized = window.is_maximized().unwrap_or(false);
    if maximized {
        window.unmaximize().map_err(|e| e.to_string())?;
    } else {
        window.maximize().map_err(|e| e.to_string())?;
    }
    Ok(String::new())
}

#[tauri::command]
fn window_close(state: State<AppState>, window: tauri::Window) -> Res {
    let to_tray = state
        .inner
        .lock()
        .map(|i| i.settings.close_to_tray)
        .unwrap_or(false);
    if to_tray {
        window.hide().map_err(|e| e.to_string())?;
    } else {
        window.app_handle().exit(0);
    }
    Ok(String::new())
}

#[tauri::command]
fn window_is_maximized(window: tauri::Window) -> bool {
    window.is_maximized().unwrap_or(false)
}

// --------------------------------------------------------------------- run --

/// Pulls the relay queue out of a page and clears it in the same round trip.
const TAKE_QUEUE: &str = "(() => { const r = document.documentElement; const q = r.dataset.luatoolsIn; if (!q) return ''; r.dataset.luatoolsIn = ''; return q; })()";

pub fn run() {
    let settings = api::load_settings();
    let root = steam::steam_root();
    let core: Shared = Arc::new(Mutex::new(Core::new(settings.clone(), root.clone())));
    api::spawn(core.clone());
    discord::spawn(settings.discord_rpc);
    let relay_core = core.clone();

    if let Ok(mut c) = core.lock() {
        match root.as_deref() {
            Some(path) => c.log(Level::Info, format!("Steam trovato: {}", path.display())),
            None => c.log(Level::Bad, "Steam non trovato: imposta il percorso"),
        }
        c.log(Level::Info, format!("API su http://127.0.0.1:{}", api::PORT));
    }

    // The engine lives next to steam.exe; a fresh machine has none of it. Put
    // the shipped DLLs, config and signature cache in place before anything
    // launches Steam. If Steam is already up with an older payload, stop it
    // first so the new DLLs are on disk before it starts again.
    if let Some(root) = root.as_deref() {
        if engine::drifted(root) && steam::is_steam_running() {
            if let Ok(mut c) = core.lock() {
                c.log(Level::Info, "motore Steam da aggiornare: riavvio");
            }
            let restart_root = root.to_path_buf();
            let log_core = core.clone();
            std::thread::spawn(move || match steam::restart_steam(&restart_root) {
                Ok(()) => {
                    if let Ok(mut c) = log_core.lock() {
                        c.log(Level::Good, "Steam riavviato con il motore aggiornato");
                    }
                }
                Err(e) => {
                    if let Ok(mut c) = log_core.lock() {
                        c.log(Level::Bad, format!("riavvio Steam: {e}"));
                    }
                }
            });
        } else {
            let report = engine::ensure(root);
            if let Ok(mut c) = core.lock() {
                for item in &report.changed {
                    c.log(Level::Good, format!("motore Steam: {item}"));
                }
                if let Some(err) = &report.failed {
                    c.log(Level::Bad, format!("motore Steam: {err}"));
                }
            }
        }
    }

    // Apps unlocked before the manifest step existed still report 0 B in the
    // library: fill in whatever is missing once startup has settled.
    {
        let repair = core.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(12));
            api::repair_library(&repair);
        });
    }

    let apps = root.as_deref().map(steam::installed_apps).unwrap_or_default();
    let status = plugin::read_status(root.as_deref());
    let covers: Covers = Arc::new(Mutex::new(HashMap::new()));
    let denuvo_thumbs: Arc<Mutex<HashMap<u32, String>>> = Arc::new(Mutex::new(HashMap::new()));
    let appearance: SharedAppearance = Arc::new(Mutex::new(Appearance {
        wallpaper: settings.wallpaper.as_deref().map(PathBuf::from),
        logo: settings.logo.as_deref().map(PathBuf::from),
    }));
    spawn_cover_server(covers.clone(), appearance.clone(), denuvo_thumbs.clone());

    let state = AppState {
        inner: Mutex::new(Inner {
            core: core.clone(),
            apps,
            covers,
            cover_version: 0,
            appearance,
            appearance_version: 0,
            settings,
            status,
            status_at: Instant::now(),
            remote_pending: Arc::new(Mutex::new(None)),
            injection: None,
            apps_pending: Arc::new(Mutex::new(None)),
            hydrating: Arc::new(std::sync::atomic::AtomicBool::new(false)),
            denuvo_thumbs,
            handle: None,
        }),
    };

    // The overlay is re-attached whenever Steam is up and a CEF page appears.
    std::thread::spawn(move || {
        let mut last: Option<(bool, String)> = None;
        loop {
            std::thread::sleep(Duration::from_secs(6));
            if !steam::is_steam_running() {
                continue;
            }
            let Some(root) = core.lock().ok().and_then(|c| c.root.clone()) else {
                continue;
            };
            cef::ensure_marker(&root);
            let result = cef::inject(plugin::OVERLAY_BUNDLE);
            let current = match &result {
                Ok(target) => (true, format!("overlay agganciato: {target}")),
                Err(e) => (false, format!("overlay in attesa: {e}")),
            };
            if last.as_ref() != Some(&current) {
                let level = if result.is_ok() { Level::Good } else { Level::Info };
                if let Ok(mut guard) = core.lock() {
                    guard.log(level, current.1.clone());
                }
                last = Some(current);
            }
        }
    });

    // Store pages ship a CSP that blocks loopback fetch, so they hand their
    // overlay calls to us on a DOM attribute and read the answers from another.
    // One pass is a /json/list plus one evaluate per http page; library pages
    // keep using the plain fetch path and cost nothing here.
    std::thread::spawn(move || {
        let mut last_err = String::new();
        loop {
        std::thread::sleep(Duration::from_millis(500));
        if !steam::is_steam_running() {
            continue;
        }
        for target in cef::targets() {
            if !target.url.contains("steampowered.com/app/")
                && !target.url.contains("steamcommunity.com/app/")
            {
                continue;
            }
            let queued = match cef::evaluate(&target, TAKE_QUEUE) {
                Ok(q) => q,
                Err(e) => {
                    if e != last_err {
                        last_err = e.clone();
                        if let Ok(mut c) = relay_core.lock() {
                            c.log(Level::Info, format!("relay lettura: {e}"));
                        }
                    }
                    continue;
                }
            };
            if queued.is_empty() {
                continue;
            }
            let Ok(calls) = serde_json::from_str::<Vec<serde_json::Value>>(&queued) else {
                continue;
            };
            let mut answers = Vec::new();
            for call in calls {
                let id = call["id"].as_str().unwrap_or_default();
                let method = call["method"].as_str().unwrap_or("GET");
                let path = call["path"].as_str().unwrap_or("/");
                let body = api::relay(&relay_core, method, path);
                answers.push(serde_json::json!({ "id": id, "body": body }));
            }
            let text = serde_json::to_string(&answers).unwrap_or_else(|_| "[]".to_string());
            let literal = serde_json::to_string(&text).unwrap_or_else(|_| "\"[]\"".to_string());
            let script = format!(
                "(() => {{ document.documentElement.dataset.luatoolsOut = {literal}; }})();"
            );
            if let Err(e) = cef::evaluate(&target, &script) {
                if e != last_err {
                    last_err = e.clone();
                    if let Ok(mut c) = relay_core.lock() {
                        c.log(Level::Info, format!("relay risposta: {e}"));
                    }
                }
            }
        }
        }
    });

    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(state)
        .setup(|app| {
            let state = app.state::<AppState>();
            if let Ok(mut inner) = state.inner.lock() {
                inner.handle = Some(app.handle().clone());
            }
            if let Some(main) = app.get_webview_window("main") {
                let _ = main.set_focus();
            }
            // One rescan at boot: it is what fills the store names, kinds and
            // any missing poster in the background.
            state.rescan_apps();
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            snapshot,
            refresh_all,
            add_game,
            cancel_job,
            retry_job,
            install_plugin,
            uninstall_plugin,
            check_updates,
            app_update_check,
            app_update_install,
            open_plugin_folder,
            open_data_dir,
            inject_overlay,
            discord_activity,
            restart_steam,
            open_app,
            open_store,
            store_search,
            repair_manifests,
            remove_app,
            run_tool,
            apply_settings,
            luatools_login,
            denuvo_scan,
            denuvo_manifest,
            denuvo_apply_fix,
            denuvo_revert,
            import_luas,
            browse_steam,
            set_appearance,
            clear_appearance,
            clear_covers,
            clear_logs,
            export_logs,
            copy_api,
            window_minimize,
            window_maximize,
            window_close,
            window_is_maximized
        ])
        .run(tauri::generate_context!())
        .expect("error while running LuaTools");
}
