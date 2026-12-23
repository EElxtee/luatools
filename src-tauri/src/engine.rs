// Engine deployment disabled: the Steam-side OpenSteamTool engine is managed
// outside LuaTools (huanyuejue fork 1.5.9) and must not be overwritten on launch.

use std::path::Path;

#[derive(Default)]
pub struct Report {
    pub changed: Vec<String>,
    pub failed: Option<String>,
}

pub fn ensure(_root: &Path) -> Report {
    Report::default()
}

pub fn drifted(_root: &Path) -> bool {
    false
}
