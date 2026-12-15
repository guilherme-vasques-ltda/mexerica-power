//! What Mexerica adds to the CLI, kept apart from the commands it shares with its origin.

#[cfg(target_os = "linux")]
pub mod box_bridge;
pub mod engine;
pub mod files;
pub mod lang;
pub mod private;
pub mod projects;
pub mod transcription;
pub mod vault_approval;
pub mod vault_restart;
pub mod vault_trust;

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
