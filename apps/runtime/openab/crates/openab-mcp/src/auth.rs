use anyhow::{anyhow, Result};
use rmcp::transport::{AuthError, CredentialStore, StoredCredentials};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// Namespace key for the existing Codex single-tenant credential.
/// Lives next to future `mcp:<server>` entries inside `auth.json`.
const CODEX_NAMESPACE: &str = "codex";
/// Namespace key for the Anthropic (Claude Pro/Max) OAuth credential.
pub const ANTHROPIC_NAMESPACE: &str = "anthropic-oauth";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TokenStore {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at: u64,
    pub token_endpoint: String,
    pub provider: String,
}

/// Legacy read-tolerant tombstone for the pre-rmcp cross-process paste flow.
/// The paste login now runs entirely in one invocation through rmcp's
/// `AuthorizationManager` (PKCE/CSRF in its in-memory `StateStore`), so
/// nothing writes this anymore. The variant is retained only so a stray
/// `mcp-pending:<server>` entry left in a shared `auth.json` (which also holds
/// the Codex token) still deserializes instead of failing the whole-map parse.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PendingPasteLogin {
    pub verifier: String,
    pub state: String,
    pub token_url: String,
    pub provider_name: String,
    /// RFC 8707 audience-binding resource snapshotted at `start_paste_login`
    /// so `complete_login`'s token exchange sends the same `resource` the
    /// authorize URL carried (`None` for built-in providers, which skip it).
    /// `#[serde(default)]` keeps pre-existing `auth.json` pending entries
    /// (written before this field existed) deserializable.
    #[serde(default)]
    pub resource: Option<String>,
    /// Unix-seconds stamp set when the pending entry is written; `with_auth_locked`
    /// expires entries older than 15 min (ADR §7) so an abandoned `/auth` two-step
    /// (verifier written, code never pasted) doesn't accumulate. This struct is a legacy
    /// read-tolerant tombstone, so the field exists mainly for the GC. `#[serde(default)]`
    /// (= 0) reads pre-existing/legacy entries as ancient → swept on the next write.
    ///
    /// **Any code that writes a fresh `Pending` entry MUST set `created_at` to the
    /// current Unix time** — an unstamped (0) entry is treated as ancient and is
    /// swept by `gc_stale_pending` on the very next locked write, so a verifier
    /// written without stamping would vanish before the user pastes the code.
    #[serde(default)]
    pub created_at: u64,
}

/// `auth.json` value type. Untagged Serde enum: `TokenStore` has required
/// `access_token`, `PendingPasteLogin` has required `verifier` — the
/// shapes are disjoint, so deserialization picks the right variant
/// without an explicit tag (and existing files stay byte-compatible).
/// Keeping the two as distinct variants stops the refresh task from
/// treating pending entries as "expired tokens" and looping on them.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum AuthEntry {
    Token(TokenStore),
    Pending(PendingPasteLogin),
    /// rmcp-native MCP-server credential (ADR §6.1 storage-format decision A).
    /// Stored under the bare server name, sharing `auth.json` with the `codex`
    /// tenant. `Mcp` MUST stay last in this untagged enum: `StoredCredentials`
    /// only *requires* `client_id`, the loosest field set, so an earlier
    /// position would let it shadow `Token`/`Pending`. Disjointness holds
    /// because `TokenStore` requires `access_token` and `PendingPasteLogin`
    /// requires `verifier`, neither of which `StoredCredentials` carries.
    Mcp(StoredCredentials),
}

/// Default location of `auth.json`. Exposed so `McpRuntimeManager` can
/// thread the same path into its constructor and tests can inject a
/// tempdir without touching `$HOME` (which would race cross-module).
pub fn auth_path() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".to_string());
    PathBuf::from(home)
        .join(".openab")
        .join("agent")
        .join("auth.json")
}

/// Read the `auth.json` map, transparently migrating a legacy single-tenant
/// Codex token file into the new namespaced shape. The migrated map is held
/// in-memory only; the file is rewritten in the new shape on the next save.
///
/// Discriminates by the top-level `access_token` key — present means the
/// file is the legacy `TokenStore` shape, absent means the new namespaced
/// map. A single JSON parse gives accurate error context either way.
fn read_auth_file(path: &Path) -> Result<HashMap<String, AuthEntry>> {
    // A missing/unreadable file is "no credentials yet", not corruption — let
    // it propagate so callers fall through to an empty map without quarantine.
    let data = std::fs::read_to_string(path)?;
    // A successful read that fails to parse is genuine corruption: quarantine
    // the bad bytes (#969 B6 / decision A3) before propagating, so the
    // `unwrap_or_default()` save paths recreate a clean file instead of
    // silently wiping every server's credentials on top of the corruption.
    parse_auth_data(&data).inspect_err(|e| {
        quarantine_corrupt_auth(path, e);
    })
}

fn parse_auth_data(data: &str) -> Result<HashMap<String, AuthEntry>> {
    let value: serde_json::Value =
        serde_json::from_str(data).map_err(|e| anyhow!("Invalid auth.json: {e}"))?;
    if value.get("access_token").is_some() {
        let legacy: TokenStore = serde_json::from_value(value)
            .map_err(|e| anyhow!("Invalid auth.json (legacy format): {e}"))?;
        let mut map = HashMap::new();
        map.insert(CODEX_NAMESPACE.to_string(), AuthEntry::Token(legacy));
        return Ok(map);
    }
    serde_json::from_value(value).map_err(|e| anyhow!("Invalid auth.json: {e}"))
}

/// Quarantine a corrupt `auth.json` (#969 B6 / decision A3 = Option 2). Renames
/// the unparseable file to `auth.json.corrupt-<unix_ts>` so the bad bytes are
/// preserved for forensics, then warns. Best-effort: a rename failure must NOT
/// turn a corrupt-file read into a hard failure, or it would wedge every later
/// save (the opposite of the no-silent-wipe / no-permanent-hard-fail decision).
fn quarantine_corrupt_auth(path: &Path, err: &anyhow::Error) {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let quarantine = path.with_extension(format!("json.corrupt-{ts}"));
    tracing::warn!(
        path = %path.display(),
        quarantine = %quarantine.display(),
        error = %err,
        "auth.json is corrupt; quarantining and continuing with an empty store"
    );
    let _ = std::fs::rename(path, &quarantine);
}

/// Atomically replace `auth.json` with the new map via tmp + `rename(2)` +
/// parent-dir fsync. A crash between the tmp write and the rename leaves
/// `auth.json` unchanged; a crash after the rename has the new file
/// already durable. Satisfies the ADR §6.1 refresh-token rotation
/// contract — without rename atomicity, a Spot interruption mid-write
/// would leave a half-written `auth.json` that the next task start would
/// fail to parse, then re-restore from S3 with a now-revoked refresh
/// token.
fn write_auth_file(path: &Path, map: &HashMap<String, AuthEntry>) -> Result<()> {
    use std::fs::OpenOptions;
    use std::sync::atomic::{AtomicU64, Ordering};
    static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);
    let dir = path.parent().unwrap_or(Path::new("."));
    std::fs::create_dir_all(dir)?;
    let data = serde_json::to_string_pretty(map)?;
    let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp = dir.join(format!("auth.json.tmp.{}.{seq}", std::process::id()));
    let write_and_sync = || -> Result<()> {
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&tmp)?;
        file.write_all(data.as_bytes())?;
        file.sync_all()?;
        Ok(())
    };
    if let Err(e) = write_and_sync() {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    let renamed = {
        #[cfg(not(windows))]
        {
            std::fs::rename(&tmp, path)
        }
        #[cfg(windows)]
        {
            // AV scanners can briefly deny delete-sharing on the destination.
            // Keep the atomic replacement and global lock; retry for at most 500ms.
            let mut retries = 10;
            loop {
                match std::fs::rename(&tmp, path) {
                    Err(err)
                        if retries > 0
                            && matches!(err.raw_os_error(), Some(5) | Some(32) | Some(33)) =>
                    {
                        // A denied replacement can surface as ACCESS_DENIED,
                        // SHARING_VIOLATION, or LOCK_VIOLATION on Windows.
                        retries -= 1;
                        std::thread::sleep(std::time::Duration::from_millis(50));
                    }
                    result => break result,
                }
            }
        }
    };
    if let Err(e) = renamed {
        let _ = std::fs::remove_file(&tmp);
        return Err(e.into());
    }
    // Unix can sync the directory to make the rename durable after power loss.
    #[cfg(unix)]
    if let Ok(dir_handle) = std::fs::File::open(dir) {
        let _ = dir_handle.sync_all();
    }
    Ok(())
}

// ── auth.json cross-process locking (ADR §5.4) ──────────────────────────────
//
// `auth.json` is written by multiple processes (one openab-agent per Discord
// thread). Two hazards, two locks:
//
//   (a) File integrity — every read-modify-write funnels through `with_auth_locked`,
//       which holds an exclusive `flock` on an `auth.json.global.lock` sidecar
//       across the re-read → mutate → atomic-write. The re-read *inside* the lock
//       is what makes concurrent writers merge instead of lost-update.
//   (b) Refresh-token rotation — `lock_tenant_refresh` serialises the network
//       refresh per tenant so concurrent processes present a rotated `RT_old`
//       only once, never tripping OAuth 2.1 §10.4 token-family revocation.
//
// Standard-library locks use flock on Unix and LockFileEx on Windows. The kernel
// releases them when the handle closes or the process exits. Lock the sidecar,
// never auth.json itself, because replacing auth.json swaps its file identity.

/// Sidecar next to the auth file, including when a test injects a temp directory.
fn lock_path_for(auth: &Path, suffix: &str) -> PathBuf {
    let dir = auth.parent().unwrap_or_else(|| Path::new("."));
    dir.join(format!("auth.json.{suffix}.lock"))
}

pub(crate) struct AuthFileLock {
    file: std::fs::File,
}

impl Drop for AuthFileLock {
    fn drop(&mut self) {
        let _ = self.file.unlock();
    }
}

fn open_lock_file(lock: &Path) -> Result<std::fs::File> {
    if let Some(dir) = lock.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(false);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    Ok(options.open(lock)?)
}

/// Blocking exclusive lock for the short global read-modify-write only.
/// Opening or locking errors fail closed before reading or writing credentials.
fn lock_global(path: &Path) -> Result<AuthFileLock> {
    let file = open_lock_file(&lock_path_for(path, "global"))?;
    file.lock()?;
    Ok(AuthFileLock { file })
}

/// (a) File-integrity funnel (ADR §5.4). Holds the global sidecar lock across a
/// re-read → mutate → atomic-write so the codex `save_tokens` path AND the MCP
/// `McpCredentialStore` never lost-update the shared map: each writer merges onto
/// the latest on-disk state. A corrupt file is quarantined by `read_auth_file`
/// and treated as empty (`unwrap_or_default`), matching the prior save behaviour.
fn with_auth_locked<R>(
    path: &Path,
    f: impl FnOnce(&mut HashMap<String, AuthEntry>) -> R,
) -> Result<R> {
    let _guard = lock_global(path)?;
    let mut map = read_auth_file(path).unwrap_or_default();
    let r = f(&mut map);
    gc_stale_pending(&mut map);
    write_auth_file(path, &map)?;
    Ok(r)
}

/// Opportunistic GC (ADR §7): drop `AuthEntry::Pending` entries older than 15 min
/// on every locked write, so abandoned `/auth` two-step attempts don't accumulate.
/// `created_at == 0` (legacy/unstamped entries) reads as ancient and is swept.
const PENDING_TTL_SECONDS: u64 = 15 * 60;

fn gc_stale_pending(map: &mut HashMap<String, AuthEntry>) {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    map.retain(|_, entry| match entry {
        AuthEntry::Pending(p) => now.saturating_sub(p.created_at) <= PENDING_TTL_SECONDS,
        _ => true,
    });
}

/// HTTP timeout on the token-refresh network call. Strictly shorter
/// than [`REFRESH_LOCK_TIMEOUT`] so the per-tenant lock is provably released before
/// a waiter's deadline — which is what lets the lock timeout fail *closed* (a
/// timeout then signals a genuinely abnormal state, not normal slowness).
pub(crate) const REFRESH_HTTP_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(8);

/// Outcome of acquiring a tenant's refresh lock. See [`lock_tenant_refresh`].
pub(crate) enum RefreshLock {
    /// Lock acquired — hold across the refresh.
    Held(AuthFileLock),
    /// Sidecar could not be opened or locked. The caller must not refresh.
    Unavailable,
    /// Contended past [`REFRESH_LOCK_TIMEOUT`]. Fail-closed: the caller must NOT
    /// refresh — surface a transient, retryable error.
    TimedOut,
}

/// Worst-case number of sequential bounded refresh round-trips a single lock-holder
/// makes while holding the tenant lock. The MCP path makes two — rmcp's
/// `initialize_from_store()` (authorization-server discovery) then `get_access_token()` (the refresh) — each bounded by
/// [`REFRESH_HTTP_TIMEOUT`].
const MAX_REFRESH_ROUND_TRIPS: u64 = 2;

/// Lock-acquire deadline. Sized strictly above the worst-case lock-hold
/// (`MAX_REFRESH_ROUND_TRIPS` × [`REFRESH_HTTP_TIMEOUT`]) plus margin, so a waiter
/// never fails closed on a holder that is still legitimately progressing through its
/// bounded — and, on the MCP path, multi-call — refresh; only a genuinely stuck
/// holder trips the timeout. Derived from `REFRESH_HTTP_TIMEOUT` so the relationship
/// can't silently drift if that bound changes.
const REFRESH_LOCK_TIMEOUT: std::time::Duration =
    std::time::Duration::from_secs(REFRESH_HTTP_TIMEOUT.as_secs() * MAX_REFRESH_ROUND_TRIPS + 4);

/// (b) Per-tenant refresh serialisation (ADR §5.4). On success the returned
/// [`RefreshLock::Held`] guard is kept by the caller across the network refresh so
/// concurrent processes do exactly one real refresh per tenant — never presenting a
/// rotated `RT_old` twice (OAuth 2.1 §10.4 family revocation). Non-blocking acquire
/// on a single fd + async backoff so a refresh in flight elsewhere never blocks this
/// executor thread.
///
/// **Fail-closed on timeout.** Each refresh round-trip is bounded by
/// [`REFRESH_HTTP_TIMEOUT`], and [`REFRESH_LOCK_TIMEOUT`] is sized above the worst-case
/// lock-hold ([`MAX_REFRESH_ROUND_TRIPS`] sequential bounded calls);
/// combined with `flock(2)` auto-release on holder death, a live holder
/// still progressing always releases before a waiter's deadline. A timeout therefore
/// signals a genuinely abnormal state — and proceeding unserialised
/// would re-present `RT_old` and risk the exact family revocation this lock exists to
/// prevent, strictly worse than a transient retry. So we return
/// [`RefreshLock::TimedOut`] (logged at `error!`) and the caller surfaces a retryable
/// error instead of refreshing. A filesystem error opening the sidecar returns
/// [`RefreshLock::Unavailable`] — callers fail closed rather than refresh without
/// serialisation and risk revoking the refresh-token family.
///
/// Reuse-safety on the happy path comes from loading the refresh token *inside* the
/// lock: a process that waited then loads the token the winner just wrote, so it
/// never re-presents a rotated `RT_old`. Re-checking expiry after acquiring is an
/// additional optimisation that skips a redundant network refresh; the MCP path gets it free
/// from rmcp's
/// `initialize_from_store()` reload + `get_access_token` (which returns early when the
/// token is already fresh).
pub(crate) async fn lock_tenant_refresh(auth: &Path, tenant: &str) -> RefreshLock {
    lock_tenant_refresh_until(auth, tenant, REFRESH_LOCK_TIMEOUT).await
}

/// [`lock_tenant_refresh`] with an injectable deadline so tests can drive the
/// fail-closed timeout path in milliseconds instead of [`REFRESH_LOCK_TIMEOUT`].
async fn lock_tenant_refresh_until(
    auth: &Path,
    tenant: &str,
    timeout: std::time::Duration,
) -> RefreshLock {
    let lock = lock_path_for(auth, &format!("refresh.{tenant}"));
    // Open the lock handle once; retry the non-blocking lock instead of
    // re-opening (and re-`create_dir_all`-ing) the same file every 100 ms.
    let file = match open_lock_file(&lock) {
        Ok(f) => f,
        Err(e) => {
            tracing::warn!(tenant, error = %e, "refresh lock unavailable; failing closed");
            return RefreshLock::Unavailable;
        }
    };
    let deadline = std::time::Instant::now() + timeout;
    loop {
        match file.try_lock() {
            Ok(()) => return RefreshLock::Held(AuthFileLock { file }),
            Err(std::fs::TryLockError::WouldBlock) => {}
            Err(std::fs::TryLockError::Error(err)) => {
                tracing::warn!(tenant, error = %err, "refresh lock unavailable; failing closed");
                return RefreshLock::Unavailable;
            }
        }
        if std::time::Instant::now() >= deadline {
            // Fail-closed (see fn doc): the refresh is HTTP-bounded shorter than this
            // deadline, so a timeout is abnormal. Logged at error! so the rare
            // contended refresh is alertable; the caller turns this into a transient
            // retryable error rather than re-presenting RT_old.
            tracing::error!(
                tenant,
                "timed out waiting for refresh lock; failing closed (refresh deferred)"
            );
            return RefreshLock::TimedOut;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
}

/// rmcp [`CredentialStore`] backed by the shared `auth.json` file (ADR §6.1
/// storage-format decision A). One instance is bound to a single MCP server's
/// bare-name key (e.g. `linear`); rmcp's `AuthorizationManager` owns the
/// load/save/clear lifecycle. Reuses the atomic `read_auth_file` /
/// `write_auth_file` so MCP credentials inherit the same tmp+rename+fsync,
/// 0o600 durability the Codex tenant relies on, without disturbing it.
///
/// The filesystem reads/writes are synchronous: `auth.json` holds a handful of
/// entries, so blocking the executor for the duration is trivial and avoids a `spawn_blocking`
/// round-trip.
#[derive(Debug, Clone)]
pub struct McpCredentialStore {
    path: PathBuf,
    key: String,
}

impl McpCredentialStore {
    pub fn new(path: PathBuf, server_name: impl Into<String>) -> Self {
        Self {
            path,
            key: server_name.into(),
        }
    }
}

#[async_trait::async_trait]
impl CredentialStore for McpCredentialStore {
    async fn load(&self) -> Result<Option<StoredCredentials>, AuthError> {
        // Missing / unreadable file → "no credentials yet", not an error: the
        // first login is the write that creates it.
        let Ok(map) = read_auth_file(&self.path) else {
            return Ok(None);
        };
        match map.get(&self.key) {
            Some(AuthEntry::Mcp(c)) => Ok(Some(c.clone())),
            // A non-Mcp entry under this key (e.g. a legacy `Token` from the
            // pre-rmcp paste flow) is treated as absent → triggers re-login,
            // matching the accepted one-time re-auth migration.
            _ => Ok(None),
        }
    }

    async fn save(&self, mut credentials: StoredCredentials) -> Result<(), AuthError> {
        use oauth2::{RefreshToken, TokenResponse};

        // OAuth 2.1 §10.4: when a refresh response omits `refresh_token`, the
        // prior one stays valid. rmcp's `refresh_token()` rebuilds the stored
        // credentials from the refresh response alone, so a rotating-but-omitting
        // AS would lose our fallback — splice the prior refresh_token back in.
        // The prior-read happens inside the lock (re-read) so two writers can't
        // race the splice. The whole RMW funnels through `with_auth_locked` so an
        // interleaving codex `save_tokens` never lost-updates this MCP entry.
        let incoming_has_refresh = credentials
            .token_response
            .as_ref()
            .and_then(|tr| tr.refresh_token())
            .is_some_and(|rt| !rt.secret().is_empty());
        let key = self.key.clone();
        with_auth_locked(&self.path, move |map| {
            if !incoming_has_refresh {
                let prior = match map.get(&key) {
                    Some(AuthEntry::Mcp(old)) => old
                        .token_response
                        .as_ref()
                        .and_then(|tr| tr.refresh_token())
                        .map(|rt| rt.secret().to_string())
                        .filter(|s| !s.is_empty()),
                    _ => None,
                };
                if let (Some(prior), Some(tr)) = (prior, credentials.token_response.as_mut()) {
                    tr.set_refresh_token(Some(RefreshToken::new(prior)));
                }
            }
            map.insert(key.clone(), AuthEntry::Mcp(credentials));
        })
        .map_err(|e| AuthError::InternalError(e.to_string()))
    }

    async fn clear(&self) -> Result<(), AuthError> {
        // Same global lock as every other writer, but with a delete-on-empty tail
        // `with_auth_locked` can't express (it always writes), so `clear` acquires
        // the shared `lock_global` directly rather than funnelling through it.
        let _guard =
            lock_global(&self.path).map_err(|e| AuthError::InternalError(e.to_string()))?;
        let mut map = match read_auth_file(&self.path) {
            Ok(m) => m,
            Err(_) => return Ok(()),
        };
        if map.remove(&self.key).is_none() {
            return Ok(());
        }
        if map.is_empty() {
            let _ = std::fs::remove_file(&self.path);
            return Ok(());
        }
        write_auth_file(&self.path, &map).map_err(|e| AuthError::InternalError(e.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Run only in a child test process against an explicitly injected temp path.
    #[test]
    fn auth_writer_child() {
        let Some(path) = std::env::var_os("OPENAB_AUTH_TEST_PATH") else {
            return;
        };
        let path = PathBuf::from(path);
        let tenant = std::env::var("OPENAB_AUTH_TEST_TENANT").unwrap();
        if std::env::var_os("OPENAB_AUTH_TEST_REFRESH").is_some() {
            let runtime = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap();
            let lock = runtime.block_on(lock_tenant_refresh_until(
                &path,
                &tenant,
                std::time::Duration::from_millis(200),
            ));
            assert!(matches!(lock, RefreshLock::TimedOut));
            return;
        }
        for seq in 0..50 {
            with_auth_locked(&path, |map| {
                map.insert(tenant.clone(), AuthEntry::Token(make_store(seq)));
            })
            .unwrap();
        }
    }

    fn auth_test_child(path: &Path, tenant: &str) -> std::process::Command {
        let mut child = std::process::Command::new(std::env::current_exe().unwrap());
        child
            .args(["--exact", "auth::tests::auth_writer_child"])
            .env("OPENAB_AUTH_TEST_PATH", path)
            .env("OPENAB_AUTH_TEST_TENANT", tenant)
            .env_remove("OPENAB_AUTH_TEST_REFRESH");
        child
    }

    #[test]
    fn auth_writes_merge_across_processes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("auth.json");
        let mut codex = auth_test_child(&path, "codex").spawn().unwrap();
        let mut anthropic = auth_test_child(&path, ANTHROPIC_NAMESPACE).spawn().unwrap();
        assert!(codex.wait().unwrap().success());
        assert!(anthropic.wait().unwrap().success());
        let map = read_auth_file(&path).unwrap();
        assert_eq!(map.len(), 2);
        assert_eq!(token_of(map.get("codex")).expires_at, 49);
        assert_eq!(token_of(map.get(ANTHROPIC_NAMESPACE)).expires_at, 49);
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 2);
    }

    #[cfg(windows)]
    #[test]
    fn atomic_write_retries_after_external_handle_is_released() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("auth.json");
        let mut map = HashMap::from([("codex".into(), AuthEntry::Token(make_store(1)))]);
        write_auth_file(&path, &map).unwrap();
        // Permit read/write but deny delete-sharing, like an external scanner.
        let held = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(0x1 | 0x2)
            .open(&path)
            .unwrap();
        let release = std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(100));
            drop(held);
        });
        map.insert("codex".into(), AuthEntry::Token(make_store(2)));
        write_auth_file(&path, &map).unwrap();
        release.join().unwrap();
        assert_eq!(
            token_of(read_auth_file(&path).unwrap().get("codex")).expires_at,
            2
        );
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[cfg(windows)]
    #[test]
    fn atomic_write_timeout_preserves_original_and_cleans_temp_file() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("auth.json");
        let mut map = HashMap::from([("codex".into(), AuthEntry::Token(make_store(1)))]);
        write_auth_file(&path, &map).unwrap();
        let held = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(0x1 | 0x2)
            .open(&path)
            .unwrap();
        map.insert("codex".into(), AuthEntry::Token(make_store(2)));
        let started = std::time::Instant::now();
        assert!(write_auth_file(&path, &map).is_err());
        assert!(started.elapsed() < std::time::Duration::from_secs(3));
        assert_eq!(
            token_of(read_auth_file(&path).unwrap().get("codex")).expires_at,
            1
        );
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
        drop(held);
        write_auth_file(&path, &map).unwrap();
        assert_eq!(
            token_of(read_auth_file(&path).unwrap().get("codex")).expires_at,
            2
        );
    }

    #[tokio::test]
    async fn refresh_lock_serializes_across_processes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("auth.json");
        let held = lock_tenant_refresh(&path, "codex").await;
        assert!(matches!(held, RefreshLock::Held(_)));
        let result = auth_test_child(&path, "codex")
            .env("OPENAB_AUTH_TEST_REFRESH", "1")
            .status()
            .unwrap();
        assert!(result.success());
        drop(held);
        assert!(matches!(
            lock_tenant_refresh(&path, "codex").await,
            RefreshLock::Held(_)
        ));
    }

    #[tokio::test]
    async fn lock_directory_failure_prevents_auth_writes() {
        let dir = tempfile::tempdir().unwrap();
        let parent = dir.path().join("not-a-directory");
        std::fs::write(&parent, "preserve me").unwrap();
        let path = parent.join("auth.json");
        let mut mutated = false;
        assert!(with_auth_locked(&path, |_| mutated = true).is_err());
        assert!(!mutated);
        assert!(matches!(
            lock_tenant_refresh(&path, "codex").await,
            RefreshLock::Unavailable
        ));
        assert_eq!(std::fs::read_to_string(parent).unwrap(), "preserve me");
    }

    fn make_store(expires_at: u64) -> TokenStore {
        TokenStore {
            access_token: "test_access_token_value".to_string(),
            refresh_token: "test_refresh".to_string(),
            expires_at,
            token_endpoint: "https://example.com/token".to_string(),
            provider: "codex".to_string(),
        }
    }

    #[test]
    fn test_auth_path() {
        assert!(auth_path().ends_with(".openab/agent/auth.json"));
    }

    fn token_of(entry: Option<&AuthEntry>) -> &TokenStore {
        match entry {
            Some(AuthEntry::Token(t)) => t,
            other => panic!("expected Token, got {other:?}"),
        }
    }

    #[test]
    fn read_auth_file_migrates_legacy_single_tenant_format() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("auth.json");
        let legacy = serde_json::to_string_pretty(&make_store(9_999_999_999)).unwrap();
        std::fs::write(&path, legacy).unwrap();
        let map = read_auth_file(&path).unwrap();
        assert_eq!(map.len(), 1);
        assert_eq!(
            token_of(map.get(CODEX_NAMESPACE)).access_token,
            "test_access_token_value"
        );
    }

    #[cfg(unix)]
    #[test]
    fn write_auth_file_creates_file_with_0600_mode() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("auth.json");
        let mut input = HashMap::new();
        input.insert("codex".to_string(), AuthEntry::Token(make_store(0)));
        write_auth_file(&path, &input).unwrap();
        let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600, "expected 0600, got {mode:o}");
    }

    fn make_pending() -> PendingPasteLogin {
        PendingPasteLogin {
            verifier: "test-verifier".to_string(),
            state: "test-state".to_string(),
            token_url: "https://example.com/token".to_string(),
            provider_name: "anthropic-mcp".to_string(),
            resource: None,
            created_at: 0,
        }
    }

    fn make_mcp_creds() -> StoredCredentials {
        StoredCredentials::new(
            "client-xyz".to_string(),
            None,
            vec!["read".to_string(), "write".to_string()],
            Some(1234),
        )
    }

    #[test]
    fn auth_entry_mcp_variant_round_trips_and_is_disjoint() {
        // Token + Pending + Mcp in one file: each must deserialize back to its
        // own variant, proving the untagged shapes stay disjoint with `Mcp`
        // added (the loosest-required-field variant) last.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("auth.json");
        let mut input = HashMap::new();
        input.insert("codex".to_string(), AuthEntry::Token(make_store(7)));
        input.insert(
            "mcp-pending:linear".to_string(),
            AuthEntry::Pending(make_pending()),
        );
        input.insert("github".to_string(), AuthEntry::Mcp(make_mcp_creds()));
        write_auth_file(&path, &input).unwrap();
        let map = read_auth_file(&path).unwrap();
        assert_eq!(map.len(), 3);
        assert_eq!(token_of(map.get("codex")).expires_at, 7);
        match map.get("mcp-pending:linear") {
            Some(AuthEntry::Pending(p)) => assert_eq!(p.verifier, "test-verifier"),
            other => panic!("expected Pending, got {other:?}"),
        }
        match map.get("github") {
            Some(AuthEntry::Mcp(c)) => {
                assert_eq!(c.client_id, "client-xyz");
                assert_eq!(c.granted_scopes, vec!["read", "write"]);
                assert_eq!(c.token_received_at, Some(1234));
                assert!(c.token_response.is_none());
            }
            other => panic!("expected Mcp, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn mcp_credential_store_load_save_clear_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("auth.json");
        let store = McpCredentialStore::new(path.clone(), "linear");

        assert!(store.load().await.unwrap().is_none(), "empty → None");

        store.save(make_mcp_creds()).await.unwrap();
        let loaded = store
            .load()
            .await
            .unwrap()
            .expect("creds present after save");
        assert_eq!(loaded.client_id, "client-xyz");
        assert_eq!(loaded.granted_scopes, vec!["read", "write"]);
        assert_eq!(loaded.token_received_at, Some(1234));

        store.clear().await.unwrap();
        assert!(store.load().await.unwrap().is_none(), "cleared → None");
        // Last entry removed → file is gone, not left as an empty map.
        assert!(!path.exists(), "auth.json removed once last entry cleared");
    }

    #[tokio::test]
    async fn corrupt_auth_json_is_quarantined_not_silently_overwritten() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("auth.json");
        // Seed an unparseable auth.json (decision A3 / #969 B6).
        std::fs::write(&path, "not json{{").unwrap();

        let store = McpCredentialStore::new(path.clone(), "linear");

        // A save against the corrupt file must succeed (not wedge) and write a
        // clean file with the new creds rather than silently wiping on top of
        // the corruption.
        store.save(make_mcp_creds()).await.unwrap();
        let loaded = store
            .load()
            .await
            .unwrap()
            .expect("creds present after save");
        assert_eq!(loaded.client_id, "client-xyz");

        // The corrupt bytes are preserved in exactly one quarantine sibling
        // (auth.json.corrupt-<ts>), not overwritten in place.
        let quarantined: Vec<String> = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| n.starts_with("auth.json.corrupt-"))
            .collect();
        assert_eq!(
            quarantined.len(),
            1,
            "exactly one quarantine file, got {quarantined:?}"
        );
        let preserved = std::fs::read_to_string(dir.path().join(&quarantined[0])).unwrap();
        assert_eq!(
            preserved, "not json{{",
            "quarantine preserves the original corrupt bytes"
        );
    }

    #[tokio::test]
    async fn mcp_store_clear_preserves_other_tenants() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("auth.json");
        // Seed a codex Token alongside the MCP cred.
        let mut input = HashMap::new();
        input.insert("codex".to_string(), AuthEntry::Token(make_store(1)));
        write_auth_file(&path, &input).unwrap();

        let store = McpCredentialStore::new(path.clone(), "linear");
        store.save(make_mcp_creds()).await.unwrap();
        store.clear().await.unwrap();

        // codex tenant survives the MCP clear.
        let map = read_auth_file(&path).unwrap();
        assert_eq!(token_of(map.get("codex")).expires_at, 1);
        assert!(store.load().await.unwrap().is_none());
    }

    fn mcp_creds_with_refresh(refresh: Option<&str>) -> StoredCredentials {
        let mut token = serde_json::json!({ "access_token": "acc", "token_type": "bearer" });
        if let Some(r) = refresh {
            token["refresh_token"] = serde_json::Value::String(r.to_string());
        }
        serde_json::from_value(serde_json::json!({
            "client_id": "cid",
            "token_response": token,
            "granted_scopes": [],
            "token_received_at": 1,
        }))
        .unwrap()
    }

    #[tokio::test]
    async fn save_preserves_prior_refresh_token_when_refresh_response_omits_it() {
        use oauth2::TokenResponse;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("auth.json");
        let store = McpCredentialStore::new(path, "linear");

        // Initial login carries a refresh_token.
        store
            .save(mcp_creds_with_refresh(Some("rt-original")))
            .await
            .unwrap();
        // rmcp's refresh rebuilds creds from a response that omitted refresh_token.
        store.save(mcp_creds_with_refresh(None)).await.unwrap();

        let loaded = store.load().await.unwrap().expect("creds present");
        let rt = loaded
            .token_response
            .and_then(|tr| tr.refresh_token().map(|r| r.secret().to_string()));
        assert_eq!(
            rt.as_deref(),
            Some("rt-original"),
            "old refresh_token must survive a refresh response that omits it"
        );
    }

    #[tokio::test]
    async fn save_uses_rotated_refresh_token_when_present() {
        use oauth2::TokenResponse;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("auth.json");
        let store = McpCredentialStore::new(path, "linear");

        store
            .save(mcp_creds_with_refresh(Some("rt-old")))
            .await
            .unwrap();
        // AS rotated and returned a new refresh_token → it replaces the old one.
        store
            .save(mcp_creds_with_refresh(Some("rt-new")))
            .await
            .unwrap();

        let loaded = store.load().await.unwrap().expect("creds present");
        let rt = loaded
            .token_response
            .and_then(|tr| tr.refresh_token().map(|r| r.secret().to_string()));
        assert_eq!(rt.as_deref(), Some("rt-new"));
    }

    #[tokio::test]
    async fn mcp_store_load_returns_none_for_token_keyed_entry() {
        // A legacy `Token` under the server's bare key must read as absent so
        // the manager triggers the accepted one-time re-login.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("auth.json");
        let mut input = HashMap::new();
        input.insert("linear".to_string(), AuthEntry::Token(make_store(9)));
        write_auth_file(&path, &input).unwrap();
        let store = McpCredentialStore::new(path, "linear");
        assert!(store.load().await.unwrap().is_none());
    }

    #[test]
    fn with_auth_locked_merges_concurrent_tenants_no_lost_update() {
        // Two locked RMWs against the same file — the codex tenant and an MCP
        // tenant — must both survive: the second writer re-reads inside the lock
        // and merges, instead of clobbering the first (the §5.4 lost-update fix).
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("auth.json");

        with_auth_locked(&path, |m| {
            m.insert("codex".to_string(), AuthEntry::Token(make_store(1)));
        })
        .unwrap();
        with_auth_locked(&path, |m| {
            m.insert("github".to_string(), AuthEntry::Mcp(make_mcp_creds()));
        })
        .unwrap();

        let map = read_auth_file(&path).unwrap();
        assert_eq!(map.len(), 2, "second write merged, did not lost-update");
        assert_eq!(token_of(map.get("codex")).expires_at, 1);
        assert!(matches!(map.get("github"), Some(AuthEntry::Mcp(_))));
    }

    #[test]
    fn with_auth_locked_gcs_stale_pending_but_keeps_fresh_and_tokens() {
        // ADR §7: a locked write opportunistically sweeps `Pending` entries older
        // than 15 min, while fresh pending state and real tenants are untouched.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("auth.json");
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs();
        // Seed through the un-GC'd writer so the stale entry exists pre-sweep.
        let mut seed = HashMap::new();
        seed.insert("codex".to_string(), AuthEntry::Token(make_store(1)));
        seed.insert(
            "mcp-pending:stale".to_string(),
            AuthEntry::Pending(make_pending()), // created_at = 0 → ancient
        );
        seed.insert(
            "mcp-pending:fresh".to_string(),
            AuthEntry::Pending(PendingPasteLogin {
                created_at: now,
                ..make_pending()
            }),
        );
        write_auth_file(&path, &seed).unwrap();

        with_auth_locked(&path, |_m| {}).unwrap();

        let map = read_auth_file(&path).unwrap();
        assert!(
            map.get("mcp-pending:stale").is_none(),
            "stale pending swept"
        );
        assert!(
            matches!(map.get("mcp-pending:fresh"), Some(AuthEntry::Pending(_))),
            "fresh pending kept"
        );
        assert!(map.get("codex").is_some(), "real tenant untouched");
    }

    #[tokio::test]
    async fn lock_tenant_refresh_fails_closed_for_anthropic_and_is_per_tenant() {
        // §5.4 (b) proven for the `anthropic-oauth` tenant: while one holder keeps
        // its refresh lock, a second acquire fails closed (`TimedOut`) — single-
        // flight for the new tenant, not just codex.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("auth.json");

        let held = lock_tenant_refresh(&path, ANTHROPIC_NAMESPACE).await;
        assert!(
            matches!(held, RefreshLock::Held(_)),
            "anthropic acquire holds"
        );

        let contended = lock_tenant_refresh_until(
            &path,
            ANTHROPIC_NAMESPACE,
            std::time::Duration::from_millis(200),
        )
        .await;
        assert!(
            matches!(contended, RefreshLock::TimedOut),
            "second anthropic acquire fails closed while held"
        );

        // Per-tenant isolation: the locks are keyed per tenant, so holding the
        // Anthropic lock must NOT block codex — a slow Anthropic refresh never
        // head-of-line-blocks another tenant's refresh (the reason §5.4 uses a
        // per-tenant lock rather than the global one).
        let codex = lock_tenant_refresh(&path, "codex").await;
        assert!(
            matches!(codex, RefreshLock::Held(_)),
            "codex acquire is independent of the held anthropic lock"
        );

        drop(held);
        drop(codex);
        let after = lock_tenant_refresh(&path, ANTHROPIC_NAMESPACE).await;
        assert!(
            matches!(after, RefreshLock::Held(_)),
            "anthropic acquire succeeds once released"
        );
    }
}
