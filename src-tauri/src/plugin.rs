// The plugin: what is on disk, what this build ships, install/uninstall.
//
// The bundle is embedded in the binary, so an install never downloads anything
// and never leaves a half-written plugin behind: files are staged next to the
// target first, then moved into place.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub const BUNDLE_VERSION: &str = "2.4";

pub const PLUGIN_JSON: &str = include_str!("../assets/plugin/plugin.json");
pub const BACKEND_LUA: &str = include_str!("../assets/plugin/backend/main.lua");
pub const OVERLAY_JS: &str = include_str!("../assets/plugin/public/overlay.js");
pub const OVERLAY_CSS: &str = include_str!("../assets/plugin/public/overlay.css");

/// What the app evaluates inside a Steam page: the stylesheet, then the
/// overlay. Both ride the same expression so a page never ends up half dressed.
pub const OVERLAY_BUNDLE: &str = concat!(
    "(function(){var d=document;if(d.getElementById('luatools-style'))return;",
    "var s=d.createElement('style');s.id='luatools-style';s.textContent=`",
    include_str!("../assets/plugin/public/overlay.css"),
    "`;d.head.appendChild(s);})();\n",
    include_str!("../assets/plugin/public/overlay.js")
);

#[derive(Clone, Debug, Default, Serialize)]
pub struct Status {
    pub installed: bool,
    pub version: Option<String>,
    pub frontend: bool,
    pub loader: bool,
    pub millennium: bool,
    pub plugin_dir: String,
    pub up_to_date: bool,
    pub checked_remote: bool,
    pub remote_version: Option<String>,
    pub note: Option<String>,
}

#[derive(Serialize, Deserialize, Default)]
struct InstalledTag {
    #[serde(rename = "Tag", default)]
    tag: String,
}

/// Our own plugin folder, next to the app state. The original launcher keeps
/// its bundle in `%APPDATA%\LuaToolsGui\plugin`; writing there would replace a
/// working install, so this build owns its own directory and only touches the
/// Millennium folder when Millennium is actually present.
pub fn plugin_dir() -> PathBuf {
    crate::steam::data_dir().join("plugin")
}

/// Millennium reads plugins from `steam/millennium/plugins/<name>`.
pub fn millennium_dir(root: &Path) -> PathBuf {
    root.join("millennium").join("plugins").join("luatools")
}

pub fn millennium_present(root: &Path) -> bool {
    root.join("millennium").exists()
}

pub fn read_status(root: Option<&Path>) -> Status {
    let dir = plugin_dir();
    let tag = std::fs::read_to_string(dir.join("installed.json"))
        .ok()
        .and_then(|t| serde_json::from_str::<InstalledTag>(&t).ok())
        .map(|t| t.tag.trim_start_matches('v').to_string())
        .filter(|t| !t.is_empty());

    let frontend = dir.join("public").join("overlay.js").exists();
    let installed = tag.is_some() && dir.join("plugin.json").exists();
    let loader = root.map(crate::steam::loader_installed).unwrap_or(false);
    let version = tag.clone();
    let up_to_date = version.as_deref() == Some(BUNDLE_VERSION);

    Status {
        installed,
        version,
        frontend,
        loader,
        millennium: root.map(millennium_present).unwrap_or(false),
        plugin_dir: dir.to_string_lossy().into_owned(),
        up_to_date,
        checked_remote: false,
        remote_version: None,
        note: None,
    }
}

/// Writes the whole bundle. Returns the folder that received it.
pub fn install(root: Option<&Path>) -> Result<Vec<PathBuf>, String> {
    let mut written = Vec::new();
    let targets = match root {
        Some(root) if millennium_present(root) => {
            vec![plugin_dir(), millennium_dir(root)]
        }
        _ => vec![plugin_dir()],
    };

    for target in targets {
        write_bundle(&target)?;
        written.push(target);
    }
    Ok(written)
}

fn write_bundle(target: &Path) -> Result<(), String> {
    let files: [(&str, &str); 4] = [
        ("plugin.json", PLUGIN_JSON),
        ("backend/main.lua", BACKEND_LUA),
        ("public/overlay.js", OVERLAY_JS),
        ("public/overlay.css", OVERLAY_CSS),
    ];

    for (rel, body) in files {
        let path = target.join(rel);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("creazione {} fallita: {e}", parent.display()))?;
        }
        // Write-then-rename so a crash mid-write never leaves a truncated
        // frontend that Steam would load on the next start.
        let staging = path.with_extension("tmp");
        std::fs::write(&staging, body)
            .map_err(|e| format!("scrittura {} fallita: {e}", staging.display()))?;
        std::fs::rename(&staging, &path)
            .map_err(|e| format!("spostamento {} fallito: {e}", path.display()))?;
    }

    let tag = format!("{{\"Tag\":\"v{BUNDLE_VERSION}\"}}\n");
    std::fs::write(target.join("installed.json"), tag)
        .map_err(|e| format!("scrittura installed.json fallita: {e}"))?;
    Ok(())
}

pub fn uninstall(root: Option<&Path>) -> Result<(), String> {
    let mut targets = vec![plugin_dir()];
    if let Some(root) = root {
        if millennium_present(root) {
            targets.push(millennium_dir(root));
        }
    }
    for target in targets {
        if target.exists() {
            std::fs::remove_dir_all(&target)
                .map_err(|e| format!("rimozione {} fallita: {e}", target.display()))?;
        }
    }
    Ok(())
}

/// Compares the installed tag with what this build carries. When `remote` is
/// reachable the newest published tag wins, otherwise the bundled version is
/// the answer and the note says so instead of pretending to be online.
pub fn check_updates(remote: Option<String>) -> (bool, Option<String>, Option<String>) {
    let installed = read_status(None).version;
    match remote {
        Some(tag) => {
            let clean = tag.trim().trim_start_matches('v').to_string();
            let up_to_date = installed.as_deref() == Some(clean.as_str());
            (up_to_date, Some(clean), None)
        }
        None => (
            installed.as_deref() == Some(BUNDLE_VERSION),
            None,
            Some("Controllo offline: confronto con la versione inclusa".to_string()),
        ),
    }
}

/// The tag of the newest release, when the network answers. Any failure is
/// reported as `None` and never blocks the interface.
pub fn remote_tag(url: &str) -> Option<String> {
    if url.trim().is_empty() {
        return None;
    }
    let agent = ureq::AgentBuilder::new()
        .timeout(std::time::Duration::from_secs(6))
        .build();
    let resp = agent
        .get(url)
        .set("User-Agent", "ofx-luatools")
        .call()
        .ok()?;
    let text = resp.into_string().ok()?;
    let json: serde_json::Value = serde_json::from_str(&text).ok()?;
    json.get("tag_name")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The CSS rides inside a JS template literal in OVERLAY_BUNDLE. One
    /// backtick or `${` in a single CSS comment silently kills the whole
    /// injection in Steam, so fail the build instead.
    #[test]
    fn css_is_safe_inside_template_literal() {
        assert!(!OVERLAY_CSS.contains('`'), "overlay.css contains a backtick");
        assert!(
            !OVERLAY_CSS.contains("${"),
            "overlay.css contains a template interpolation"
        );
        assert!(!OVERLAY_CSS.contains("</style"), "overlay.css closes its tag");
    }
}
