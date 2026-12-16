#![allow(dead_code)] // ported engine surface: wider than this binary calls today.

// Steam discovery, libraries, installed apps and the lua state on disk.
//
// Every fact here is read from the files Steam already writes: registry for
// the install root, libraryfolders.vdf for the library list, appmanifest_*.acf
// for the installed apps. Nothing is cached across calls because Steam rewrites
// these files while it runs.

use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct InstalledApp {
    pub appid: u32,
    pub name: String,
    pub size_bytes: u64,
    pub library: String,
    /// Licensed by a lua but with no appmanifest: ready to install, not installed.
    #[serde(default)]
    pub lua_only: bool,
    /// `game`, `tool`, `software` … from the store. Empty until resolved.
    #[serde(default)]
    pub kind: String,
}

/// Registry lookup for the Steam install root, then the two default paths.
pub fn steam_root() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("OFX_STEAM_DIR") {
        let p = PathBuf::from(dir);
        if p.exists() {
            return Some(p);
        }
    }
    let from_reg = read_registry_steam();
    if let Some(p) = from_reg {
        if p.exists() {
            return Some(p);
        }
    }
    for candidate in [
        r"C:\Program Files (x86)\Steam",
        r"C:\Program Files\Steam",
    ] {
        let p = PathBuf::from(candidate);
        if p.join("steam.exe").exists() || p.exists() {
            return Some(p);
        }
    }
    None
}

#[cfg(windows)]
fn read_registry_steam() -> Option<PathBuf> {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ,
        REG_SZ,
    };

    unsafe fn query(key: HKEY, name: &str) -> Option<String> {
        let wide: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
        let mut buf = [0u16; 1024];
        let mut size = (buf.len() * 2) as u32;
        let mut kind = 0u32;
        let status = RegQueryValueExW(
            key,
            wide.as_ptr(),
            std::ptr::null_mut(),
            &mut kind,
            buf.as_mut_ptr() as *mut u8,
            &mut size,
        );
        if status != 0 || kind != REG_SZ {
            return None;
        }
        let len = (size as usize / 2).saturating_sub(1);
        Some(OsString::from_wide(&buf[..len]).to_string_lossy().into_owned())
    }

    unsafe {
        let sub: Vec<u16> = "Software\\Valve\\Steam"
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
        let mut key: HKEY = std::ptr::null_mut();
        if RegOpenKeyExW(HKEY_CURRENT_USER, sub.as_ptr(), 0, KEY_READ, &mut key) != 0 {
            return None;
        }
        let path = query(key, "SteamPath").or_else(|| query(key, "SteamExe"));
        RegCloseKey(key);
        let path = path?;
        let p = PathBuf::from(path.replace('/', "\\"));
        if p.extension().is_some() {
            p.parent().map(|x| x.to_path_buf())
        } else {
            Some(p)
        }
    }
}

#[cfg(not(windows))]
fn read_registry_steam() -> Option<PathBuf> {
    None
}

/// Library roots from libraryfolders.vdf, always including the Steam root's
/// own steamapps. Deduplicated on the canonical spelling so junctions do not
/// produce twin rows.
pub fn libraries(root: &Path) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = vec![root.join("steamapps")];
    let key = |p: &Path| p.to_string_lossy().to_lowercase().replace('/', "\\");
    let mut seen: Vec<String> = out.iter().map(|p| key(p)).collect();
    let vdf = root.join("steamapps").join("libraryfolders.vdf");
    if let Ok(text) = std::fs::read_to_string(&vdf) {
        for line in text.lines() {
            let t = line.trim();
            if !t.starts_with("\"path\"") {
                continue;
            }
            // "path"   "D:\\SteamLibrary"
            let parts: Vec<&str> = t.split('"').filter(|s| !s.is_empty()).collect();
            if parts.len() >= 3 {
                let raw = parts.last().copied().unwrap_or("").replace("\\\\", "\\");
                let lib = PathBuf::from(raw).join("steamapps");
                // Steam writes the root with its own casing; compare normalised
                // so the same folder never lands twice.
                if lib.exists() && !seen.contains(&key(&lib)) {
                    seen.push(key(&lib));
                    out.push(lib);
                }
            }
        }
    }
    out
}

/// Installed apps across every library, sorted by name case-insensitively.
pub fn installed_apps(root: &Path) -> Vec<InstalledApp> {
    let mut apps = Vec::new();
    let mut seen: std::collections::HashSet<u32> = std::collections::HashSet::new();
    for lib in libraries(root) {
        let Ok(entries) = std::fs::read_dir(&lib) else { continue };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !name.starts_with("appmanifest_") || !name.ends_with(".acf") {
                continue;
            }
            if let Some(app) = parse_acf(&entry.path(), &lib) {
                seen.insert(app.appid);
                apps.push(app);
            }
        }
    }
    apps.extend(lua_only_apps(root, &seen));
    apps.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    apps
}

/// Games the loader licenses but Steam never installed. They have a lua and no
/// appmanifest, so the installed list misses them — the user still wants to see
/// them. The name is read from the details cache when it was fetched before.
fn lua_only_apps(root: &Path, seen: &std::collections::HashSet<u32>) -> Vec<InstalledApp> {
    let dir = root.join("config").join("stplug-in");
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    for entry in entries.flatten() {
        let text = std::fs::read_to_string(entry.path()).unwrap_or_default();
        let Some(appid) = first_addappid(&text) else { continue };
        if seen.contains(&appid) || found.iter().any(|a: &InstalledApp| a.appid == appid) {
            continue;
        }
        found.push(InstalledApp {
            appid,
            name: cached_name(appid),
            size_bytes: 0,
            library: String::new(),
            lua_only: true,
            kind: crate::meta::cached(appid).map(|m| m.kind).unwrap_or_default(),
        });
    }
    found
}

/// First `addappid(<id>` in a lua, which is the app the file belongs to.
fn first_addappid(text: &str) -> Option<u32> {
    let body = text.split_once("addappid(")?.1;
    let digits: String = body.chars().take_while(char::is_ascii_digit).collect();
    digits.parse().ok().filter(|id| *id > 0)
}

fn cached_name(appid: u32) -> String {
    crate::meta::cached_name(appid).unwrap_or_else(|| format!("App {appid}"))
}

fn parse_acf(path: &Path, library: &Path) -> Option<InstalledApp> {
    let text = std::fs::read_to_string(path).ok()?;
    let field = |key: &str| -> Option<String> {
        let needle = format!("\"{key}\"");
        for line in text.lines() {
            let t = line.trim();
            if t.starts_with(&needle) {
                let parts: Vec<&str> = t.split('"').filter(|s| !s.is_empty()).collect();
                if parts.len() >= 3 {
                    return Some(parts[2].to_string());
                }
            }
        }
        None
    };
    let appid: u32 = field("appid")?.parse().ok()?;
    let meta = crate::meta::cached(appid);
    let mut name = field("name").unwrap_or_else(|| format!("App {appid}"));
    if crate::meta::is_placeholder(&name, appid) {
        name = cached_name(appid);
    }
    let size_bytes: u64 = field("SizeOnDisk").and_then(|s| s.parse().ok()).unwrap_or(0);
    Some(InstalledApp {
        appid,
        name,
        size_bytes,
        library: library.to_string_lossy().into_owned(),
        lua_only: false,
        kind: meta.map(|m| m.kind).unwrap_or_default(),
    })
}

/// Lua files for an app in the folder the classic loader reads. Sources name
/// them `<appid>.lua`, `<appid>_public.lua` and the like, so match on the id.
pub fn lua_files(root: &Path, appid: u32) -> Vec<PathBuf> {
    lua_files_in(&root.join("config").join("stplug-in"), appid)
}

/// Same match, against a directory the caller already resolved (the vault).
pub fn lua_files_in(dir: &Path, appid: u32) -> Vec<PathBuf> {
    let prefix = appid.to_string();
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| {
            path.file_name().is_some_and(|name| {
                let name = name.to_string_lossy();
                name.ends_with(".lua")
                    && name
                        .strip_prefix(&prefix)
                        .is_some_and(|rest| rest.starts_with('.') || rest.starts_with('_'))
            })
        })
        .collect()
}

/// Every lua the loader reads, across the plug-in folder and the per-app
/// vaults. Depot keys are harvested from these: shared runtime depots and any
/// game imported before carry the same key the new import needs.
pub fn all_lua_files(root: &Path) -> Vec<PathBuf> {
    let is_lua = |path: &Path| path.extension().is_some_and(|ext| ext == "lua");
    let mut out: Vec<PathBuf> = std::fs::read_dir(root.join("config").join("stplug-in"))
        .map(|entries| {
            entries
                .flatten()
                .map(|entry| entry.path())
                .filter(|path| is_lua(path))
                .collect()
        })
        .unwrap_or_default();
    if let Ok(apps) = std::fs::read_dir(vault_dir()) {
        for app in apps.flatten() {
            if let Ok(entries) = std::fs::read_dir(app.path()) {
                out.extend(
                    entries
                        .flatten()
                        .map(|entry| entry.path())
                        .filter(|path| is_lua(path)),
                );
            }
        }
    }
    out
}

/// True when the app has a lua in the classic stplug-in folder or in the
/// app's own vault (the folder the plugin writes after an add).
pub fn has_lua(root: &Path, appid: u32) -> bool {
    if !lua_files(root, appid).is_empty() {
        return true;
    }
    let vault = vault_dir().join(appid.to_string());
    if let Ok(entries) = std::fs::read_dir(&vault) {
        return entries
            .flatten()
            .any(|e| e.path().extension().map(|x| x == "lua").unwrap_or(false));
    }
    false
}

pub fn remove_lua(root: &Path, appid: u32) -> std::io::Result<bool> {
    let mut removed = false;
    let files = lua_files(root, appid);
    let vault = vault_dir().join(appid.to_string());

    // Manifests are keyed by depot id, so the lua is the only place that says
    // which ones this app pulled into depotcache.
    let mut lua = String::new();
    for file in &files {
        if let Ok(text) = std::fs::read_to_string(file) {
            lua.push_str(&text);
        }
    }
    if let Ok(entries) = std::fs::read_dir(&vault) {
        for entry in entries.flatten() {
            if entry.path().extension().is_some_and(|ext| ext == "lua") {
                if let Ok(text) = std::fs::read_to_string(entry.path()) {
                    lua.push_str(&text);
                }
            }
        }
    }

    for file in &files {
        std::fs::remove_file(file)?;
        removed = true;
    }
    if vault.exists() {
        std::fs::remove_dir_all(&vault)?;
        removed = true;
    }
    if !lua.is_empty() {
        let depots: Vec<u64> = crate::manifest::depots(&lua)
            .into_iter()
            .map(|(depot, _)| depot)
            .collect();
        crate::manifest::forget(root, &depots);
    }
    Ok(removed)
}

/// Takes an app back out of the library, not just out of the loader: the luas,
/// the depot manifests they pulled, and the appmanifest Steam keeps the entry
/// from. The appmanifest is only touched when a lua existed for the app, so a
/// game the user actually owns is never dropped from the grid.
pub fn forget_app(root: &Path, appid: u32) -> (bool, bool) {
    let vault = vault_dir().join(appid.to_string());
    let had_lua = has_lua(root, appid)
        || lua_files_in(&vault, appid)
            .iter()
            .any(|path| path.exists());
    let removed = remove_lua(root, appid).unwrap_or(false);
    let mut manifest = false;
    if had_lua {
        for lib in libraries(root) {
            let path = lib.join(format!("appmanifest_{appid}.acf"));
            // Only a ghost entry: an app with real bytes on disk is installed
            // for real (owned or played), and dropping its appmanifest would
            // unlink files Steam would then have to re-verify.
            let empty = std::fs::read_to_string(&path)
                .map(|text| {
                    text.lines()
                        .find(|line| line.trim_start().starts_with("\"SizeOnDisk\""))
                        .map(|line| {
                            line.split('"')
                                .nth(3)
                                .and_then(|value| value.trim().parse::<u64>().ok())
                                .unwrap_or(0)
                                == 0
                        })
                        .unwrap_or(true)
                })
                .unwrap_or(false);
            if empty && std::fs::remove_file(&path).is_ok() {
                manifest = true;
            }
        }
    }
    (removed, manifest)
}

/// AppData root the original launcher uses for plugin files and vault.
pub fn roaming_dir() -> PathBuf {
    std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Users\Public"))
        .join("LuaToolsGui")
}

pub fn vault_dir() -> PathBuf {
    roaming_dir().join("luavault")
}

/// Our own state folder: config, log, crash log.
pub fn data_dir() -> PathBuf {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("ofx-luatools")
}

/// Walks the process list through the toolhelp snapshot instead of shelling out
/// to tasklist: no console window, no process spawn, ~1 ms per call, and this
/// runs on every snapshot.
pub fn is_steam_running() -> bool {
    process_running("steam.exe")
}

/// Steam spawns its browser helpers as separate processes; a restart that only
/// kills steam.exe leaves them holding the cross-process pipes, and the next
/// steam.exe dies with "stalled cross-thread pipe".
fn steam_tree_running() -> bool {
    process_running("steam.exe") || process_running("steamwebhelper.exe")
}

fn process_running(target: &str) -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return false;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;

        let mut running = false;
        let mut next = Process32FirstW(snapshot, &mut entry) != 0;
        while next {
            let end = entry
                .szExeFile
                .iter()
                .position(|c| *c == 0)
                .unwrap_or(entry.szExeFile.len());
            let name = String::from_utf16_lossy(&entry.szExeFile[..end]);
            if name.eq_ignore_ascii_case(target) {
                running = true;
                break;
            }
            next = Process32NextW(snapshot, &mut entry) != 0;
        }
        CloseHandle(snapshot);
        running
    }
}

fn launch_steam(root: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::ShellExecuteW;

    let exe = root.join("steam.exe");
    if !exe.exists() {
        return Err(format!("steam.exe non trovato in {}", root.display()));
    }
    // ShellExecute, not Command::spawn: a detached spawn leaves Steam without
    // the std handles its bootstrap pipe expects and it dies ~20 s in.
    let file: Vec<u16> = exe.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let dir: Vec<u16> = root.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let operation: Vec<u16> = "open\0".encode_utf16().collect();
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            operation.as_ptr(),
            file.as_ptr(),
            std::ptr::null(),
            dir.as_ptr(),
            1, // SW_SHOWNORMAL
        )
    };
    if result as isize > 32 {
        Ok(())
    } else {
        Err(format!("avvio Steam fallito: codice {}", result as isize))
    }
}

/// Starts Steam when it is closed, with the Steam folder as working directory.
/// A steam:// URL handed to a closed Steam would otherwise launch it from the
/// shell's directory and the engine DLLs would miss their config and lua path.
pub fn ensure_running(root: &Path) -> bool {
    if is_steam_running() {
        return true;
    }
    crate::engine::ensure(root);
    if launch_steam(root).is_err() {
        return false;
    }
    for _ in 0..40 {
        if is_steam_running() {
            return true;
        }
        std::thread::sleep(std::time::Duration::from_millis(250));
    }
    false
}

/// Closes Steam, waits for the process to go, then relaunches it with its own
/// folder as the working directory. The engine DLLs resolve steamclient64.dll,
/// the config and the lua folder from the current directory, so launching Steam
/// from the app's folder makes every lua game report 0 B.
pub fn restart_steam(root: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    if is_steam_running() {
        // taskkill is a console app: without CREATE_NO_WINDOW Windows flashes a
        // black window over the UI for the whole kill.
        let _ = Command::new("taskkill")
            .args(["/IM", "steam.exe", "/F", "/T"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        let _ = Command::new("taskkill")
            .args(["/IM", "steamwebhelper.exe", "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        for _ in 0..40 {
            if !steam_tree_running() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(250));
        }
        // Let the killed helpers release their pipes before the next steam.exe
        // attaches to them.
        std::thread::sleep(std::time::Duration::from_millis(500));
    }
    crate::engine::ensure(root);
    launch_steam(root)
}

/// winmm.dll in the Steam root is the loader proxy of the classic mode.
pub fn loader_installed(root: &Path) -> bool {
    let dll = root.join("winmm.dll");
    let real = root.join("winmm_real.dll");
    dll.exists() && real.exists()
}

pub fn data_size_mb(bytes: u64) -> String {
    format!("{:.1} GB", bytes as f64 / 1_073_741_824.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The library entry is the appmanifest, and only a ghost one (0 bytes on
    /// disk) is dropped: an app with real content keeps its entry.
    #[test]
    fn forget_app_drops_the_ghost_entry_and_keeps_a_real_one() {
        let base = std::env::temp_dir().join(format!("luatools-forget-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let lib = base.join("steamapps");
        let plug = base.join("config").join("stplug-in");
        std::fs::create_dir_all(&lib).unwrap();
        std::fs::create_dir_all(&plug).unwrap();

        for appid in [1u32, 2, 3] {
            let size = match appid {
                2 => "5368709120",
                _ => "0",
            };
            std::fs::write(
                lib.join(format!("appmanifest_{appid}.acf")),
                format!("\"AppState\"\n{{\n\t\"SizeOnDisk\"\t\t\"{size}\"\n}}\n"),
            )
            .unwrap();
            std::fs::write(plug.join(format!("{appid}.lua")), "addappid(1)\n").unwrap();
        }

        let (removed, manifest) = forget_app(&base, 1);
        assert!(removed, "the lua goes");
        assert!(manifest, "the empty entry goes");
        assert!(!lib.join("appmanifest_1.acf").exists());

        let (_, manifest) = forget_app(&base, 2);
        assert!(!manifest, "a game with real bytes keeps its appmanifest");
        assert!(lib.join("appmanifest_2.acf").exists());

        let (_, manifest) = forget_app(&base, 3);
        assert!(manifest, "no lua left behind by another app");

        let _ = std::fs::remove_dir_all(&base);
    }
}
