// Cache of what the Steam store says about an app: its real name and its kind.
//
// Steam writes `appid_674940` into an appmanifest when it never resolved the
// title, and a lua-only game has no appmanifest at all. Both end up as the same
// useless number in the library, so the name comes from the store API once and
// is kept on disk afterwards.

use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::steam;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Meta {
    pub name: String,
    /// `game`, `tool`, `software`, `demo`, `dlc` — as the store reports it.
    #[serde(default)]
    pub kind: String,
    /// Poster URL the store hands out; the CDN path is hashed per game, so the
    /// plain `/steam/apps/<id>/header.jpg` guess 404s on newer titles.
    #[serde(default)]
    pub cover: Option<String>,
}

fn dir() -> PathBuf {
    steam::data_dir().join("meta")
}

pub fn cached(appid: u32) -> Option<Meta> {
    let text = std::fs::read_to_string(dir().join(format!("{appid}.json"))).ok()?;
    serde_json::from_str(&text).ok()
}

/// Name only, also checking the other launcher's details cache. Everything that
/// has no store metadata still deserves a better label than `App 1234`.
pub fn cached_name(appid: u32) -> Option<String> {
    if let Some(meta) = cached(appid) {
        return Some(meta.name);
    }
    let path = steam::roaming_dir().join("details").join(format!("{appid}.json"));
    let text = std::fs::read_to_string(path).ok()?;
    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    value.get("name")?.as_str().map(str::to_string)
}

/// One store lookup. Returns `None` for apps the store does not list (private
/// builds, delisted games) so the caller keeps the fallback name.
pub fn fetch(appid: u32) -> Option<Meta> {
    let url = format!(
        "https://store.steampowered.com/api/appdetails?appids={appid}&filters=basic&l=italian"
    );
    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(8))
        .build();
    let text = agent
        .get(&url)
        .set("User-Agent", crate::api::BROWSER_UA)
        .set("Accept", "application/json")
        .call()
        .ok()?
        .into_string()
        .ok()?;

    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    let entry = value.get(appid.to_string())?;
    if entry.get("success").and_then(|v| v.as_bool()) != Some(true) {
        return None;
    }
    let data = entry.get("data")?;
    let meta = Meta {
        name: data.get("name")?.as_str()?.trim().to_string(),
        kind: data
            .get("type")
            .and_then(|v| v.as_str())
            .unwrap_or("game")
            .to_string(),
        cover: data
            .get("header_image")
            .or_else(|| data.get("capsule_imagev5"))
            .or_else(|| data.get("capsule_image"))
            .and_then(|v| v.as_str())
            .map(str::to_string),
    };
    let _ = std::fs::create_dir_all(dir());
    if let Ok(json) = serde_json::to_string(&meta) {
        let _ = std::fs::write(dir().join(format!("{appid}.json")), json);
    }
    Some(meta)
}

/// Steam never cached a poster for a game that was never installed. Pull the
/// store capsule instead, so the card is not an empty square. A `.miss` marker
/// keeps a game with no art from being retried on every rescan.
pub fn fetch_cover(appid: u32) -> bool {
    let dir = steam::data_dir().join("covers");
    let target = dir.join(format!("{appid}.jpg"));
    let miss = dir.join(format!("{appid}.miss"));
    if target.is_file() || miss.is_file() {
        return false;
    }

    let mut candidates: Vec<String> = Vec::new();
    // The store URL carries the hashed asset path; ask for it when the cached
    // metadata predates this field.
    let mut stored = match cached(appid) {
        Some(meta) => meta,
        None => match fetch(appid) {
            Some(meta) => meta,
            None => return false,
        },
    };
    // A cache written before this field existed has no URL in it.
    if stored.cover.is_none() {
        if let Some(fresh) = fetch(appid) {
            stored = fresh;
        }
    }
    if let Some(url) = stored.cover {
        // The card is 2:3 and the store only ships a landscape header, so the
        // double-size copy is what keeps the crop from looking like a blur.
        if let Some(big) = two_x(&url) {
            candidates.push(big);
        }
        candidates.push(url);
    }
    for name in ["library_600x900", "header", "capsule_616x353"] {
        candidates.push(format!(
            "https://cdn.cloudflare.steamstatic.com/steam/apps/{appid}/{name}.jpg"
        ));
    }

    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(15))
        .build();
    for url in candidates {
        let Ok(response) = agent
            .get(&url)
            .set("User-Agent", crate::api::BROWSER_UA)
            .call()
        else {
            continue;
        };
        let mut bytes = Vec::new();
        if std::io::Read::read_to_end(&mut response.into_reader(), &mut bytes).is_err() {
            continue;
        }
        // The CDN answers 200 with a tiny placeholder for games without art.
        if bytes.len() < 2048 {
            continue;
        }
        if std::fs::create_dir_all(&dir).is_err() {
            return false;
        }
        return std::fs::write(&target, bytes).is_ok();
    }
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::fs::write(miss, b"");
    false
}

/// `.../header.jpg?t=1` → the `header_2x.jpg` sibling, which is what the same
/// hashed asset folder also serves. `None` when the name is not a `.jpg`.
fn two_x(url: &str) -> Option<String> {
    let (path, query) = match url.split_once('?') {
        Some((path, query)) => (path, Some(query)),
        None => (url, None),
    };
    let stem = path.strip_suffix(".jpg")?;
    let mut out = format!("{stem}_2x.jpg");
    if let Some(query) = query {
        out.push('?');
        out.push_str(query);
    }
    Some(out)
}

/// Steam's own placeholders: an appmanifest that never got a title.
pub fn is_placeholder(name: &str, appid: u32) -> bool {
    let name = name.trim();
    name.is_empty()
        || name.eq_ignore_ascii_case(&format!("appid_{appid}"))
        || name.eq_ignore_ascii_case(&format!("app {appid}"))
        || name.eq_ignore_ascii_case(&format!("appid {appid}"))
        || name.eq_ignore_ascii_case(&appid.to_string())
}
