#![allow(dead_code)] // ported engine surface: wider than this binary calls today.

// Overlay injection over the CEF debugger.
//
// Steam exposes its web helpers on a loopback debugging port once the
// `.cef-enable-remote-debugging` marker exists next to steam.exe. That gives a
// Chrome DevTools endpoint: list the targets over HTTP, then evaluate the
// overlay source inside the shared JS context with a single WebSocket frame.
// No external crate: the handshake and the frames are short enough to own.

use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::Path;
use std::time::Duration;

const PORTS: [u16; 3] = [8080, 9222, 9333];

pub fn marker_path(root: &Path) -> std::path::PathBuf {
    root.join(".cef-enable-remote-debugging")
}

/// Creates the marker Steam reads on start. Without it there is no debugger
/// port at all, so this runs before the launch.
pub fn ensure_marker(root: &Path) -> bool {
    let path = marker_path(root);
    if path.exists() {
        return false;
    }
    std::fs::write(&path, b"").is_ok()
}

#[derive(Clone, Debug)]
pub struct Target {
    pub id: String,
    pub title: String,
    pub url: String,
    pub websocket: String,
}

/// Targets from the first debugging port that answers.
pub fn targets() -> Vec<Target> {
    for port in PORTS {
        let url = format!("http://127.0.0.1:{port}/json/list");
        let agent = ureq::AgentBuilder::new()
            .timeout(Duration::from_millis(1200))
            .build();
        let Ok(resp) = agent.get(&url).call() else { continue };
        let Ok(text) = resp.into_string() else { continue };
        let Ok(list) = serde_json::from_str::<serde_json::Value>(&text) else {
            continue;
        };
        let Some(items) = list.as_array() else { continue };
        let parsed: Vec<Target> = items
            .iter()
            .filter_map(|item| {
                Some(Target {
                    id: item.get("id")?.as_str()?.to_string(),
                    title: item.get("title")?.as_str()?.to_string(),
                    url: item.get("url")?.as_str()?.to_string(),
                    websocket: item.get("webSocketDebuggerUrl")?.as_str()?.to_string(),
                })
            })
            .collect();
        if !parsed.is_empty() {
            return parsed;
        }
    }
    Vec::new()
}

/// App whose library page is open. Steam's new library UI keeps no appid in
/// the page URL; its tracking target carries `tracking:<id>:/library/app/<id>`.
pub fn current_appid() -> Option<u32> {
    use std::sync::Mutex;
    use std::time::Instant;
    static CACHE: Mutex<Option<(Instant, Option<u32>)>> = Mutex::new(None);
    if let Ok(guard) = CACHE.lock() {
        if let Some((at, value)) = *guard {
            if at.elapsed() < Duration::from_millis(400) {
                return value;
            }
        }
    }
    let found = targets().iter().find_map(|target| {
        appid_in(&target.url).or_else(|| appid_in(&target.title))
    });
    if let Ok(mut guard) = CACHE.lock() {
        *guard = Some((Instant::now(), found));
    }
    found
}

fn appid_in(text: &str) -> Option<u32> {
    let marker = "/library/app/";
    let at = text.find(marker)? + marker.len();
    let digits: String = text[at..].chars().take_while(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() {
        return None;
    }
    digits.parse().ok().filter(|&id| id > 0)
}

/// Every CEF page gets the bundle: the game page lives in its own target, so a
/// shared-context-only injection would never draw the bar where it is needed.
/// Pages that already carry the bar ignore the second run (the bundle guards
/// itself with `window.__luatoolsOverlay`).
pub fn inject(script: &str) -> Result<String, String> {
    let list = targets();
    if list.is_empty() {
        return Err("nessun target CEF: Steam chiuso o debugger non attivo".to_string());
    }
    let mut done = Vec::new();
    let mut last_err = String::new();
    for target in &list {
        match inject_target(target, script) {
            Ok(()) => done.push(target.title.clone()),
            Err(e) => last_err = format!("{}: {e}", target.title),
        }
    }
    if done.is_empty() {
        return Err(if last_err.is_empty() {
            "nessun target iniettabile".to_string()
        } else {
            last_err
        });
    }
    Ok(done.join(", "))
}

fn inject_target(target: &Target, script: &str) -> Result<(), String> {
    let mut ws = Ws::connect(&target.websocket)?;
    // A tiny expression is enough to prove the bridge when something upstream
    // (Steam update, page shape) breaks the real injection.
    let expression = match std::env::var("OFX_WS_PROBE") {
        Ok(_) => "1+1".to_string(),
        Err(_) => format!("(() => {{ try {{ {script} }} catch (e) {{ console.error('[luatools]', e); }} }})();"),
    };
    let id = 1u32;
    let payload = serde_json::json!({
        "id": id,
        "method": "Runtime.evaluate",
        "params": { "expression": expression, "awaitPromise": false, "includeCommandLineAPI": true }
    })
    .to_string();
    ws.send_text(&payload)?;
    let reply = ws.read_text()?;
    if std::env::var("OFX_WS_DEBUG").is_ok() {
        eprintln!("[{}] {}", target.title, reply.chars().take(400).collect::<String>());
    }
    if reply.contains("\"result\"") && !reply.contains("\"exceptionDetails\"") {
        Ok(())
    } else {
        Err(format!(
            "risposta inattesa: {}",
            reply.chars().take(160).collect::<String>()
        ))
    }
}

/// Runs an expression and returns its string result. The overlay relay uses it
/// to pick up queued calls and to hand back the answers.
pub fn evaluate(target: &Target, script: &str) -> Result<String, String> {
    let mut ws = Ws::connect(&target.websocket)?;
    let payload = serde_json::json!({
        "id": 1u32,
        "method": "Runtime.evaluate",
        "params": { "expression": script, "awaitPromise": false, "returnByValue": true }
    })
    .to_string();
    ws.send_text(&payload)?;
    let reply = ws.read_text()?;
    let parsed: serde_json::Value =
        serde_json::from_str(&reply).map_err(|e| format!("risposta non json: {e}"))?;
    if parsed.get("result").and_then(|r| r.get("exceptionDetails")).is_some() {
        return Err(format!(
            "eccezione js: {}",
            reply.chars().take(200).collect::<String>()
        ));
    }
    Ok(parsed["result"]["result"]["value"]
        .as_str()
        .unwrap_or("")
        .to_string())
}

/// Minimal RFC 6455 client: masked text frames, one message at a time.
struct Ws {
    stream: TcpStream,
}

impl Ws {
    fn connect(ws_url: &str) -> Result<Self, String> {
        let rest = ws_url
            .strip_prefix("ws://")
            .ok_or_else(|| "url websocket inattesa".to_string())?;
        let (authority, path) = match rest.find('/') {
            Some(i) => (&rest[..i], &rest[i..]),
            None => (rest, "/"),
        };
        let mut stream = TcpStream::connect(authority).map_err(|e| e.to_string())?;
        stream
            .set_read_timeout(Some(Duration::from_secs(8)))
            .map_err(|e| e.to_string())?;

        let key = base64(&nonce());
        let request = format!(
            "GET {path} HTTP/1.1\r\nHost: {authority}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
        );
        stream
            .write_all(request.as_bytes())
            .map_err(|e| e.to_string())?;

        let mut head = Vec::new();
        let mut byte = [0u8; 1];
        while head.len() < 8192 {
            if stream.read(&mut byte).map_err(|e| e.to_string())? == 0 {
                break;
            }
            head.push(byte[0]);
            if head.ends_with(b"\r\n\r\n") {
                break;
            }
        }
        let head = String::from_utf8_lossy(&head).into_owned();
        if !head.starts_with("HTTP/1.1 101") {
            return Err(format!("handshake rifiutato: {}", head.lines().next().unwrap_or("")));
        }
        Ok(Self { stream })
    }

    fn send_text(&mut self, text: &str) -> Result<(), String> {
        let payload = text.as_bytes();
        let mut frame = Vec::with_capacity(payload.len() + 14);
        frame.push(0x81);
        let mask_bit = 0x80u8;
        if payload.len() < 126 {
            frame.push(mask_bit | payload.len() as u8);
        } else if payload.len() <= u16::MAX as usize {
            frame.push(mask_bit | 126);
            frame.extend_from_slice(&(payload.len() as u16).to_be_bytes());
        } else {
            frame.push(mask_bit | 127);
            frame.extend_from_slice(&(payload.len() as u64).to_be_bytes());
        }
        // RFC 6455: the mask key is exactly four bytes; the nonce generator
        // returns sixteen for the handshake key.
        let mask = nonce();
        let mask = &mask[..4];
        frame.extend_from_slice(mask);
        for (i, b) in payload.iter().enumerate() {
            frame.push(b ^ mask[i % 4]);
        }
        self.stream.write_all(&frame).map_err(|e| e.to_string())
    }

    fn read_text(&mut self) -> Result<String, String> {
        loop {
            let mut header = [0u8; 2];
            self.stream.read_exact(&mut header).map_err(|e| format!("header: {e}"))?;
            let opcode = header[0] & 0x0F;
            let mut length = (header[1] & 0x7F) as u64;
            if length == 126 {
                let mut ext = [0u8; 2];
                self.stream.read_exact(&mut ext).map_err(|e| e.to_string())?;
                length = u16::from_be_bytes(ext) as u64;
            } else if length == 127 {
                let mut ext = [0u8; 8];
                self.stream.read_exact(&mut ext).map_err(|e| e.to_string())?;
                length = u64::from_be_bytes(ext);
            }
            if length > 8 * 1024 * 1024 {
                return Err("frame troppo grande".to_string());
            }
            let mut payload = vec![0u8; length as usize];
            self.stream.read_exact(&mut payload).map_err(|e| format!("payload({length}): {e}"))?;
            // 0x1 = text, 0x8 = close, 0x9 = ping (never sent by the debugger
            // in practice, but ignoring one would desync the stream).
            match opcode {
                0x1 => return Ok(String::from_utf8_lossy(&payload).into_owned()),
                0x8 => return Err("connessione chiusa dal debugger".to_string()),
                _ => continue,
            }
        }
    }
}

fn nonce() -> [u8; 16] {
    // The handshake key only has to be unpredictable, not cryptographic.
    let seed = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0)
        ^ (std::process::id() as u128) << 32;
    let mut out = [0u8; 16];
    let mut x = seed | 1;
    for slot in out.iter_mut() {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        *slot = (x & 0xFF) as u8;
    }
    out
}

fn base64(data: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for chunk in data.chunks(3) {
        let b = [
            chunk[0],
            *chunk.get(1).unwrap_or(&0),
            *chunk.get(2).unwrap_or(&0),
        ];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(TABLE[(n >> 18) as usize & 63] as char);
        out.push(TABLE[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 {
            TABLE[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[n as usize & 63] as char
        } else {
            '='
        });
    }
    out
}
