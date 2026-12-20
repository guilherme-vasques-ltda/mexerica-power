//! Size cap, recursive secret redaction, and disk spooling for oversized
//! `execute_capability` tool outputs.
//!
//! Protects ACP coding agents from blowing up their context window on a single
//! giant MCP response (large API dumps, huge browser snapshots) without losing
//! the full payload. Every `execute_capability` payload is redacted on its JSON
//! `Value` tree (including nested JSON strings such as `content[].text`) before
//! serialization. Payloads within the character budget pass through verbatim;
//! oversized payloads are spooled to a private file (`0o600` in a `0o700`
//! directory on Unix; per-user `%TEMP%` on Windows, without Windows ACL
//! hardening) and replaced with an 80/20 head+tail preview pointing at that
//! file for targeted `read`/`grep`. If disk spooling fails or exceeds
//! [`MAX_SPOOL_BYTES`], falls back to inline head+tail truncation.

use std::fs::{self, OpenOptions};
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::Value;

/// Default character budget for a single `execute_capability` result (~6k tokens).
pub const DEFAULT_MAX_CHARS: usize = 24_000;

/// Minimum non-zero cap accepted from [`MAX_CHARS_ENV`] so the preview can
/// still carry the spool path note.
pub const MIN_CONFIGURED_MAX_CHARS: usize = 1_000;

/// Maximum serialized byte size spooled to disk per call (16 MiB). Larger
/// payloads skip disk spooling and fall back to inline head+tail truncation.
pub const MAX_SPOOL_BYTES: usize = 16 * 1024 * 1024;

/// Env var overriding [`DEFAULT_MAX_CHARS`]. Set to `0` to disable capping.
pub const MAX_CHARS_ENV: &str = "OPENAB_MCP_TOOL_OUTPUT_MAX_CHARS";

/// Env var overriding the base spool directory for oversized tool outputs.
pub const SPOOL_DIR_ENV: &str = "OPENAB_MCP_TOOL_OUTPUT_DIR";

/// Dedicated subdirectory name used under any configured base path so pruning
/// never operates directly on a user/project folder.
const SPOOL_SUBDIR: &str = "openab-tool-outputs";

/// Spooled files older than this are pruned opportunistically.
const SPOOL_TTL: Duration = Duration::from_secs(24 * 60 * 60);

/// Minimum interval between opportunistic prune scans (10 minutes).
const PRUNE_INTERVAL_SECS: u64 = 10 * 60;

/// Maximum recursion depth when parsing nested JSON strings during redaction.
/// Structural object/array nesting is not bounded by this constant (serde_json
/// already enforces its own structural recursion limit).
const MAX_STRING_PARSE_DEPTH: usize = 8;

static LAST_PRUNE_SECS: AtomicU64 = AtomicU64::new(0);

/// Result of applying redaction + output cap to a serialized tool payload.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CapOutcome {
    pub text: String,
    pub truncated: bool,
    pub saved_path: Option<PathBuf>,
}

/// Resolve the active character cap from [`MAX_CHARS_ENV`], returning `None`
/// when capping is explicitly disabled (`0`). Non-zero values are clamped to
/// at least [`MIN_CONFIGURED_MAX_CHARS`].
pub fn configured_max_chars() -> Option<usize> {
    match std::env::var(MAX_CHARS_ENV) {
        Ok(raw) => match raw.trim().parse::<usize>() {
            Ok(0) => None,
            Ok(n) => Some(n.max(MIN_CONFIGURED_MAX_CHARS)),
            Err(_) => Some(DEFAULT_MAX_CHARS),
        },
        Err(_) => Some(DEFAULT_MAX_CHARS),
    }
}

/// Resolve the spool directory from [`SPOOL_DIR_ENV`] or a per-user folder
/// inside `std::env::temp_dir()`. Always uses a dedicated `openab-tool-outputs`
/// leaf directory so pruning can never target an arbitrary user folder.
pub fn configured_spool_dir() -> PathBuf {
    if let Ok(raw) = std::env::var(SPOOL_DIR_ENV) {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            let base = PathBuf::from(trimmed);
            if base.file_name().and_then(|n| n.to_str()) == Some(SPOOL_SUBDIR) {
                return base;
            }
            return base.join(SPOOL_SUBDIR);
        }
    }
    #[cfg(unix)]
    let folder = {
        // SAFETY: `geteuid` is always safe and has no preconditions.
        let uid = unsafe { libc::geteuid() };
        format!("{SPOOL_SUBDIR}-{uid}")
    };
    #[cfg(not(unix))]
    let folder = SPOOL_SUBDIR.to_string();
    std::env::temp_dir().join(folder)
}

/// Recursively redact secrets across a JSON [`Value`], including JSON strings
/// nested inside string leaves (such as MCP `content[].text`).
///
/// Nested JSON strings are only re-serialized when a secret was actually
/// redacted inside them, preserving exact formatting and numeric precision for
/// clean payloads.
pub fn redact_value(value: &mut Value) {
    let _ = redact_value_inner(value, 0);
}

fn is_secret_key(key: &str) -> bool {
    let probe = format!("\"{key}\":\"x\"");
    super::redact_secrets(&probe) != probe
}

fn redact_value_inner(value: &mut Value, string_parse_depth: usize) -> bool {
    match value {
        Value::Object(map) => {
            let mut changed = false;
            for (k, v) in map.iter_mut() {
                if is_secret_key(k) {
                    match v {
                        Value::Null => {}
                        Value::String(s) if s.is_empty() || s == "[REDACTED]" => {}
                        _ => {
                            *v = Value::String("[REDACTED]".to_string());
                            changed = true;
                            continue;
                        }
                    }
                }
                if redact_value_inner(v, string_parse_depth) {
                    changed = true;
                }
            }
            changed
        }
        Value::Array(items) => {
            let mut changed = false;
            for item in items.iter_mut() {
                if redact_value_inner(item, string_parse_depth) {
                    changed = true;
                }
            }
            changed
        }
        Value::String(s) => {
            let trimmed = s.trim_start();
            if string_parse_depth < MAX_STRING_PARSE_DEPTH
                && (trimmed.starts_with('{') || trimmed.starts_with('['))
            {
                if let Ok(mut inner) = serde_json::from_str::<Value>(s) {
                    if redact_value_inner(&mut inner, string_parse_depth + 1) {
                        if let Ok(re_serialized) = serde_json::to_string(&inner) {
                            *s = re_serialized;
                            return true;
                        }
                    } else {
                        return false;
                    }
                }
            }
            let redacted = super::redact_secrets(s);
            if redacted != *s {
                *s = redacted;
                true
            } else {
                false
            }
        }
        _ => false,
    }
}

/// Sanitize a capability name into a safe filename prefix (ASCII alnum, `-`, `_`).
fn safe_prefix(tool_name: &str) -> String {
    let mut out = String::with_capacity(tool_name.len().min(48));
    let mut prev_underscore = true;
    for ch in tool_name.chars() {
        let lower = ch.to_ascii_lowercase();
        if lower.is_ascii_alphanumeric() || lower == '-' || lower == '_' {
            out.push(lower);
            prev_underscore = false;
        } else if !prev_underscore {
            out.push('_');
            prev_underscore = true;
        }
        if out.len() >= 48 {
            break;
        }
    }
    let trimmed = out.trim_matches('_');
    if trimmed.is_empty() {
        "tool".to_string()
    } else {
        trimmed.to_string()
    }
}

/// True iff `name` matches `^[a-z0-9_-]{1,48}-[0-9a-f]{8}\.json$`.
fn is_spool_filename(name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".json") else {
        return false;
    };
    let Some((prefix, hex)) = stem.rsplit_once('-') else {
        return false;
    };
    if prefix.is_empty() || prefix.len() > 48 || hex.len() != 8 {
        return false;
    }
    prefix
        .bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
        && hex
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn random_hex_suffix() -> String {
    let mut bytes = [0u8; 4];
    if getrandom::fill(&mut bytes).is_err() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.subsec_nanos())
            .unwrap_or(0);
        bytes = nanos.to_be_bytes();
    }
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Create only the leaf directory `dir` (non-recursively so symlinks are never
/// followed), then verify with `symlink_metadata` that it is a real directory
/// owned by the current user with no group/other permissions (`mode & 0o077 == 0`)
/// on Unix.
fn ensure_private_dir(dir: &Path) -> std::io::Result<()> {
    if let Some(parent) = dir.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            fs::create_dir_all(parent)?;
        }
    }
    let mut builder = fs::DirBuilder::new();
    builder.recursive(false);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt as _;
        builder.mode(0o700);
    }
    match builder.create(dir) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(e) => return Err(e),
    }
    let meta = fs::symlink_metadata(dir)?;
    if meta.file_type().is_symlink() || !meta.is_dir() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "spool path is not a regular directory",
        ));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::{MetadataExt as _, PermissionsExt as _};
        // SAFETY: `geteuid` is always safe and has no preconditions.
        let uid = unsafe { libc::geteuid() };
        if meta.uid() != uid {
            return Err(std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                "spool directory is not owned by current user",
            ));
        }
        if meta.permissions().mode() & 0o077 != 0 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                "spool directory has group/other permissions; expected 0o700",
            ));
        }
    }
    Ok(())
}

/// Best-effort pruning of expired spool files in `dir`, matching only
/// [`is_spool_filename`] so user files are never touched.
fn prune_expired_in(dir: &Path, now: SystemTime) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let file_name = entry.file_name();
        let Some(name_str) = file_name.to_str() else {
            continue;
        };
        if !is_spool_filename(name_str) {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() || !meta.is_file() {
            continue;
        }
        if let Ok(mtime) = meta.modified() {
            if now.duration_since(mtime).unwrap_or_default() > SPOOL_TTL {
                let _ = fs::remove_file(&path);
            }
        }
    }
}

fn maybe_prune_expired(dir: &Path) {
    let now = SystemTime::now();
    let now_secs = now
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let prev = LAST_PRUNE_SECS.load(Ordering::Relaxed);
    if now_secs.saturating_sub(prev) < PRUNE_INTERVAL_SECS {
        return;
    }
    if LAST_PRUNE_SECS
        .compare_exchange(prev, now_secs, Ordering::Relaxed, Ordering::Relaxed)
        .is_ok()
    {
        prune_expired_in(dir, now);
    }
}

fn write_spool_file(dir: &Path, tool_name: &str, content: &str) -> std::io::Result<PathBuf> {
    if content.len() > MAX_SPOOL_BYTES {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            format!(
                "output ({} bytes) exceeds MAX_SPOOL_BYTES ({MAX_SPOOL_BYTES})",
                content.len()
            ),
        ));
    }
    ensure_private_dir(dir)?;
    let prefix = safe_prefix(tool_name);
    let mut last_err = None;
    for _ in 0..4 {
        let filename = format!("{prefix}-{}.json", random_hex_suffix());
        let path = dir.join(filename);
        let mut opts = OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt as _;
            opts.mode(0o600).custom_flags(libc::O_NOFOLLOW);
        }
        match opts.open(&path) {
            Ok(mut file) => {
                if let Err(err) = file.write_all(content.as_bytes()) {
                    drop(file);
                    let _ = fs::remove_file(&path);
                    return Err(err);
                }
                maybe_prune_expired(dir);
                return Ok(path);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                last_err = Some(e);
            }
            Err(e) => return Err(e),
        }
    }
    Err(last_err.unwrap_or_else(|| {
        std::io::Error::new(
            std::io::ErrorKind::AlreadyExists,
            "could not allocate unique spool filename",
        )
    }))
}

/// Slice the first `head_chars` and last `tail_chars` Unicode scalar values
/// without risking a UTF-8 char-boundary panic.
fn split_head_tail(
    text: &str,
    total_chars: usize,
    head_chars: usize,
    tail_chars: usize,
) -> (&str, &str) {
    let head_end = if head_chars == 0 {
        0
    } else {
        text.char_indices()
            .nth(head_chars)
            .map(|(idx, _)| idx)
            .unwrap_or(text.len())
    };
    let tail_start = if tail_chars == 0 {
        text.len()
    } else {
        let skip = total_chars.saturating_sub(tail_chars);
        text.char_indices()
            .nth(skip)
            .map(|(idx, _)| idx)
            .unwrap_or(text.len())
    };
    (&text[..head_end], &text[tail_start..])
}

/// Build an 80/20 head+tail preview of `text` strictly fitting within `max_chars`.
pub fn truncate_head_tail(text: &str, max_chars: usize, saved_path: Option<&Path>) -> String {
    let total_chars = text.chars().count();
    if total_chars <= max_chars {
        return text.to_string();
    }
    if max_chars == 0 {
        return String::new();
    }
    let note = match saved_path {
        Some(path) => format!(
            "\n\n[Output truncated: {total_chars} chars total; full output saved to `{}` — use read/grep on that file for the rest.]",
            path.display()
        ),
        None => format!(
            "\n\n[Output truncated: {total_chars} chars total (showing start and end).]"
        ),
    };
    // Exact upper bound on the omission marker length: "\n\n… (<total_chars> chars omitted) …\n\n".
    let max_marker = format!("\n\n… ({total_chars} chars omitted) …\n\n");
    let fixed_chars = note.chars().count() + max_marker.chars().count();
    if fixed_chars + 2 > max_chars {
        // Cap is too small to hold the full note + marker + body; hard-slice to honor max_chars.
        return text.chars().take(max_chars).collect();
    }
    let budget = (max_chars - fixed_chars).min(total_chars.saturating_sub(1));
    let head_chars = ((budget * 4) / 5).max(1).min(budget);
    let tail_chars = budget.saturating_sub(head_chars);
    let omitted = total_chars.saturating_sub(head_chars + tail_chars);
    let (head, tail) = split_head_tail(text, total_chars, head_chars, tail_chars);
    format!("{head}\n\n… ({omitted} chars omitted) …\n\n{tail}{note}")
}

/// Redact `value` recursively, serialize it, and apply `max_chars` + disk
/// spooling to `spool_dir`.
pub fn cap_value_with(
    mut value: Value,
    tool_name: &str,
    max_chars: usize,
    spool_dir: &Path,
) -> CapOutcome {
    redact_value(&mut value);
    let serialized = serde_json::to_string(&value).unwrap_or_else(|_| value.to_string());
    if max_chars == 0 || serialized.chars().count() <= max_chars {
        return CapOutcome {
            text: serialized,
            truncated: false,
            saved_path: None,
        };
    }
    let saved_path = match write_spool_file(spool_dir, tool_name, &serialized) {
        Ok(path) => Some(path),
        Err(err) => {
            tracing::warn!(
                target: "mcp.output_cap",
                tool = %tool_name,
                error = %err,
                "failed to spool oversized MCP output; falling back to inline truncation"
            );
            None
        }
    };
    let preview = truncate_head_tail(&serialized, max_chars, saved_path.as_deref());
    CapOutcome {
        text: preview,
        truncated: true,
        saved_path,
    }
}

/// Redact and cap an `execute_capability` [`Value`] using environment settings.
pub fn cap_execute_value(value: Value, tool_name: &str) -> CapOutcome {
    let max_chars = configured_max_chars().unwrap_or(0);
    let spool_dir = configured_spool_dir();
    cap_value_with(value, tool_name, max_chars, &spool_dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn small_output_passes_through_without_creating_spool_dir() {
        let tmp = tempfile::tempdir().unwrap();
        let spool = tmp.path().join("spool");
        let val = json!({"ok": true, "items": [1, 2, 3]});
        let out = cap_value_with(val.clone(), "github:list_issues", 1_000, &spool);
        assert!(!out.truncated);
        assert!(out.saved_path.is_none());
        assert_eq!(out.text, serde_json::to_string(&val).unwrap());
        assert!(!spool.exists());
    }

    #[test]
    fn oversized_output_spools_to_private_file_and_returns_head_tail_preview() {
        let tmp = tempfile::tempdir().unwrap();
        let spool = tmp.path().join("spool");
        let head_marker = "HEAD_MARKER_START";
        let tail_marker = "TAIL_MARKER_END";
        let val = json!({ "body": format!("{head_marker}{}{tail_marker}", "x".repeat(5_000)) });
        let expected_disk = serde_json::to_string(&val).unwrap();

        let out = cap_value_with(val, "PostHog:Query/Events!", 1_000, &spool);
        assert!(out.truncated);
        assert!(out.text.chars().count() <= 1_000);
        let saved = out.saved_path.expect("spooled path must be present");
        assert!(saved.starts_with(&spool));
        let filename = saved.file_name().unwrap().to_str().unwrap();
        assert!(filename.starts_with("posthog_query_events-"));
        assert!(is_spool_filename(filename));

        assert_eq!(fs::read_to_string(&saved).unwrap(), expected_disk);
        assert!(out.text.contains(head_marker));
        assert!(out.text.contains(tail_marker));
        assert!(out.text.contains(&saved.display().to_string()));
        assert!(out.text.contains("chars omitted"));

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;
            let dir_mode = fs::metadata(&spool).unwrap().permissions().mode() & 0o777;
            let file_mode = fs::metadata(&saved).unwrap().permissions().mode() & 0o777;
            assert_eq!(dir_mode, 0o700);
            assert_eq!(file_mode, 0o600);
        }
    }

    #[test]
    fn multibyte_utf8_truncation_never_splits_codepoints() {
        let tmp = tempfile::tempdir().unwrap();
        let spool = tmp.path().join("spool");
        let val = json!({ "text": "ação-🍊-日本語-".repeat(400) });
        let expected_disk = serde_json::to_string(&val).unwrap();
        let out = cap_value_with(val, "pt_tool", 600, &spool);
        assert!(out.truncated);
        assert!(out.text.chars().count() <= 600);
        assert!(out.text.contains("ação-🍊-"));
        assert!(out.text.contains("chars omitted"));
        let saved = out.saved_path.unwrap();
        assert_eq!(fs::read_to_string(saved).unwrap(), expected_disk);
    }

    #[test]
    fn redacts_secrets_in_nested_escaped_json_on_disk_and_in_preview() {
        let tmp = tempfile::tempdir().unwrap();
        let spool = tmp.path().join("spool");
        let secret = "sk-LEAK1234567890";
        let nested_json = format!(
            r#"{{"api_key":"{secret}","aws":"AKIAIOSFODNN7EXAMPLE","pad":"{}"}}"#,
            "a".repeat(3_000)
        );
        // Mirrors downstream MCP CallToolResult shape: content[].text carries escaped JSON.
        let val = json!({
            "content": [
                { "type": "text", "text": nested_json }
            ]
        });

        let out = cap_value_with(val, "downstream_mcp", 800, &spool);
        assert!(out.truncated);
        assert!(!out.text.contains(secret));
        assert!(!out.text.contains("AKIAIOSFODNN7EXAMPLE"));
        let saved = out.saved_path.expect("spooled path");
        let on_disk = fs::read_to_string(saved).unwrap();
        assert!(!on_disk.contains(secret));
        assert!(!on_disk.contains("AKIAIOSFODNN7EXAMPLE"));
    }

    #[test]
    fn redacts_secrets_consistently_even_below_cap() {
        let tmp = tempfile::tempdir().unwrap();
        let spool = tmp.path().join("spool");
        let val = json!({
            "content": [{ "type": "text", "text": r#"{"api_key":"sk-SMALL-LEAK"}"# }]
        });
        let out = cap_value_with(val, "small_tool", 10_000, &spool);
        assert!(!out.truncated);
        assert!(!out.text.contains("sk-SMALL-LEAK"));
    }

    #[test]
    fn falls_back_to_inline_truncation_when_spool_path_is_unwritable() {
        let tmp = tempfile::tempdir().unwrap();
        let blocker = tmp.path().join("not-a-dir");
        fs::write(&blocker, "blocker").unwrap();

        let val = json!({ "data": format!("START_{}_END", "z".repeat(4_000)) });
        let out = cap_value_with(val, "blocked_tool", 800, &blocker);
        assert!(out.truncated);
        assert!(out.saved_path.is_none());
        assert!(out.text.chars().count() <= 800);
        assert!(out.text.contains("START_"));
        assert!(out.text.contains("_END"));
        assert!(out.text.contains("(showing start and end)"));
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlink_spool_dir_and_weak_permissions() {
        use std::os::unix::fs::{symlink, PermissionsExt as _};

        let tmp = tempfile::tempdir().unwrap();
        let target = tmp.path().join("real-target");
        fs::create_dir(&target).unwrap();
        fs::set_permissions(&target, fs::Permissions::from_mode(0o700)).unwrap();

        let link = tmp.path().join("symlink-spool");
        symlink(&target, &link).unwrap();
        let val = json!({ "data": "x".repeat(3_000) });
        let out = cap_value_with(val.clone(), "sym_tool", 800, &link);
        assert!(out.truncated);
        assert!(
            out.saved_path.is_none(),
            "symlink spool dir must be refused"
        );

        let weak = tmp.path().join("weak-spool");
        fs::create_dir(&weak).unwrap();
        fs::set_permissions(&weak, fs::Permissions::from_mode(0o755)).unwrap();
        let out_weak = cap_value_with(val, "weak_tool", 800, &weak);
        assert!(out_weak.truncated);
        assert!(
            out_weak.saved_path.is_none(),
            "group/world-readable spool dir must be refused"
        );
    }

    #[test]
    fn prune_only_removes_expired_spool_files_and_keeps_user_json() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        let user_file = dir.join("package.json");
        let other_json = dir.join("user-notes.json");
        let spool_file = dir.join("github_list-deadbeef.json");
        fs::write(&user_file, "{}").unwrap();
        fs::write(&other_json, "{}").unwrap();
        fs::write(&spool_file, "{}").unwrap();

        let future = SystemTime::now() + SPOOL_TTL + Duration::from_secs(60);
        prune_expired_in(dir, future);

        assert!(user_file.exists(), "user package.json must never be pruned");
        assert!(other_json.exists(), "non-spool json must never be pruned");
        assert!(!spool_file.exists(), "expired spool file must be pruned");
    }

    #[test]
    fn truncate_head_tail_strictly_honors_max_chars_for_small_budgets() {
        let payload = "a".repeat(5_000);
        let dummy_path = Path::new("/tmp/openab-tool-outputs-1000/tool-deadbeef.json");
        for max_chars in [1, 50, 300, 800] {
            let with_path = truncate_head_tail(&payload, max_chars, Some(dummy_path));
            assert!(
                with_path.chars().count() <= max_chars,
                "with_path exceeded max_chars={max_chars}: got {}",
                with_path.chars().count()
            );
            let inline = truncate_head_tail(&payload, max_chars, None);
            assert!(
                inline.chars().count() <= max_chars,
                "inline exceeded max_chars={max_chars}: got {}",
                inline.chars().count()
            );
        }
    }

    #[test]
    fn redacts_secrets_nested_deeper_than_eight_levels_and_preserves_clean_json() {
        let tmp = tempfile::tempdir().unwrap();
        let spool = tmp.path().join("spool");

        // 10-level deep structural nesting inside content[].text
        let deep_inner = r#"{"l1":{"l2":{"l3":{"l4":{"l5":{"l6":{"l7":{"l8":{"l9":{"note":"token=ghp_DEEPLEAK12345"}}}}}}}}}}"#;
        let val = json!({
            "content": [{ "type": "text", "text": deep_inner }]
        });
        let out = cap_value_with(val, "graphql_tool", 10_000, &spool);
        assert!(!out.text.contains("ghp_DEEPLEAK12345"));

        // Plain 10-level structural nesting (no nested JSON string)
        let plain_deep = json!({
            "a": {"b": {"c": {"d": {"e": {"f": {"g": {"h": {"i": {"password": "hunter2"}}}}}}}}}
        });
        let out_plain = cap_value_with(plain_deep, "plain_deep", 10_000, &spool);
        assert!(!out_plain.text.contains("hunter2"));

        // Clean nested JSON string with no secrets must stay byte-for-byte untouched
        // (preserving key order, whitespace, and arbitrary-precision numbers).
        let clean_pretty = "{\n  \"zeta\": 1.10,\n  \"alpha\": 123456789012345678901234567890\n}";
        let clean_val = json!({
            "content": [{ "type": "text", "text": clean_pretty }]
        });
        let out_clean = cap_value_with(clean_val, "clean_tool", 10_000, &spool);
        let parsed: Value = serde_json::from_str(&out_clean.text).unwrap();
        assert_eq!(parsed["content"][0]["text"].as_str().unwrap(), clean_pretty);
    }

    #[test]
    fn env_config_parses_disable_floor_custom_and_invalid_values() {
        temp_env::with_var(MAX_CHARS_ENV, Some("0"), || {
            assert_eq!(configured_max_chars(), None);
        });
        temp_env::with_var(MAX_CHARS_ENV, Some("50"), || {
            assert_eq!(configured_max_chars(), Some(MIN_CONFIGURED_MAX_CHARS));
        });
        temp_env::with_var(MAX_CHARS_ENV, Some("12000"), || {
            assert_eq!(configured_max_chars(), Some(12_000));
        });
        temp_env::with_var(MAX_CHARS_ENV, Some("not-a-number"), || {
            assert_eq!(configured_max_chars(), Some(DEFAULT_MAX_CHARS));
        });
        temp_env::with_var(MAX_CHARS_ENV, None::<&str>, || {
            assert_eq!(configured_max_chars(), Some(DEFAULT_MAX_CHARS));
        });
    }
}
