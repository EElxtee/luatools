//! The lua.tools lane. Their fixes page is HTML; the `.lua` itself sits behind
//! `/api/denuvo/download`, which answers 401 until the request carries the
//! session cookie the site sets after a Discord login. Every fix id the page
//! embeds is probed, because there is no public mapping from appid to id and
//! one of the UUIDs in the payload is the analytics site id.

use std::time::Duration;

const BASE: &str = "https://lua.tools";
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(30))
        .build()
}

fn get(agent: &ureq::Agent, url: &str, cookie: &str) -> Result<String, String> {
    let resp = agent
        .get(url)
        .set("User-Agent", UA)
        .set("Referer", &format!("{BASE}/fixes"))
        .set("Cookie", cookie)
        .call()
        .map_err(|e| match e {
            ureq::Error::Status(401, _) => "sessione lua.tools scaduta, rifai l'accesso".to_string(),
            ureq::Error::Status(404, _) => "lua.tools non ha un fix per questo appid".to_string(),
            other => other.to_string(),
        })?;
    resp.into_string().map_err(|e| e.to_string())
}

/// Every UUID-shaped id in the page, in the order it appears.
pub fn fix_ids(page: &str) -> Vec<String> {
    let bytes = page.as_bytes();
    let mut ids: Vec<String> = Vec::new();
    let mut at = 0;
    while at + 36 <= bytes.len() {
        let matches = (0..36usize).all(|offset| match offset {
            8 | 13 | 18 | 23 => bytes[at + offset] == b'-',
            _ => bytes[at + offset].is_ascii_hexdigit(),
        });
        if matches {
            let id = String::from_utf8_lossy(&bytes[at..at + 36]).into_owned();
            if !ids.contains(&id) {
                ids.push(id);
            }
            at += 36;
            continue;
        }
        at += 1;
    }
    ids
}

/// The lua for one app, or the reason there is none.
pub fn lua_for(appid: u32, cookie: &str) -> Result<String, String> {
    let agent = agent();
    let page = get(&agent, &format!("{BASE}/fixes/{appid}"), cookie)?;
    let ids = fix_ids(&page);
    if ids.is_empty() {
        return Err("lua.tools non ha un fix per questo appid".to_string());
    }
    let mut last = "il fix non conteneva una lua".to_string();
    for id in ids {
        let url = format!("{BASE}/api/denuvo/download?fix={id}&slot=manifest");
        match get(&agent, &url, cookie) {
            Ok(body) if body.to_ascii_lowercase().contains("addappid") => return Ok(body),
            Ok(_) => {}
            Err(e) => last = e,
        }
    }
    Err(last)
}

/// An app with a public fixes page, used only to tell a real session from a
/// visitor's cookie. It never proves the game itself, only the login.
const PROBE_APPID: u32 = 4115450;

/// Whether the cookie carries a logged-in session: the download route answers
/// anything but 401 once the request is authenticated.
pub fn session_ok(cookie: &str) -> bool {
    let agent = agent();
    let Ok(page) = get(&agent, &format!("{BASE}/fixes/{PROBE_APPID}"), cookie) else {
        return false;
    };
    let ids = fix_ids(&page);
    for id in ids {
        let url = format!("{BASE}/api/denuvo/download?fix={id}&slot=manifest");
        let call = agent
            .get(&url)
            .set("User-Agent", UA)
            .set("Cookie", cookie)
            .call();
        match call {
            Ok(_) => return true,
            Err(ureq::Error::Status(401, _)) => {}
            Err(ureq::Error::Status(_, _)) => return true,
            Err(_) => return true,
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_every_id_and_ignores_noise() {
        let page = r#"id":"37ee4dc3-d38c-40be-954d-cc793a47c5e5","fix":"d6d8a98c-43f0-4b4d-864d-795a3db786d0" 945faae4-7bc3-4d24-8b43-5828985420c6 not-an-id"#;
        assert_eq!(
            fix_ids(page),
            vec![
                "37ee4dc3-d38c-40be-954d-cc793a47c5e5".to_string(),
                "d6d8a98c-43f0-4b4d-864d-795a3db786d0".to_string(),
                "945faae4-7bc3-4d24-8b43-5828985420c6".to_string(),
            ]
        );
    }

    #[test]
    fn a_page_without_ids_yields_nothing() {
        assert!(fix_ids("404 This page could not be found.").is_empty());
    }
}
