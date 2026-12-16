// Steam-side engine deployment: the DLLs the engine runs from, its config and
// the signature cache it reads. Everything is embedded in the binary so a fresh
// install works without a separate setup step.
//
// The signature files are keyed by the sha256 of the Steam DLL they describe;
// the engine looks them up by hashing its own steamui.dll / steamclient64.dll.
// The remote template points at a closed port on purpose: the engine falls back
// to these local cache files instead of downloading a pattern set that does not
// match this Steam build.

use std::path::Path;

const ENGINE_DLL: &[u8] = include_bytes!("../assets/engine/OpenSteamTool.dll");
const PROXY_XINPUT: &[u8] = include_bytes!("../assets/engine/xinput1_4.dll");
const PROXY_DWMAPI: &[u8] = include_bytes!("../assets/engine/dwmapi.dll");

const STEAMUI_SHA: &str = "2dfb0a5d50dd90667549cc7d413c7bfb0794c9af4ebaf08bf1cf7d938a11ea93";
const STEAMCLIENT_SHA: &str = "669fa08e259277fbf5a1dfe15ce88afe734e89151194304b44d92f418dcc985b";

const STEAMUI_PATTERNS: &str =
    include_str!("../assets/engine/pattern/steamui/2dfb0a5d50dd90667549cc7d413c7bfb0794c9af4ebaf08bf1cf7d938a11ea93.toml");
const STEAMCLIENT_PATTERNS: &str = include_str!(
    "../assets/engine/pattern/steamclient/669fa08e259277fbf5a1dfe15ce88afe734e89151194304b44d92f418dcc985b.toml"
);
const STEAMCLIENT_IPC: &str = include_str!(
    "../assets/engine/ipc/steamclient/669fa08e259277fbf5a1dfe15ce88afe734e89151194304b44d92f418dcc985b.toml"
);

#[derive(Default)]
pub struct Report {
    pub changed: Vec<String>,
    pub failed: Option<String>,
}

/// Writes the engine payload into the Steam root. Only files whose bytes
/// differ are touched, so a normal start does no I/O beyond a few reads.
pub fn ensure(root: &Path) -> Report {
    let mut report = Report::default();

    let dlls: [(&str, &[u8], &str); 3] = [
        ("OpenSteamTool.dll", ENGINE_DLL, "motore"),
        ("xinput1_4.dll", PROXY_XINPUT, "proxy xinput"),
        ("dwmapi.dll", PROXY_DWMAPI, "proxy dwmapi"),
    ];
    for (name, bytes, label) in dlls {
        match write(&root.join(name), bytes) {
            Ok(true) => report.changed.push(label.to_string()),
            Ok(false) => {}
            Err(e) => report.failed = Some(e),
        }
    }

    match write(&root.join("opensteamtool.toml"), config(root).as_bytes()) {
        Ok(true) => report.changed.push("configurazione".to_string()),
        Ok(false) => {}
        Err(e) => report.failed = Some(e),
    }

    let caches: [(String, &str, &str); 3] = [
        (
            format!("opensteamtool/pattern/steamui/{STEAMUI_SHA}.toml"),
            STEAMUI_PATTERNS,
            "pattern steamui",
        ),
        (
            format!("opensteamtool/pattern/steamclient/{STEAMCLIENT_SHA}.toml"),
            STEAMCLIENT_PATTERNS,
            "pattern steamclient",
        ),
        (
            format!("opensteamtool/ipc/steamclient/{STEAMCLIENT_SHA}.toml"),
            STEAMCLIENT_IPC,
            "ipc steamclient",
        ),
    ];
    for (rel, body, label) in caches {
        let path = root.join(rel);
        match write(&path, body.as_bytes()) {
            Ok(true) => report.changed.push(label.to_string()),
            Ok(false) => {}
            Err(e) => report.failed = Some(e),
        }
    }

    // The classic loader is a winmm.dll proxy with the real library beside it.
    // Leaving it in place makes Steam load two engines, so park it.
    let legacy = root.join("winmm.dll");
    let real = root.join("winmm_real.dll");
    if legacy.exists() && real.exists() {
        let disabled = root.join("winmm.dll.disabled");
        let _ = std::fs::remove_file(&disabled);
        if std::fs::rename(&legacy, &disabled).is_ok() {
            report.changed.push("loader classico disattivato".to_string());
        }
    }

    report
}

/// True when the payload on disk is not the one this build ships. Checked
/// before touching a running Steam so the DLLs are replaced while it is closed.
pub fn drifted(root: &Path) -> bool {
    if changed(&root.join("OpenSteamTool.dll"), ENGINE_DLL)
        || changed(&root.join("xinput1_4.dll"), PROXY_XINPUT)
        || changed(&root.join("dwmapi.dll"), PROXY_DWMAPI)
        || changed(&root.join("opensteamtool.toml"), config(root).as_bytes())
    {
        return true;
    }
    let caches: [(String, &[u8]); 3] = [
        (
            format!("opensteamtool/pattern/steamui/{STEAMUI_SHA}.toml"),
            STEAMUI_PATTERNS.as_bytes(),
        ),
        (
            format!("opensteamtool/pattern/steamclient/{STEAMCLIENT_SHA}.toml"),
            STEAMCLIENT_PATTERNS.as_bytes(),
        ),
        (
            format!("opensteamtool/ipc/steamclient/{STEAMCLIENT_SHA}.toml"),
            STEAMCLIENT_IPC.as_bytes(),
        ),
    ];
    if caches.iter().any(|(rel, body)| changed(&root.join(rel), body)) {
        return true;
    }
    root.join("winmm.dll").exists() && root.join("winmm_real.dll").exists()
}

/// Same bytes are the common case: no rewrite, no timestamp churn.
fn changed(path: &Path, bytes: &[u8]) -> bool {
    match std::fs::read(path) {
        Ok(existing) => existing != bytes,
        Err(_) => true,
    }
}

fn write(path: &Path, bytes: &[u8]) -> Result<bool, String> {
    if !changed(path, bytes) {
        return Ok(false);
    }
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("cartella {}: {e}", parent.display()))?;
    }

    // Stage first: a crash mid-write never leaves a truncated DLL behind.
    let staging = path.with_extension("luatools-tmp");
    std::fs::write(&staging, bytes).map_err(|e| format!("scrittura {}: {e}", path.display()))?;

    if std::fs::rename(&staging, path).is_ok() {
        return Ok(true);
    }

    // A running Steam keeps the DLL mapped; Windows still lets the file be
    // renamed, so move it aside and drop the fresh one in its place.
    let old = path.with_extension("luatools-old");
    let _ = std::fs::remove_file(&old);
    let moved = std::fs::rename(path, &old).is_ok();
    if moved && std::fs::rename(&staging, path).is_ok() {
        let _ = std::fs::remove_file(&old);
        return Ok(true);
    }
    let _ = std::fs::remove_file(&staging);
    Err(format!("{} è in uso: chiudi Steam e riprova", path.display()))
}

fn config(root: &Path) -> String {
    let lua = root
        .join("config")
        .join("stplug-in")
        .to_string_lossy()
        .replace('\\', "/");
    format!(
        "[manifest]\nurl = \"wudrm\"\n\n\
         [remote]\nurl_template = \"http://127.0.0.1:1/{{channel}}/{{component}}/{{sha256}}.toml\"\n\n\
         [update]\nenabled = false\n\n\
         [donate]\nenabled = false\n\n\
         [stats]\nenable_api = false\n\n\
         [lua]\npaths = [\"{lua}\"]\n"
    )
}
