//! lua.tools Denuvo lane: public listings and fixes, authenticated downloads,
//! and the apply/revert record kept under `<installDir>/.luatools-fix`.
//!
//! The record format matches the Windows launcher so a fix applied by either
//! build can be reverted by the other.

use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

const BASE: &str = "https://lua.tools";
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAX_DOWNLOAD: u64 = 2 * 1024 * 1024 * 1024;

fn agent(timeout_secs: u64) -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(timeout_secs))
        .build()
}

fn fetch_text(agent: &ureq::Agent, url: &str, cookie: Option<&str>) -> Result<String, String> {
    let mut request = agent
        .get(url)
        .set("User-Agent", UA)
        .set("Referer", &format!("{BASE}/fixes"));
    if let Some(cookie) = cookie {
        request = request.set("Cookie", cookie);
    }
    let resp = request.call().map_err(|e| match e {
        ureq::Error::Status(401, _) => "sessione lua.tools scaduta, rifai l'accesso".to_string(),
        ureq::Error::Status(404, _) => "lua.tools non ha questo contenuto".to_string(),
        other => other.to_string(),
    })?;
    resp.into_string().map_err(|e| e.to_string())
}

// ----------------------------------------------------------------- payloads --

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub slug: String,
    #[serde(default)]
    pub color: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Listing {
    #[serde(default)]
    pub appid: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub header_image: String,
    #[serde(default)]
    pub fix_count: u32,
    #[serde(default)]
    pub tags: Vec<Tag>,
}

#[derive(Debug, Deserialize)]
pub struct Listings {
    #[serde(default)]
    pub games: Vec<Listing>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Fix {
    pub id: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub tags: Vec<Tag>,
    #[serde(default)]
    pub has_manifest: bool,
    #[serde(default)]
    pub has_fix: bool,
    #[serde(default)]
    pub manifest_filename: Option<String>,
    #[serde(default)]
    pub fix_filename: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct Fixes {
    #[serde(default)]
    pub fixes: Vec<Fix>,
}

#[derive(Deserialize)]
struct DownloadLink {
    #[serde(default)]
    url: String,
}

// --------------------------------------------------------------------- api --

pub fn listings() -> Result<Listings, String> {
    let agent = agent(20);
    let body = fetch_text(&agent, &format!("{BASE}/api/denuvo/listings"), None)?;
    serde_json::from_str(&body).map_err(|e| format!("risposta Denuvo non valida: {e}"))
}

pub fn fixes(appid: u32) -> Result<Fixes, String> {
    let agent = agent(20);
    let body = fetch_text(
        &agent,
        &format!("{BASE}/api/denuvo/fixes?appid={appid}"),
        None,
    )?;
    serde_json::from_str(&body).map_err(|e| format!("risposta Denuvo non valida: {e}"))
}

/// Fix ids come from the page JSON and end up in URLs and record filenames;
/// anything outside the allowed alphabet is rejected before it leaves the
/// command. Online fixes carry an `online-fix:<uuid>` id, so `:` is allowed;
/// `safe_fix_key` sanitizes it before it reaches the filesystem.
pub fn valid_fix_id(fix_id: &str) -> bool {
    !fix_id.is_empty()
        && fix_id.len() <= 80
        && fix_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b':')
}

/// Resolves a download link through the authenticated route, then fetches the
/// storage URL with no cookies or extra headers.
pub fn download_bytes(fix_id: &str, slot: &str, cookie: &str) -> Result<Vec<u8>, String> {
    if !valid_fix_id(fix_id) {
        return Err("identificativo fix non valido".into());
    }
    let agent = agent(120);
    let link_url = format!("{BASE}/api/denuvo/download?fix={fix_id}&slot={slot}");
    let text = fetch_text(&agent, &link_url, Some(cookie))?;
    let link: DownloadLink =
        serde_json::from_str(&text).map_err(|e| format!("risposta download non valida: {e}"))?;
    let url = link.url.trim();
    if url.is_empty() {
        return Err("lua.tools non ha restituito il link di download".into());
    }
    let resp = agent
        .get(url)
        .set("User-Agent", UA)
        .call()
        .map_err(|e| match e {
            ureq::Error::Status(code, _) => format!("download Denuvo fallito (HTTP {code})"),
            other => other.to_string(),
        })?;
    let mut bytes = Vec::new();
    resp.into_reader()
        .take(MAX_DOWNLOAD + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_DOWNLOAD {
        return Err("archivio Denuvo troppo grande".into());
    }
    Ok(bytes)
}

// ------------------------------------------------------------- filesystem --

/// Finds `<library>/steamapps/common/<installdir>` for an installed app.
pub fn install_dir(root: &Path, appid: u32) -> Option<PathBuf> {
    let manifest = format!("appmanifest_{appid}.acf");
    for lib in crate::steam::libraries(root) {
        let Ok(text) = std::fs::read_to_string(lib.join(&manifest)) else {
            continue;
        };
        let Some(name) = acf_field(&text, "installdir") else {
            continue;
        };
        if name.is_empty() || name.contains("..") {
            continue;
        }
        let dir = lib.join("common").join(name);
        if dir.is_dir() {
            return Some(dir);
        }
    }
    None
}

fn acf_field(text: &str, key: &str) -> Option<String> {
    let needle = format!("\"{key}\"");
    for line in text.lines() {
        let t = line.trim();
        if !t.starts_with(&needle) {
            continue;
        }
        let parts: Vec<&str> = t.split('"').filter(|s| !s.is_empty()).collect();
        if parts.len() >= 3 {
            return Some(parts[2].to_string());
        }
    }
    None
}

/// Joins `relative` under `root` and rejects anything that would escape it.
/// Mirrors the old `ResolveInside`: no absolute paths, no drive prefixes and
/// no `..` above the root.
pub fn resolve_inside(root: &Path, relative: &str) -> Option<PathBuf> {
    if relative.is_empty()
        || relative.contains('\0')
        || relative.starts_with('/')
        || relative.starts_with('\\')
    {
        return None;
    }
    let normalized = relative.replace('\\', "/");
    let mut parts: Vec<&str> = Vec::new();
    for part in normalized.split('/') {
        match part {
            "" | "." => continue,
            ".." => {
                parts.pop()?;
            }
            _ => {
                if part.contains(':') {
                    return None;
                }
                parts.push(part);
            }
        }
    }
    if parts.is_empty() {
        return None;
    }
    let mut full = root.to_path_buf();
    for part in parts {
        full.push(part);
    }
    Some(full)
}

pub fn safe_fix_key(fix_id: &str) -> String {
    fix_id
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                '_'
            } else {
                c
            }
        })
        .collect()
}

fn fix_root(install_dir: &Path) -> PathBuf {
    install_dir.join(".luatools-fix")
}

pub fn record_path(install_dir: &Path, fix_id: &str) -> PathBuf {
    fix_root(install_dir).join(format!("{}.json", safe_fix_key(fix_id)))
}

pub fn has_record(install_dir: &Path, fix_id: &str) -> bool {
    record_path(install_dir, fix_id).is_file()
}

pub fn read_record(install_dir: &Path, fix_id: &str) -> Option<FixRecord> {
    let text = std::fs::read_to_string(record_path(install_dir, fix_id)).ok()?;
    serde_json::from_str(&text).ok()
}

// ---------------------------------------------------------------- records --

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FixRecordEntry {
    pub relative_path: String,
    pub action: String,
    #[serde(default)]
    pub backup_path: Option<String>,
    #[serde(default)]
    pub hash_after: Option<String>,
    #[serde(default)]
    pub hash_before: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FixRecord {
    pub app_id: u32,
    pub fix_id: String,
    #[serde(default)]
    pub applied_at: String,
    #[serde(default)]
    pub files: Vec<FixRecordEntry>,
}

fn sha256_file(path: &Path) -> Option<String> {
    let mut file = std::fs::File::open(path).ok()?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf).ok()?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    let mut out = String::with_capacity(digest.len() * 2);
    for byte in digest.iter() {
        use std::fmt::Write as _;
        let _ = write!(out, "{byte:02x}");
    }
    Some(out)
}

fn matches_hash(path: &Path, expected: Option<&str>) -> bool {
    let Some(expected) = expected else {
        return false;
    };
    sha256_file(path).is_some_and(|hash| hash.eq_ignore_ascii_case(expected))
}

fn iso_now() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let (hour, minute, second) = (rem / 3600, (rem % 3600) / 60, rem % 60);
    // Howard Hinnant's civil-from-days, UTC.
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let year = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = year + if month <= 2 { 1 } else { 0 };
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}Z")
}

// ------------------------------------------------------------------ apply --

/// Extracts the fix archive into `install_dir`, backing up overwritten files
/// under `.luatools-fix/<fixId>/` and writing the JSON record beside it.
pub fn apply_fix(
    install_dir: &Path,
    appid: u32,
    fix_id: &str,
    bytes: &[u8],
) -> Result<String, String> {
    if !valid_fix_id(fix_id) {
        return Err("identificativo fix non valido".into());
    }
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes))
        .map_err(|e| format!("archivio fix non valido: {e}"))?;
    let root = fix_root(install_dir);
    let key = safe_fix_key(fix_id);
    let record_file = root.join(format!("{key}.json"));

    struct Plan {
        index: usize,
        relative: String,
        target: PathBuf,
        backup: Option<String>,
    }

    let mut rejected = 0usize;
    let mut plan: Vec<Plan> = Vec::new();
    for index in 0..zip.len() {
        let entry = zip.by_index(index).map_err(|e| e.to_string())?;
        if entry.is_dir() {
            continue;
        }
        let relative = entry.name().replace('\\', "/");
        if relative.is_empty() || relative.ends_with('/') {
            continue;
        }
        let Some(target) = resolve_inside(install_dir, &relative) else {
            rejected += 1;
            continue;
        };
        let backup = target
            .exists()
            .then(|| format!("{key}/{relative}.bak"));
        plan.push(Plan {
            index,
            relative,
            target,
            backup,
        });
    }

    let action = |plan: &Plan| {
        if plan.backup.is_some() {
            "modified".to_string()
        } else {
            "added".to_string()
        }
    };

    let mut record = FixRecord {
        app_id: appid,
        fix_id: fix_id.to_string(),
        applied_at: iso_now(),
        files: plan
            .iter()
            .map(|p| FixRecordEntry {
                relative_path: p.relative.clone(),
                action: action(p),
                backup_path: p.backup.clone(),
                hash_after: None,
                hash_before: None,
            })
            .collect(),
    };

    std::fs::create_dir_all(&root).map_err(|e| format!("impossibile creare .luatools-fix: {e}"))?;
    let initial = serde_json::to_string_pretty(&record).map_err(|e| e.to_string())?;
    std::fs::write(&record_file, initial)
        .map_err(|e| format!("impossibile scrivere il record del fix: {e}"))?;

    let mut applied: Vec<FixRecordEntry> = Vec::with_capacity(plan.len());
    for item in &plan {
        let outcome: Result<FixRecordEntry, String> = (|| {
            let mut entry = zip.by_index(item.index).map_err(|e| e.to_string())?;
            let hash_before = if let Some(backup_rel) = &item.backup {
                let backup = resolve_inside(&root, backup_rel)
                    .ok_or_else(|| "percorso backup non valido".to_string())?;
                if !backup.exists() {
                    if let Some(parent) = backup.parent() {
                        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                    }
                    std::fs::copy(&item.target, &backup).map_err(|e| e.to_string())?;
                }
                Some(sha256_file(&item.target).ok_or_else(|| "hash del file originale non riuscito".to_string())?)
            } else {
                None
            };
            if let Some(parent) = item.target.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let mut out = std::fs::File::create(&item.target).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
            out.flush().map_err(|e| e.to_string())?;
            let hash_after = sha256_file(&item.target)
                .ok_or_else(|| "hash del file applicato non riuscito".to_string())?;
            Ok(FixRecordEntry {
                relative_path: item.relative.clone(),
                action: action(item),
                backup_path: item.backup.clone(),
                hash_after: Some(hash_after),
                hash_before,
            })
        })();
        match outcome {
            Ok(entry) => applied.push(entry),
            Err(_) => rejected += 1,
        }
    }
    let count = applied.len();
    record.files = applied;
    if let Ok(text) = serde_json::to_string_pretty(&record) {
        let _ = std::fs::write(&record_file, text);
    }

    if rejected > 0 {
        Err(format!(
            "Fix applicato parzialmente: {rejected} file non applicati ({count} applicati)"
        ))
    } else {
        Ok(format!("Fix applicato: {count} file"))
    }
}

/// Restores every recorded file from its backup, removes files the fix added
/// and drops the record. Refuses to touch files changed since the fix unless
/// they still match the recorded hashes.
pub fn revert_fix(install_dir: &Path, fix_id: &str) -> Result<String, String> {
    if !valid_fix_id(fix_id) {
        return Err("identificativo fix non valido".into());
    }
    let root = fix_root(install_dir);
    let key = safe_fix_key(fix_id);
    let record_file = root.join(format!("{key}.json"));
    let Some(record) = read_record(install_dir, fix_id) else {
        return Err("nessun record del fix da ripristinare".into());
    };

    let mut conflicts = 0usize;
    let mut first_conflict = String::new();

    // Guard pass: refuse before touching anything when a file changed after
    // the fix, so a conflict cannot leave a half-reverted install behind.
    for entry in &record.files {
        let Some(target) = resolve_inside(install_dir, &entry.relative_path) else {
            continue;
        };
        if entry.action == "modified" {
            let Some(backup_rel) = entry.backup_path.as_deref() else {
                continue;
            };
            let Some(backup) = resolve_inside(&root, backup_rel) else {
                continue;
            };
            if !backup.is_file() {
                continue;
            }
            if target.exists()
                && !matches_hash(&target, entry.hash_after.as_deref())
                && !matches_hash(&target, entry.hash_before.as_deref())
            {
                conflicts += 1;
                if first_conflict.is_empty() {
                    first_conflict = entry.relative_path.clone();
                }
            }
        } else if entry.action == "added"
            && target.exists()
            && !matches_hash(&target, entry.hash_after.as_deref())
        {
            conflicts += 1;
            if first_conflict.is_empty() {
                first_conflict = entry.relative_path.clone();
            }
        }
    }

    if conflicts > 0 {
        let extra = conflicts.saturating_sub(1);
        let message = if extra > 0 {
            format!(
                "Ripristino in conflitto: {first_conflict} è stato modificato dopo il fix (e altri {extra} file)"
            )
        } else {
            format!("Ripristino in conflitto: {first_conflict} è stato modificato dopo il fix")
        };
        return Err(message);
    }

    let mut restored = 0usize;
    let mut removed = 0usize;
    let mut unresolved = 0usize;

    for entry in &record.files {
        let Some(target) = resolve_inside(install_dir, &entry.relative_path) else {
            unresolved += 1;
            continue;
        };
        let outcome: Result<u8, ()> = (|| {
            if entry.action == "modified" {
                let Some(backup_rel) = entry.backup_path.as_deref() else {
                    return Err(());
                };
                let Some(backup) = resolve_inside(&root, backup_rel) else {
                    return Err(());
                };
                if !backup.is_file() {
                    return Err(());
                }
                std::fs::copy(&backup, &target).map_err(|_| ())?;
                Ok(1)
            } else if entry.action == "added" {
                if !target.exists() {
                    return Ok(0);
                }
                if !matches_hash(&target, entry.hash_after.as_deref()) {
                    return Ok(2);
                }
                std::fs::remove_file(&target).map_err(|_| ())?;
                Ok(3)
            } else {
                Ok(0)
            }
        })();
        match outcome {
            Ok(1) => restored += 1,
            Ok(3) => removed += 1,
            Ok(2) => unresolved += 1,
            Ok(_) => {}
            Err(()) => unresolved += 1,
        }
    }

    if unresolved > 0 {
        return Err(format!("Ripristino parziale: {unresolved} file non risolti"));
    }

    let _ = std::fs::remove_dir_all(root.join(&key));
    let _ = std::fs::remove_file(&record_file);
    Ok(format!(
        "Fix ripristinato: {restored} ripristinati, {removed} rimossi"
    ))
}

// ---------------------------------------------------------------- manifest --

/// Installs the manifest slot for a Denuvo fix. A zip keeps its entry names in
/// `stplug-in` and the vault; a plain lua body lands as `<appid>.lua`.
pub fn install_manifest(root: &Path, appid: u32, bytes: &[u8]) -> Result<String, String> {
    let is_zip = bytes.len() >= 4 && &bytes[..4] == b"PK\x03\x04";
    if is_zip {
        let (count, _lua, _vdf) = crate::api::extract_archive(bytes, root, appid)?;
        return Ok(format!("Manifest installato: {count} file per {appid}"));
    }
    let lua = String::from_utf8_lossy(bytes);
    if !lua.contains("addappid") {
        return Err("il manifest scaricato non contiene una lua valida".into());
    }
    crate::api::write_lua_only(root, appid, &lua)?;
    Ok(format!("Lua manifest installata per {appid}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!(
            "luatools-denuvo-{tag}-{}-{nanos}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn build_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored);
        for (name, body) in entries {
            writer.start_file(*name, options).unwrap();
            writer.write_all(body).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    #[test]
    fn resolve_inside_blocks_escapes() {
        let root = Path::new(r"C:\Games\Title");
        assert!(resolve_inside(root, "platform/steam/PBZ.exe").is_some());
        assert!(resolve_inside(root, r"platform\steam\PBZ.exe").is_some());
        assert_eq!(
            resolve_inside(root, "a/../b.txt"),
            Some(root.join("b.txt"))
        );
        assert!(resolve_inside(root, "../escape.txt").is_none());
        assert!(resolve_inside(root, "a/../../escape.txt").is_none());
        assert!(resolve_inside(root, "/absolute.txt").is_none());
        assert!(resolve_inside(root, r"\absolute.txt").is_none());
        assert!(resolve_inside(root, r"C:\Windows\system.ini").is_none());
        assert!(resolve_inside(root, "").is_none());
    }

    #[test]
    fn safe_key_keeps_uuid_and_sanitizes() {
        let id = "d6d8a98c-43f0-4b4d-864d-795a3db786d0";
        assert_eq!(safe_fix_key(id), id);
        assert_eq!(safe_fix_key("a/b:c*d"), "a_b_c_d");
        assert!(valid_fix_id(id));
        assert!(valid_fix_id("online-fix:27a1714b-1aa6-4db2-90a0-50a99f0eb396"));
        assert_eq!(
            safe_fix_key("online-fix:27a1714b-1aa6-4db2-90a0-50a99f0eb396"),
            "online-fix_27a1714b-1aa6-4db2-90a0-50a99f0eb396"
        );
        assert!(!valid_fix_id("../x"));
        assert!(!valid_fix_id("online-fix:../x"));
        assert!(!valid_fix_id(""));
    }

    #[test]
    fn fixes_accept_null_filenames() {
        let raw = r##"{"appid":"1174180","name":"Red Dead Redemption 2","header_image":"","fixes":[{"id":"ce4746e6-e55e-429b-a7ea-1bd2bb659de3","title":"","description":"- After applying the fix run the game with **Launcher.exe** from game folder","tags":[{"id":"t1","name":"Rockstar Games","slug":"rockstar-games","color":"#f97316"}],"hasManifest":false,"hasFix":true,"manifestFilename":null,"fixFilename":"1174180.zip","createdAt":"2026-08-08T06:21:11.513812+00:00"}]}"##;
        let fixes: Fixes = serde_json::from_str(raw).unwrap();
        assert_eq!(fixes.fixes.len(), 1);
        let fix = &fixes.fixes[0];
        assert!(fix.has_fix);
        assert!(!fix.has_manifest);
        assert!(fix.manifest_filename.is_none());
        assert_eq!(fix.fix_filename.as_deref(), Some("1174180.zip"));
    }

    #[test]
    fn reads_old_record_shape() {
        let old = r#"{
          "appId": 4115450,
          "fixId": "d6d8a98c-43f0-4b4d-864d-795a3db786d0",
          "appliedAt": "2026-12-16T06:48:22.7970909+00:00",
          "files": [
            {
              "relativePath": "platform/steam/PBZ.exe",
              "action": "modified",
              "backupPath": "d6d8a98c-43f0-4b4d-864d-795a3db786d0/platform/steam/PBZ.exe.bak",
              "hashAfter": "6ba2777fc203b475d94efc7c0db2d4a9593496b9658e7f14d815ffd6cd0fef5c",
              "hashBefore": "044f0c0436ea59b09c542a06cf7efda6d79513c6694e8718c5dfff57745d4bf7"
            },
            {
              "relativePath": "platform/steam/steam_settings/configs.app.ini",
              "action": "added",
              "backupPath": null,
              "hashAfter": "cb545a78dc412e0ebd1aabfa6aedb8a81ddfce0dbf60fe5433e294c0467b559f",
              "hashBefore": null
            }
          ]
        }"#;
        let record: FixRecord = serde_json::from_str(old).unwrap();
        assert_eq!(record.app_id, 4115450);
        assert_eq!(record.files.len(), 2);
        assert_eq!(record.files[1].action, "added");
        assert!(record.files[1].backup_path.is_none());
        let round = serde_json::to_string(&record).unwrap();
        assert!(round.contains("\"appId\":4115450"));
        assert!(round.contains("\"backupPath\":null"));
        assert!(round.contains("\"relativePath\":\"platform/steam/PBZ.exe\""));
    }

    #[test]
    fn apply_then_revert_roundtrip() {
        let dir = temp_dir("roundtrip");
        let install = dir.join("Game");
        std::fs::create_dir_all(install.join("platform/steam")).unwrap();
        let target = install.join("platform/steam/PBZ.exe");
        std::fs::write(&target, b"original").unwrap();

        let fix_id = "d6d8a98c-43f0-4b4d-864d-795a3db786d0";
        let zip = build_zip(&[
            ("platform/steam/PBZ.exe", b"patched"),
            ("platform/steam/steam_settings/app.ini", b"added"),
            ("../escape.txt", b"nope"),
        ]);

        let result = apply_fix(&install, 4115450, fix_id, &zip);
        assert!(result.is_err(), "the escaping entry must count as rejected");
        assert!(result.unwrap_err().contains("parzialmente"));
        assert_eq!(std::fs::read(&target).unwrap(), b"patched");
        assert_eq!(
            std::fs::read(install.join("platform/steam/steam_settings/app.ini")).unwrap(),
            b"added"
        );
        assert!(!dir.join("escape.txt").exists());

        let record = read_record(&install, fix_id).unwrap();
        assert_eq!(record.app_id, 4115450);
        assert_eq!(record.files.len(), 2);
        assert_eq!(record.files[0].action, "modified");
        assert!(record.files[0].hash_before.is_some());
        assert_ne!(record.files[0].hash_before, record.files[0].hash_after);
        assert_eq!(record.files[1].action, "added");
        let backup = install
            .join(".luatools-fix")
            .join(record.files[0].backup_path.as_deref().unwrap());
        assert_eq!(std::fs::read(&backup).unwrap(), b"original");

        // A file modified after the fix blocks the revert.
        std::fs::write(&target, b"changed later").unwrap();
        let conflict = revert_fix(&install, fix_id).unwrap_err();
        assert!(conflict.contains("conflitto"));
        assert_eq!(std::fs::read(&target).unwrap(), b"changed later");
        assert!(has_record(&install, fix_id));

        // Restore the exact patched bytes and revert must succeed.
        std::fs::write(&target, b"patched").unwrap();
        let reverted = revert_fix(&install, fix_id).unwrap();
        assert!(reverted.contains("1 ripristinati"));
        assert!(reverted.contains("1 rimossi"));
        assert_eq!(std::fs::read(&target).unwrap(), b"original");
        assert!(!install.join("platform/steam/steam_settings/app.ini").exists());
        assert!(!has_record(&install, fix_id));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn apply_skips_directory_entries_and_reports_counts() {
        let dir = temp_dir("dirs");
        let install = dir.join("Game");
        std::fs::create_dir_all(&install).unwrap();
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored);
        writer
            .add_directory("platform/".to_string(), options)
            .unwrap();
        writer.start_file("platform/a.txt", options).unwrap();
        writer.write_all(b"ok").unwrap();
        let zip = writer.finish().unwrap().into_inner();

        let message = apply_fix(&install, 7, "fix-1", &zip).unwrap();
        assert_eq!(message, "Fix applicato: 1 file");
        assert_eq!(std::fs::read(install.join("platform/a.txt")).unwrap(), b"ok");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn install_manifest_writes_lua_and_zip() {
        let dir = temp_dir("manifest");
        let previous = std::env::var_os("APPDATA");
        std::env::set_var("APPDATA", &dir);
        let lua = b"addappid(7, 1, \"abc\")\nsetManifestid(8, \"123\", 45)\n";
        let message = install_manifest(&dir, 7, lua).unwrap();
        assert!(message.contains("Lua manifest"));
        assert_eq!(
            std::fs::read(dir.join("config/stplug-in/7.lua")).unwrap(),
            lua
        );

        let zip = build_zip(&[("7_999.lua", lua), ("readme.txt", b"ignore")]);
        let message = install_manifest(&dir, 7, &zip).unwrap();
        assert!(message.contains("Manifest installato: 1 file"));
        assert_eq!(
            std::fs::read(dir.join("config/stplug-in/7_999.lua")).unwrap(),
            lua
        );
        match previous {
            Some(value) => std::env::set_var("APPDATA", value),
            None => std::env::remove_var("APPDATA"),
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}
