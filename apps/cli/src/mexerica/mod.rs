//! What Mexerica adds to the CLI, kept apart from the commands it shares with its origin.

pub mod engine;
pub mod files;
pub mod lang;
pub mod private;
pub mod projects;
pub mod transcription;
pub mod vault_trust;
#[cfg(target_os = "linux")]
pub mod vps;
