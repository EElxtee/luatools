//! Depot manifests for an unlocked app.
//!
//! The lua a source hands back carries the depot keys and the manifest ids, but
//! not the manifests themselves. Steam needs those encrypted manifests in
//! `<steam>\depotcache` to know what the depots contain ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â without them a game
//! sits in the library with a size of 0 B.
//!
//! `manifest.steam.run` exposes a public per-app index plus a mirror that serves
//! the framed `depotcache` file for a depot id / manifest id pair.

use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

const BASE: &str = "https://manifest.steam.run";
const MAX_BYTES: u64 = 128 * 1024 * 1024;

// Framing of a real depotcache file: [magic][len][payload]...[magic][len][metadata][eof]
const PAYLOAD_MAGIC: u32 = 0x71F6_17D0;
const METADATA_MAGIC: u32 = 0x1F48_12BE;
const EOF_MAGIC: u32 = 0x32C5_D3AB;

#[derive(Default)]
pub struct Summary {
    pub written: usize,
    pub skipped: usize,
    pub failed: usize,
    pub bytes: u64,
    /// Depot ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ manifest that ended up on disk, pinned build when it exists.
    pub chosen: HashMap<u64, u64>,
    /// Depot ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ content bytes, read back from the manifest that landed on disk.
    /// The lua needs it: the engine reports this number in the install dialog,
    /// and a pin without it shows 0 B.
    pub sizes: HashMap<u64, u64>,
}

pub fn depot_cache(root: &Path) -> PathBuf {
    root.join("depotcache")
}

fn manifest_path(dir: &Path, depot: u64, manifest: u64) -> PathBuf {
    dir.join(format!("{depot}_{manifest}.manifest"))
}

/// The depotcache file holding this manifest id, whatever depot it belongs to.
/// OpenSteamTool addresses a manifest by gid alone, so the depot has to be
/// recovered from the file name.
pub fn by_gid(dir: &Path, gid: u64) -> Option<PathBuf> {
    let suffix = format!("_{gid}.manifest");
    std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|entry| entry.path())
        .find(|path| {
            path.file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| name.ends_with(&suffix))
        })
}

/// Depots named by the lua, in file order, with the pinned manifest when present.
/// Commented-out lines still count: they are a valid build for that depot.
pub fn depots(lua: &str) -> Vec<(u64, Option<u64>)> {
    let mut list: Vec<(u64, Option<u64>)> = Vec::new();
    for line in lua.lines() {
        let low = line.to_ascii_lowercase();
        if let Some(rest) = low.split_once("setmanifestid").map(|(_, after)| after) {
            let nums = numbers(rest);
            if let [depot, manifest, ..] = nums[..] {
                upsert(&mut list, depot, Some(manifest));
            }
        } else if let Some(rest) = low.split_once("addappid").map(|(_, after)| after) {
            if let Some(&depot) = numbers(rest).first() {
                upsert(&mut list, depot, None);
            }
        }
    }
    list
}

/// Depot decryption keys the engine can use: the third argument of `addappid`,
/// plus whatever the `key.vdf` shipped next to the lua names. The engine only
/// parses the lua, so a vdf-only key has to be folded into it ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â a depot pinned
/// without its key downloads and then fails with "Content still encrypted".
pub fn key_map(lua: &str, vdf: &str) -> HashMap<u64, String> {
    let mut map = HashMap::new();
    for line in lua.lines() {
        let lower = line.to_ascii_lowercase();
        let Some(rest) = lower.split_once("addappid").map(|(_, after)| after) else {
            continue;
        };
        let Some(&depot) = numbers(rest).first() else {
            continue;
        };
        if let Some(key) = quoted_hex(line).into_iter().next() {
            map.insert(depot, key);
        }
    }

    let mut pending: Option<u64> = None;
    for line in vdf.lines() {
        for value in line.split('"').skip(1).step_by(2) {
            let value = value.trim();
            if let Some(key) = hex_key(value) {
                if let Some(depot) = pending {
                    map.insert(depot, key);
                }
            } else if let Ok(depot) = value.parse::<u64>() {
                pending = Some(depot);
            }
        }
    }
    map
}

/// True when the source shipped its generic template instead of a package: the
/// lua names only the app itself and carries the zero placeholder key, so there
/// is no depot to pin and nothing to decrypt. Steam then lists the game at 0 B
/// and the install fails with "Invalid content configuration".
/// The app a lua belongs to: the first `addappid(...)` argument. Every
/// generator writes the app first, then its depots.
pub fn lua_appid(lua: &str) -> Option<u32> {
    let mut rest = lua;
    while let Some(at) = rest.find("addappid(") {
        let after = &rest[at + "addappid(".len()..];
        let digits: String = after
            .chars()
            .skip_while(|c| c.is_whitespace())
            .take_while(char::is_ascii_digit)
            .collect();
        if let Ok(appid) = digits.parse::<u32>() {
            if appid > 0 {
                return Some(appid);
            }
        }
        rest = after;
    }
    None
}

pub fn placeholder(appid: u32, lua: &str, vdf: &str) -> bool {
    let named = depots(lua);
    !named.is_empty()
        && named.iter().all(|(depot, _)| *depot == appid as u64)
        && key_map(lua, vdf).is_empty()
}

fn quoted_hex(line: &str) -> Vec<String> {
    let mut out = Vec::new();    let mut rest = line;
    while let Some(start) = rest.find('"') {
        let after = &rest[start + 1..];
        let Some(end) = after.find('"') else {
            break;
        };
        if let Some(key) = hex_key(&after[..end]) {
            out.push(key);
        }
        rest = &after[end + 1..];
    }
    out
}

/// A depot key is 64 hex characters. The all-zero key is what a source writes
/// when it has no key at all, so it counts as missing.
fn hex_key(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    if bytes.len() != 64 || !bytes.iter().all(u8::is_ascii_hexdigit) {
        return None;
    }
    if bytes.iter().all(|byte| *byte == b'0') {
        return None;
    }
    Some(value.to_ascii_lowercase())
}

fn upsert(list: &mut Vec<(u64, Option<u64>)>, depot: u64, pin: Option<u64>) {
    match list.iter_mut().find(|entry| entry.0 == depot) {
        Some(entry) => {
            if pin.is_some() {
                entry.1 = pin;
            }
        }
        None => list.push((depot, pin)),
    }
}

fn numbers(text: &str) -> Vec<u64> {
    digit_runs(text).into_iter().map(|run| run.0).collect()
}

/// Builds to try for one depot, in order: the indexed latest first, then the
/// lua pin as a fallback for when the index is unreachable or the mirror lacks
/// the current build.
fn candidates(pin: Option<u64>, newest: Option<u64>) -> Vec<u64> {
    let mut list = Vec::new();
    for id in [newest, pin].into_iter().flatten() {
        if !list.contains(&id) {
            list.push(id);
        }
    }
    list
}

/// Every run of digits in `text`, with the byte range it occupies.
fn digit_runs(text: &str) -> Vec<(u64, std::ops::Range<usize>)> {
    let bytes = text.as_bytes();
    let mut runs = Vec::new();
    let mut index = 0;
    while index < bytes.len() {
        if !bytes[index].is_ascii_digit() {
            index += 1;
            continue;
        }
        let start = index;
        while index < bytes.len() && bytes[index].is_ascii_digit() {
            index += 1;
        }
        if let Ok(value) = text[start..index].parse() {
            runs.push((value, start..index));
        }
    }
    runs
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(20))
        .timeout_read(Duration::from_secs(180))
        .build()
}

/// Latest manifest id per depot for the app. Best effort: an unreachable index
/// just means the pins in the lua are used on their own.
fn latest(agent: &ureq::Agent, appid: u32) -> HashMap<u64, u64> {
    let mut map = HashMap::new();
    let Ok(resp) = agent.get(&format!("{BASE}/api/depot/{appid}")).call() else {
        return map;
    };
    let Ok(text) = resp.into_string() else {
        return map;
    };
    let Ok(doc) = serde_json::from_str::<serde_json::Value>(&text) else {
        return map;
    };
    for entry in doc["depots"].as_array().into_iter().flatten() {
        let Some(depot) = entry["depotid"].as_u64() else {
            continue;
        };
        let id = entry["manifestid"]
            .as_u64()
            .or_else(|| entry["manifestid"].as_str().and_then(|s| s.parse().ok()));
        if let Some(id) = id {
            map.insert(depot, id);
        }
    }
    map
}

/// One manifest, accepted only when the bytes really are that depot's build.
/// The mirror pool rotates: steam.run serves the index and the archive serves
/// the bytes when its download proxy returns 5xx.
fn download(agent: &ureq::Agent, depot: u64, manifest: u64) -> Option<Vec<u8>> {
    let urls = [
        format!("{BASE}/api/download_manifest?depot_id={depot}&manifest_id={manifest}"),
        format!("https://manifest.luastools.xyz/m/{depot}/{manifest}"),
    ];
    for url in urls {
        if let Some(body) = fetch_manifest(agent, &url, depot, manifest) {
            return Some(body);
        }
    }
    None
}

fn fetch_manifest(agent: &ureq::Agent, url: &str, depot: u64, manifest: u64) -> Option<Vec<u8>> {
    let resp = agent.get(url).call().ok()?;
    let mut body = Vec::new();
    resp.into_reader()
        .take(MAX_BYTES + 1)
        .read_to_end(&mut body)
        .ok()?;
    if body.len() < 16 || body.len() as u64 > MAX_BYTES {
        return None;
    }
    match info(&body) {
        Some((found_depot, found_gid)) if found_depot == depot && found_gid == manifest => Some(body),
        _ => None,
    }
}

/// Depot id, gid and required bytes from the metadata block of a framed manifest.
fn meta_info(data: &[u8]) -> Option<(u64, u64, u64)> {
    let mut pos = 0usize;
    while pos + 8 <= data.len() {
        let magic = u32::from_le_bytes(data[pos..pos + 4].try_into().ok()?);
        let len = u32::from_le_bytes(data[pos + 4..pos + 8].try_into().ok()?) as usize;
        pos += 8;
        if magic == EOF_MAGIC {
            break;
        }
        if magic != PAYLOAD_MAGIC && magic != METADATA_MAGIC {
            return None;
        }
        let end = pos.checked_add(len)?;
        if end > data.len() {
            return None;
        }
        if magic == METADATA_MAGIC {
            return metadata(&data[pos..end]);
        }
        pos = end;
    }
    None
}

fn info(data: &[u8]) -> Option<(u64, u64)> {
    meta_info(data).map(|(depot, gid, _)| (depot, gid))
}

fn metadata(block: &[u8]) -> Option<(u64, u64, u64)> {
    let mut depot = 0u64;
    let mut gid = 0u64;
    let mut size = 0u64;
    let mut pos = 0usize;
    while pos < block.len() {
        let tag = varint(block, &mut pos)?;
        match tag & 7 {
            0 => {
                let value = varint(block, &mut pos)?;
                match tag >> 3 {
                    1 => depot = value,
                    2 => gid = value,
                    5 => size = value,
                    _ => {}
                }
            }
            1 => pos += 8,
            5 => pos += 4,
            2 => pos += varint(block, &mut pos)? as usize,
            _ => return None,
        }
        if pos > block.len() {
            return None;
        }
    }
    (depot > 0 && gid > 0).then_some((depot, gid, size))
}

/// Required disk bytes recorded in a depotcache manifest file, when present.
fn file_required_size(path: &Path) -> Option<u64> {
    let data = std::fs::read(path).ok()?;
    let (_, _, size) = meta_info(&data)?;
    (size > 0).then_some(size)
}

/// Sizes reported by the public index, keyed by (depot, gid).
fn api_sizes(agent: &ureq::Agent, appid: u32) -> Vec<(u64, u64, u64)> {
    let mut list = Vec::new();
    let Ok(resp) = agent.get(&format!("{BASE}/api/depot/{appid}")).call() else {
        return list;
    };
    let Ok(text) = resp.into_string() else {
        return list;
    };
    let Ok(doc) = serde_json::from_str::<serde_json::Value>(&text) else {
        return list;
    };
    for entry in doc["depots"].as_array().into_iter().flatten() {
        let Some(depot) = entry["depotid"].as_u64() else {
            continue;
        };
        let id = entry["manifestid"]
            .as_u64()
            .or_else(|| entry["manifestid"].as_str().and_then(|s| s.parse().ok()));
        let size = entry["size_bytes"].as_u64().unwrap_or(0);
        if let (Some(gid), true) = (id, size > 0) {
            list.push((depot, gid, size));
        }
    }
    list
}

/// Required disk bytes for the builds pinned in the lua: the depotcache
/// manifest metadata when Steam already pulled it, then the lua's own size
/// argument, then the public index for whatever is still missing. This is what
/// Steam's new library stops reporting for uninstalled Lua-added apps.
pub fn required_size(appid: u32, lua: &str, root: &Path) -> u64 {
    let mut pins: Vec<(u64, u64)> = Vec::new();
    let mut explicit: HashMap<u64, u64> = HashMap::new();
    for line in lua.lines() {
        let low = line.to_ascii_lowercase();
        let Some(rest) = low.split_once("setmanifestid").map(|(_, after)| after) else {
            continue;
        };
        let nums = numbers(rest);
        let (Some(&depot), Some(&gid)) = (nums.first(), nums.get(1)) else {
            continue;
        };
        if !pins.iter().any(|(known, _)| *known == depot) {
            pins.push((depot, gid));
        }
        if let Some(&size) = nums.get(2) {
            if size > 0 {
                explicit.insert(depot, size);
            }
        }
    }

    let dir = depot_cache(root);
    let mut total = 0u64;
    let mut unresolved: Vec<(u64, u64)> = Vec::new();
    for (depot, gid) in pins {
        if depot == appid as u64 {
            continue;
        }
        if let Some(size) = file_required_size(&manifest_path(&dir, depot, gid)) {
            total += size;
        } else if let Some(&size) = explicit.get(&depot) {
            total += size;
        } else {
            unresolved.push((depot, gid));
        }
    }
    if unresolved.is_empty() {
        return total;
    }

    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(4))
        .timeout_read(Duration::from_secs(6))
        .build();
    let sizes = api_sizes(&agent, appid);
    for (depot, gid) in unresolved {
        let exact = sizes
            .iter()
            .find(|(d, g, _)| *d == depot && *g == gid)
            .or_else(|| sizes.iter().find(|(d, _, _)| *d == depot));
        if let Some(&(_, _, size)) = exact {
            total += size;
        }
    }
    total
}

fn varint(data: &[u8], pos: &mut usize) -> Option<u64> {
    let mut value = 0u64;
    let mut shift = 0u32;
    while *pos < data.len() && shift <= 63 {
        let byte = data[*pos];
        *pos += 1;
        value |= ((byte & 0x7F) as u64) << shift;
        if byte & 0x80 == 0 {
            return Some(value);
        }
        shift += 7;
    }
    None
}

/// Pulls every depot manifest the lua names, pinned build first, latest next.
/// Depots only the index knows about are added too: a stub lua with no depot
/// lines is exactly the case that shows 0 B in the library.
/// `progress` gets (done, total) before each depot so the job can show movement.
pub fn fetch_for_app(
    appid: u32,
    lua: &str,
    root: &Path,
    cancelled: &AtomicBool,
    mut progress: impl FnMut(usize, usize),
) -> Result<Summary, String> {
    let dir = depot_cache(root);
    std::fs::create_dir_all(&dir).map_err(|e| format!("depotcache: {e}"))?;

    let mut depots = depots(lua);
    if depots.is_empty() {
        return Err("il lua non contiene addappid/setManifestid".to_string());
    }

    let agent = agent();
    let newest = latest(&agent, appid);
    for (&depot, &manifest) in &newest {
        if !depots.iter().any(|(known, _)| *known == depot) {
            depots.push((depot, Some(manifest)));
        }
    }
    let mut summary = Summary::default();

    for (index, (depot, pin)) in depots.iter().copied().enumerate() {
        if cancelled.load(Ordering::Relaxed) {
            break;
        }
        progress(index, depots.len());

        // The app id itself has no content manifest, only depots do.
        if depot == appid as u64 {
            continue;
        }

        // The build the index serves right now comes first. A lua pin from an
        // older package points at a build Steam no longer has, and that is the
        // 0 B / invalid-content-configuration state: the pin has to move to what
        // Steam is actually going to request.
        let candidates = candidates(pin, newest.get(&depot).copied());
        if candidates.is_empty() {
            summary.skipped += 1;
            continue;
        }

        let mut stored = false;
        for manifest in candidates {
            let target = manifest_path(&dir, depot, manifest);
            if target.exists() {
                summary.chosen.insert(depot, manifest);
                if let Some(size) = file_required_size(&target) {
                    summary.sizes.insert(depot, size);
                }
                summary.skipped += 1;
                stored = true;
                break;
            }
            let Some(body) = download(&agent, depot, manifest) else {
                continue;
            };
            let tmp = target.with_extension("tmp");
            if std::fs::write(&tmp, &body).is_err() || std::fs::rename(&tmp, &target).is_err() {
                let _ = std::fs::remove_file(&tmp);
                continue;
            }
            summary.written += 1;
            summary.bytes += body.len() as u64;
            summary.chosen.insert(depot, manifest);
            if let Some(size) = file_required_size(&target) {
                summary.sizes.insert(depot, size);
            }
            stored = true;
            break;
        }
        if !stored {
            summary.failed += 1;
        }
    }

    Ok(summary)
}

/// True when every depot the lua names already has its pinned manifest on disk.
/// Used to skip the library repair for apps that are already fine.
pub fn complete(appid: u32, lua: &str, root: &Path) -> bool {
    let dir = depot_cache(root);
    let mut pinned = 0;
    for (depot, pin) in depots(lua) {
        if depot == appid as u64 {
            continue;
        }
        let Some(pin) = pin else {
            return false;
        };
        if !manifest_path(&dir, depot, pin).exists() {
            return false;
        }
        pinned += 1;
    }
    pinned > 0
}

/// Re-points the lua at the builds that are actually available. Steam reads the
/// depot size from the pinned manifest: a pin whose build no longer exists
/// downstream leaves that depot at 0 B. Depots the lua never pinned get a line
/// appended ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â that is what a stub lua needs to report a size at all.
pub fn retarget(
    lua: &str,
    chosen: &HashMap<u64, u64>,
    keys: &HashMap<u64, String>,
    sizes: &HashMap<u64, u64>,
) -> String {
    let mut out = String::with_capacity(lua.len());
    // Depots this lua declares with a key. A pin outside this set has nothing to
    // decrypt with, and Steam fails the whole install on it ("Missing decryption
    // key") before downloading a byte of the real content.
    let declared: HashSet<u64> = lua
        .split_inclusive('\n')
        .filter(|line| line.to_ascii_lowercase().contains("addappid"))
        .filter_map(|line| digit_runs(line).first().map(|(depot, _)| *depot))
        .collect();
    for line in lua.split_inclusive('\n') {
        let lower = line.to_ascii_lowercase();
        if let Some(at) = lower.find("addappid") {
            out.push_str(&with_key(line, at, keys));
            continue;
        }
        let Some(at) = lower.find("setmanifestid") else {
            out.push_str(line);
            continue;
        };
        let runs = digit_runs(&line[at..]);
        let (Some(depot), Some(_)) = (runs.first(), runs.get(1)) else {
            out.push_str(line);
            continue;
        };
        // A pin with a known key but no depot line: Steam never reads the key
        // because the depot was never declared, so the install stops on
        // "Missing decryption key" before downloading anything.
        if !declared.contains(&depot.0) {
            if let Some(key) = keys.get(&depot.0) {
                out.push_str(&format!("addappid({}, 1, \"{key}\")\n", depot.0));
            }
        }
        let Some(&new) = chosen.get(&depot.0) else {
            out.push_str(line);
            continue;
        };
        // Generated luas ship pins commented out. The engine's Lua parser only
        // sees live calls, so an untouched comment pins nothing and the library
        // stays at 0 B: strip the marker as soon as a manifest for it is on disk.
        let prefix = &line[..at];
        let comment_at = prefix.find("--").filter(|&i| prefix[..i].trim().is_empty());
        let keep = comment_at.map(|i| &line[..i]).unwrap_or("");
        let body = match comment_at {
            Some(i) => &line[i + 2..],
            None => line,
        };
        let Some(body_lower_at) = body.to_ascii_lowercase().find("setmanifestid") else {
            out.push_str(line);
            continue;
        };
        let body_runs = digit_runs(&body[body_lower_at..]);
        let (Some(active_depot), Some(active_manifest)) = (body_runs.first(), body_runs.get(1))
        else {
            out.push_str(line);
            continue;
        };
        if active_depot.0 != depot.0 {
            out.push_str(line);
            continue;
        }
        out.push_str(keep);
        out.push_str(&body[..body_lower_at + active_manifest.1.start]);
        out.push_str(&new.to_string());
        let after = body_lower_at + active_manifest.1.end;
        // `setManifestid(depot, "gid"[, size])`: the gid is quoted, so the tail
        // starts at the closing quote. The whole argument tail is rewritten so a
        // stale or missing size cannot survive the new build.
        let quote_end = body[after..].starts_with('"').then_some(after + 1);
        let close = quote_end.map_or_else(
            || body[after..].find(')').map_or(body.len(), |i| after + i),
            |from| body[from..].find(')').map_or(body.len(), |i| from + i),
        );
        if let Some(&size) = sizes.get(&depot.0) {
            out.push_str(&body[after..quote_end.unwrap_or(after)]);
            out.push_str(&format!(",{size}"));
            out.push_str(&body[close..]);
        } else {
            out.push_str(&body[after..]);
        }
    }

    let pinned: Vec<u64> = depots(lua)
        .into_iter()
        .filter(|(_, pin)| pin.is_some())
        .map(|(depot, _)| depot)
        .collect();
    let mut appended: Vec<(u64, u64)> = chosen
        .iter()
        .filter(|(depot, _)| !pinned.contains(depot))
        // A pin without its key cannot decrypt what it downloads, so a depot
        // the source gave no key for is left out instead of half-added.
        .filter(|(depot, _)| keys.contains_key(depot))
        .map(|(&depot, &manifest)| (depot, manifest))
        .collect();
    if !appended.is_empty() {
        appended.sort_unstable();
        if !out.ends_with('\n') {
            out.push('\n');
        }
        out.push_str("-- LuaTools: depot dal catalogo\n");
        for (depot, manifest) in appended {
            // The depot line comes first: Steam only lists depots the lua names.
            let key = keys.get(&depot).map(String::as_str).unwrap_or_default();
            out.push_str(&format!("addappid({depot}, 1, \"{key}\")\n"));
            match sizes.get(&depot) {
                Some(&size) => out.push_str(&format!("setManifestid({depot},\"{manifest}\",{size})\n")),
                None => out.push_str(&format!("setManifestid({depot},\"{manifest}\")\n")),
            }
        }
    }
    out
}

/// Puts the known depot key on an `addappid` line that carries none. Steam's
/// loader decrypts with this argument and nothing else; a keyless depot line is
/// what produces "Content still encrypted" at install time.
fn with_key(line: &str, at: usize, keys: &HashMap<u64, String>) -> String {
    let body = line.trim_end_matches(['\r', '\n']);
    let end = &line[body.len()..];
    let Some(&depot) = numbers(&line[at..]).first() else {
        return line.to_string();
    };
    let Some(key) = keys.get(&depot) else {
        return line.to_string();
    };
    let indent = &body[..body.len() - body.trim_start().len()];
    if let Some(open) = body.find('"') {
        let Some(close) = body[open + 1..].find('"').map(|i| open + 1 + i) else {
            return line.to_string();
        };
        // Only the all-zero placeholder is replaced: any other quoted value is
        // the source's call (real key, token, appticket) and stays untouched.
        let value = &body[open + 1..close];
        if value.len() != 64 || !value.bytes().all(|byte| byte == b'0') {
            return line.to_string();
        }
        let mut out = String::with_capacity(body.len() + key.len());
        out.push_str(&body[..open + 1]);
        out.push_str(key);
        out.push_str(&body[close..]);
        out.push_str(end);
        return out;
    }
    format!("{indent}addappid({depot}, 1, \"{key}\"){end}")
}

/// Drops the depot manifests an app pulled in, so removing it frees the space.
/// Depots still named by another installed lua are kept ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â Steamworks shared
/// depots are reused across games.
pub fn forget(root: &Path, depots: &[u64]) {
    let shared = referenced(root);
    let Ok(entries) = std::fs::read_dir(depot_cache(root)) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Some((depot, _)) = name.split_once('_') else {
            continue;
        };
        let Ok(id) = depot.parse::<u64>() else {
            continue;
        };
        if depots.contains(&id) && !shared.contains(&id) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// Every depot named by the luas still installed.
fn referenced(root: &Path) -> Vec<u64> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(root.join("config").join("stplug-in"))
        .map(|entries| entries.flatten().map(|entry| entry.path()).collect())
        .unwrap_or_default();
    if let Ok(apps) = std::fs::read_dir(crate::steam::vault_dir()) {
        for app in apps.flatten() {
            if let Ok(entries) = std::fs::read_dir(app.path()) {
                files.extend(entries.flatten().map(|entry| entry.path()));
            }
        }
    }

    let mut out = Vec::new();
    for path in files {
        if !path.extension().is_some_and(|ext| ext == "lua") {
            continue;
        }
        if let Ok(text) = std::fs::read_to_string(&path) {
            out.extend(depots(&text).into_iter().map(|(depot, _)| depot));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_app_from_the_first_addappid() {
        let lua = "-- 4115450 - Phantom Blade Zero\n\naddappid(4115450, 1, \"297a\")\naddappid(4115451, 1, \"4467\")\n";
        assert_eq!(lua_appid(lua), Some(4115450));
        assert_eq!(lua_appid("-- nothing here"), None);
        assert_eq!(lua_appid("addappid(  123456 )"), Some(123456));
    }

    #[test]
    fn parses_depots_and_pins() {
        let lua = "addappid(361420)\nsetManifestid(228986,\"8782296191957114623\")\n-- setManifestid(228990,\"1829726630299308801\")\naddappid(361422,0,\"4717\")\nsetManifestid(361422,\"8244331909289644707\")\n";
        let list = depots(lua);
        assert_eq!(
            list,
            vec![
                (361420, None),
                (228986, Some(8782296191957114623)),
                (228990, Some(1829726630299308801)),
                (361422, Some(8244331909289644707)),
            ]
        );
    }

    #[test]
    fn tries_the_indexed_build_before_a_stale_lua_pin() {
        // 1903340: the source lua pins 5254624293993445364 while Steam is on
        // 3499712487662840491 ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â the stale pin is what reported 0 B and then
        // failed to install.
        let stale = 5254624293993445364u64;
        let latest = 3499712487662840491u64;
        assert_eq!(candidates(Some(stale), Some(latest)), vec![latest, stale]);
        // No index: the pin stands alone. No pin: whatever the index has.
        assert_eq!(candidates(Some(stale), None), vec![stale]);
        assert_eq!(candidates(None, Some(latest)), vec![latest]);
        assert!(candidates(None, None).is_empty());
        // Already current: one candidate, not two.
        assert_eq!(candidates(Some(latest), Some(latest)), vec![latest]);
    }

    #[test]
    fn retargets_pins_to_available_builds() {
        let lua = "addappid(361422,0,\"4717\")\nsetManifestid(361422,\"8244331909289644707\")\nsetManifestid(228986,\"8782296191957114623\")\n";
        let chosen = HashMap::from([(361422, 3434660958246006468u64)]);
        let patched = retarget(lua, &chosen, &HashMap::new(), &HashMap::new());
        assert!(patched.contains("setManifestid(361422,\"3434660958246006468\")"));
        // A pin with no depot line and no key is left alone: older luas rely on
        // Steam's own key, and dropping the pin would strand a shared depot.
        assert!(patched.contains("setManifestid(228986,\"8782296191957114623\")"));
    }

    #[test]
    fn activates_commented_pins_with_available_builds() {
        let lua = "addappid(3768761, 1, \"8284\")\n-- setManifestid(3768761, \"8969663161503039090\", 57796265602)\n-- setManifestid(228989, \"2779919052309208394\")\n";
        let chosen = HashMap::from([(3768761, 8969663161503039090u64)]);
        let patched = retarget(lua, &chosen, &HashMap::new(), &HashMap::new());
        assert!(patched.contains("\n setManifestid(3768761, \"8969663161503039090\", 57796265602)\n"));
        assert!(patched.contains("-- setManifestid(228989, \"2779919052309208394\")"));
        assert!(!patched.contains("-- setManifestid(3768761"));
    }

    #[test]
    fn swaps_the_build_on_a_commented_pin() {
        let lua = "-- setManifestid(3768761, \"1\", 5)\n";
        let chosen = HashMap::from([(3768761, 2u64)]);
        assert_eq!(
            retarget(lua, &chosen, &HashMap::new(), &HashMap::new()),
            " setManifestid(3768761, \"2\", 5)\n"
        );
    }

    #[test]
    fn reads_depot_keys_from_lua_and_key_vdf() {
        let lua = "addappid(4115450, 1, \"0000000000000000000000000000000000000000000000000000000000000000\")\n\
                   addappid(4115451, 1, \"44675A1E5068AE834E14EEA59FC351CD0323EAB43481CA5799D9720FD157A105\")\n";
        let vdf = "\"depots\"\n{\n    \"228989\"\n    {\n        \"DecryptionKey\" \"ad69276eb476cf06c40312df7376d63deac0c838b9a2767005be8bb306ffb853\"\n    }\n}\n";
        let keys = key_map(lua, vdf);
        assert_eq!(
            keys.get(&4115451).map(String::as_str),
            Some("44675a1e5068ae834e14eea59fc351cd0323eab43481ca5799d9720fd157a105")
        );
        assert!(keys.get(&4115450).is_none());
        assert_eq!(
            keys.get(&228989).map(String::as_str),
            Some("ad69276eb476cf06c40312df7376d63deac0c838b9a2767005be8bb306ffb853")
        );
    }

    #[test]
    fn replaces_a_zero_placeholder_key_with_the_real_one() {
        let zero = "addappid(4115451, 1, \"0000000000000000000000000000000000000000000000000000000000000000\")\n";
        let real = "addappid(4115451, 1, \"44675a1e5068ae834e14eea59fc351cd0323eab43481ca5799d9720fd157a105\")\n";
        let keys = HashMap::from([(
            4115451u64,
            "44675a1e5068ae834e14eea59fc351cd0323eab43481ca5799d9720fd157a105".to_string(),
        )]);
        let chosen = HashMap::new();
        assert_eq!(retarget(zero, &chosen, &keys, &HashMap::new()), real);
        // A real key the source shipped is never overwritten.
        let other = "addappid(4115451, 1, \"4717\")\n";
        assert_eq!(retarget(other, &chosen, &keys, &HashMap::new()), other);
    }

    #[test]
    fn spots_the_source_placeholder_template() {
        // Exactly what steamtoolsapp.com returned for 4115450 and 3768760.
        let lua = "-- SteamTools Lua Manifest for AppID 4115450\n\
                   addappid(4115450, 1, \"0000000000000000000000000000000000000000000000000000000000000000\")\n";
        let vdf = "\"depots\"\n{\n  \"4115450\"\n  {\n    \"DecryptionKey\"  \"0000000000000000000000000000000000000000000000000000000000000000\"\n  }\n}\n";
        assert!(placeholder(4115450, lua, vdf));
        // A real depot line is never a placeholder, key or no key.
        assert!(!placeholder(
            4115450,
            "addappid(4115450, 1, \"00\")\naddappid(4115451)\n",
            ""
        ));
        // A real key on the app line means the package carries a build.
        assert!(!placeholder(
            4115450,
            "addappid(4115450, 1, \"44675a1e5068ae834e14eea59fc351cd0323eab43481ca5799d9720fd157a105\")\n",
            ""
        ));
    }

    #[test]
    fn adds_the_key_to_a_pinned_depot_and_skips_unkeyed_ones() {
        let lua = "addappid(4115450, 1, \"0000000000000000000000000000000000000000000000000000000000000000\")\n";
        let chosen = HashMap::from([(4115451, 8647769604535472556u64), (228989, 1u64)]);
        let keys = HashMap::from([(
            4115451u64,
            "44675a1e5068ae834e14eea59fc351cd0323eab43481ca5799d9720fd157a105".to_string(),
        )]);
        let patched = retarget(lua, &chosen, &keys, &HashMap::new());
        assert!(patched.contains(
            "addappid(4115451, 1, \"44675a1e5068ae834e14eea59fc351cd0323eab43481ca5799d9720fd157a105\")"
        ));
        assert!(patched.contains("setManifestid(4115451,\"8647769604535472556\")"));
        assert!(!patched.contains("addappid(228989"));
    }

    #[test]
    fn writes_the_content_size_into_every_pin() {
        // Steam takes the dialog size from this third argument; without it a
        // pinned but unowned app reads 0 B even though the manifest is on disk.
        let lua = "addappid(413150)\naddappid(413151, 1, \"aa\")\nsetManifestid(413151,\"1\")\naddappid(413152, 1, \"bb\")\n-- setManifestid(413152, \"2\", 99)\n";
        let chosen = HashMap::from([(413151, 10u64), (413152, 20u64)]);
        let sizes = HashMap::from([(413151, 111u64), (413152, 222u64)]);
        let patched = retarget(lua, &chosen, &HashMap::new(), &sizes);
        assert!(patched.contains("setManifestid(413151,\"10\",111)\n"));
        // The lua generator writes a space after the comma; the size is appended
        // to whatever separator is already there.
        assert!(patched.contains("\"20\",222)\n"), "got={:?}", patched);
    }

    #[test]
    fn sums_explicit_sizes_and_reads_manifest_metadata() {
        let dir = std::env::temp_dir().join(format!("luatools-size-test-{}", std::process::id()));
        let cache = depot_cache(&dir);
        let _ = std::fs::create_dir_all(&cache);
        // Framed manifest: metadata block carrying depot 101, gid 2, size 5000.
        let mut meta = Vec::new();
        meta.extend_from_slice(&[0x08, 101, 0x10, 2, 0x28, 0x88, 0x27]); // fields 1,2,5
        let mut file = Vec::new();
        file.extend_from_slice(&METADATA_MAGIC.to_le_bytes());
        file.extend_from_slice(&(meta.len() as u32).to_le_bytes());
        file.extend_from_slice(&meta);
        file.extend_from_slice(&EOF_MAGIC.to_le_bytes());
        file.extend_from_slice(&0u32.to_le_bytes());
        std::fs::write(manifest_path(&cache, 101, 2), &file).unwrap();

        let lua = "setManifestid(101, \"2\", 999)\nsetManifestid(102, \"3\", 1234)\n";
        let got = required_size(999, lua, &dir);
        assert_eq!(got, 5000 + 1234);
        let _ = std::fs::remove_dir_all(&dir);
    }
}


