//! What Mexerica adds to the CLI, kept apart from the commands it shares with its origin.

pub mod acted;
pub mod approval_default;
pub mod bot_package;
pub mod callouts;
pub mod chart_fallback;
pub mod checklist;
pub mod compact;
#[cfg(target_os = "linux")]
pub mod confine;
pub mod engine;
pub mod files;
pub mod files_upload;
pub mod lang;
pub mod outside_signals;
pub mod plan_status;
pub mod prefs_file;
pub mod private;
pub mod projects;
pub mod removed;
#[cfg(target_os = "linux")]
pub mod stock_machine;
pub mod storage;
pub mod transcription;
pub mod ui_blocks;
pub mod usage_notice;
pub mod vault_approval;
pub mod vault_password;
pub mod vault_password_flow;
pub mod vault_password_sync;
pub mod vault_restart;
pub mod vault_trust;
pub mod wacli;

pub(crate) fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write;

    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        write!(out, "{byte:02x}").expect("writing to a String cannot fail");
    }
    out
}
#[cfg(target_os = "linux")]
pub mod vps;
