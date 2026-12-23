// Steam-side engine deployment: the OpenSteamTool fork (huanyuejue 1.5.9)
// payload that runs inside Steam, its config and the signature cache it reads.
// Everything is embedded in the binary so a fresh install works without a
// separate setup step.
//
// The signature files are keyed by the sha256 of the Steam DLL they describe;
// the engine looks them up by hashing its own steamui.dll / steamclient64.dll.
// The bundle ships the cache for the Steam build current at release time; on
// any other build the engine downloads the matching TOMLs (github-first).
//
// Fork provenance: release huanyuejue/OpenSteamTool v1.5.9
// OpenSteamTool.dll sha256 c88c652b355cc79a981befa199b2adfb939bfe6c036d9936461d7ff760b66821
// dwmapi.dll        sha256 d2487ea801502ae23e83e0cecf43114a1e8a1e68db3771f1f48f54cb1845228d

use std::path::Path;

const ENGINE_DLL: &[u8] = include_bytes!("../assets/engine/OpenSteamTool.dll");
const PROXY_DWMAPI: &[u8] = include_bytes!("../assets/engine/dwmapi.dll");

const STEAMUI_SHA: &str = "8f56c8bc2de00ebc5768a3eedc3220a762f80a492d27a485f58e1379fb3c9145";
const STEAMCLIENT_SHA: &str = "86733271337f4da121be79dbf1112373ffe1dc96484e4f5d8882f4bdafe0a8b1";

const STEAMUI_PATTERNS: &str =
    include_str!("../assets/engine/pattern/steamui/8f56c8bc2de00ebc5768a3eedc3220a762f80a492d27a485f58e1379fb3c9145.toml");
const STEAMCLIENT_PATTERNS: &str = include_str!(
    "../assets/engine/pattern/steamclient/86733271337f4da121be79dbf1112373ffe1dc96484e4f5d8882f4bdafe0a8b1.toml"
);
const STEAMCLIENT_IPC: &str = include_str!(
    "../assets/engine/ipc/steamclient/86733271337f4da121be79dbf1112373ffe1dc96484e4f5d8882f4bdafe0a8b1.toml"
);

#[derive(Default)]
pub struct Report {
    pub changed: Vec<String>,
    pub failed: Option<String>,
}

/// Writes the fork payload into the Steam root. Only files whose bytes differ
/// are touched, so a normal start does no I/O beyond a few reads.
pub fn ensure(root: &Path) -> Report {
    let mut report = Report::default();

    let dlls: [(&str, &[u8], &str); 2] = [
        ("OpenSteamTool.dll", ENGINE_DLL, "motore"),
        ("dwmapi.dll", PROXY_DWMAPI, "proxy dwmapi"),
    ];
    for (name, bytes, label) in dlls {
        match write(&root.join(name), bytes) {
            Ok(true) => report.changed.push(label.to_string()),
            Ok(false) => {}
            Err(e) => report.failed = Some(e),
        }
    }

    // The fork enters Steam only through dwmapi.dll; the old xinput proxy
    // would load a second engine and must not stay beside it.
    let xinput = root.join("xinput1_4.dll");
    if xinput.exists() {
        match std::fs::remove_file(&xinput) {
            Ok(()) => report.changed.push("proxy xinput rimosso".to_string()),
            Err(e) => {
                report.failed = Some(format!("{} è in uso: chiudi Steam e riprova ({e})", xinput.display()));
            }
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
        match write(&root.join(rel), body.as_bytes()) {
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
        || changed(&root.join("dwmapi.dll"), PROXY_DWMAPI)
        || changed(&root.join("opensteamtool.toml"), config(root).as_bytes())
        || root.join("xinput1_4.dll").exists()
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
    // Lowercase with forward slashes: the engine prints and matches the path
    // verbatim, and this is the form that works on every Windows install.
    let lua = root
        .join("config")
        .join("stplug-in")
        .to_string_lossy()
        .replace('\\', "/")
        .to_lowercase();
    // Direct GitHub raw first; no url_template override, so the engine uses
    // its default remote and falls back on the bundled cache for this build.
    format!(
        "[manifest]\nurl = \"wudrm\"\n\n\
         [remote]\norder = \"github-first\"\n\n\
         [update]\nenabled = false\n\n\
         [donate]\nenabled = false\n\n\
         [stats]\nenable_api = false\n\n\
         [lua]\npaths = [\"{lua}\"]\n"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn temp_root(tag: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("luatools-engine-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        root
    }

    #[test]
    fn deploys_fork_payload_and_removes_xinput() {
        let root = temp_root("deploy");
        std::fs::write(root.join("xinput1_4.dll"), b"old").unwrap();
        assert!(drifted(&root));

        let first = ensure(&root);
        assert!(first.failed.is_none(), "{:?}", first.failed);
        assert!(!root.join("xinput1_4.dll").exists());
        assert!(first.changed.iter().any(|c| c == "proxy xinput rimosso"));
        assert_eq!(std::fs::read(root.join("OpenSteamTool.dll")).unwrap(), ENGINE_DLL);
        assert_eq!(std::fs::read(root.join("dwmapi.dll")).unwrap(), PROXY_DWMAPI);
        let cfg = std::fs::read_to_string(root.join("opensteamtool.toml")).unwrap();
        assert!(cfg.contains("order = \"github-first\""));
        assert!(!cfg.contains("url_template"));
        assert!(cfg.contains(&format!(
            "paths = [\"{}\"]",
            root.join("config").join("stplug-in").to_string_lossy().replace('\\', "/").to_lowercase()
        )));
        assert!(!drifted(&root));

        let second = ensure(&root);
        assert!(second.failed.is_none(), "{:?}", second.failed);
        assert!(second.changed.is_empty(), "{:?}", second.changed);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn drifted_when_engine_replaced_or_cache_missing() {
        let root = temp_root("drift");
        let report = ensure(&root);
        assert!(report.failed.is_none(), "{:?}", report.failed);
        assert!(!drifted(&root));

        std::fs::write(root.join("dwmapi.dll"), b"tampered").unwrap();
        assert!(drifted(&root));
        std::fs::write(root.join("dwmapi.dll"), PROXY_DWMAPI).unwrap();
        assert!(!drifted(&root));

        let ipc = root.join(format!("opensteamtool/ipc/steamclient/{STEAMCLIENT_SHA}.toml"));
        std::fs::remove_file(&ipc).unwrap();
        assert!(drifted(&root));
        let _ = std::fs::remove_dir_all(&root);
    }
}
