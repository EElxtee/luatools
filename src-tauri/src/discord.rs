// Discord Rich Presence over the local IPC pipe. Same activity the Discord
// Social SDK call sets: Competing, "Made By EElxtee" state and a download
// button. No SDK dependency: the protocol is a framed JSON stream on a named
// pipe.
//
// Windows named pipes serialize synchronous I/O on the same file object, so
// the worker never keeps a read pending while it writes: every command is
// written and its reply read back on the same thread.

use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const CLIENT_ID: &str = "1588654503731666978";
const ACTIVITY_TYPE_COMPETING: u8 = 5;
const STATE: &str = "Made By EElxtee";
const BUTTON_LABEL: &str = "LuaTools / Download";
const BUTTON_URL: &str = "https://eelxtee.github.io";

const OP_HANDSHAKE: u32 = 0;
const OP_FRAME: u32 = 1;
const OP_CLOSE: u32 = 2;
const OP_PING: u32 = 3;
const OP_PONG: u32 = 4;

const RECONNECT_EVERY: Duration = Duration::from_secs(5);
// Discord rate limits SET_ACTIVITY to roughly one update per 15 seconds.
const RATE_GAP: Duration = Duration::from_secs(15);
const KEEPALIVE: Duration = Duration::from_secs(30);
const MAX_FRAME: usize = 1 << 20;

static ENABLED: AtomicBool = AtomicBool::new(true);
static DETAILS: Mutex<String> = Mutex::new(String::new());
static STARTED_AT: OnceLock<u64> = OnceLock::new();

pub fn set_enabled(enabled: bool) {
    ENABLED.store(enabled, Ordering::Relaxed);
}

pub fn set_activity(page: &str) {
    if let Ok(mut slot) = DETAILS.lock() {
        *slot = page.to_string();
    }
}

/// Starts the single worker that keeps the Discord pipe connected.
pub fn spawn(enabled: bool) {
    ENABLED.store(enabled, Ordering::Relaxed);
    let _ = STARTED_AT.get_or_init(now_ms);
    let _ = std::thread::Builder::new()
        .name("discord-rpc".into())
        .spawn(worker);
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn start_ms() -> u64 {
    *STARTED_AT.get_or_init(now_ms)
}

fn clean(text: &str) -> String {
    let trimmed: String = text.trim().chars().take(128).collect();
    if trimmed.chars().count() < 2 {
        "LuaTools".into()
    } else {
        trimmed
    }
}

fn current_details() -> String {
    let raw = DETAILS.lock().map(|d| d.clone()).unwrap_or_default();
    clean(&raw)
}

struct Frame {
    op: u32,
    body: serde_json::Value,
}

struct Connection {
    file: File,
}

fn encode_frame(op: u32, payload: &serde_json::Value) -> Vec<u8> {
    let body = serde_json::to_vec(payload).unwrap_or_default();
    let mut out = Vec::with_capacity(8 + body.len());
    out.extend_from_slice(&op.to_le_bytes());
    out.extend_from_slice(&(body.len() as u32).to_le_bytes());
    out.extend_from_slice(&body);
    out
}

fn read_frame<R: Read>(reader: &mut R) -> std::io::Result<Frame> {
    let mut header = [0u8; 8];
    reader.read_exact(&mut header)?;
    let op = u32::from_le_bytes([header[0], header[1], header[2], header[3]]);
    let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    if len > MAX_FRAME {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "discord frame too large",
        ));
    }
    let mut body = vec![0u8; len];
    reader.read_exact(&mut body)?;
    let body = serde_json::from_slice(&body)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    Ok(Frame { op, body })
}

fn write_frame(file: &mut File, op: u32, payload: &serde_json::Value) -> bool {
    let bytes = encode_frame(op, payload);
    file.write_all(&bytes).is_ok() && file.flush().is_ok()
}

fn open_pipe() -> Option<File> {
    for index in 0..10 {
        let path = format!(r"\\.\pipe\discord-ipc-{index}");
        if let Ok(file) = OpenOptions::new().read(true).write(true).open(&path) {
            return Some(file);
        }
    }
    None
}

fn connect() -> Option<Connection> {
    let mut file = open_pipe()?;
    let hello = serde_json::json!({ "v": 1, "client_id": CLIENT_ID });
    if !write_frame(&mut file, OP_HANDSHAKE, &hello) {
        return None;
    }
    loop {
        let frame = read_frame(&mut file).ok()?;
        if frame.op == OP_CLOSE {
            return None;
        }
        if frame.op == OP_PING {
            if !write_frame(&mut file, OP_PONG, &frame.body) {
                return None;
            }
            continue;
        }
        if frame.body.get("evt").and_then(|v| v.as_str()) == Some("READY") {
            return Some(Connection { file });
        }
    }
}

/// Reads frames until the reply carrying our nonce arrives. Returns false when
/// the pipe broke or Discord closed it.
fn wait_reply(file: &mut File, nonce: &str) -> bool {
    loop {
        let Ok(frame) = read_frame(file) else {
            return false;
        };
        if frame.op == OP_CLOSE {
            return false;
        }
        if frame.op == OP_PING {
            if !write_frame(file, OP_PONG, &frame.body) {
                return false;
            }
            continue;
        }
        if frame.body.get("nonce").and_then(|v| v.as_str()) == Some(nonce) {
            return true;
        }
    }
}

fn build_activity(nonce: &str, details: &str, started_ms: u64) -> serde_json::Value {
    serde_json::json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": std::process::id(),
            "activity": {
                "type": ACTIVITY_TYPE_COMPETING,
                "details": clean(details),
                "state": STATE,
                "timestamps": { "start": started_ms },
                "buttons": [
                    { "label": BUTTON_LABEL, "url": BUTTON_URL }
                ]
            }
        },
        "nonce": nonce
    })
}

fn send_activity(conn: &mut Connection, nonce: &str, details: &str) -> bool {
    let payload = build_activity(nonce, details, start_ms());
    if !write_frame(&mut conn.file, OP_FRAME, &payload) {
        return false;
    }
    wait_reply(&mut conn.file, nonce)
}

fn clear_activity(conn: &mut Connection, nonce: &str) {
    let payload = serde_json::json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": std::process::id(),
            "activity": serde_json::Value::Null
        },
        "nonce": nonce
    });
    if write_frame(&mut conn.file, OP_FRAME, &payload) {
        let _ = wait_reply(&mut conn.file, nonce);
    }
}

fn worker() {
    let mut conn: Option<Connection> = None;
    let mut retry_at = Instant::now();
    let mut last_sent: Option<Instant> = None;
    let mut last_details: Option<String> = None;
    let mut counter: u64 = 0;

    loop {
        if !ENABLED.load(Ordering::Relaxed) {
            if let Some(mut active) = conn.take() {
                counter += 1;
                clear_activity(&mut active, &format!("luatools-clear-{counter}"));
            }
            last_sent = None;
            last_details = None;
            std::thread::sleep(Duration::from_millis(250));
            continue;
        }

        if conn.is_none() {
            if Instant::now() >= retry_at {
                conn = connect();
                retry_at = Instant::now() + RECONNECT_EVERY;
                last_sent = None;
                last_details = None;
            }
            if conn.is_none() {
                std::thread::sleep(Duration::from_millis(250));
                continue;
            }
        }

        let details = current_details();
        let changed = last_details.as_deref() != Some(details.as_str());
        let allowed = last_sent.map_or(true, |at| at.elapsed() >= RATE_GAP);
        let keepalive = last_sent.map_or(false, |at| at.elapsed() >= KEEPALIVE);
        if allowed && (changed || keepalive) {
            let Some(active) = conn.as_mut() else {
                continue;
            };
            counter += 1;
            let nonce = format!("luatools-{counter}");
            if send_activity(active, &nonce, &details) {
                last_sent = Some(Instant::now());
                last_details = Some(details);
            } else {
                conn = None;
                last_sent = None;
                last_details = None;
                retry_at = Instant::now() + RECONNECT_EVERY;
                continue;
            }
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn frame_round_trips() {
        let payload = serde_json::json!({ "v": 1, "client_id": CLIENT_ID });
        let bytes = encode_frame(OP_HANDSHAKE, &payload);
        let read = read_frame(&mut Cursor::new(bytes)).unwrap();
        assert_eq!(read.op, OP_HANDSHAKE);
        assert_eq!(read.body["client_id"].as_str(), Some(CLIENT_ID));
    }

    #[test]
    fn oversized_frame_is_rejected() {
        let mut bytes = Vec::new();
        bytes.extend_from_slice(&OP_FRAME.to_le_bytes());
        bytes.extend_from_slice(&((MAX_FRAME as u32) + 1).to_le_bytes());
        assert!(read_frame(&mut Cursor::new(bytes)).is_err());
    }

    #[test]
    fn activity_matches_social_sdk_call() {
        let value = build_activity("n1", "Libreria", 12345);
        assert_eq!(value["cmd"].as_str(), Some("SET_ACTIVITY"));
        let activity = &value["args"]["activity"];
        assert_eq!(activity["type"].as_u64(), Some(ACTIVITY_TYPE_COMPETING as u64));
        assert_eq!(activity["state"].as_str(), Some("Made By EElxtee"));
        assert_eq!(activity["details"].as_str(), Some("Libreria"));
        assert_eq!(activity["timestamps"]["start"].as_u64(), Some(12345));
        assert_eq!(activity["buttons"][0]["label"].as_str(), Some("LuaTools / Download"));
        assert_eq!(
            activity["buttons"][0]["url"].as_str(),
            Some("https://eelxtee.github.io")
        );
    }

    #[test]
    fn short_details_fall_back() {
        assert_eq!(clean(" x "), "LuaTools");
        assert_eq!(clean("Libreria"), "Libreria");
        assert_eq!(clean(&"a".repeat(300)).chars().count(), 128);
    }

    #[test]
    #[ignore]
    fn live_round_trip() {
        let mut conn = connect().expect("Discord IPC pipe not reachable");
        let send = build_activity("luatools-live-1", "Libreria", now_ms());
        assert!(write_frame(&mut conn.file, OP_FRAME, &send));
        let mut acked = false;
        loop {
            let frame = read_frame(&mut conn.file).expect("reply frame");
            if frame.body.get("nonce").and_then(|v| v.as_str()) == Some("luatools-live-1") {
                let data = &frame.body["data"];
                assert_eq!(data["state"].as_str(), Some("Made By EElxtee"));
                assert_eq!(data["type"].as_u64(), Some(ACTIVITY_TYPE_COMPETING as u64));
                assert_eq!(
                    data["metadata"]["button_urls"][0].as_str(),
                    Some("https://eelxtee.github.io")
                );
                acked = true;
                break;
            }
        }
        assert!(acked, "SET_ACTIVITY was not acknowledged");
        clear_activity(&mut conn, "luatools-live-clear");
    }
}
