// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
use crate::acp::connection::{
    AcpConnection, AcpRequestError, ProcessTeardownHandle, SessionActivity,
};
use crate::acp::protocol::{ConfigOption, JsonRpcError};
use crate::acp::session_credentials::{
    try_write_session_credentials, SESSION_CREDENTIALS_DIR_ENV, SESSION_CREDENTIALS_META_KEY,
};
use crate::acp::startup::{spawn_initialized, AgentCommand, LOCKED_STATE_RETRY_DELAYS};
use crate::config::AgentConfig;
use anyhow::{anyhow, Result};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use tokio::sync::{Mutex, OwnedSemaphorePermit, RwLock, Semaphore};
use tokio::time::Instant;
use tracing::{debug, info, warn};

/// Why a session could not start. `Request` keeps the agent's own error, so a
/// caller can relay its code and `data` instead of reading the message text.
#[derive(Debug, thiserror::Error)]
pub enum SessionStartError {
    #[error(transparent)]
    Request(#[from] AcpRequestError),
    #[error("pool exhausted ({0} sessions)")]
    PoolExhausted(usize),
    #[error("failed to spawn {command}: {source}")]
    Spawn {
        command: String,
        source: std::io::Error,
    },
    #[error(transparent)]
    Other(#[from] anyhow::Error),
}

impl SessionStartError {
    /// What a config client is told when the start it asked for failed.
    pub fn config_refusal(&self) -> (i32, String) {
        match self {
            Self::Request(AcpRequestError::Agent(error))
                if error.code == REQUIRED_MODEL_UNAVAILABLE =>
            {
                (REQUIRED_MODEL_UNAVAILABLE as i32, error.message.clone())
            }
            _ => (-32004, "The session could not be started".into()),
        }
    }
}

/// Combined state protected by a single lock to prevent deadlocks.
/// Lock ordering: never await a per-connection mutex while holding `state`.
struct PoolState {
    /// Active connections: thread_key → AcpConnection handle.
    active: HashMap<String, Arc<Mutex<AcpConnection>>>,
    /// Pool-wide capacity permits held by active sessions. A permit is acquired
    /// before spawning, then transferred here only after initialization succeeds.
    admission_permits: HashMap<String, OwnedSemaphorePermit>,
    /// Lock-free cancel handles: thread_key → (stdin, session_id).
    /// Stored separately so cancel can work without locking the connection.
    cancel_handles: HashMap<String, CancelHandle>,
    steering_handles: HashMap<String, crate::acp::steering::SteeringHandle>,
    /// Lock-free facade tokens: thread_key → the exact `OPENAB_SESSION_TOKEN` minted for the
    /// connection currently under that key. Stored here, not just inside the connection, so hung
    /// eviction can revoke the exact token **synchronously** — the `AcpConnection` DropGuard that
    /// normally revokes it cannot fire while a hung streaming task still holds an Arc of the
    /// connection, and `AcpTunnelSource` authorizes by channel alone, so an un-revoked predecessor
    /// token would keep reaching whatever tunnel a successor registers for that channel (F3).
    facade_tokens: HashMap<String, String>,
    /// Lock-free activity handles for hung-session detection without the connection mutex.
    activity: HashMap<String, Arc<SessionActivity>>,
    /// Child process-group ids, captured at insert time so hung eviction can
    /// kill the agent process without ever locking the connection.
    pgids: HashMap<String, i32>,
    /// Shared, idempotent process-tree teardown handles, captured lock-free at
    /// insert time so proactive hibernation, `suspend_session_with_guard`, reset,
    /// and hung eviction always confirm exit via the exact same Windows Job Object
    /// (or Unix process group) even when a concurrent `Arc` clone prevents
    /// `Arc::try_unwrap`.
    teardown_handles: HashMap<String, ProcessTeardownHandle>,
    /// Suspended sessions: thread_key → ACP sessionId.
    /// Used at runtime to decide which thread can be resumed via `session/load`
    /// because it no longer has a live in-memory connection.
    suspended: HashMap<String, String>,
    /// Recorded `loadSession` capability per persisted/suspended thread_key,
    /// mirrored into the `thread_resumable.json` sidecar while keeping
    /// `thread_map.json` a flat `thread_key -> session_id` map.
    /// - `Some(true)`: confirmed `loadSession`-capable (`Resumable`)
    /// - `Some(false)`: confirmed non-`loadSession` (`NonResumable`)
    /// - `None`: legacy entry from a flat `thread_map.json` (`LegacyUnknown`)
    persisted_resumable: HashMap<String, bool>,
    /// Suspended threads whose predecessor died unexpectedly (`!conn.alive()`).
    /// Stored under `state.write()` alongside the teardown barrier so if the
    /// initiating caller is cancelled mid-teardown, the next caller preserves
    /// the dead-connection `session/new` fallback on non-`session_lost` load errors.
    suspended_dead_rebuild: std::collections::HashSet<String>,
    /// Active threads whose latest in-memory session installation has not yet
    /// been confirmed persisted to disk (inserted atomically alongside
    /// `state.active` and removed only after the shielded writer confirms
    /// `Ok(())` for both metadata and mapping while holding `mapping_persist_mu`).
    unpersisted_active: HashMap<String, UnpersistedActiveEntry>,
    /// Per-thread `(thread_key -> sid)` whose `session_workdirs` (`cwd`)
    /// override has not yet been confirmed written to `session_meta.json`.
    /// Preserved across suspend/hibernate for the same SID; cleared only once
    /// `save_meta` confirms `Ok(())` on disk, on `reset_session`, or when
    /// replaced by a different SID.
    unpersisted_meta_sids: HashMap<String, Option<String>>,
    /// Per-thread `(thread_key -> sid)` of a session born via `session/new`
    /// (never `session/load` or fallback) whose initial `is_fresh = true` flag
    /// has not yet been delivered to an eligible (`!restore_only`) caller in a
    /// successful `SessionGuard`. Preserved across failed acquisitions and
    /// suspend/resume of the same SID until first successful delivery,
    /// `reset_session`, or replacement by a different SID.
    unclaimed_fresh_sids: HashMap<String, Option<String>>,
    /// In-flight proactive hibernation teardowns: thread_key → watch receiver
    /// that transitions from `InProgress` to `Completed` (or `Failed`) once the
    /// old child process group has exited and its admission permit is released.
    hibernating: HashMap<String, tokio::sync::watch::Receiver<TeardownStatus>>,
    /// Persisted resumable sessions: thread_key → ACP sessionId.
    /// Includes both suspended sessions and active sessions so a process restart
    /// can recover any live thread via `session/load`.
    persisted: HashMap<String, String>,
    /// Serializes create/resume work per thread so rapid same-thread requests
    /// cannot race each other into duplicate `session/load` attempts.
    creating: HashMap<String, Arc<Mutex<()>>>,
    /// When Stop was last asked for a thread, including while its session was
    /// still opening and there was nothing yet to send the cancel to.
    stopped_at: HashMap<String, std::time::Instant>,
    /// When Stop was first asked during a thread's current turn. A caller that repeats Stop
    /// moves `stopped_at` on every call, so the grace after an ignored Stop counts from here.
    stop_began: HashMap<String, std::time::Instant>,
    /// Per-session working directory overrides (from control directives).
    /// thread_key → canonical workspace path.
    session_workdirs: HashMap<String, String>,
    /// Last `(session_id, cwd)` confirmed written to `session_meta.json` per
    /// thread_key, so re-acquiring an already-confirmed `(sid, cwd)` avoids
    /// redundant rewrites and a failed metadata rewrite never causes
    /// `shutdown()` or snapshots to delete an already-confirmed `(SID, cwd)`.
    persisted_workdirs: HashMap<String, (Option<String>, String)>,
    /// Client-declared http-type MCP servers per session (ACP passthrough).
    /// Kept here so an evicted-then-recreated session re-declares the same
    /// servers on its next spawn.
    session_mcp_servers: HashMap<String, Vec<serde_json::Value>>,
    /// Client-supplied session `_meta` per session (ACP passthrough), kept for
    /// the same reason as `session_mcp_servers`.
    session_meta: HashMap<String, serde_json::Value>,
    /// Monotonic per-thread reset counter, incremented whenever
    /// `purge_session_entries` (`reset_session` / hung eviction) clears a
    /// thread's session identity. Checked before committing an in-flight
    /// `get_or_restore` so a concurrent reset cannot be resurrected.
    reset_epochs: HashMap<String, u64>,
}

impl PoolState {
    fn reset_epoch(&self, thread_id: &str) -> u64 {
        self.reset_epochs.get(thread_id).copied().unwrap_or(0)
    }
}

fn rollback_record_path_for(mapping_path: &Path) -> PathBuf {
    mapping_path.with_file_name("thread_map.rollback.json")
}

#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
struct PendingMapRollbackRecord {
    /// Exact serialized JSON staged for `thread_map.json`.
    expected_map_json: String,
    /// Exact serialized JSON staged for `thread_resumable.json` (when staged).
    expected_sidecar_json: Option<String>,
    /// Whether `thread_map.json` existed prior to this dual-file commit.
    prev_map_exists: bool,
    /// Pre-commit raw contents of `thread_map.json` when `prev_map_exists` is true.
    prev_map_bytes: Option<Vec<u8>>,
    /// Pre-staged rollback backup file path (`thread_map.rollback.<pid>.<seq>.tmp`)
    /// used for atomic `rename(2)` restoration when permissions allow.
    prev_map_backup: Option<PathBuf>,
    /// Whether pre-commit `session_meta.json` state was captured for atomic
    /// metadata rollback alongside `thread_map.json`.
    #[serde(default)]
    prev_meta_recorded: bool,
    /// Whether `session_meta.json` existed prior to this dual-file commit.
    #[serde(default)]
    prev_meta_exists: bool,
    /// Pre-commit raw contents of `session_meta.json` when `prev_meta_exists` is true.
    #[serde(default)]
    prev_meta_bytes: Option<Vec<u8>>,
    /// Whether pre-commit `thread_fresh.json` state was captured for atomic
    /// fresh-marker rollback alongside `thread_map.json`.
    #[serde(default)]
    prev_fresh_recorded: bool,
    /// Whether `thread_fresh.json` existed prior to this commit.
    #[serde(default)]
    prev_fresh_exists: bool,
    /// Pre-commit raw contents of `thread_fresh.json` when `prev_fresh_exists` is true.
    #[serde(default)]
    prev_fresh_bytes: Option<Vec<u8>>,
    /// True when `thread_map.json` and `thread_resumable.json` already had the
    /// exact bytes of `expected_map_json` / `expected_sidecar_json` before
    /// promotion, so byte-equality alone cannot prove promotion committed.
    #[serde(default)]
    requires_explicit_commit: bool,
    /// Explicitly flipped to `true` on disk only after promotion completes when
    /// `requires_explicit_commit` is true.
    #[serde(default)]
    commit_confirmed: bool,
}

fn atomic_restore_bytes(target_path: &Path, prefix: &str, bytes: &[u8]) -> std::io::Result<()> {
    static RESTORE_TMP_SEQ: AtomicU64 = AtomicU64::new(0);
    let restore_seq = RESTORE_TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let restore_tmp = target_path.with_file_name(format!(
        "{prefix}.restore.{}.{}.tmp",
        std::process::id(),
        restore_seq
    ));
    let write_and_sync = (|| -> std::io::Result<()> {
        use std::io::Write;
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&restore_tmp)?;
        file.write_all(bytes)?;
        file.flush()?;
        file.sync_all()?;
        Ok(())
    })();
    if let Err(error) = write_and_sync {
        let _ = std::fs::remove_file(&restore_tmp);
        return Err(error);
    }
    if let Err(error) = std::fs::rename(&restore_tmp, target_path) {
        let _ = std::fs::remove_file(&restore_tmp);
        return Err(error);
    }
    Ok(())
}

fn restore_meta_from_record(
    mapping_path: &Path,
    record: &PendingMapRollbackRecord,
) -> std::io::Result<()> {
    if !record.prev_meta_recorded {
        return Ok(());
    }
    let meta_path = meta_path_for(mapping_path);
    if record.prev_meta_exists {
        let confirmed = record
            .prev_meta_bytes
            .as_deref()
            .ok_or_else(|| std::io::Error::other("missing pre-commit meta bytes for rollback"))?;
        if std::fs::read(&meta_path)
            .ok()
            .is_some_and(|cur| cur.as_slice() == confirmed)
        {
            return Ok(());
        }
        atomic_restore_bytes(&meta_path, "session_meta", confirmed)
    } else {
        match std::fs::remove_file(&meta_path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error),
        }
    }
}

fn restore_fresh_from_record(
    mapping_path: &Path,
    record: &PendingMapRollbackRecord,
) -> std::io::Result<()> {
    if !record.prev_fresh_recorded {
        return Ok(());
    }
    let fresh_path = fresh_path_for(mapping_path);
    if record.prev_fresh_exists {
        let confirmed = record
            .prev_fresh_bytes
            .as_deref()
            .ok_or_else(|| std::io::Error::other("missing pre-commit fresh bytes for rollback"))?;
        if std::fs::read(&fresh_path)
            .ok()
            .is_some_and(|cur| cur.as_slice() == confirmed)
        {
            return Ok(());
        }
        atomic_restore_bytes(&fresh_path, "thread_fresh", confirmed)
    } else {
        match std::fs::remove_file(&fresh_path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error),
        }
    }
}

fn restore_map_from_record(
    mapping_path: &Path,
    record: &PendingMapRollbackRecord,
) -> std::io::Result<()> {
    // Validate `prev_map_bytes` strictly before touching any on-disk file so a
    // corrupt rollback record can never overwrite `thread_map.json` with invalid JSON.
    let _ = parse_prev_map_from_record(record)?;
    #[cfg(test)]
    if let Some((reached, resume)) = take_rollback_backup_read_pause(mapping_path) {
        reached.notify_one();
        let _ = resume.recv();
    }
    if record.prev_map_exists {
        let confirmed = record
            .prev_map_bytes
            .as_deref()
            .ok_or_else(|| std::io::Error::other("missing pre-commit map bytes for rollback"))?;
        // Promote `prev_map_backup` ONLY after verifying its bytes match the
        // confirmed `prev_map_bytes` captured in the durable rollback record.
        let mut map_restored = false;
        if let Some(ref backup) = record.prev_map_backup {
            if std::fs::read(backup)
                .ok()
                .is_some_and(|backup_bytes| backup_bytes.as_slice() == confirmed)
                && std::fs::rename(backup, mapping_path).is_ok()
            {
                map_restored = true;
            }
        }
        if !map_restored {
            // Fallback: atomically restore from `confirmed` via a unique temp file
            // in the same directory (`flush` + `sync_all` + `rename`), never
            // truncating `thread_map.json` in place.
            atomic_restore_bytes(mapping_path, "thread_map", confirmed)?;
        }
    } else {
        match std::fs::remove_file(mapping_path) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error),
        }
    }
    restore_meta_from_record(mapping_path, record)?;
    restore_fresh_from_record(mapping_path, record)
}

fn parse_prev_map_from_record(
    record: &PendingMapRollbackRecord,
) -> std::io::Result<HashMap<String, String>> {
    if !record.prev_map_exists {
        return Ok(HashMap::new());
    }
    let bytes = record.prev_map_bytes.as_deref().ok_or_else(|| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "missing pre-commit map bytes in rollback record",
        )
    })?;
    serde_json::from_slice::<HashMap<String, String>>(bytes)
        .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidData, error))
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct ReconciledDiskState {
    /// Pre-commit map that startup may have fallen back to (when `Some`), or
    /// `None` when startup was blocked (`{}`) on an unreadable/corrupt rollback
    /// record.
    expected_stale_map: Option<HashMap<String, String>>,
    /// Authoritative post-reconciliation `thread_map.json` contents.
    authoritative_map: HashMap<String, String>,
    /// Authoritative post-reconciliation `thread_resumable.json` flags matching
    /// `authoritative_map`.
    authoritative_resumable: HashMap<String, bool>,
    /// Authoritative post-reconciliation `session_meta.json` workdirs matching
    /// `authoritative_map`.
    authoritative_workdirs: HashMap<String, String>,
    /// Authoritative post-reconciliation `thread_fresh.json` markers matching
    /// `authoritative_map`.
    authoritative_fresh: HashMap<String, String>,
}

#[derive(Clone, Debug)]
enum PendingRollbackState {
    /// A known dual-file rollback record is pending restoration or cleanup.
    /// `needs_state_sync` is `true` when startup fell back without inspecting
    /// disk (so `PoolState` must reconcile before any snapshot is taken), and
    /// `false` when registered by a live failed `commit()` rollback (where
    /// `PoolState` was untouched and already matches the pre-commit state).
    Record {
        record: PendingMapRollbackRecord,
        needs_state_sync: bool,
    },
    /// Rollback reconciliation finished on disk (`DualCommitCompleted` or
    /// `RestoredPreCommit`/`UnchangedPreCommit` after a blocked/fallback
    /// startup) and its rollback record was removed, awaiting in-memory
    /// `PoolState` synchronization before any new snapshot is written.
    PendingStateSync(ReconciledDiskState),
    /// `thread_map.rollback.json` exists on disk but is corrupt/truncated or
    /// unreadable (error != `NotFound`). Reads refuse the active map (`{}`) and
    /// all writes fail closed until resolved, at which point `PoolState` must
    /// synchronize with the reconciled disk state.
    CorruptOrUnreadable,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum RollbackDiskState {
    DualCommitCompleted,
    UnchangedPreCommit,
    NeedsRecovery,
}

enum RollbackLoadResult {
    UseActiveMap,
    UseRecoveredMap {
        map: HashMap<String, String>,
        pending: Option<Box<PendingRollbackState>>,
    },
    BlockedCorruptOrUnreadable,
}

fn reconciled_state_for_completed_commit(
    mapping_path: &Path,
    record: &PendingMapRollbackRecord,
) -> std::io::Result<ReconciledDiskState> {
    let prev_map = parse_prev_map_from_record(record)?;
    let authoritative_map =
        serde_json::from_str::<HashMap<String, String>>(&record.expected_map_json)
            .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidData, error))?;
    let authoritative_resumable = match record.expected_sidecar_json.as_deref() {
        Some(raw) => {
            let sidecar = serde_json::from_str::<HashMap<String, PersistedResumabilityEntry>>(raw)
                .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidData, error))?;
            sidecar
                .into_iter()
                .filter_map(|(k, entry)| {
                    (authoritative_map.get(&k) == Some(&entry.session_id))
                        .then_some((k, entry.resumable))
                })
                .collect()
        }
        None => HashMap::new(),
    };
    let (authoritative_workdirs, _) =
        load_session_workdirs_strict(&meta_path_for(mapping_path), &authoritative_map)?;
    let authoritative_fresh = load_fresh_markers_strict(mapping_path, &authoritative_map)?;
    Ok(ReconciledDiskState {
        expected_stale_map: Some(prev_map),
        authoritative_map,
        authoritative_resumable,
        authoritative_workdirs,
        authoritative_fresh,
    })
}

fn read_json_map_strict<T: serde::de::DeserializeOwned>(
    path: &Path,
) -> std::io::Result<HashMap<String, T>> {
    match std::fs::read_to_string(path) {
        Ok(raw) => serde_json::from_str::<HashMap<String, T>>(&raw)
            .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidData, error)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(HashMap::new()),
        Err(error) => Err(error),
    }
}

fn quarantine_corrupt_side_file(path: &Path, error: &dyn std::fmt::Display) {
    static QUARANTINE_SEQ: AtomicU64 = AtomicU64::new(0);
    let seq = QUARANTINE_SEQ.fetch_add(1, Ordering::Relaxed);
    let epoch_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("sidecar");
    let quarantine_path = path.with_file_name(format!(
        "{file_name}.corrupt.{epoch_ms}.{}.{seq}",
        std::process::id()
    ));
    match std::fs::rename(path, &quarantine_path) {
        Ok(()) => {
            tracing::error!(
                path = %path.display(),
                quarantine = %quarantine_path.display(),
                %error,
                "quarantined corrupt sidecar file; continuing with empty state for this file"
            );
        }
        Err(rename_err) => {
            tracing::error!(
                path = %path.display(),
                quarantine = %quarantine_path.display(),
                %error,
                %rename_err,
                "failed to quarantine corrupt sidecar file; continuing with empty state for this file"
            );
        }
    }
}

fn read_side_json_map_quarantining_corrupt<T: serde::de::DeserializeOwned>(
    path: &Path,
) -> std::io::Result<HashMap<String, T>> {
    match std::fs::read_to_string(path) {
        Ok(raw) => match serde_json::from_str::<HashMap<String, T>>(&raw) {
            Ok(map) => Ok(map),
            Err(error) => {
                quarantine_corrupt_side_file(path, &error);
                Ok(HashMap::new())
            }
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(HashMap::new()),
        Err(error) => Err(error),
    }
}

fn reconciled_state_for_restored_pre_commit(
    mapping_path: &Path,
    record: &PendingMapRollbackRecord,
) -> std::io::Result<ReconciledDiskState> {
    let authoritative_map = parse_prev_map_from_record(record)?;
    let sidecar: HashMap<String, PersistedResumabilityEntry> =
        read_json_map_strict(&resumable_path_for(mapping_path))?;
    let authoritative_resumable = sidecar
        .into_iter()
        .filter_map(|(k, entry)| {
            (authoritative_map.get(&k) == Some(&entry.session_id)).then_some((k, entry.resumable))
        })
        .collect();
    let (authoritative_workdirs, _) =
        load_session_workdirs_strict(&meta_path_for(mapping_path), &authoritative_map)?;
    let authoritative_fresh = load_fresh_markers_strict(mapping_path, &authoritative_map)?;
    Ok(ReconciledDiskState {
        expected_stale_map: None,
        authoritative_map,
        authoritative_resumable,
        authoritative_workdirs,
        authoritative_fresh,
    })
}

fn reconciled_state_from_active_disk(mapping_path: &Path) -> std::io::Result<ReconciledDiskState> {
    let authoritative_map: HashMap<String, String> = read_json_map_strict(mapping_path)?;
    let sidecar: HashMap<String, PersistedResumabilityEntry> =
        read_json_map_strict(&resumable_path_for(mapping_path))?;
    let authoritative_resumable = sidecar
        .into_iter()
        .filter_map(|(k, entry)| {
            (authoritative_map.get(&k) == Some(&entry.session_id)).then_some((k, entry.resumable))
        })
        .collect();
    let (authoritative_workdirs, _) =
        load_session_workdirs_tolerant(&meta_path_for(mapping_path), &authoritative_map)?;
    let authoritative_fresh = load_fresh_markers_tolerant(mapping_path, &authoritative_map)?;
    Ok(ReconciledDiskState {
        expected_stale_map: None,
        authoritative_map,
        authoritative_resumable,
        authoritative_workdirs,
        authoritative_fresh,
    })
}

fn apply_reconciled_disk_state_to_pool(state: &mut PoolState, reconciled: ReconciledDiskState) {
    let ReconciledDiskState {
        expected_stale_map,
        authoritative_map,
        authoritative_resumable,
        authoritative_workdirs,
        authoritative_fresh,
    } = reconciled;

    for (key, auth_sid) in &authoritative_map {
        if state.active.contains_key(key)
            || state.hibernating.contains_key(key)
            || state.reset_epoch(key) > 0
        {
            continue;
        }
        let current = state.persisted.get(key);
        let matches_stale = expected_stale_map
            .as_ref()
            .is_some_and(|stale| current == stale.get(key));
        if current.is_none() || matches_stale || current == Some(auth_sid) {
            state.persisted.insert(key.clone(), auth_sid.clone());
            state.suspended.insert(key.clone(), auth_sid.clone());
            if let Some(&resumable) = authoritative_resumable.get(key) {
                state.persisted_resumable.insert(key.clone(), resumable);
            } else {
                state.persisted_resumable.remove(key);
            }
            if let Some(cwd) = authoritative_workdirs.get(key) {
                state.session_workdirs.insert(key.clone(), cwd.clone());
                state
                    .persisted_workdirs
                    .insert(key.clone(), (Some(auth_sid.clone()), cwd.clone()));
                if state.unpersisted_meta_sids.get(key) == Some(&Some(auth_sid.clone())) {
                    state.unpersisted_meta_sids.remove(key);
                }
            } else if matches_stale {
                state.session_workdirs.remove(key);
                state.persisted_workdirs.remove(key);
            }
            if authoritative_fresh.get(key) == Some(auth_sid) {
                state
                    .unclaimed_fresh_sids
                    .insert(key.clone(), Some(auth_sid.clone()));
            } else if matches_stale {
                state.unclaimed_fresh_sids.remove(key);
            }
        }
    }

    if let Some(ref stale_map) = expected_stale_map {
        for (key, stale_sid) in stale_map {
            if authoritative_map.contains_key(key)
                || state.active.contains_key(key)
                || state.hibernating.contains_key(key)
                || state.reset_epoch(key) > 0
            {
                continue;
            }
            if state.persisted.get(key) == Some(stale_sid) {
                state.persisted.remove(key);
                state.suspended.remove(key);
                state.persisted_resumable.remove(key);
                state.session_workdirs.remove(key);
                state.persisted_workdirs.remove(key);
                state.unclaimed_fresh_sids.remove(key);
            }
        }
    }
}

/// Classifies the on-disk state relative to a durable `PendingMapRollbackRecord`:
/// - `DualCommitCompleted`: `thread_map.json == expected_map_json` AND
///   `thread_resumable.json == expected_sidecar_json`.
/// - `UnchangedPreCommit`: `thread_map.json == prev_map_bytes` (or absent when
///   `!prev_map_exists`).
/// - `NeedsRecovery`: any partial commit or truncated/divergent `thread_map.json`
///   while `thread_resumable.json != expected_sidecar_json`.
fn classify_rollback_state(
    mapping_path: &Path,
    record: &PendingMapRollbackRecord,
) -> std::io::Result<RollbackDiskState> {
    let current_map = match std::fs::read(mapping_path) {
        Ok(bytes) => Some(bytes),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => return Err(error),
    };
    let sidecar_path = resumable_path_for(mapping_path);
    let current_sidecar = match std::fs::read(&sidecar_path) {
        Ok(bytes) => Some(bytes),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => return Err(error),
    };

    let dual_commit_completed = (!record.requires_explicit_commit || record.commit_confirmed)
        && current_map.as_deref() == Some(record.expected_map_json.as_bytes())
        && current_sidecar.as_deref() == record.expected_sidecar_json.as_deref().map(str::as_bytes);
    if dual_commit_completed {
        return Ok(RollbackDiskState::DualCommitCompleted);
    }

    let map_unchanged = if record.prev_map_exists {
        record.prev_map_bytes.is_some()
            && current_map.as_deref() == record.prev_map_bytes.as_deref()
    } else {
        current_map.is_none()
    };
    let meta_unchanged = if !record.prev_meta_recorded {
        true
    } else {
        let meta_path = meta_path_for(mapping_path);
        let current_meta = match std::fs::read(&meta_path) {
            Ok(bytes) => Some(bytes),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(error) => return Err(error),
        };
        if record.prev_meta_exists {
            record.prev_meta_bytes.is_some()
                && current_meta.as_deref() == record.prev_meta_bytes.as_deref()
        } else {
            current_meta.is_none()
        }
    };
    let fresh_unchanged = if !record.prev_fresh_recorded {
        true
    } else {
        let fresh_path = fresh_path_for(mapping_path);
        let current_fresh = match std::fs::read(&fresh_path) {
            Ok(bytes) => Some(bytes),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(error) => return Err(error),
        };
        if record.prev_fresh_exists {
            record.prev_fresh_bytes.is_some()
                && current_fresh.as_deref() == record.prev_fresh_bytes.as_deref()
        } else {
            current_fresh.is_none()
        }
    };
    if map_unchanged && meta_unchanged && fresh_unchanged {
        return Ok(RollbackDiskState::UnchangedPreCommit);
    }

    Ok(RollbackDiskState::NeedsRecovery)
}

/// Reconciles any durable `thread_map.rollback.json` before loading persisted
/// session state on restart.
///
/// - Only `ErrorKind::NotFound` means no rollback record exists.
/// - Corrupt/truncated or unreadable `thread_map.rollback.json` blocks loading
///   the active `thread_map.json` and preserves the record on disk.
/// - Unreadable `thread_map.json` or `thread_resumable.json` preserves the
///   record on disk, returns the confirmed pre-commit map, and marks recovery
///   pending so later reconciliation can sync a completed commit into memory.
fn load_map_reconciling_rollback(mapping_path: &Path) -> RollbackLoadResult {
    let record_path = rollback_record_path_for(mapping_path);
    let bytes = match std::fs::read(&record_path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return RollbackLoadResult::UseActiveMap;
        }
        Err(error) => {
            warn!(
                path = %record_path.display(),
                %error,
                "failed to read map rollback record; blocking active map load"
            );
            return RollbackLoadResult::BlockedCorruptOrUnreadable;
        }
    };
    let record: PendingMapRollbackRecord = match serde_json::from_slice(&bytes) {
        Ok(record) => record,
        Err(error) => {
            warn!(
                path = %record_path.display(),
                %error,
                "corrupt map rollback record; preserving file and blocking active map load"
            );
            return RollbackLoadResult::BlockedCorruptOrUnreadable;
        }
    };

    let prev_map = match parse_prev_map_from_record(&record) {
        Ok(map) => map,
        Err(error) => {
            warn!(
                path = %record_path.display(),
                %error,
                "corrupt prev_map_bytes in map rollback record; preserving file and blocking active map load"
            );
            return RollbackLoadResult::BlockedCorruptOrUnreadable;
        }
    };

    let disk_state = match classify_rollback_state(mapping_path, &record) {
        Ok(state) => state,
        Err(error) => {
            warn!(
                path = %mapping_path.display(),
                %error,
                "failed to inspect map rollback state; preserving rollback record and using pre-commit fallback"
            );
            return RollbackLoadResult::UseRecoveredMap {
                map: prev_map,
                pending: Some(Box::new(PendingRollbackState::Record {
                    record,
                    needs_state_sync: true,
                })),
            };
        }
    };

    match disk_state {
        RollbackDiskState::NeedsRecovery => match restore_map_from_record(mapping_path, &record) {
            Ok(()) => {
                if let Err(error) = reconciled_state_for_restored_pre_commit(mapping_path, &record)
                {
                    warn!(
                        path = %mapping_path.display(),
                        %error,
                        "restored map but metadata/fresh markers are unreadable; preserving rollback record"
                    );
                    return RollbackLoadResult::UseRecoveredMap {
                        map: prev_map,
                        pending: Some(Box::new(PendingRollbackState::Record {
                            record,
                            needs_state_sync: true,
                        })),
                    };
                }
                if let Some(ref backup) = record.prev_map_backup {
                    let _ = std::fs::remove_file(backup);
                }
                let _ = std::fs::remove_file(&record_path);
                RollbackLoadResult::UseRecoveredMap {
                    map: prev_map,
                    pending: None,
                }
            }
            Err(error) => {
                warn!(
                    path = %mapping_path.display(),
                    %error,
                    "failed to reconcile thread_map.json during load; preserving rollback record and using pre-commit map"
                );
                RollbackLoadResult::UseRecoveredMap {
                    map: prev_map,
                    pending: Some(Box::new(PendingRollbackState::Record {
                        record,
                        needs_state_sync: true,
                    })),
                }
            }
        },
        RollbackDiskState::DualCommitCompleted => {
            if let Err(error) = reconciled_state_for_completed_commit(mapping_path, &record) {
                warn!(
                    path = %record_path.display(),
                    %error,
                    "completed commit or associated metadata/fresh markers unreadable or corrupt; preserving rollback record and blocking active map load"
                );
                return RollbackLoadResult::BlockedCorruptOrUnreadable;
            }
            if let Some(ref backup) = record.prev_map_backup {
                let _ = std::fs::remove_file(backup);
            }
            let _ = std::fs::remove_file(&record_path);
            RollbackLoadResult::UseActiveMap
        }
        RollbackDiskState::UnchangedPreCommit => {
            if let Err(error) = reconciled_state_for_restored_pre_commit(mapping_path, &record) {
                warn!(
                    path = %record_path.display(),
                    %error,
                    "pre-commit metadata/fresh markers unreadable or corrupt; preserving rollback record"
                );
                return RollbackLoadResult::UseRecoveredMap {
                    map: prev_map,
                    pending: Some(Box::new(PendingRollbackState::Record {
                        record,
                        needs_state_sync: true,
                    })),
                };
            }
            if let Some(ref backup) = record.prev_map_backup {
                let _ = std::fs::remove_file(backup);
            }
            let _ = std::fs::remove_file(&record_path);
            RollbackLoadResult::UseActiveMap
        }
    }
}

/// Resolves any pending in-memory or on-disk rollback recovery before allowing
/// a subsequent mapping write or staging pass to proceed.
///
/// - Only `ErrorKind::NotFound` means no on-disk rollback record exists; any
///   corrupt/truncated or unreadable `thread_map.rollback.json` fails closed
///   with `Err(...)` while preserving the file on disk.
/// - Whenever reconciliation resolves a state that requires `PoolState`
///   synchronization (`DualCommitCompleted`, or `RestoredPreCommit` /
///   `UnchangedPreCommit` after a blocked or fallback startup):
///   - When `allow_state_sync_return == true` (caller has not yet snapshotted),
///     parks `PendingStateSync(reconciled)` and returns `Ok(Some(reconciled))`.
///   - When `allow_state_sync_return == false` (caller already built a
///     snapshot!), parks `PendingStateSync(reconciled)` and returns
///     `Err(Interrupted)` so the stale pre-built snapshot is NEVER written.
fn resolve_pending_map_rollback_for_write(
    mapping_path: &Path,
    order: &OrderedFile,
    allow_state_sync_return: bool,
    skip_meta_reset_reconcile: bool,
) -> std::io::Result<Option<ReconciledDiskState>> {
    // Snapshot in-memory pending state briefly and release `pending_rollback`
    // *before* any disk I/O so `has_pending_rollback()` and Tokio workers never
    // block on synchronous disk I/O.
    let initial_pending = order
        .pending_rollback
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();

    if let Some(PendingRollbackState::PendingStateSync(reconciled)) = initial_pending {
        if allow_state_sync_return {
            return Ok(Some(reconciled));
        }
        return Err(std::io::Error::new(
            std::io::ErrorKind::Interrupted,
            "reconciled rollback state awaiting in-memory PoolState synchronization",
        ));
    }

    #[cfg(test)]
    if let Some((reached, resume)) = take_rollback_reconcile_pause(mapping_path) {
        reached.notify_one();
        let _ = resume.recv();
    }

    let record_path = rollback_record_path_for(mapping_path);
    let disk_record = match std::fs::read(&record_path) {
        Ok(bytes) => match serde_json::from_slice::<PendingMapRollbackRecord>(&bytes) {
            Ok(rec) => Some(rec),
            Err(error) => {
                warn!(
                    path = %record_path.display(),
                    %error,
                    "corrupt map rollback record; refusing mapping write"
                );
                *order
                    .pending_rollback
                    .lock()
                    .unwrap_or_else(|e| e.into_inner()) =
                    Some(PendingRollbackState::CorruptOrUnreadable);
                return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, error));
            }
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => {
            *order
                .pending_rollback
                .lock()
                .unwrap_or_else(|e| e.into_inner()) =
                Some(PendingRollbackState::CorruptOrUnreadable);
            return Err(error);
        }
    };

    let (record, needs_state_sync) = match (disk_record, initial_pending.as_ref()) {
        (
            Some(rec),
            Some(PendingRollbackState::Record {
                needs_state_sync, ..
            }),
        ) => (Some(rec), *needs_state_sync),
        (Some(rec), Some(PendingRollbackState::CorruptOrUnreadable)) => (Some(rec), true),
        (Some(rec), None) => (Some(rec), true),
        (
            None,
            Some(PendingRollbackState::Record {
                record,
                needs_state_sync,
            }),
        ) => (Some(record.clone()), *needs_state_sync),
        (None, Some(PendingRollbackState::CorruptOrUnreadable)) => {
            // Reconcile any pending metadata resets or fresh-marker restorations
            // first, then read active disk state strictly (only `NotFound` -> empty),
            // leaving `CorruptOrUnreadable` intact until every file is healthy.
            if !skip_meta_reset_reconcile {
                reconcile_pending_meta_resets_blocking(mapping_path)?;
            }
            reconcile_pending_fresh_markers_blocking(mapping_path)?;
            let reconciled = reconciled_state_from_active_disk(mapping_path)?;
            *order
                .pending_rollback
                .lock()
                .unwrap_or_else(|e| e.into_inner()) =
                Some(PendingRollbackState::PendingStateSync(reconciled.clone()));
            if allow_state_sync_return {
                return Ok(Some(reconciled));
            }
            return Err(std::io::Error::new(
                std::io::ErrorKind::Interrupted,
                "unblocked map state awaiting in-memory PoolState synchronization",
            ));
        }
        (_, Some(PendingRollbackState::PendingStateSync(_))) => unreachable!(),
        (None, None) => (None, false),
    };

    let Some(record) = record else {
        if !skip_meta_reset_reconcile {
            reconcile_pending_meta_resets_blocking(mapping_path)?;
        }
        reconcile_pending_fresh_markers_blocking(mapping_path)?;
        return Ok(None);
    };

    // Validate `prev_map_bytes` strictly BEFORE restoring any file or deleting
    // `prev_map_backup` / `thread_map.rollback.json`. Invalid JSON keeps the
    // rollback record intact, marks `CorruptOrUnreadable`, and blocks writes.
    if let Err(error) = parse_prev_map_from_record(&record) {
        warn!(
            path = %record_path.display(),
            %error,
            "corrupt prev_map_bytes in map rollback record; preserving record and refusing mapping write"
        );
        *order
            .pending_rollback
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Some(PendingRollbackState::CorruptOrUnreadable);
        return Err(error);
    }

    let disk_state = classify_rollback_state(mapping_path, &record)?;
    if disk_state == RollbackDiskState::NeedsRecovery {
        restore_map_from_record(mapping_path, &record)?;
    }

    // Compute reconciled state *before* removing the rollback record/backup so
    // any read/decode error on `thread_resumable.json` or record payloads
    // leaves the rollback record intact for retry or restart recovery.
    let reconciled = match disk_state {
        RollbackDiskState::DualCommitCompleted => {
            match reconciled_state_for_completed_commit(mapping_path, &record) {
                Ok(reconciled) => Some(reconciled),
                Err(error) => {
                    warn!(
                        path = %record_path.display(),
                        %error,
                        "completed commit or associated metadata/fresh markers unreadable or corrupt; preserving record and refusing mapping write"
                    );
                    if error.kind() == std::io::ErrorKind::InvalidData {
                        *order
                            .pending_rollback
                            .lock()
                            .unwrap_or_else(|e| e.into_inner()) =
                            Some(PendingRollbackState::CorruptOrUnreadable);
                    }
                    return Err(error);
                }
            }
        }
        RollbackDiskState::NeedsRecovery | RollbackDiskState::UnchangedPreCommit
            if needs_state_sync =>
        {
            Some(reconciled_state_for_restored_pre_commit(
                mapping_path,
                &record,
            )?)
        }
        RollbackDiskState::NeedsRecovery | RollbackDiskState::UnchangedPreCommit => None,
    };
    if !skip_meta_reset_reconcile {
        reconcile_pending_meta_resets_blocking(mapping_path)?;
    }
    reconcile_pending_fresh_markers_blocking(mapping_path)?;

    if let Some(ref backup) = record.prev_map_backup {
        if let Err(error) = std::fs::remove_file(backup) {
            if error.kind() != std::io::ErrorKind::NotFound {
                return Err(error);
            }
        }
    }
    if let Err(error) = std::fs::remove_file(&record_path) {
        if error.kind() != std::io::ErrorKind::NotFound {
            return Err(error);
        }
    }

    if let Some(reconciled) = reconciled {
        *order
            .pending_rollback
            .lock()
            .unwrap_or_else(|e| e.into_inner()) =
            Some(PendingRollbackState::PendingStateSync(reconciled.clone()));
        if allow_state_sync_return {
            return Ok(Some(reconciled));
        }
        return Err(std::io::Error::new(
            std::io::ErrorKind::Interrupted,
            "rollback reconciled; pre-built snapshot is stale and requires PoolState synchronization",
        ));
    }

    *order
        .pending_rollback
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = None;
    Ok(None)
}

/// Assign revisions while holding the pool lock; serialize each file's writes outside it.
#[derive(Default)]
struct OrderedFile {
    next: AtomicU64,
    written: std::sync::Mutex<u64>,
    pending_rollback: std::sync::Mutex<Option<PendingRollbackState>>,
    pending_fresh_claims: std::sync::atomic::AtomicUsize,
}

impl OrderedFile {
    fn snapshot<T>(&self, value: T) -> (u64, T) {
        (self.next.fetch_add(1, Ordering::AcqRel) + 1, value)
    }

    #[cfg(test)]
    fn latest_seq(&self) -> u64 {
        self.next.load(Ordering::Acquire)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum MappingWriteStatus {
    Persisted,
    Superseded,
}

#[derive(Clone, Copy, Debug, Default)]
struct PrevSideFilesCapture {
    meta: bool,
    fresh: bool,
}

impl PrevSideFilesCapture {
    const NONE: Self = Self {
        meta: false,
        fresh: false,
    };
    const META_ONLY: Self = Self {
        meta: true,
        fresh: false,
    };
}

struct StagedMappingFiles {
    seq: u64,
    /// `None` when `map_dst` (`thread_map.json`) already matches `snapshot` on
    /// disk, allowing a single atomic `rename(2)` of `sidecar_src` alone.
    map_src: Option<PathBuf>,
    map_dst: PathBuf,
    /// Durable pre-staged rollback record (and its path on disk) written in
    /// Phase 1 whenever both `map_src` and `sidecar_src` are staged.
    rollback_record: Option<PendingMapRollbackRecord>,
    rollback_record_path: Option<PathBuf>,
    sidecar_src: Option<PathBuf>,
    sidecar_dst: PathBuf,
}

impl StagedMappingFiles {
    fn cleanup(&self) {
        if let Some(ref map_src) = self.map_src {
            let _ = std::fs::remove_file(map_src);
        }
        if let Some(ref record) = self.rollback_record {
            if let Some(ref backup) = record.prev_map_backup {
                let _ = std::fs::remove_file(backup);
            }
        }
        if let Some(ref record_path) = self.rollback_record_path {
            let _ = std::fs::remove_file(record_path);
        }
        if let Some(ref sidecar_src) = self.sidecar_src {
            let _ = std::fs::remove_file(sidecar_src);
        }
    }

    fn cleanup_staging_tmps(&self) {
        if let Some(ref map_src) = self.map_src {
            let _ = std::fs::remove_file(map_src);
        }
        if let Some(ref sidecar_src) = self.sidecar_src {
            let _ = std::fs::remove_file(sidecar_src);
        }
    }

    fn rollback_map_dst(&self) -> std::io::Result<()> {
        match self.rollback_record.as_ref() {
            Some(record) => restore_map_from_record(&self.map_dst, record),
            None => Ok(()),
        }
    }

    fn rollback_side_files_only(&self, include_fresh: bool) -> std::io::Result<()> {
        match self.rollback_record.as_ref() {
            Some(record) => {
                restore_meta_from_record(&self.map_dst, record)?;
                if include_fresh {
                    restore_fresh_from_record(&self.map_dst, record)?;
                }
                Ok(())
            }
            None => Ok(()),
        }
    }

    fn abort_and_rollback(
        &self,
        order: &OrderedFile,
        map_renamed: bool,
        rollback_fresh: bool,
        cause: &std::io::Error,
    ) {
        let rollback_res = if map_renamed {
            self.rollback_map_dst()
        } else {
            self.rollback_side_files_only(rollback_fresh)
        };
        if let Err(rollback_err) = rollback_res {
            warn!(
                path = %self.map_dst.display(),
                error = %cause,
                rollback_error = %rollback_err,
                "failed to roll back session map/meta after commit abort; preserving rollback recovery record"
            );
            if let Some(record) = self.rollback_record.clone() {
                if self.rollback_record_path.is_none() {
                    let record_path = rollback_record_path_for(&self.map_dst);
                    if let Ok(data) = serde_json::to_vec_pretty(&record) {
                        let _ =
                            atomic_restore_bytes(&record_path, "thread_map.rollback.record", &data);
                    }
                }
                *order
                    .pending_rollback
                    .lock()
                    .unwrap_or_else(|e| e.into_inner()) = Some(PendingRollbackState::Record {
                    record,
                    needs_state_sync: false,
                });
            }
            self.cleanup_staging_tmps();
            return;
        }
        self.cleanup();
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct UnpersistedActiveEntry {
    session_id: Option<String>,
    resumable: bool,
    needs_mapping: bool,
    needs_meta: bool,
}

struct StagedCapabilityCommit {
    thread_id: String,
    session_id: String,
    next_resumable: bool,
    expected_reset_epoch: u64,
}

struct ActiveSessionCommit {
    thread_id: String,
    conn_handle: Arc<Mutex<AcpConnection>>,
    origin_epoch: u64,
    session_id: Option<String>,
    resumable: bool,
    target_workdir: Option<String>,
    prev_persisted_workdir: Option<(Option<String>, String)>,
}

enum ActivePersistError {
    /// `thread_fresh.json` could not be written (`EISDIR` / `PermissionDenied`)
    /// so the new SID was intentionally not published to `thread_map.json`
    /// (and any pre-written `session_meta.json` was rolled back). Unrelated
    /// live sessions remain usable without deadlocking the pool.
    FreshSidecarBlocked(std::io::Error),
    Io(std::io::Error),
}

impl ActivePersistError {
    fn into_io(self) -> std::io::Error {
        match self {
            Self::FreshSidecarBlocked(err) | Self::Io(err) => err,
        }
    }
}

/// Promotes staged `.tmp` files onto `thread_map.json` (when changed) and
/// `thread_resumable.json` inside `spawn_blocking` without holding `PoolState`
/// or `order.written` across disk I/O. If both files change and the second
/// rename fails, rolls back `thread_map.json` to its pre-commit state (or
/// preserves `thread_map.rollback.json` if rollback itself fails).
fn promote_staged_mapping_blocking(
    order: &OrderedFile,
    staged: StagedMappingFiles,
) -> std::io::Result<()> {
    let superseded = {
        let written = order.written.lock().unwrap_or_else(|e| e.into_inner());
        staged.seq <= *written
    };
    if superseded {
        let error = std::io::Error::new(
            std::io::ErrorKind::Interrupted,
            "staged capability transition superseded before commit",
        );
        staged.abort_and_rollback(order, false, true, &error);
        return Err(error);
    }
    if let Some(ref sidecar_src) = staged.sidecar_src {
        #[cfg(test)]
        if let Some(hook) = take_before_cap_commit_preflight_hook(&staged.map_dst) {
            hook(sidecar_src, &staged.sidecar_dst);
        }
        if !sidecar_src.is_file() {
            let error = std::io::Error::new(
                std::io::ErrorKind::NotFound,
                "staged session resumability sidecar missing before commit",
            );
            staged.abort_and_rollback(order, false, true, &error);
            return Err(error);
        }
        if staged.sidecar_dst.is_dir() {
            let error = std::io::Error::new(
                std::io::ErrorKind::IsADirectory,
                "session resumability sidecar target path is a directory",
            );
            staged.abort_and_rollback(order, false, true, &error);
            return Err(error);
        }
    }
    let mut map_renamed = false;
    if let Some(ref map_src) = staged.map_src {
        if let Err(error) = std::fs::rename(map_src, &staged.map_dst) {
            staged.abort_and_rollback(order, false, true, &error);
            return Err(error);
        }
        map_renamed = true;
    }
    if let Some(ref sidecar_src) = staged.sidecar_src {
        #[cfg(test)]
        if map_renamed {
            if let Some(hook) = take_commit_after_map_rename_hook(&staged.map_dst) {
                hook(sidecar_src, &staged.sidecar_dst);
            }
        }
        if let Err(error) = std::fs::rename(sidecar_src, &staged.sidecar_dst) {
            staged.abort_and_rollback(order, map_renamed, true, &error);
            return Err(error);
        }
    }
    if let (Some(ref record), Some(ref record_path)) =
        (&staged.rollback_record, &staged.rollback_record_path)
    {
        if record.requires_explicit_commit {
            let mut confirmed = record.clone();
            confirmed.commit_confirmed = true;
            let mark_res = serde_json::to_vec_pretty(&confirmed)
                .map_err(std::io::Error::other)
                .and_then(|data| {
                    atomic_restore_bytes(record_path, "thread_map.rollback.record", &data)
                });
            if let Err(error) = mark_res {
                staged.abort_and_rollback(order, map_renamed, true, &error);
                return Err(error);
            }
        }
    }
    if let Some(ref record) = staged.rollback_record {
        if let Some(ref backup) = record.prev_map_backup {
            let _ = std::fs::remove_file(backup);
        }
    }
    if let Some(ref record_path) = staged.rollback_record_path {
        let _ = std::fs::remove_file(record_path);
    }
    {
        let mut written = order.written.lock().unwrap_or_else(|e| e.into_inner());
        if staged.seq > *written {
            *written = staged.seq;
        }
    }
    Ok(())
}

/// Holds `mapping_persist_mu` across a two-phase staged capability transition
/// until the corresponding in-memory `PoolState` mutation commits.
///
/// Phase 1 writes ONLY `.tmp` staging files (`thread_map.json` and
/// `thread_resumable.json` stay untouched) plus a durable rollback record when
/// both files must change. Phase 2 promotes them atomically via synchronous
/// `rename(2)` inside [`Self::commit`] under `&mut PoolState` with zero
/// `.await` points (zero cancellation window). When `thread_map.json` already
/// matches on disk, only `thread_resumable.json` is renamed; when both files
/// change, a failed second rename rolls `thread_map.json` back to its
/// pre-commit contents — and if rollback itself fails (e.g. `PermissionDenied`),
/// the pre-staged rollback record is preserved so restart and subsequent writes
/// fail closed / reconcile cleanly.
struct StagedTransitionGuard {
    mapping_order: Arc<OrderedFile>,
    persist_guard: Option<tokio::sync::OwnedMutexGuard<()>>,
    staged: Option<StagedMappingFiles>,
}

impl StagedTransitionGuard {
    fn empty(
        mapping_order: Arc<OrderedFile>,
        persist_guard: tokio::sync::OwnedMutexGuard<()>,
    ) -> Self {
        Self {
            mapping_order,
            persist_guard: Some(persist_guard),
            staged: None,
        }
    }

    fn with_staged(
        mapping_order: Arc<OrderedFile>,
        persist_guard: tokio::sync::OwnedMutexGuard<()>,
        staged: StagedMappingFiles,
    ) -> Self {
        Self {
            mapping_order,
            persist_guard: Some(persist_guard),
            staged: Some(staged),
        }
    }

    fn has_staged(&self) -> bool {
        self.staged.is_some()
    }

    fn has_dual_rollback(&self) -> bool {
        self.staged
            .as_ref()
            .is_some_and(|s| s.rollback_record.is_some())
    }

    /// Promotes staged `.tmp` files onto `thread_map.json` (when changed) and
    /// `thread_resumable.json` inside a shielded `tokio::spawn` + `spawn_blocking`
    /// worker owning `persist_guard`. Never holds `PoolState` write locks or the
    /// synchronous `order.written` mutex across any disk I/O (including second
    /// `rename` or rollback backup read/restore). Once disk promotion succeeds,
    /// the same shielded worker synchronizes `PoolState` (`persisted` and
    /// `persisted_resumable`) *before* releasing `persist_guard`, so caller
    /// cancellation mid-commit can never leave disk ahead of `PoolState`.
    async fn commit_async(
        mut self,
        state_arc: Arc<RwLock<PoolState>>,
        state_commit: Option<StagedCapabilityCommit>,
    ) -> std::io::Result<tokio::sync::OwnedMutexGuard<()>> {
        let Some(staged) = self.staged.take() else {
            return Ok(self
                .persist_guard
                .take()
                .expect("StagedTransitionGuard committed twice"));
        };
        let persist_guard = self
            .persist_guard
            .take()
            .expect("StagedTransitionGuard committed twice");
        let order = Arc::clone(&self.mapping_order);
        let (reply_tx, reply_rx) = tokio::sync::oneshot::channel();

        tokio::spawn(async move {
            let res = tokio::task::spawn_blocking(move || {
                promote_staged_mapping_blocking(&order, staged)
            })
            .await;

            let outcome = match res {
                Ok(Ok(())) => {
                    if let Some(commit) = state_commit {
                        let mut state = state_arc.write().await;
                        if state.reset_epoch(&commit.thread_id) == commit.expected_reset_epoch {
                            state
                                .persisted
                                .insert(commit.thread_id.clone(), commit.session_id);
                            state
                                .persisted_resumable
                                .insert(commit.thread_id, commit.next_resumable);
                        }
                    }
                    Ok(persist_guard)
                }
                Ok(Err(error)) => {
                    drop(persist_guard);
                    Err(error)
                }
                Err(error) => {
                    drop(persist_guard);
                    Err(std::io::Error::other(error))
                }
            };
            let _ = reply_tx.send(outcome);
        });

        match reply_rx.await {
            Ok(res) => res,
            Err(_) => Err(std::io::Error::new(
                std::io::ErrorKind::Interrupted,
                "shielded staged commit worker terminated unexpectedly",
            )),
        }
    }
}

impl Drop for StagedTransitionGuard {
    fn drop(&mut self) {
        if let Some(staged) = self.staged.take() {
            staged.cleanup();
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum SuspendedResumability {
    Resumable,
    NonResumable,
    LegacyUnknown,
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
struct PersistedResumabilityEntry {
    session_id: String,
    resumable: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(untagged)]
enum PersistedWorkdirValue {
    Bound { session_id: String, cwd: String },
    Legacy(String),
}

type WorkdirMetaSnapshot = (u64, HashMap<String, PersistedWorkdirValue>);
type PersistedMappingSnapshot = (
    u64,
    HashMap<String, String>,
    Option<HashMap<String, PersistedResumabilityEntry>>,
);

fn resumable_path_for(mapping_path: &Path) -> PathBuf {
    mapping_path.with_file_name("thread_resumable.json")
}

fn meta_path_for(mapping_path: &Path) -> PathBuf {
    mapping_path.with_file_name("session_meta.json")
}

fn meta_reset_pending_path_for(mapping_path: &Path) -> PathBuf {
    mapping_path.with_file_name("session_meta.pending_reset.json")
}

fn fresh_path_for(mapping_path: &Path) -> PathBuf {
    mapping_path.with_file_name("thread_fresh.json")
}

fn fresh_pending_path_for(mapping_path: &Path) -> PathBuf {
    mapping_path.with_file_name("thread_fresh.pending.json")
}

fn write_json_atomic_or_remove<T: serde::Serialize>(
    path: &Path,
    prefix: &str,
    value: &T,
    is_empty: bool,
) -> std::io::Result<()> {
    if is_empty {
        return match std::fs::remove_file(path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error),
        };
    }
    let bytes = serde_json::to_vec_pretty(value).map_err(std::io::Error::other)?;
    atomic_restore_bytes(path, prefix, &bytes)
}

fn record_pending_meta_reset_blocking(
    mapping_path: &Path,
    thread_key: &str,
    old_sid: Option<&str>,
) -> std::io::Result<()> {
    let pending_path = meta_reset_pending_path_for(mapping_path);
    let mut entries: HashMap<String, Option<String>> = read_json_map_strict(&pending_path)?;
    entries.insert(thread_key.to_string(), old_sid.map(str::to_string));
    write_json_atomic_or_remove(&pending_path, "session_meta.pending_reset", &entries, false)
}

fn clear_pending_meta_reset_blocking(mapping_path: &Path, thread_key: &str) -> std::io::Result<()> {
    let pending_path = meta_reset_pending_path_for(mapping_path);
    let mut entries: HashMap<String, Option<String>> = read_json_map_strict(&pending_path)?;
    if entries.remove(thread_key).is_none() {
        return Ok(());
    }
    let is_empty = entries.is_empty();
    write_json_atomic_or_remove(
        &pending_path,
        "session_meta.pending_reset",
        &entries,
        is_empty,
    )
}

fn reconcile_pending_meta_resets_blocking(mapping_path: &Path) -> std::io::Result<()> {
    let pending_path = meta_reset_pending_path_for(mapping_path);
    let pending_entries: HashMap<String, Option<String>> = read_json_map_strict(&pending_path)?;
    if pending_entries.is_empty() {
        return Ok(());
    }
    let current_map: HashMap<String, String> = read_json_map_strict(mapping_path)?;
    let meta_path = meta_path_for(mapping_path);
    let mut raw: HashMap<String, PersistedWorkdirValue> =
        read_side_json_map_quarantining_corrupt(&meta_path)?;
    let mut changed = false;
    for (key, old_sid) in &pending_entries {
        // If `old_sid` is still the active persisted SID in `thread_map.json`,
        // the reset aborted before removing the SID: preserve its valid `cwd`
        // and clear only the stale pending intent.
        let sid_still_active = old_sid.is_some() && current_map.get(key) == old_sid.as_ref();
        if sid_still_active {
            continue;
        }
        // `old_sid` was removed (or replaced by a newer SID): purge any legacy
        // entry or entry bound to `old_sid`, while never deleting a `Bound`
        // entry belonging to a different confirmed SID.
        let should_remove = match raw.get(key) {
            Some(PersistedWorkdirValue::Legacy(_)) => true,
            Some(PersistedWorkdirValue::Bound { session_id, .. }) => {
                old_sid.is_none() || old_sid.as_deref() == Some(session_id.as_str())
            }
            None => false,
        };
        if should_remove && raw.remove(key).is_some() {
            changed = true;
        }
    }
    if changed || meta_path.is_dir() {
        let bytes = serde_json::to_vec_pretty(&raw).map_err(std::io::Error::other)?;
        atomic_restore_bytes(&meta_path, "session_meta", &bytes)?;
    }
    match std::fs::remove_file(&pending_path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

fn record_pending_fresh_claim_blocking(
    mapping_path: &Path,
    thread_key: &str,
    sid: &str,
) -> std::io::Result<()> {
    let pending_path = fresh_pending_path_for(mapping_path);
    let mut pending: HashMap<String, String> = read_json_map_strict(&pending_path)?;
    pending.insert(thread_key.to_string(), sid.to_string());
    write_json_atomic_or_remove(&pending_path, "thread_fresh.pending", &pending, false)
}

fn clear_pending_fresh_claim_blocking(
    mapping_path: &Path,
    thread_key: &str,
) -> std::io::Result<()> {
    let pending_path = fresh_pending_path_for(mapping_path);
    let mut pending: HashMap<String, String> = read_json_map_strict(&pending_path)?;
    if pending.remove(thread_key).is_none() {
        return Ok(());
    }
    let is_empty = pending.is_empty();
    write_json_atomic_or_remove(&pending_path, "thread_fresh.pending", &pending, is_empty)
}

fn reconcile_pending_fresh_markers_blocking(mapping_path: &Path) -> std::io::Result<()> {
    let pending_path = fresh_pending_path_for(mapping_path);
    let pending: HashMap<String, String> = read_json_map_strict(&pending_path)?;
    if pending.is_empty() {
        return Ok(());
    }
    let fresh_path = fresh_path_for(mapping_path);
    let mut fresh_map: HashMap<String, String> =
        read_side_json_map_quarantining_corrupt(&fresh_path)?;
    for (k, sid) in pending {
        fresh_map.insert(k, sid);
    }
    write_fresh_markers_blocking(mapping_path, &fresh_map)?;
    match std::fs::remove_file(&pending_path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

type ConfirmedWorkdirEntry = (Option<String>, String);
type LoadedSessionWorkdirs = (
    HashMap<String, String>,
    HashMap<String, ConfirmedWorkdirEntry>,
);
type PreCommitMetaRollback = (
    Option<String>,
    Option<ConfirmedWorkdirEntry>,
    Option<Option<String>>,
);

fn filter_session_workdirs(
    raw: HashMap<String, PersistedWorkdirValue>,
    pending_resets: &HashMap<String, Option<String>>,
    persisted: &HashMap<String, String>,
) -> LoadedSessionWorkdirs {
    let mut session_workdirs = HashMap::new();
    let mut persisted_workdirs = HashMap::new();
    for (k, val) in raw {
        if let Some(old_sid) = pending_resets.get(&k) {
            let sid_still_active = old_sid.is_some() && persisted.get(&k) == old_sid.as_ref();
            if !sid_still_active {
                let entry_is_stale = match &val {
                    PersistedWorkdirValue::Legacy(_) => true,
                    PersistedWorkdirValue::Bound { session_id, .. } => {
                        old_sid.is_none() || old_sid.as_deref() == Some(session_id.as_str())
                    }
                };
                if entry_is_stale {
                    continue;
                }
            }
        }
        match val {
            PersistedWorkdirValue::Bound { session_id, cwd } => {
                if persisted.get(&k) == Some(&session_id) {
                    session_workdirs.insert(k.clone(), cwd.clone());
                    persisted_workdirs.insert(k, (Some(session_id), cwd));
                }
            }
            PersistedWorkdirValue::Legacy(cwd) => {
                if let Some(sid) = persisted.get(&k) {
                    session_workdirs.insert(k.clone(), cwd.clone());
                    persisted_workdirs.insert(k, (Some(sid.clone()), cwd));
                }
            }
        }
    }
    (session_workdirs, persisted_workdirs)
}

fn load_session_workdirs_strict(
    meta_path: &Path,
    persisted: &HashMap<String, String>,
) -> std::io::Result<LoadedSessionWorkdirs> {
    let raw: HashMap<String, PersistedWorkdirValue> = read_json_map_strict(meta_path)?;
    let pending_resets: HashMap<String, Option<String>> =
        read_json_map_strict(&meta_reset_pending_path_for(meta_path))?;
    Ok(filter_session_workdirs(raw, &pending_resets, persisted))
}

fn load_session_workdirs_tolerant(
    meta_path: &Path,
    persisted: &HashMap<String, String>,
) -> std::io::Result<LoadedSessionWorkdirs> {
    let pending_resets: HashMap<String, Option<String>> =
        read_json_map_strict(&meta_reset_pending_path_for(meta_path))?;
    let raw: HashMap<String, PersistedWorkdirValue> =
        match read_side_json_map_quarantining_corrupt(meta_path) {
            Ok(map) => map,
            Err(error) => {
                tracing::error!(
                    path = %meta_path.display(),
                    %error,
                    "failed to read session_meta.json; continuing with empty workdirs"
                );
                HashMap::new()
            }
        };
    Ok(filter_session_workdirs(raw, &pending_resets, persisted))
}

#[cfg(test)]
fn load_raw_workdirs(meta_path: &Path) -> HashMap<String, String> {
    let raw: HashMap<String, PersistedWorkdirValue> = match std::fs::read_to_string(meta_path) {
        Ok(data) => serde_json::from_str(&data).unwrap_or_default(),
        Err(_) => HashMap::new(),
    };
    raw.into_iter()
        .map(|(k, val)| match val {
            PersistedWorkdirValue::Bound { cwd, .. } | PersistedWorkdirValue::Legacy(cwd) => {
                (k, cwd)
            }
        })
        .collect()
}

fn load_fresh_markers_strict(
    mapping_path: &Path,
    persisted: &HashMap<String, String>,
) -> std::io::Result<HashMap<String, String>> {
    let fresh_path = fresh_path_for(mapping_path);
    let mut raw: HashMap<String, String> = read_json_map_strict(&fresh_path)?;
    let pending: HashMap<String, String> =
        read_json_map_strict(&fresh_pending_path_for(mapping_path))?;
    for (k, sid) in pending {
        raw.insert(k, sid);
    }
    Ok(raw
        .into_iter()
        .filter(|(k, sid)| persisted.get(k) == Some(sid))
        .collect())
}

fn load_fresh_markers_tolerant(
    mapping_path: &Path,
    persisted: &HashMap<String, String>,
) -> std::io::Result<HashMap<String, String>> {
    let fresh_path = fresh_path_for(mapping_path);
    let pending: HashMap<String, String> =
        read_json_map_strict(&fresh_pending_path_for(mapping_path))?;
    let mut raw: HashMap<String, String> =
        match read_side_json_map_quarantining_corrupt(&fresh_path) {
            Ok(map) => map,
            Err(error) => {
                tracing::error!(
                    path = %fresh_path.display(),
                    %error,
                    "failed to read thread_fresh.json; continuing with empty fresh markers"
                );
                HashMap::new()
            }
        };
    for (k, sid) in pending {
        raw.insert(k, sid);
    }
    Ok(raw
        .into_iter()
        .filter(|(k, sid)| persisted.get(k) == Some(sid))
        .collect())
}

fn build_persisted_workdir_map(
    state: &PoolState,
    override_entry: Option<(&str, Option<&str>, Option<&str>)>,
) -> HashMap<String, PersistedWorkdirValue> {
    let mut out = HashMap::new();
    for (k, (sid_opt, cwd)) in &state.persisted_workdirs {
        if override_entry.is_some_and(|(ok, _, _)| ok == k) {
            continue;
        }
        let val = match sid_opt.as_deref().filter(|s| !s.is_empty()) {
            Some(sid) => PersistedWorkdirValue::Bound {
                session_id: sid.to_string(),
                cwd: cwd.clone(),
            },
            None => PersistedWorkdirValue::Legacy(cwd.clone()),
        };
        out.insert(k.clone(), val);
    }
    if let Some((key, sid_opt, Some(cwd))) = override_entry {
        let val = match sid_opt.filter(|s| !s.is_empty()) {
            Some(sid) => PersistedWorkdirValue::Bound {
                session_id: sid.to_string(),
                cwd: cwd.to_string(),
            },
            None => PersistedWorkdirValue::Legacy(cwd.to_string()),
        };
        out.insert(key.to_string(), val);
    }
    out
}

fn read_prev_meta_snapshot_blocking(meta_path: &Path) -> std::io::Result<(bool, Option<Vec<u8>>)> {
    match std::fs::metadata(meta_path) {
        Ok(meta) if meta.is_file() => match std::fs::read(meta_path) {
            Ok(bytes) => Ok((true, Some(bytes))),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok((false, None)),
            Err(error) => Err(error),
        },
        Ok(_) => Ok((false, None)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok((false, None)),
        Err(error) => Err(error),
    }
}

fn collect_fresh_markers(
    unclaimed_fresh_sids: &HashMap<String, Option<String>>,
    persisted: &HashMap<String, String>,
) -> HashMap<String, String> {
    unclaimed_fresh_sids
        .iter()
        .filter_map(|(k, sid_opt)| {
            let sid = sid_opt.as_ref()?;
            (persisted.get(k) == Some(sid)).then(|| (k.clone(), sid.clone()))
        })
        .collect()
}

fn write_fresh_markers_blocking(
    mapping_path: &Path,
    fresh_map: &HashMap<String, String>,
) -> std::io::Result<()> {
    let fresh_path = fresh_path_for(mapping_path);
    if fresh_map.is_empty() {
        return match std::fs::remove_file(&fresh_path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error),
        };
    }
    let data = serde_json::to_vec_pretty(fresh_map).map_err(std::io::Error::other)?;
    atomic_restore_bytes(&fresh_path, "thread_fresh", &data)
}

pub struct SessionPool {
    state: Arc<RwLock<PoolState>>,
    config: AgentConfig,
    max_sessions: usize,
    /// Bounds active plus initializing sessions. Per-thread `creating` gates
    /// prevent duplicate work for one key; this semaphore covers different keys.
    admission: Arc<Semaphore>,
    /// Force-evict sessions with no prompt activity longer than this threshold
    /// (`prompt_hard_timeout_secs + hung_grace_secs`, wired in main.rs).
    hung_threshold_secs: u64,
    /// Optional proactive idle hibernation threshold (seconds). When set, live
    /// idle resumable sessions inactive past this window are hibernated into
    /// `suspended`/`persisted` so the next prompt resumes via `session/load`.
    idle_hibernate_secs: Option<u64>,
    /// The connected server's emergency switch: while set, no idle session is hibernated.
    hibernation_paused: AtomicBool,
    /// Set once `shutdown()` begins so background hibernation never races with
    /// pool teardown or overwrites shutdown's persisted mapping.
    shutting_down: AtomicBool,
    mapping_path: PathBuf,
    meta_path: PathBuf,
    mapping_order: Arc<OrderedFile>,
    /// Serializes mapping persistence & same-SID capability transitions across
    /// `(validate under state -> persist -> commit state)`. Lock ordering:
    /// ALWAYS acquire `mapping_persist_mu` BEFORE `self.state`, and NEVER hold
    /// it across slow operations (`spawn`, `initialize`, `session/load`,
    /// `session/new`, `send_session_cancel`, `drop_connections_blocking`, or
    /// awaiting process teardown).
    mapping_persist_mu: Arc<tokio::sync::Mutex<()>>,
    meta_order: Arc<OrderedFile>,
    credentials_root: PathBuf,
    credentials_locks: std::sync::Mutex<HashMap<String, std::sync::Weak<Mutex<()>>>>,
    default_config_options: HashMap<String, String>,
    session_registrar: Option<Arc<dyn crate::acp_mcp::SessionTokenRegistrar>>,
    facade_url: Option<String>,
    /// `[pool] prewarm`: the agent kept ready for the next session.
    spare: Option<Arc<Spare>>,
}

#[cfg(test)]
type TestPauseEntry = (String, Arc<tokio::sync::Notify>, Arc<tokio::sync::Notify>);

#[cfg(test)]
static CONTEXT_RESPAWN_PAUSE: std::sync::Mutex<Vec<TestPauseEntry>> =
    std::sync::Mutex::new(Vec::new());

#[cfg(test)]
static DEAD_CONN_REBUILD_PAUSE: std::sync::Mutex<Vec<TestPauseEntry>> =
    std::sync::Mutex::new(Vec::new());

#[cfg(test)]
static CLEANUP_IDLE_BEFORE_WRITE_PAUSE: std::sync::Mutex<Vec<TestPauseEntry>> =
    std::sync::Mutex::new(Vec::new());

#[cfg(test)]
static SHUTDOWN_BEFORE_PERSIST_PAUSE: std::sync::Mutex<Vec<TestPauseEntry>> =
    std::sync::Mutex::new(Vec::new());

#[cfg(test)]
static FAIL_SIDECAR_INVALIDATE_PATHS: std::sync::Mutex<Option<std::collections::HashSet<PathBuf>>> =
    std::sync::Mutex::new(None);

#[cfg(test)]
type MappingWritePauseEntry = (
    PathBuf,
    u64,
    Arc<tokio::sync::Notify>,
    std::sync::mpsc::Receiver<()>,
);

#[cfg(test)]
static BEFORE_WRITE_MAPPING_PAUSE: std::sync::Mutex<Vec<MappingWritePauseEntry>> =
    std::sync::Mutex::new(Vec::new());

#[cfg(test)]
fn arm_mapping_write_pause(
    path: PathBuf,
    seq: u64,
    reached: Arc<tokio::sync::Notify>,
    resume: std::sync::mpsc::Receiver<()>,
) {
    let mut guard = BEFORE_WRITE_MAPPING_PAUSE
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    guard.retain(|(p, s, _, _)| !(p == &path && *s == seq));
    guard.push((path, seq, reached, resume));
}

#[cfg(test)]
type RollbackReconcilePauseEntry = (
    PathBuf,
    Arc<tokio::sync::Notify>,
    std::sync::mpsc::Receiver<()>,
);

#[cfg(test)]
static ROLLBACK_RECONCILE_PAUSE: std::sync::Mutex<Vec<RollbackReconcilePauseEntry>> =
    std::sync::Mutex::new(Vec::new());

#[cfg(test)]
fn arm_rollback_reconcile_pause(
    path: PathBuf,
    reached: Arc<tokio::sync::Notify>,
    resume: std::sync::mpsc::Receiver<()>,
) {
    let mut guard = ROLLBACK_RECONCILE_PAUSE
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    guard.retain(|(p, _, _)| p != &path);
    guard.push((path, reached, resume));
}

#[cfg(test)]
fn take_rollback_reconcile_pause(
    path: &Path,
) -> Option<(Arc<tokio::sync::Notify>, std::sync::mpsc::Receiver<()>)> {
    let mut guard = ROLLBACK_RECONCILE_PAUSE
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let pos = guard.iter().position(|(p, _, _)| p == path)?;
    let (_, reached, resume) = guard.remove(pos);
    Some((reached, resume))
}

#[cfg(test)]
type RollbackBackupReadPauseEntry = (
    PathBuf,
    Arc<tokio::sync::Notify>,
    std::sync::mpsc::Receiver<()>,
);

#[cfg(test)]
static ROLLBACK_BACKUP_READ_PAUSE: std::sync::Mutex<Vec<RollbackBackupReadPauseEntry>> =
    std::sync::Mutex::new(Vec::new());

#[cfg(test)]
fn arm_rollback_backup_read_pause(
    path: PathBuf,
    reached: Arc<tokio::sync::Notify>,
    resume: std::sync::mpsc::Receiver<()>,
) {
    let mut guard = ROLLBACK_BACKUP_READ_PAUSE
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    guard.retain(|(p, _, _)| p != &path);
    guard.push((path, reached, resume));
}

#[cfg(test)]
fn take_rollback_backup_read_pause(
    path: &Path,
) -> Option<(Arc<tokio::sync::Notify>, std::sync::mpsc::Receiver<()>)> {
    let mut guard = ROLLBACK_BACKUP_READ_PAUSE
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let pos = guard.iter().position(|(p, _, _)| p == path)?;
    let (_, reached, resume) = guard.remove(pos);
    Some((reached, resume))
}

#[cfg(test)]
type StageConsumePauseEntry = (PathBuf, Arc<tokio::sync::Notify>, Arc<tokio::sync::Notify>);

#[cfg(test)]
static AFTER_STAGE_BEFORE_CONSUME_PAUSE: std::sync::Mutex<Vec<StageConsumePauseEntry>> =
    std::sync::Mutex::new(Vec::new());

#[cfg(test)]
fn arm_stage_consume_pause(
    path: PathBuf,
    reached: Arc<tokio::sync::Notify>,
    resume: Arc<tokio::sync::Notify>,
) {
    let mut guard = AFTER_STAGE_BEFORE_CONSUME_PAUSE
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    guard.retain(|(p, _, _)| p != &path);
    guard.push((path, reached, resume));
}

#[cfg(test)]
type CommitAfterMapRenameHook = Box<dyn FnOnce(&Path, &Path) + Send>;

#[cfg(test)]
static COMMIT_AFTER_MAP_RENAME_HOOK: std::sync::Mutex<Vec<(PathBuf, CommitAfterMapRenameHook)>> =
    std::sync::Mutex::new(Vec::new());

#[cfg(test)]
fn arm_commit_after_map_rename_hook(path: PathBuf, hook: CommitAfterMapRenameHook) {
    let mut guard = COMMIT_AFTER_MAP_RENAME_HOOK
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    guard.retain(|(p, _)| p != &path);
    guard.push((path, hook));
}

#[cfg(test)]
static BEFORE_CAP_COMMIT_PREFLIGHT_HOOK: std::sync::Mutex<
    Vec<(PathBuf, CommitAfterMapRenameHook)>,
> = std::sync::Mutex::new(Vec::new());

#[cfg(test)]
fn arm_before_cap_commit_preflight_hook(path: PathBuf, hook: CommitAfterMapRenameHook) {
    let mut guard = BEFORE_CAP_COMMIT_PREFLIGHT_HOOK
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    guard.retain(|(p, _)| p != &path);
    guard.push((path, hook));
}

#[cfg(test)]
fn take_before_cap_commit_preflight_hook(path: &Path) -> Option<CommitAfterMapRenameHook> {
    let mut guard = BEFORE_CAP_COMMIT_PREFLIGHT_HOOK
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let pos = guard.iter().position(|(p, _)| p == path)?;
    Some(guard.remove(pos).1)
}

#[cfg(test)]
static BEFORE_RESET_META_RENAME_HOOK: std::sync::Mutex<Vec<(PathBuf, CommitAfterMapRenameHook)>> =
    std::sync::Mutex::new(Vec::new());

#[cfg(test)]
fn arm_before_reset_meta_rename_hook(path: PathBuf, hook: CommitAfterMapRenameHook) {
    let mut guard = BEFORE_RESET_META_RENAME_HOOK
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    guard.retain(|(p, _)| p != &path);
    guard.push((path, hook));
}

#[cfg(test)]
fn take_before_reset_meta_rename_hook(path: &Path) -> Option<CommitAfterMapRenameHook> {
    let mut guard = BEFORE_RESET_META_RENAME_HOOK
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let pos = guard.iter().position(|(p, _)| p == path)?;
    Some(guard.remove(pos).1)
}

#[cfg(test)]
fn take_commit_after_map_rename_hook(path: &Path) -> Option<CommitAfterMapRenameHook> {
    let mut guard = COMMIT_AFTER_MAP_RENAME_HOOK
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let pos = guard.iter().position(|(p, _)| p == path)?;
    Some(guard.remove(pos).1)
}

#[cfg(test)]
fn take_stage_consume_pause(
    path: &Path,
) -> Option<(Arc<tokio::sync::Notify>, Arc<tokio::sync::Notify>)> {
    let mut guard = AFTER_STAGE_BEFORE_CONSUME_PAUSE
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let pos = guard.iter().position(|(p, _, _)| p == path)?;
    let (_, reached, resume) = guard.remove(pos);
    Some((reached, resume))
}

#[cfg(test)]
type FreshClearPauseEntry = (
    PathBuf,
    Arc<tokio::sync::Notify>,
    std::sync::mpsc::Receiver<()>,
);

#[cfg(test)]
static AFTER_FRESH_CLEAR_PAUSE: std::sync::Mutex<Vec<FreshClearPauseEntry>> =
    std::sync::Mutex::new(Vec::new());

#[cfg(test)]
fn arm_after_fresh_clear_pause(
    path: PathBuf,
    reached: Arc<tokio::sync::Notify>,
    resume: std::sync::mpsc::Receiver<()>,
) {
    let mut guard = AFTER_FRESH_CLEAR_PAUSE
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    guard.retain(|(p, _, _)| p != &path);
    guard.push((path, reached, resume));
}

#[cfg(test)]
fn take_after_fresh_clear_pause(
    path: &Path,
) -> Option<(Arc<tokio::sync::Notify>, std::sync::mpsc::Receiver<()>)> {
    let mut guard = AFTER_FRESH_CLEAR_PAUSE
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let pos = guard.iter().position(|(p, _, _)| p == path)?;
    let (_, reached, resume) = guard.remove(pos);
    Some((reached, resume))
}

#[cfg(test)]
type PathHook = Box<dyn FnOnce(&Path) + Send>;

#[cfg(test)]
static BEFORE_PENDING_FRESH_CLEAR_HOOK: std::sync::Mutex<Vec<(PathBuf, PathHook)>> =
    std::sync::Mutex::new(Vec::new());

#[cfg(test)]
fn arm_before_pending_fresh_clear_hook(path: PathBuf, hook: PathHook) {
    let mut guard = BEFORE_PENDING_FRESH_CLEAR_HOOK
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    guard.retain(|(p, _)| p != &path);
    guard.push((path, hook));
}

#[cfg(test)]
fn take_before_pending_fresh_clear_hook(path: &Path) -> Option<PathHook> {
    let mut guard = BEFORE_PENDING_FRESH_CLEAR_HOOK
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let pos = guard.iter().position(|(p, _)| p == path)?;
    Some(guard.remove(pos).1)
}

#[cfg(test)]
static AFTER_ACTIVE_META_WRITE_PAUSE: std::sync::Mutex<Vec<FreshClearPauseEntry>> =
    std::sync::Mutex::new(Vec::new());

#[cfg(test)]
fn arm_after_active_meta_write_pause(
    path: PathBuf,
    reached: Arc<tokio::sync::Notify>,
    resume: std::sync::mpsc::Receiver<()>,
) {
    let mut guard = AFTER_ACTIVE_META_WRITE_PAUSE
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    guard.retain(|(p, _, _)| p != &path);
    guard.push((path, reached, resume));
}

#[cfg(test)]
fn take_after_active_meta_write_pause(
    path: &Path,
) -> Option<(Arc<tokio::sync::Notify>, std::sync::mpsc::Receiver<()>)> {
    let mut guard = AFTER_ACTIVE_META_WRITE_PAUSE
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let pos = guard.iter().position(|(p, _, _)| p == path)?;
    let (_, reached, resume) = guard.remove(pos);
    Some((reached, resume))
}

#[cfg(test)]
static AFTER_FRESH_READY_SENT_NOTIFY: std::sync::Mutex<Vec<(PathBuf, Arc<tokio::sync::Notify>)>> =
    std::sync::Mutex::new(Vec::new());

#[cfg(test)]
fn arm_after_fresh_ready_sent_notify(path: PathBuf, notify: Arc<tokio::sync::Notify>) {
    let mut guard = AFTER_FRESH_READY_SENT_NOTIFY
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    guard.retain(|(p, _)| p != &path);
    guard.push((path, notify));
}

#[cfg(test)]
fn notify_fresh_ready_sent(path: &Path) {
    let notify = {
        let mut guard = AFTER_FRESH_READY_SENT_NOTIFY
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        guard
            .iter()
            .position(|(p, _)| p == path)
            .map(|pos| guard.remove(pos).1)
    };
    if let Some(notify) = notify {
        notify.notify_one();
    }
}

#[cfg(test)]
fn take_mapping_write_pause(
    path: &Path,
    seq: u64,
) -> Option<(Arc<tokio::sync::Notify>, std::sync::mpsc::Receiver<()>)> {
    let mut guard = BEFORE_WRITE_MAPPING_PAUSE
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let pos = guard
        .iter()
        .position(|(p, s, _, _)| p == path && *s == seq)?;
    let (_, _, reached, resume) = guard.remove(pos);
    Some((reached, resume))
}

/// Writes a selectively-invalidated `thread_resumable.json` payload to a
/// unique fallback temp path (without renaming yet) so only affected/stale
/// entries are removed while preserving every unrelated session's confirmed
/// entry intact. Returns `Ok(None)` when no stale conflicting entry exists on
/// disk.
fn stage_selectively_invalidated_resumable_sidecar(
    sidecar_path: &Path,
    desired: &HashMap<String, PersistedResumabilityEntry>,
    seq: u64,
) -> std::io::Result<Option<(PathBuf, String)>> {
    #[cfg(test)]
    if FAIL_SIDECAR_INVALIDATE_PATHS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .is_some_and(|paths| paths.contains(sidecar_path))
    {
        return Err(std::io::Error::new(
            std::io::ErrorKind::PermissionDenied,
            "simulated selective sidecar invalidation failure",
        ));
    }

    let raw = match std::fs::read_to_string(sidecar_path) {
        Ok(raw) => raw,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e),
    };
    let mut existing: HashMap<String, PersistedResumabilityEntry> =
        serde_json::from_str(&raw).map_err(std::io::Error::other)?;
    let before_len = existing.len();
    existing.retain(|k, entry| desired.get(k) == Some(entry));
    if existing.len() == before_len {
        // Every record currently on disk already matches `desired`; no stale
        // conflicting record exists to remove.
        return Ok(None);
    }
    let data = serde_json::to_string_pretty(&existing).map_err(std::io::Error::other)?;
    let fallback_tmp = sidecar_path.with_file_name(format!(
        "thread_resumable.invalidate.{}.{}.tmp",
        std::process::id(),
        seq
    ));
    if let Err(error) = std::fs::write(&fallback_tmp, &data) {
        let _ = std::fs::remove_file(&fallback_tmp);
        return Err(error);
    }
    Ok(Some((fallback_tmp, data)))
}

/// Selectively invalidates only affected/stale entries in `thread_resumable.json`
/// after a primary sidecar write failure, preserving every unrelated session's
/// confirmed entry intact via an atomic fallback temp rename. Never deletes the
/// entire sidecar file when unrelated records exist.
#[cfg(test)]
fn selectively_invalidate_resumable_sidecar(
    sidecar_path: &Path,
    desired: &HashMap<String, PersistedResumabilityEntry>,
    seq: u64,
) -> std::io::Result<()> {
    let Some((fallback_tmp, _)) =
        stage_selectively_invalidated_resumable_sidecar(sidecar_path, desired, seq)?
    else {
        return Ok(());
    };
    if let Err(error) = std::fs::rename(&fallback_tmp, sidecar_path) {
        let _ = std::fs::remove_file(&fallback_tmp);
        return Err(error);
    }
    Ok(())
}

#[cfg(test)]
fn arm_pause(
    slot: &std::sync::Mutex<Vec<TestPauseEntry>>,
    thread_id: &str,
    reached: Arc<tokio::sync::Notify>,
    resume: Arc<tokio::sync::Notify>,
) {
    let mut guard = slot.lock().unwrap_or_else(|e| e.into_inner());
    guard.retain(|(key, _, _)| key != thread_id);
    guard.push((thread_id.to_string(), reached, resume));
}

#[cfg(test)]
fn take_pause(
    slot: &std::sync::Mutex<Vec<TestPauseEntry>>,
    thread_id: &str,
) -> Option<(Arc<tokio::sync::Notify>, Arc<tokio::sync::Notify>)> {
    let mut guard = slot.lock().unwrap_or_else(|e| e.into_inner());
    let pos = guard.iter().position(|(key, _, _)| key == thread_id)?;
    let (_, reached, resume) = guard.remove(pos);
    Some((reached, resume))
}

#[cfg(test)]
fn take_matching_pause(
    slot: &std::sync::Mutex<Vec<TestPauseEntry>>,
    keys: impl IntoIterator<Item = impl AsRef<str>>,
) -> Option<(Arc<tokio::sync::Notify>, Arc<tokio::sync::Notify>)> {
    let key_list: Vec<String> = keys.into_iter().map(|k| k.as_ref().to_string()).collect();
    let mut guard = slot.lock().unwrap_or_else(|e| e.into_inner());
    let pos = guard
        .iter()
        .position(|(registered_key, _, _)| key_list.iter().any(|k| k == registered_key))?;
    let (_, reached, resume) = guard.remove(pos);
    Some((reached, resume))
}

/// `meta` plus, under `ai.nuphos/spawnEnv`, what the session's spawn env adds to the pool's:
/// a spare started before the session takes it from its first session/new or load.
fn with_spawn_env(
    meta: Option<serde_json::Value>,
    spawn_env: &HashMap<String, String>,
    pool_env: &HashMap<String, String>,
) -> serde_json::Value {
    let added: serde_json::Map<String, serde_json::Value> = spawn_env
        .iter()
        .filter(|(name, value)| pool_env.get(*name) != Some(*value))
        .map(|(name, value)| (name.clone(), serde_json::Value::String(value.clone())))
        .collect();
    let mut meta = match meta {
        Some(serde_json::Value::Object(meta)) => meta,
        _ => serde_json::Map::new(),
    };
    meta.insert(
        "ai.nuphos/spawnEnv".to_string(),
        serde_json::Value::Object(added),
    );
    serde_json::Value::Object(meta)
}

/// One agent process, started and initialized before any session needs it (#5158).
/// It is no session's yet, so it counts against no limit; dropping it kills its group.
struct Spare {
    slot: Mutex<Option<AcpConnection>>,
    command: String,
    args: Vec<String>,
    working_dir: String,
    env: HashMap<String, String>,
    inherit_env: Vec<String>,
}

impl Spare {
    /// Starts the next spare unless one is ready, or starting (it holds the slot).
    fn refill(self: &Arc<Self>) {
        let spare = Arc::clone(self);
        tokio::spawn(async move {
            let mut slot = spare.slot.lock().await;
            if slot.as_ref().is_some_and(AcpConnection::alive) {
                return;
            }
            let _ = std::fs::create_dir_all(&spare.working_dir);
            match spawn_initialized(
                &AgentCommand {
                    command: &spare.command,
                    args: &spare.args,
                    working_dir: &spare.working_dir,
                    env: &spare.env,
                    inherit_env: &spare.inherit_env,
                },
                &LOCKED_STATE_RETRY_DELAYS,
            )
            .await
            {
                Ok(conn) => *slot = Some(conn),
                Err(error) => {
                    warn!(error = %format!("{error:#}"), "could not start the spare agent")
                }
            }
        });
    }

    /// The ready spare, if any; one still starting is not waited for.
    fn take(&self) -> Option<AcpConnection> {
        self.slot
            .try_lock()
            .ok()?
            .take()
            .filter(AcpConnection::alive)
    }
}

type CancelHandle = (Arc<tokio::sync::Mutex<tokio::process::ChildStdin>>, String);
type ActiveSnapshot = Vec<(String, Arc<Mutex<AcpConnection>>)>;
/// Active connections paired with their lock-free activity handles, as read by
/// the pool-full eviction scan. A handle is `None` only for an entry torn down
/// between the two map reads.
type ActiveWithActivity = Vec<(
    String,
    Arc<Mutex<AcpConnection>>,
    Option<Arc<SessionActivity>>,
)>;
type EvictionCandidate = (String, Arc<Mutex<AcpConnection>>, Instant, Option<String>);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum TeardownStatus {
    InProgress,
    Completed,
    Failed,
}

/// RAII lease pinning an active session in [`SessionPool`] between
/// [`SessionPool::acquire_session`] and prompt execution so background
/// reapers or proactive hibernation cannot evict the connection mid-handoff.
pub struct SessionGuard {
    thread_id: String,
    conn: Option<Arc<Mutex<AcpConnection>>>,
    activity: Arc<SessionActivity>,
    is_fresh: bool,
}

impl SessionGuard {
    pub fn is_fresh(&self) -> bool {
        self.is_fresh
    }

    pub fn thread_id(&self) -> &str {
        &self.thread_id
    }

    async fn require_model(&self, model: &str) -> Result<(), SessionStartError> {
        if let Some(conn) = self.conn_handle() {
            if conn.lock().await.require_model(model).await {
                return Ok(());
            }
        }
        Err(AcpRequestError::from(JsonRpcError {
            code: REQUIRED_MODEL_UNAVAILABLE,
            message: "The required model is not available".into(),
            data: None,
        })
        .into())
    }

    fn conn_handle(&self) -> Option<&Arc<Mutex<AcpConnection>>> {
        self.conn.as_ref()
    }

    fn into_conn_handle(mut self) -> Option<Arc<Mutex<AcpConnection>>> {
        self.conn.take()
    }
}

impl Drop for SessionGuard {
    fn drop(&mut self) {
        self.activity.release_lease();
        if let Some(conn) = self.conn.take() {
            // If this guard outlived the pool's active map (e.g. concurrent reset
            // or hung eviction) and holds the last Arc, offload dropping the
            // connection off the async executor thread.
            if Arc::strong_count(&conn) == 1 {
                if let Ok(handle) = tokio::runtime::Handle::try_current() {
                    handle.spawn_blocking(move || drop(conn));
                } else {
                    drop(conn);
                }
            }
        }
    }
}

struct PreparedTeardown {
    key: String,
    conn: Arc<Mutex<AcpConnection>>,
    teardown: Option<ProcessTeardownHandle>,
    permit: Option<OwnedSemaphorePermit>,
    done_tx: tokio::sync::watch::Sender<TeardownStatus>,
    done_rx: tokio::sync::watch::Receiver<TeardownStatus>,
}

enum ContextChangeSuspension {
    /// Context changed and the old connection was removed and torn down behind
    /// its barrier; resume with this saved session id.
    Suspended(String),
    /// The exact same connection is still active and cannot be respawned now
    /// (unchanged, busy, or pinned by another lease); reuse the guard directly.
    Reuse(SessionGuard),
    /// The connection was concurrently removed or replaced before
    /// `suspend_for_context_change` acquired `state.write()`; drop the stale
    /// guard and re-enter the atomic `state.hibernating` / `active` / `suspended`
    /// loop.
    Removed(SessionGuard),
}

/// Effective last-active timestamp combining the last client prompt timestamp
/// with any subsequent autonomous reader activity or approval resolution.
fn effective_last_active_instant(
    conn_last_active: Instant,
    activity: Option<&SessionActivity>,
) -> Instant {
    let Some(autonomous_age) = activity.and_then(SessionActivity::autonomous_activity_age) else {
        return conn_last_active;
    };
    let now = Instant::now();
    let autonomous_instant = now.checked_sub(autonomous_age).unwrap_or(now);
    conn_last_active.max(autonomous_instant)
}

async fn drop_connection_blocking(conn: AcpConnection) {
    let _ = tokio::task::spawn_blocking(move || drop(conn)).await;
}

async fn drop_connections_blocking(conns: Vec<Arc<Mutex<AcpConnection>>>) {
    if conns.is_empty() {
        return;
    }
    let _ = tokio::task::spawn_blocking(move || drop(conns)).await;
}

async fn wait_until_dropped_or_grace(
    still_open: &std::sync::Weak<Mutex<AcpConnection>>,
    grace: std::time::Duration,
) {
    let deadline = Instant::now() + grace;
    while still_open.strong_count() > 0 {
        let now = Instant::now();
        if now >= deadline {
            break;
        }
        let step = (deadline - now).min(std::time::Duration::from_millis(25));
        tokio::time::sleep(step).await;
    }
}

/// Terminate a removed connection and wait on a blocking thread for its child
/// process tree (Windows Job Object or Unix process group) to exit and be
/// reaped. Returns `true` only when exit is confirmed so callers never start a
/// conflicting `session/load` while the previous process still holds session
/// locks.
async fn terminate_connection_and_wait(
    conn: Arc<Mutex<AcpConnection>>,
    teardown: Option<ProcessTeardownHandle>,
) -> bool {
    match Arc::try_unwrap(conn) {
        Ok(mutex) => {
            let conn = mutex.into_inner();
            tokio::task::spawn_blocking(move || conn.terminate_blocking())
                .await
                .unwrap_or(false)
        }
        Err(conn) => {
            let still_open = Arc::downgrade(&conn);
            let _ = tokio::task::spawn_blocking(move || drop(conn)).await;
            if still_open.strong_count() == 0 {
                match teardown {
                    Some(teardown) => {
                        tokio::task::spawn_blocking(move || teardown.terminate_and_wait())
                            .await
                            .unwrap_or(false)
                    }
                    None => true,
                }
            } else {
                let Some(teardown) = teardown else {
                    return false;
                };
                wait_until_dropped_or_grace(&still_open, std::time::Duration::from_secs(10)).await;
                tokio::task::spawn_blocking(move || teardown.terminate_and_wait())
                    .await
                    .unwrap_or(false)
            }
        }
    }
}

/// Prepare a barriered teardown for an already-removed connection while still
/// holding `state.write()`:
/// - Extracts its `ProcessTeardownHandle` and `admission_permit` (retaining the
///   permit until the old process tree is confirmed exited).
/// - Revokes its facade token synchronously.
/// - Publishes `sid` into `suspended`/`persisted` (when `Some`) or clears its
///   live map entries (when `None`).
/// - Registers a `TeardownStatus::InProgress` barrier in `state.hibernating`
///   BEFORE the write lock is released so no concurrent `acquire_session` can
///   run `session/load` while the previous process still holds session locks.
fn prepare_barriered_teardown(
    state: &mut PoolState,
    registrar: Option<&Arc<dyn crate::acp_mcp::SessionTokenRegistrar>>,
    key: String,
    conn: Arc<Mutex<AcpConnection>>,
    sid: Option<&str>,
    resumable: Option<bool>,
) -> PreparedTeardown {
    let teardown = state.teardown_handles.remove(&key);
    let permit = state.admission_permits.remove(&key);
    revoke_facade_token_for_key(state, &key, registrar);
    if let Some(sid) = sid {
        suspend_entry(state, &key, sid, resumable);
        let sid_opt = (!sid.is_empty()).then(|| sid.to_string());
        if state.unpersisted_meta_sids.get(&key) != Some(&sid_opt) {
            state.unpersisted_meta_sids.remove(&key);
        }
        if state.unclaimed_fresh_sids.get(&key) != Some(&sid_opt) {
            state.unclaimed_fresh_sids.remove(&key);
        }
    } else {
        state.cancel_handles.remove(&key);
        state.steering_handles.remove(&key);
        state.activity.remove(&key);
        state.pgids.remove(&key);
        state.persisted.remove(&key);
        state.persisted_resumable.remove(&key);
        state.suspended.remove(&key);
        state.suspended_dead_rebuild.remove(&key);
        state.unpersisted_meta_sids.remove(&key);
        state.unclaimed_fresh_sids.remove(&key);
    }
    state.unpersisted_active.remove(&key);
    let (done_tx, done_rx) = tokio::sync::watch::channel(TeardownStatus::InProgress);
    state.hibernating.insert(key.clone(), done_rx.clone());
    PreparedTeardown {
        key,
        conn,
        teardown,
        permit,
        done_tx,
        done_rx,
    }
}

/// Spawn a non-cancellable teardown task that waits for `conn`'s process tree
/// to exit, then releases (or transfers) `permit` and publishes `TeardownStatus`
/// in strict order:
/// - On success: release/transfer `permit` -> acquire `state.write()`, remove
///   `key` from `state.hibernating` (only if the registered receiver still
///   matches), and `send(Completed)` under that *same* write lock so no waiter
///   can wake up and re-read the completed barrier.
/// - On failure: `drop(permit)` -> `send(Failed)` and **retain** the `Failed`
///   barrier in `state.hibernating` so no subsequent acquisition skips past a
///   potentially live process until an explicit `reset_session` clears it.
fn spawn_teardown_task_inner(
    state: Arc<RwLock<PoolState>>,
    prepared: PreparedTeardown,
    return_permit_tx: Option<tokio::sync::oneshot::Sender<OwnedSemaphorePermit>>,
) -> tokio::task::JoinHandle<bool> {
    let PreparedTeardown {
        key,
        conn,
        teardown,
        permit,
        done_tx,
        done_rx,
    } = prepared;
    tokio::spawn(async move {
        let exited = terminate_connection_and_wait(conn, teardown).await;
        if exited {
            if let Some(permit) = permit {
                if let Some(tx) = return_permit_tx {
                    // Hand the freed slot directly to the evictor when still waiting;
                    // if the evictor was cancelled, `Err(permit)` drops it immediately
                    // BEFORE `send(Completed)`.
                    let _ = tx.send(permit);
                } else {
                    drop(permit);
                }
            }
            let mut state = state.write().await;
            if state
                .hibernating
                .get(&key)
                .is_some_and(|current| current.same_channel(&done_rx))
            {
                state.hibernating.remove(&key);
            }
            let _ = done_tx.send(TeardownStatus::Completed);
        } else {
            drop(permit);
            let _ = done_tx.send(TeardownStatus::Failed);
        }
        exited
    })
}

fn spawn_prepared_teardown(
    state: Arc<RwLock<PoolState>>,
    prepared: PreparedTeardown,
) -> tokio::task::JoinHandle<bool> {
    spawn_teardown_task_inner(state, prepared, None)
}

fn spawn_prepared_teardown_transferring_permit(
    state: Arc<RwLock<PoolState>>,
    prepared: PreparedTeardown,
) -> (
    tokio::task::JoinHandle<bool>,
    tokio::sync::oneshot::Receiver<OwnedSemaphorePermit>,
) {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let task = spawn_teardown_task_inner(state, prepared, Some(tx));
    (task, rx)
}

fn remove_if_same_handle<T>(
    map: &mut HashMap<String, Arc<Mutex<T>>>,
    key: &str,
    expected: &Arc<Mutex<T>>,
) -> Option<Arc<Mutex<T>>> {
    let should_remove = map
        .get(key)
        .is_some_and(|current| Arc::ptr_eq(current, expected));
    if should_remove {
        map.remove(key)
    } else {
        None
    }
}

/// Env is read when the agent spawns. Credentials refreshed through
/// files on every prompt are left out, so only a real change, such as a new setting, respawns.
fn env_changed(
    started: Option<&serde_json::Value>,
    session_meta: Option<&serde_json::Value>,
) -> bool {
    super::connection::meta_stable_env(session_meta).is_some_and(|env| Some(&env) != started)
}

/// Whether `declared` names different MCP servers than the agent was started with.
/// Headers carry per-turn credentials, so they never count as a change, and an
/// empty declaration means the caller declared nothing.
fn mcp_declaration_changed(started: &[serde_json::Value], declared: &[serde_json::Value]) -> bool {
    let identity = |servers: &[serde_json::Value]| -> Vec<serde_json::Value> {
        servers
            .iter()
            .map(|server| {
                let mut server = server.clone();
                if let Some(fields) = server.as_object_mut() {
                    fields.remove("headers");
                }
                server
            })
            .collect()
    };
    !declared.is_empty() && identity(started) != identity(declared)
}

fn get_or_insert_gate(map: &mut HashMap<String, Arc<Mutex<()>>>, key: &str) -> Arc<Mutex<()>> {
    map.entry(key.to_string())
        .or_insert_with(|| Arc::new(Mutex::new(())))
        .clone()
}

/// Returns true when a session must be skipped by the pool-full eviction scan
/// because it still has a turn in flight.
///
/// A missing activity handle means the session predates the handle map or was
/// already torn down; treat it as evictable, matching the pre-existing behaviour
/// for entries the scan cannot inspect.
fn candidate_in_flight(activity: Option<&SessionActivity>) -> bool {
    activity.is_some_and(|a| a.in_flight())
}

/// Returns true when a session should be treated as stale during idle cleanup.
///
/// `agent_turn_live` covers an agent-initiated turn that is relaying or parked on a
/// permission decision: it holds no mutex and leaves `last_active` frozen at the
/// last client prompt, so age alone would reap it mid-turn.
fn classify_idle(
    last_active: Instant,
    alive: bool,
    cutoff: Instant,
    agent_turn_live: bool,
) -> bool {
    !alive || (last_active < cutoff && !agent_turn_live)
}

/// Default cleanup sweep interval in seconds.
const DEFAULT_CLEANUP_SWEEP_SECS: u64 = 60;
/// Floor for the cleanup sweep interval when a short `idle_hibernate_secs` is
/// configured, preventing busy-loop wakeups.
const MIN_CLEANUP_SWEEP_SECS: u64 = 5;

/// Compute the periodic cleanup/reaper cadence for the configured proactive
/// hibernation window. Keeps the existing 60s cadence by default and scales
/// down smoothly (never below 5s) for shorter hibernation windows.
pub fn cleanup_sweep_interval(idle_hibernate_secs: Option<u64>) -> std::time::Duration {
    let secs = match idle_hibernate_secs.filter(|&s| s > 0) {
        Some(hibernate_secs) => {
            (hibernate_secs / 2).clamp(MIN_CLEANUP_SWEEP_SECS, DEFAULT_CLEANUP_SWEEP_SECS)
        }
        None => DEFAULT_CLEANUP_SWEEP_SECS,
    };
    std::time::Duration::from_secs(secs)
}

/// Returns true when a live, idle, resumable session has been inactive past the
/// proactive hibernation cutoff and can be hibernated for later `session/load`.
///
/// Dead connections (`!alive`) are excluded so they continue through the normal
/// `cleanup_idle` path. Sessions with an in-flight turn, live agent-initiated
/// turn (relaying / permission wait / active background work), or without a
/// resumable ACP session ID are never hibernated.
fn classify_hibernate(
    last_active: Instant,
    alive: bool,
    cutoff: Instant,
    in_flight: bool,
    agent_turn_live: bool,
    has_resumable_session_id: bool,
) -> bool {
    alive && !in_flight && !agent_turn_live && has_resumable_session_id && last_active < cutoff
}

/// Emit the proactive hibernation info log with both session credentials redacted.
fn info_hibernating_session(key: &str, session_id: &str, idle_hibernate_secs: u64) {
    info!(
        thread_id = %crate::redact::redact_session_ids(key),
        session_id = %crate::redact::redact_session_ids(session_id),
        idle_hibernate_secs,
        "proactively hibernating idle session for session/load resume"
    );
}

/// Returns true when a locked, in-flight session has exceeded the hung threshold.
fn classify_hung(
    in_flight: bool,
    last_active_age: std::time::Duration,
    threshold: std::time::Duration,
    permission_wait_age: Option<std::time::Duration>,
) -> bool {
    in_flight
        && last_active_age > threshold
        && permission_wait_age.is_none_or(|age| age > threshold)
}

/// How long a turn may take to end after Stop before its agent counts as hung: one that ignores
/// `session/cancel` would otherwise work on, with whatever it started, until its turn ends.
const STOP_GRACE_SECS: u64 = 30;

/// True when Stop came after the turn began and the turn is still going once the grace is over.
/// `turn_age` is the time since the last client prompt, which a later turn resets.
fn stop_ignored(stopped: Option<std::time::Instant>, turn_age: std::time::Duration) -> bool {
    stopped.is_some_and(|at| {
        let since = at.elapsed();
        since > std::time::Duration::from_secs(STOP_GRACE_SECS) && since < turn_age
    })
}

/// Decide whether a locked, in-flight session should be force-evicted by
/// `cleanup_idle`. Open human approvals protect a live turn from hung eviction,
/// while an explicit `Stop` ignored past the stop grace still overrides.
fn classify_hung_or_stop_ignored(
    in_flight: bool,
    has_pending_approval: bool,
    turn_age: std::time::Duration,
    hung_threshold: std::time::Duration,
    permission_wait_age: Option<std::time::Duration>,
    stopped: Option<std::time::Instant>,
) -> Option<&'static str> {
    let hung_turn = !has_pending_approval
        && classify_hung(in_flight, turn_age, hung_threshold, permission_wait_age);
    let ignored_stop = in_flight && stop_ignored(stopped, turn_age);
    if hung_turn {
        Some("hung")
    } else if ignored_stop {
        Some("stop ignored")
    } else {
        None
    }
}

/// Emit the force-evict warning with **both** ids redacted.
///
/// `key` is a pool key `<platform>:<channel_id>` (`acp_<uuid>`) and `session_id` is `sess_<uuid>`;
/// either resumes the session, so both are credentials. Extracted from the loop in `cleanup_idle`
/// so the redaction can be exercised by a test for real — R1 redacted the sites it enumerated and
/// this force-evict site was outside that list, logging both ids raw.
fn warn_force_evicting_hung(
    key: &str,
    session_id: Option<&str>,
    age_secs: u64,
    threshold_secs: u64,
    reason: &str,
) {
    warn!(
        thread_id = %crate::redact::redact_session_ids(key),
        session_id = %session_id.map(crate::redact::redact_session_ids).unwrap_or_default(),
        age_secs,
        threshold_secs,
        reason,
        "force-evicting hung session"
    );
}

/// Seconds of lock-free silence after which a session is no longer treated as
/// relaying an agent-initiated turn.
///
/// An agent-initiated turn (a scheduled wakeup, a post-turn write-back) streams
/// through the idle subscriber installed by `prompt_done`. Nobody holds the
/// connection mutex while it does, `prompt_in_flight` is false (it is cleared by
/// `prompt_done` itself, and `cleanup_idle` re-clears it whenever the mutex is
/// free), and `last_active` only advances on client prompts — so such a session
/// sorts as the *oldest* and is the first thing the eviction scan picks. The
/// relay stamps `SessionActivity::mark_agent_relay` for every update it
/// forwards, which is the only honest signal available without the mutex.
pub(crate) const AGENT_RELAY_GRACE_SECS: u64 = 120;

/// True while the relay stamp is fresh enough that an agent-initiated turn is
/// still streaming through the idle subscriber.
///
/// Shared with `SessionActivity::wait_phase()`, which must apply the same
/// grace period so a session doesn't report `agent_relay` forever after its
/// last forwarded update.
pub(crate) fn relay_is_streaming(relay_age: std::time::Duration, grace: std::time::Duration) -> bool {
    relay_age < grace
}

/// Returns true when a session must be skipped by the pool-full eviction scan and the idle sweep
/// because its agent-initiated relay is still forwarding updates.
fn candidate_relaying(activity: Option<&SessionActivity>, grace: std::time::Duration) -> bool {
    activity.is_some_and(|a| {
        a.agent_relay_age()
            .is_some_and(|age| relay_is_streaming(age, grace))
    })
}

/// Returns true when a session must be skipped because its agent-initiated
/// relay is parked on a permission decision.
///
/// Bounded by the same threshold `cleanup_idle` uses for hung sessions: a
/// decision nobody ever makes must not pin a pool slot forever, and that path
/// cannot reclaim this one (the relay holds no mutex and sets no in-flight
/// flag, so `classify_hung` never sees it).
fn candidate_awaiting_permission(
    activity: Option<&SessionActivity>,
    hung_threshold: std::time::Duration,
) -> bool {
    activity.is_some_and(|a| {
        a.agent_permission_wait_age()
            .is_some_and(|age| age < hung_threshold)
    })
}

/// Returns true when `candidate_last_active` is a better eviction target than `current_oldest`.
fn better_candidate(current_oldest: Option<Instant>, candidate_last_active: Instant) -> bool {
    match current_oldest {
        Some(oldest) => candidate_last_active < oldest,
        None => true,
    }
}

/// Prepare facade browser capabilities for one session: write the agent's facade MCP entry, and
/// mint its session token **only if that write succeeded**.
///
/// The token is useless without the config. The file carries
/// `Authorization: Bearer ${OPENAB_SESSION_TOKEN}`, and it is the artifact the OPERATOR wires in
/// — since D-15 openab writes only `.openab/mcp-facade.json`, which no agent reads on its own, so
/// the import or `--mcp-config` flag is what actually points the agent at the facade. The ordering
/// still holds for a narrower reason: if openab cannot even author that file, the session has no
/// path to the facade it could be wired to, and minting regardless would register a live
/// credential for a session that cannot use it and leave it valid until eviction, while the
/// failure showed up only as a warning. Returning `None` keeps the session running without
/// browser capabilities, which is the honest description of what actually happened.
async fn setup_facade_session(
    workdir: &str,
    facade_url: &str,
    channel_id: &str,
    registrar: &Arc<dyn crate::acp_mcp::SessionTokenRegistrar>,
) -> Option<String> {
    match crate::acp_mcp::write_facade_mcp_config(workdir, facade_url).await {
        Ok(()) => Some(registrar.mint(channel_id)),
        Err(e) => {
            tracing::error!(
                workdir, error = %e,
                "facade mcp config write failed — starting this session WITHOUT browser \
                 capabilities and not minting a session token that could never be presented"
            );
            None
        }
    }
}

/// Remove every non-`active` pool entry for `key`.
///
/// The single implementation for both hung eviction and [`SessionPool::reset_session`]; the latter
/// removes `active` itself and then calls this. It used to be a second copy of the same list, which
/// is how the two could drift — and the line most likely to be lost from a copy is the one below
/// about the creating gate, because it says *not* to remove something.
///
/// Hung eviction must NOT leave the session resumable: the old streaming task still holds an Arc
/// clone of the connection, so the agent process may be alive and mid-turn. If the session id
/// stayed in `suspended`/`persisted`, the next message would `session/load` the same session while
/// the old process still owns an in-flight turn.
/// Forgets a thread's live connection state and records its suspended session id
/// alongside its `loadSession` capability (`resumable`) for runtime and
/// post-restart recovery. Keeps `thread_map.json` flat while mirroring
/// capability into `thread_resumable.json`.
fn suspend_entry(state: &mut PoolState, thread_id: &str, sid: &str, resumable: Option<bool>) {
    state.cancel_handles.remove(thread_id);
    state.steering_handles.remove(thread_id);
    state.activity.remove(thread_id);
    state.pgids.remove(thread_id);
    state.teardown_handles.remove(thread_id);
    state.suspended_dead_rebuild.remove(thread_id);
    state
        .persisted
        .insert(thread_id.to_string(), sid.to_string());
    match resumable {
        Some(flag) => {
            state
                .persisted_resumable
                .insert(thread_id.to_string(), flag);
        }
        None => {
            state.persisted_resumable.remove(thread_id);
        }
    }
    state
        .suspended
        .insert(thread_id.to_string(), sid.to_string());
}

fn purge_session_entries(state: &mut PoolState, key: &str) {
    state.admission_permits.remove(key);
    state.cancel_handles.remove(key);
    state.steering_handles.remove(key);
    state.activity.remove(key);
    state.pgids.remove(key);
    state.teardown_handles.remove(key);
    state.suspended.remove(key);
    state.suspended_dead_rebuild.remove(key);
    state.unpersisted_active.remove(key);
    state.unpersisted_meta_sids.remove(key);
    state.unclaimed_fresh_sids.remove(key);
    state.persisted.remove(key);
    state.persisted_resumable.remove(key);
    if state
        .hibernating
        .get(key)
        .is_some_and(|rx| *rx.borrow() != TeardownStatus::InProgress)
    {
        state.hibernating.remove(key);
    }
    state.stopped_at.remove(key);
    state.stop_began.remove(key);
    // Do NOT remove the creating gate: it is concurrency control, not session
    // state. Removing it while a holder still owns the old gate Arc would let
    // a concurrent get_or_create mint a fresh gate and run two creations for
    // the same key.
    state.session_workdirs.remove(key);
    state.persisted_workdirs.remove(key);
    state.session_mcp_servers.remove(key);
    state.session_meta.remove(key);
    let epoch = state.reset_epochs.entry(key.to_string()).or_insert(0);
    *epoch = epoch.wrapping_add(1);
}

/// ACP's "resource not found" (`-32002`): what claude-agent-acp answers a
/// `session/load` with for a conversation it never persisted.
pub(crate) const ACP_RESOURCE_NOT_FOUND: i64 = -32002;

/// The agent does not hold this session, whether a prompt, a setting or a `session/load` asked.
/// ACP says "resource not found"; claude-agent-acp throws a plain "Session not found", which the
/// ACP SDK relays as an internal error; codex-acp names the session in its own wording.
pub(crate) fn session_lost(err: &JsonRpcError) -> bool {
    if err.code == ACP_RESOURCE_NOT_FOUND
        || (err.code == -32603 && err.data_message().as_deref() == Some("Session not found"))
    {
        return true;
    }
    let text = load_error_text(err);
    // The rollout phrase is unambiguous, whatever code codex-acp relays it under.
    text.contains(CODEX_MISSING_THREAD_PHRASE)
        // -32602 is also what an agent says about a genuinely malformed request, so there the
        // wording itself has to name the session.
        || (err.code == INVALID_PARAMS
            && SESSION_GONE_PHRASES.iter().any(|phrase| text.contains(phrase)))
}

/// JSON-RPC "invalid params" (`-32602`), which codex-acp also uses for `Unknown session: <id>`.
const INVALID_PARAMS: i64 = -32602;

/// codex's app-server, relayed by codex-acp as an internal error, when it has no rollout
/// (transcript) for the thread it was asked to resume.
const CODEX_MISSING_THREAD_PHRASE: &str = "no rollout found";

/// Wording an agent uses when the session it was asked about does not exist. Matched
/// case-insensitively against the error's message and its `data` detail, because the phrasing is
/// the agent's own; only the stable part of each known phrase is listed.
const SESSION_GONE_PHRASES: &[&str] = &[
    // codex-acp, as invalid params.
    "unknown session",
    "session not found",
    "no such session",
    "session does not exist",
    // claude-agent-acp's CLI, before the adapter maps it to -32002.
    "no conversation found",
];

/// An agent error's own wording, lowercased: the JSON-RPC message plus the detail it carries in
/// `error.data` (codex-acp reports its app-server error there).
fn load_error_text(err: &JsonRpcError) -> String {
    let mut text = err.message.to_lowercase();
    if let Some(detail) = err.data_message() {
        text.push(' ');
        text.push_str(&detail.to_lowercase());
    }
    text
}

/// Escalating kill for a hung agent's process group: wait 10s after the
/// session/cancel attempt, SIGTERM, wait 2s, SIGKILL. Mirrors
/// `AcpConnection::kill_process_group`, which cannot run here because the
/// hung task never drops its connection Arc. `still_needed` is checked after the first wait: a
/// connection dropped meanwhile has already killed and reaped its group, whose pgid may be reused.
async fn kill_pgid_after_grace(pgid: Option<i32>, still_needed: impl Fn() -> bool) {
    let Some(pgid) = pgid.filter(|p| *p > 0) else {
        return;
    };
    tokio::time::sleep(std::time::Duration::from_secs(10)).await;
    if !still_needed() {
        return;
    }
    #[cfg(unix)]
    {
        unsafe {
            libc::kill(-pgid, libc::SIGTERM);
        }
        tokio::time::sleep(std::time::Duration::from_secs(2)).await;
        unsafe {
            libc::kill(-pgid, libc::SIGKILL);
        }
    }
    #[cfg(not(unix))]
    crate::acp::connection::kill_process_group(pgid);
}

/// Grace-delayed escalation using the connection's shared [`ProcessTeardownHandle`]
/// (Windows Job Object or Unix process group), falling back to `kill_pgid_after_grace`
/// only when no shared handle is available.
async fn kill_teardown_after_grace(
    teardown: Option<ProcessTeardownHandle>,
    pgid: Option<i32>,
    still_needed: impl Fn() -> bool,
) {
    if let Some(teardown) = teardown {
        tokio::time::sleep(std::time::Duration::from_secs(10)).await;
        if !still_needed() {
            return;
        }
        teardown.terminate_detached();
    } else {
        kill_pgid_after_grace(pgid, still_needed).await;
    }
}

/// Remove a hung session from all pool maps. Returns the removed connection
/// handle if the exact connection captured at classification time was still
/// registered so the caller can drop it outside `state.write()`; when a fresh
/// replacement exists for the key, nothing is touched.
fn apply_hung_eviction(
    state: &mut PoolState,
    key: &str,
    expected: &Arc<Mutex<AcpConnection>>,
) -> Option<Arc<Mutex<AcpConnection>>> {
    let removed = remove_if_same_handle(&mut state.active, key, expected)?;
    purge_session_entries(state, key);
    Some(removed)
}

/// Record `token` as the facade token for `key`, revoking whatever token it supersedes.
///
/// A superseded token belongs to a predecessor connection under the same key. Its `AcpConnection`
/// DropGuard normally revokes it, but if that predecessor is hung (a stuck streaming task still
/// holds an Arc) the guard never fires — so revoking the superseded token here is what stops it
/// staying valid for the channel after a successor takes over (F3). Revocation is by exact token
/// and idempotent, so overlapping with the guard on a clean replacement is harmless.
fn install_facade_token(
    state: &mut PoolState,
    key: &str,
    token: String,
    registrar: Option<&Arc<dyn crate::acp_mcp::SessionTokenRegistrar>>,
) {
    if let Some(superseded) = state.facade_tokens.insert(key.to_string(), token) {
        if let Some(registrar) = registrar {
            registrar.revoke(&superseded);
        }
    }
}

/// Revoke and forget the facade token recorded for `key`, if any.
///
/// Called from every path that removes a connection from `active` (hung eviction, idle eviction,
/// reset, suspend). On the clean paths the connection also drops and its guard revokes the same
/// token — idempotent — but the hung path is the one that needs this: the guard cannot fire while
/// the hung task holds an Arc, so without a synchronous revoke here the token outlives the eviction
/// and `AcpTunnelSource` (channel-only authorization) would let the hung predecessor reach a
/// successor's tunnel (F3). `purge_session_entries` deliberately does NOT touch `facade_tokens`, so
/// this can run *after* `apply_hung_eviction` and still find the token to revoke.
fn revoke_facade_token_for_key(
    state: &mut PoolState,
    key: &str,
    registrar: Option<&Arc<dyn crate::acp_mcp::SessionTokenRegistrar>>,
) {
    if let Some(token) = state.facade_tokens.remove(key) {
        if let Some(registrar) = registrar {
            registrar.revoke(&token);
        }
    }
}

/// Write a `session/cancel` notification straight to the agent's stdin.
///
/// Uses the lock-free cancel handle rather than the connection mutex, so it works
/// even while a turn is streaming (which holds that mutex).
async fn send_session_cancel(
    stdin: &Arc<tokio::sync::Mutex<tokio::process::ChildStdin>>,
    session_id: &str,
) -> Result<()> {
    let data = serde_json::to_string(&serde_json::json!({
        "jsonrpc": "2.0",
        "method": "session/cancel",
        "params": {"sessionId": session_id}
    }))?;
    use tokio::io::AsyncWriteExt;
    let mut w = stdin.lock().await;
    w.write_all(data.as_bytes()).await?;
    w.write_all(b"\n").await?;
    w.flush().await?;
    Ok(())
}

impl SessionPool {
    /// Read without taking the per-session mutex held throughout a prompt.
    /// This neither loads a session nor claims its output/permission routes.
    pub async fn execution_session_keys(&self) -> Vec<String> {
        let state = self.state.read().await;
        let mut keys: Vec<_> = state
            .activity
            .keys()
            .chain(state.creating.keys())
            .cloned()
            .collect();
        keys.sort();
        keys.dedup();
        keys
    }

    pub async fn steer_session(
        &self,
        thread_id: &str,
        prompt: serde_json::Value,
    ) -> Result<serde_json::Value, (i32, String)> {
        self.steer_session_checked(thread_id, prompt, || true).await
    }

    pub async fn steer_session_checked<F>(
        &self,
        thread_id: &str,
        prompt: serde_json::Value,
        still_valid: F,
    ) -> Result<serde_json::Value, (i32, String)>
    where
        F: Fn() -> bool,
    {
        let Some(handle) = self
            .state
            .read()
            .await
            .steering_handles
            .get(thread_id)
            .cloned()
        else {
            return Ok(serde_json::json!({
                "outcome": "refused",
                "preDeliveryRefusal": true,
                "reason": "This session does not support native steering",
            }));
        };
        if !still_valid() {
            return Ok(serde_json::json!({
                "outcome": "refused",
                "preDeliveryRefusal": true,
                "reason": "execution_mismatch",
            }));
        }
        handle.steer_checked(prompt, still_valid).await
    }

    /// Swaps a session's credentials mid-turn: the files the live agent reads,
    /// and the stored meta a respawn rewrites them from. Applies only while the
    /// session still holds `expected`, so a late refresh never replaces the
    /// credentials a later prompt installed.
    pub async fn refresh_session_credentials(
        &self,
        thread_id: &str,
        expected: &serde_json::Value,
        credentials: serde_json::Value,
    ) -> Result<()> {
        // The per-session lock orders all writes to this credentials directory without
        // making unrelated state probes wait for the filesystem.
        let lock = self.credentials_lock(thread_id);
        let guard = lock.lock_owned().await;
        let (previous, next) = {
            let mut state = self.state.write().await;
            let meta = state
                .session_meta
                .get_mut(thread_id)
                .filter(|meta| meta.is_object())
                .ok_or_else(|| anyhow!("No session to refresh"))?;
            if &meta[SESSION_CREDENTIALS_META_KEY] != expected {
                return Err(anyhow!("Session credentials changed since this refresh"));
            }
            let previous = meta.clone();
            let mut next = previous.clone();
            next[SESSION_CREDENTIALS_META_KEY] = credentials;
            *meta = next.clone();
            (previous, next)
        };
        // The detached task finishes the write and any rollback even if its caller is
        // cancelled. The owned per-session guard remains held until both complete.
        let state = Arc::clone(&self.state);
        let root = self.credentials_root.clone();
        let thread_id = thread_id.to_string();
        tokio::spawn(async move {
            let (result, _guard) =
                Self::write_credentials(root, thread_id.clone(), Some(next.clone()), guard).await;
            match result {
                Ok(_) => Ok(()),
                Err(error) => {
                    let mut state = state.write().await;
                    if let Some(meta) = state.session_meta.get_mut(&thread_id) {
                        if *meta == next {
                            *meta = previous;
                        }
                    }
                    Err(error.into())
                }
            }
        })
        .await
        .map_err(anyhow::Error::from)?
    }

    /// Takes the changed standing instructions the session's latest prompt carries, so a
    /// later prompt that brings no session meta, or a restore, cannot deliver them again.
    pub async fn take_instructions_update(&self, thread_id: &str) -> Option<String> {
        let mut state = self.state.write().await;
        let meta = state.session_meta.get_mut(thread_id)?.as_object_mut()?;
        let update = meta.remove(super::connection::INSTRUCTIONS_UPDATE_META_KEY)?;
        update.as_str().map(str::to_owned)
    }

    /// Restores a previously taken `instructionsUpdate` when the prompt fails
    /// before reaching the agent, unless a newer prompt already installed one.
    pub async fn restore_instructions_update(&self, thread_id: &str, update: String) {
        let mut state = self.state.write().await;
        let entry = state
            .session_meta
            .entry(thread_id.to_string())
            .or_insert_with(|| serde_json::Value::Object(serde_json::Map::new()));
        if let Some(meta) = entry.as_object_mut() {
            meta.entry(super::connection::INSTRUCTIONS_UPDATE_META_KEY.to_string())
                .or_insert(serde_json::Value::String(update));
        }
    }

    pub async fn execution_snapshot(&self, thread_id: &str) -> serde_json::Value {
        let state = self.state.read().await;
        let loading = state
            .creating
            .get(thread_id)
            .is_some_and(|gate| gate.try_lock().is_err());
        match state.activity.get(thread_id) {
            Some(activity) => {
                let mut snapshot = activity.execution.snapshot();
                snapshot["steeringSupported"] =
                    serde_json::json!(state.steering_handles.contains_key(thread_id));
                snapshot["activityPhase"] = activity.wait_phase();
                if loading && !activity.in_flight() {
                    snapshot["operation"] = serde_json::json!("loading");
                }
                snapshot
            }
            None if loading => serde_json::json!({"state": "unknown", "operation": "loading"}),
            None => serde_json::json!({"state": "dormant"}),
        }
    }

    fn load_initial_pool_state(
        mapping_path: &Path,
        meta_path: &Path,
    ) -> (PoolState, Arc<OrderedFile>) {
        let (mut suspended, mut persisted_resumable, mut pending_rollback) =
            Self::load_persisted_state_with_status(mapping_path);
        let (session_workdirs, persisted_workdirs, unclaimed_fresh_sids) = if pending_rollback
            .is_none()
        {
            let reconcile_res = reconcile_pending_meta_resets_blocking(mapping_path)
                .and_then(|()| reconcile_pending_fresh_markers_blocking(mapping_path));
            let load_res = reconcile_res.and_then(|()| {
                let (sw, pw) = load_session_workdirs_tolerant(meta_path, &suspended)?;
                let fresh = load_fresh_markers_tolerant(mapping_path, &suspended)?;
                Ok((sw, pw, fresh))
            });
            match load_res {
                Ok((sw, pw, fresh)) => (
                    sw,
                    pw,
                    fresh.into_iter().map(|(k, sid)| (k, Some(sid))).collect(),
                ),
                Err(error) => {
                    warn!(
                        path = %meta_path.display(),
                        %error,
                        "failed to reconcile pending metadata or fresh journals at startup; blocking writes until reconciled"
                    );
                    suspended.clear();
                    persisted_resumable.clear();
                    pending_rollback = Some(PendingRollbackState::CorruptOrUnreadable);
                    (HashMap::new(), HashMap::new(), HashMap::new())
                }
            }
        } else {
            let (sw, pw) = load_session_workdirs_strict(meta_path, &suspended).unwrap_or_default();
            let fresh = load_fresh_markers_strict(mapping_path, &suspended)
                .unwrap_or_default()
                .into_iter()
                .map(|(k, sid)| (k, Some(sid)))
                .collect();
            (sw, pw, fresh)
        };
        let mapping_order = Arc::new(OrderedFile::default());
        if let Some(pending) = pending_rollback {
            *mapping_order
                .pending_rollback
                .lock()
                .unwrap_or_else(|e| e.into_inner()) = Some(pending);
        }
        let state = PoolState {
            active: HashMap::new(),
            admission_permits: HashMap::new(),
            cancel_handles: HashMap::new(),
            steering_handles: HashMap::new(),
            facade_tokens: HashMap::new(),
            activity: HashMap::new(),
            pgids: HashMap::new(),
            teardown_handles: HashMap::new(),
            persisted: suspended.clone(),
            persisted_resumable,
            suspended,
            suspended_dead_rebuild: std::collections::HashSet::new(),
            unpersisted_active: HashMap::new(),
            unpersisted_meta_sids: HashMap::new(),
            unclaimed_fresh_sids,
            hibernating: HashMap::new(),
            creating: HashMap::new(),
            stopped_at: HashMap::new(),
            stop_began: HashMap::new(),
            session_workdirs,
            persisted_workdirs,
            session_mcp_servers: HashMap::new(),
            session_meta: HashMap::new(),
            reset_epochs: HashMap::new(),
        };
        (state, mapping_order)
    }

    pub fn new(
        config: AgentConfig,
        max_sessions: usize,
        hung_threshold_secs: u64,
        default_config_options: HashMap<String, String>,
    ) -> Self {
        let openab_dir = std::env::var("HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("/tmp"))
            .join(".openab");
        let _ = std::fs::create_dir_all(&openab_dir);
        let mapping_path = openab_dir.join("thread_map.json");
        let meta_path = openab_dir.join("session_meta.json");
        let credentials_root = openab_dir.join("credentials");
        let (initial_state, mapping_order) =
            Self::load_initial_pool_state(&mapping_path, &meta_path);
        Self {
            state: Arc::new(RwLock::new(initial_state)),
            config,
            max_sessions,
            admission: Arc::new(Semaphore::new(max_sessions)),
            hung_threshold_secs,
            idle_hibernate_secs: None,
            hibernation_paused: AtomicBool::new(false),
            shutting_down: AtomicBool::new(false),
            mapping_path,
            meta_path,
            mapping_order,
            mapping_persist_mu: Arc::new(tokio::sync::Mutex::new(())),
            meta_order: Arc::new(OrderedFile::default()),
            credentials_root,
            credentials_locks: std::sync::Mutex::new(HashMap::new()),
            default_config_options,
            session_registrar: None,
            facade_url: None,
            spare: None,
        }
    }

    /// Configure proactive idle hibernation threshold in seconds.
    /// `None` or `Some(0)` disables proactive hibernation.
    pub fn with_idle_hibernate_secs(mut self, idle_hibernate_secs: Option<u64>) -> Self {
        self.idle_hibernate_secs = idle_hibernate_secs.filter(|&secs| secs > 0);
        self
    }

    /// Pause or resume proactive hibernation, as the connected server asks.
    pub fn set_hibernation_paused(&self, paused: bool) {
        self.hibernation_paused.store(paused, Ordering::Release);
    }

    /// Configured proactive idle hibernation threshold in seconds, if enabled.
    pub fn idle_hibernate_secs(&self) -> Option<u64> {
        self.idle_hibernate_secs
    }

    /// `[pool] prewarm`: keep one initialized agent ready and give it to the next new or
    /// restored session, instead of starting one while the user waits.
    pub fn with_prewarm(mut self, prewarm: bool) -> Self {
        if !prewarm {
            return self;
        }
        let mut env = self.config.env.clone();
        env.insert("NUPHOS_PREWARM".to_string(), "1".to_string());
        let spare = Arc::new(Spare {
            slot: Mutex::new(None),
            command: self.config.command.clone(),
            args: self.config.args.clone(),
            working_dir: self.config.working_dir.clone(),
            env,
            inherit_env: self.config.inherit_env.clone(),
        });
        spare.refill();
        self.spare = Some(spare);
        self
    }

    /// Wire the facade session-token registrar + facade URL, set by the root
    /// when `[mcp]` is running. With both present the pool does its half: mints
    /// one token per session, injects it as `OPENAB_SESSION_TOKEN` in the agent
    /// process env, and writes the static facade MCP entry once per workdir.
    ///
    /// That is necessary but NOT sufficient for browser capabilities to route
    /// through the facade. The operator must still put the written entry in front
    /// of the agent, and a `type:acp` server must actually attach over `/acp` —
    /// admission is that transport auth, not a config allowlist (D-29 removed
    /// `[[mcp.acp_servers]]`, reversing D-20).
    pub fn with_facade_sessions(
        mut self,
        registrar: Option<Arc<dyn crate::acp_mcp::SessionTokenRegistrar>>,
        facade_url: Option<String>,
    ) -> Self {
        self.session_registrar = registrar;
        self.facade_url = facade_url;
        self
    }

    fn load_mapping(path: &Path) -> HashMap<String, String> {
        match std::fs::read_to_string(path) {
            Ok(data) => serde_json::from_str(&data).unwrap_or_else(|e| {
                warn!(path = %path.display(), error = %e, "corrupt mapping file, starting fresh");
                HashMap::new()
            }),
            Err(_) => HashMap::new(),
        }
    }

    fn load_resumable_mapping(path: &Path) -> HashMap<String, PersistedResumabilityEntry> {
        match std::fs::read_to_string(path) {
            Ok(data) => serde_json::from_str(&data).unwrap_or_else(|e| {
                warn!(path = %path.display(), error = %e, "corrupt resumable sidecar, treating entries as unknown");
                HashMap::new()
            }),
            Err(_) => HashMap::new(),
        }
    }

    fn load_persisted_state_with_status(
        mapping_path: &Path,
    ) -> (
        HashMap<String, String>,
        HashMap<String, bool>,
        Option<PendingRollbackState>,
    ) {
        let (suspended, pending) = match load_map_reconciling_rollback(mapping_path) {
            RollbackLoadResult::UseActiveMap => (Self::load_mapping(mapping_path), None),
            RollbackLoadResult::UseRecoveredMap { map, pending } => {
                (map, pending.map(|boxed| *boxed))
            }
            RollbackLoadResult::BlockedCorruptOrUnreadable => {
                return (
                    HashMap::new(),
                    HashMap::new(),
                    Some(PendingRollbackState::CorruptOrUnreadable),
                );
            }
        };
        let sidecar = Self::load_resumable_mapping(&resumable_path_for(mapping_path));
        let resumable = sidecar
            .into_iter()
            .filter_map(|(k, entry)| {
                (suspended.get(&k) == Some(&entry.session_id)).then_some((k, entry.resumable))
            })
            .collect();
        (suspended, resumable, pending)
    }

    #[cfg(test)]
    fn load_persisted_state(
        mapping_path: &Path,
    ) -> (HashMap<String, String>, HashMap<String, bool>) {
        let (suspended, resumable, _) = Self::load_persisted_state_with_status(mapping_path);
        (suspended, resumable)
    }

    fn credentials_lock(&self, thread_id: &str) -> Arc<Mutex<()>> {
        let mut locks = self
            .credentials_locks
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        locks.retain(|_, lock| lock.strong_count() > 0);
        if let Some(lock) = locks.get(thread_id).and_then(std::sync::Weak::upgrade) {
            return lock;
        }
        let lock = Arc::new(Mutex::new(()));
        locks.insert(thread_id.to_string(), Arc::downgrade(&lock));
        lock
    }

    async fn write_credentials(
        root: PathBuf,
        thread_id: String,
        meta: Option<serde_json::Value>,
        guard: tokio::sync::OwnedMutexGuard<()>,
    ) -> (
        std::io::Result<Option<PathBuf>>,
        Option<tokio::sync::OwnedMutexGuard<()>>,
    ) {
        match tokio::task::spawn_blocking(move || {
            let result = try_write_session_credentials(&root, &thread_id, meta.as_ref());
            (result, guard)
        })
        .await
        {
            Ok((result, guard)) => (result, Some(guard)),
            Err(error) => (Err(std::io::Error::other(error)), None),
        }
    }

    #[cfg(test)]
    fn snapshot_mapping(&self, persisted: &HashMap<String, String>) -> PersistedMappingSnapshot {
        let (seq, map) = self.mapping_order.snapshot(persisted.clone());
        (seq, map, None)
    }

    fn build_mapping_snapshot(
        order: &OrderedFile,
        persisted: HashMap<String, String>,
        persisted_resumable: &HashMap<String, bool>,
    ) -> PersistedMappingSnapshot {
        let (seq, persisted) = order.snapshot(persisted);
        let resumable = persisted
            .iter()
            .filter_map(|(k, sid)| {
                persisted_resumable.get(k).map(|&resumable| {
                    (
                        k.clone(),
                        PersistedResumabilityEntry {
                            session_id: sid.clone(),
                            resumable,
                        },
                    )
                })
            })
            .collect();
        (seq, persisted, Some(resumable))
    }

    fn snapshot_mapping_parts(
        &self,
        persisted: HashMap<String, String>,
        persisted_resumable: &HashMap<String, bool>,
    ) -> PersistedMappingSnapshot {
        Self::build_mapping_snapshot(&self.mapping_order, persisted, persisted_resumable)
    }

    fn build_filtered_mapping_snapshot(
        order: &OrderedFile,
        state: &PoolState,
    ) -> PersistedMappingSnapshot {
        let mut persisted = state.persisted.clone();
        let mut persisted_resumable = state.persisted_resumable.clone();
        persisted.retain(|k, sid| {
            let sid_lacks_confirmed_meta = state.unpersisted_meta_sids.get(k)
                == Some(&Some(sid.clone()))
                && state
                    .persisted_workdirs
                    .get(k)
                    .and_then(|(confirmed_sid, _)| confirmed_sid.as_ref())
                    != Some(sid);
            if sid_lacks_confirmed_meta {
                persisted_resumable.remove(k);
            }
            !sid_lacks_confirmed_meta
        });
        Self::build_mapping_snapshot(order, persisted, &persisted_resumable)
    }

    fn snapshot_mapping_state(&self, state: &PoolState) -> PersistedMappingSnapshot {
        Self::build_filtered_mapping_snapshot(&self.mapping_order, state)
    }

    fn needs_same_sid_capability_transition(
        &self,
        state: &PoolState,
        thread_id: &str,
        sid: &str,
        next_resumable: bool,
    ) -> bool {
        let same_sid = state.persisted.get(thread_id).map(String::as_str) == Some(sid)
            || state.suspended.get(thread_id).map(String::as_str) == Some(sid);
        let capability_changed = state
            .persisted_resumable
            .get(thread_id)
            .is_some_and(|&prev| prev != next_resumable);
        same_sid && capability_changed
    }

    /// Returns a mapping snapshot when `thread_id` keeps the same persisted or
    /// suspended `sid` while changing its recorded `loadSession` capability
    /// (`false -> true` or `true -> false`). Callers persist this BEFORE
    /// committing the state transition so a stale conflicting sidecar flag
    /// cannot survive on disk.
    fn same_sid_capability_transition_snapshot(
        &self,
        state: &PoolState,
        thread_id: &str,
        sid: &str,
        next_resumable: bool,
    ) -> Option<PersistedMappingSnapshot> {
        if !self.needs_same_sid_capability_transition(state, thread_id, sid, next_resumable) {
            return None;
        }
        let mut persisted = state.persisted.clone();
        persisted.insert(thread_id.to_string(), sid.to_string());
        let mut resumable_map = state.persisted_resumable.clone();
        resumable_map.insert(thread_id.to_string(), next_resumable);
        Some(self.snapshot_mapping_parts(persisted, &resumable_map))
    }

    fn snapshot_meta(
        &self,
        state: &PoolState,
        override_entry: Option<(&str, Option<&str>, Option<&str>)>,
    ) -> WorkdirMetaSnapshot {
        self.meta_order
            .snapshot(build_persisted_workdir_map(state, override_entry))
    }

    async fn write_snapshot(
        path: PathBuf,
        order: Arc<OrderedFile>,
        (seq, snapshot): WorkdirMetaSnapshot,
    ) -> std::io::Result<()> {
        let task = tokio::task::spawn_blocking(move || -> std::io::Result<()> {
            let mut written = order.written.lock().unwrap_or_else(|e| e.into_inner());
            if seq <= *written {
                return Ok(());
            }
            let result = serde_json::to_string_pretty(&snapshot)
                .map_err(std::io::Error::other)
                .and_then(|data| {
                    let tmp = path.with_extension("json.tmp");
                    std::fs::write(&tmp, data).and_then(|_| std::fs::rename(&tmp, &path))
                });
            match result {
                Ok(()) => {
                    *written = seq;
                    Ok(())
                }
                Err(error) => {
                    warn!(path = %path.display(), %error, "failed to persist session state");
                    Err(error)
                }
            }
        });
        match task.await {
            Ok(res) => res,
            Err(error) => {
                warn!(%error, "session state writer failed");
                Err(std::io::Error::other(error))
            }
        }
    }

    #[cfg(test)]
    async fn write_mapping_snapshot_cancellable(
        path: PathBuf,
        order: Arc<OrderedFile>,
        (seq, snapshot, resumable): PersistedMappingSnapshot,
        cancelled: Option<Arc<AtomicBool>>,
    ) -> std::io::Result<MappingWriteStatus> {
        let task = tokio::task::spawn_blocking(move || -> std::io::Result<MappingWriteStatus> {
            #[cfg(test)]
            if let Some((reached, resume)) = take_mapping_write_pause(&path, seq) {
                reached.notify_one();
                let _ = resume.recv();
            }
            let mut written = order.written.lock().unwrap_or_else(|e| e.into_inner());
            if cancelled
                .as_ref()
                .is_some_and(|flag| flag.load(Ordering::Acquire))
            {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::Interrupted,
                    "mapping write cancelled before disk write",
                ));
            }
            if seq <= *written {
                return Ok(MappingWriteStatus::Superseded);
            }
            if let Err(error) = resolve_pending_map_rollback_for_write(&path, &order, false, false)
            {
                warn!(path = %path.display(), %error, "cannot persist session state while pending map rollback remains unresolved");
                return Err(error);
            }
            let result = serde_json::to_string_pretty(&snapshot)
                .map_err(std::io::Error::other)
                .and_then(|data| {
                    let tmp = path.with_extension("json.tmp");
                    std::fs::write(&tmp, data).and_then(|_| std::fs::rename(&tmp, &path))
                });
            if let Err(error) = result {
                warn!(path = %path.display(), %error, "failed to persist session state");
                return Err(error);
            }
            if let Some(resumable) = resumable {
                let sidecar_path = resumable_path_for(&path);
                let sidecar_res = serde_json::to_string_pretty(&resumable)
                    .map_err(std::io::Error::other)
                    .and_then(|data| {
                        let tmp = sidecar_path.with_extension("json.tmp");
                        std::fs::write(&tmp, data)
                            .and_then(|_| std::fs::rename(&tmp, &sidecar_path))
                    });
                if let Err(error) = sidecar_res {
                    warn!(path = %sidecar_path.display(), %error, "failed to persist session resumability sidecar");
                    match selectively_invalidate_resumable_sidecar(&sidecar_path, &resumable, seq) {
                        Ok(()) => {
                            warn!(
                                path = %sidecar_path.display(),
                                "selectively invalidated stale session resumability sidecar entries after write failure"
                            );
                        }
                        Err(inv_err) => {
                            warn!(
                                path = %sidecar_path.display(),
                                error = %inv_err,
                                "failed to selectively invalidate stale session resumability sidecar entries"
                            );
                            return Err(error);
                        }
                    }
                }
            }
            *written = seq;
            Ok(MappingWriteStatus::Persisted)
        });
        match task.await {
            Ok(res) => res,
            Err(error) => {
                warn!(%error, "session state writer failed");
                Err(std::io::Error::other(error))
            }
        }
    }

    #[cfg(test)]
    async fn try_save_mapping(
        &self,
        snapshot: PersistedMappingSnapshot,
    ) -> std::io::Result<MappingWriteStatus> {
        Self::write_mapping_snapshot_cancellable(
            self.mapping_path.clone(),
            Arc::clone(&self.mapping_order),
            snapshot,
            None,
        )
        .await
    }

    #[cfg(test)]
    async fn save_mapping(&self, snapshot: PersistedMappingSnapshot) {
        let _ = self.try_save_mapping(snapshot).await;
    }

    fn has_pending_rollback(&self) -> bool {
        let has_in_memory = self
            .mapping_order
            .pending_rollback
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .is_some();
        if has_in_memory {
            return true;
        }
        let record_path = rollback_record_path_for(&self.mapping_path);
        !matches!(
            std::fs::symlink_metadata(&record_path),
            Err(ref e) if e.kind() == std::io::ErrorKind::NotFound
        )
    }

    /// Acquires `mapping_persist_mu` and reconciles any pending
    /// `thread_map.rollback.json` inside a shielded `tokio::spawn` worker
    /// owning `persist_guard`. Even if the caller future is cancelled or times
    /// out mid-I/O, `mapping_persist_mu` stays held until the blocking disk
    /// reconciliation and any in-memory `PoolState` synchronization complete.
    async fn lock_mapping_persist_and_reconcile(
        &self,
    ) -> (tokio::sync::OwnedMutexGuard<()>, std::io::Result<()>) {
        let persist_guard = Arc::clone(&self.mapping_persist_mu).lock_owned().await;
        if !self.has_pending_rollback() {
            return (persist_guard, Ok(()));
        }

        let (reply_tx, reply_rx) = tokio::sync::oneshot::channel();
        let path = self.mapping_path.clone();
        let order = Arc::clone(&self.mapping_order);
        let state_arc = Arc::clone(&self.state);
        tokio::spawn(async move {
            let blocking_order = Arc::clone(&order);
            let blocking_res = tokio::task::spawn_blocking(move || {
                resolve_pending_map_rollback_for_write(&path, &blocking_order, true, false)
            })
            .await;
            let result = match blocking_res {
                Ok(Ok(Some(reconciled))) => {
                    let mut state = state_arc.write().await;
                    apply_reconciled_disk_state_to_pool(&mut state, reconciled);
                    *order
                        .pending_rollback
                        .lock()
                        .unwrap_or_else(|e| e.into_inner()) = None;
                    Ok(())
                }
                Ok(Ok(None)) => Ok(()),
                Ok(Err(error)) => Err(error),
                Err(error) => Err(std::io::Error::other(error)),
            };
            let _ = reply_tx.send((persist_guard, result));
        });

        match reply_rx.await {
            Ok(pair) => pair,
            Err(_) => {
                let guard = Arc::clone(&self.mapping_persist_mu).lock_owned().await;
                (
                    guard,
                    Err(std::io::Error::new(
                        std::io::ErrorKind::Interrupted,
                        "shielded rollback reconciliation worker terminated unexpectedly",
                    )),
                )
            }
        }
    }

    /// Runs an ordinary mapping write inside a shielded `tokio::spawn` worker
    /// owning `persist_guard`, using the full two-file staged rollback protocol
    /// (`stage_and_promote_mapping_once`) so a failed second rename (e.g.
    /// `EISDIR` on `thread_resumable.json` during `reset_session`) rolls
    /// `thread_map.json` back cleanly without losing the previous SID.
    /// If an out-of-band rollback record resolved right before staging and
    /// rejected the pre-built snapshot (`PendingStateSync`), reconciles
    /// `PoolState` under `persist_guard -> state.write()` and retries once
    /// through the same staged rollback protocol with a freshly built snapshot.
    async fn save_mapping_owned(
        &self,
        persist_guard: tokio::sync::OwnedMutexGuard<()>,
        snapshot: PersistedMappingSnapshot,
    ) -> std::io::Result<()> {
        let (done_tx, done_rx) = tokio::sync::oneshot::channel();
        let path = self.mapping_path.clone();
        let order = Arc::clone(&self.mapping_order);
        let state_arc = Arc::clone(&self.state);
        tokio::spawn(async move {
            let mut target_fresh = {
                let state = state_arc.read().await;
                collect_fresh_markers(&state.unclaimed_fresh_sids, &snapshot.1)
            };
            let mut needs_fresh_write = !target_fresh.is_empty() || fresh_path_for(&path).is_file();
            let mut stage_res = Self::stage_mapping_snapshot_cancellable(
                path.clone(),
                Arc::clone(&order),
                snapshot,
                Arc::new(AtomicBool::new(false)),
                PrevSideFilesCapture {
                    meta: false,
                    fresh: needs_fresh_write,
                },
                false,
            )
            .await;
            if stage_res.is_err() {
                let pending_sync = {
                    let guard = order
                        .pending_rollback
                        .lock()
                        .unwrap_or_else(|e| e.into_inner());
                    match guard.as_ref() {
                        Some(PendingRollbackState::PendingStateSync(reconciled)) => {
                            Some(reconciled.clone())
                        }
                        _ => None,
                    }
                };
                if let Some(reconciled) = pending_sync {
                    let fresh_snapshot = {
                        let mut state = state_arc.write().await;
                        apply_reconciled_disk_state_to_pool(&mut state, reconciled);
                        *order
                            .pending_rollback
                            .lock()
                            .unwrap_or_else(|e| e.into_inner()) = None;
                        let snap = Self::build_filtered_mapping_snapshot(&order, &state);
                        target_fresh = collect_fresh_markers(&state.unclaimed_fresh_sids, &snap.1);
                        snap
                    };
                    needs_fresh_write = !target_fresh.is_empty() || fresh_path_for(&path).is_file();
                    stage_res = Self::stage_mapping_snapshot_cancellable(
                        path.clone(),
                        Arc::clone(&order),
                        fresh_snapshot,
                        Arc::new(AtomicBool::new(false)),
                        PrevSideFilesCapture {
                            meta: false,
                            fresh: needs_fresh_write,
                        },
                        false,
                    )
                    .await;
                }
            }
            let res = match stage_res {
                Ok(Some(staged)) => {
                    let fresh_res = if needs_fresh_write {
                        let fresh_path = path.clone();
                        let markers = target_fresh;
                        tokio::task::spawn_blocking(move || {
                            write_fresh_markers_blocking(&fresh_path, &markers)
                        })
                        .await
                        .unwrap_or_else(|e| Err(std::io::Error::other(e)))
                    } else {
                        Ok(())
                    };
                    if let Err(error) = fresh_res {
                        let abort_order = Arc::clone(&order);
                        let abort_err = std::io::Error::new(error.kind(), error.to_string());
                        let _ = tokio::task::spawn_blocking(move || {
                            staged.abort_and_rollback(&abort_order, false, false, &abort_err);
                        })
                        .await;
                        Err(error)
                    } else {
                        tokio::task::spawn_blocking(move || {
                            promote_staged_mapping_blocking(&order, staged)
                        })
                        .await
                        .unwrap_or_else(|e| Err(std::io::Error::other(e)))
                    }
                }
                Ok(None) => Ok(()),
                Err(error) => Err(error),
            };
            drop(persist_guard);
            let _ = done_tx.send(res);
        });
        match done_rx.await {
            Ok(res) => res,
            Err(_) => Err(std::io::Error::new(
                std::io::ErrorKind::Interrupted,
                "shielded mapping writer terminated unexpectedly",
            )),
        }
    }

    async fn stage_and_promote_mapping_once(
        path: PathBuf,
        order: Arc<OrderedFile>,
        snapshot: PersistedMappingSnapshot,
        prev_capture: PrevSideFilesCapture,
        skip_meta_reset_reconcile: bool,
    ) -> std::io::Result<MappingWriteStatus> {
        let cancelled = Arc::new(AtomicBool::new(false));
        let Some(staged) = Self::stage_mapping_snapshot_cancellable(
            path,
            Arc::clone(&order),
            snapshot,
            cancelled,
            prev_capture,
            skip_meta_reset_reconcile,
        )
        .await?
        else {
            return Ok(MappingWriteStatus::Superseded);
        };
        tokio::task::spawn_blocking(move || promote_staged_mapping_blocking(&order, staged))
            .await
            .map_err(std::io::Error::other)??;
        Ok(MappingWriteStatus::Persisted)
    }

    /// Runs an active-session metadata (`cwd`) + mapping write inside a shielded
    /// `tokio::spawn` worker owning `persist_guard`.
    ///
    /// When a mapping snapshot is present:
    /// 1. Stages `(thread_map.json.tmp, thread_resumable.json.tmp)` and durably
    ///    persists `thread_map.rollback.json` (capturing pre-commit
    ///    `session_meta.json` and `thread_fresh.json` bytes) BEFORE modifying
    ///    either side file, so a crash/restart recovers the previous
    ///    `(SID, cwd, fresh)` cleanly.
    /// 2. Confirms `session_meta.json` (`cwd`) and `thread_fresh.json` BEFORE
    ///    promoting the staged mapping pair (rolling back and aborting on error
    ///    so disk never publishes an orphaned SID without its workspace or
    ///    fresh marker).
    /// 3. Promotes the staged mapping pair with automatic rollback of
    ///    `thread_map.json`, `session_meta.json`, and `thread_fresh.json` on
    ///    failure.
    ///
    /// `state.persisted` / `state.persisted_resumable` / `state.persisted_workdirs`
    /// are updated and `unpersisted_meta_sids` / `unpersisted_active` are cleared
    /// **only** after the full transaction confirms `Ok(())` — always *before*
    /// releasing `persist_guard`.
    async fn save_active_session_mapping_owned(
        &self,
        persist_guard: tokio::sync::OwnedMutexGuard<()>,
        snapshot: Option<PersistedMappingSnapshot>,
        mut meta: Option<WorkdirMetaSnapshot>,
        commit: ActiveSessionCommit,
    ) -> Result<(), ActivePersistError> {
        let (done_tx, done_rx) = tokio::sync::oneshot::channel();
        let path = self.mapping_path.clone();
        let order = Arc::clone(&self.mapping_order);
        let meta_path = self.meta_path.clone();
        let meta_order = Arc::clone(&self.meta_order);
        let state_arc = Arc::clone(&self.state);
        tokio::spawn(async move {
            let mut final_res: Result<(), ActivePersistError> = Ok(());
            let mut wrote_meta = false;
            let mut staged: Option<StagedMappingFiles> = None;
            let mut target_fresh: HashMap<String, String> = HashMap::new();
            let mut needs_fresh_write = false;

            // 1. Stage `(thread_map.json.tmp, thread_resumable.json.tmp)` and
            // sync `thread_map.rollback.json` (with pre-commit `session_meta.json`
            // and `thread_fresh.json` snapshots) FIRST, before touching side files.
            if let Some(snapshot) = snapshot {
                target_fresh = {
                    let state = state_arc.read().await;
                    collect_fresh_markers(&state.unclaimed_fresh_sids, &snapshot.1)
                };
                needs_fresh_write = !target_fresh.is_empty() || fresh_path_for(&path).is_file();
                let mut stage_res = Self::stage_mapping_snapshot_cancellable(
                    path.clone(),
                    Arc::clone(&order),
                    snapshot,
                    Arc::new(AtomicBool::new(false)),
                    PrevSideFilesCapture {
                        meta: meta.is_some(),
                        fresh: needs_fresh_write,
                    },
                    false,
                )
                .await;
                if stage_res.is_err() {
                    let pending_sync = {
                        let guard = order
                            .pending_rollback
                            .lock()
                            .unwrap_or_else(|e| e.into_inner());
                        match guard.as_ref() {
                            Some(PendingRollbackState::PendingStateSync(reconciled)) => {
                                Some(reconciled.clone())
                            }
                            _ => None,
                        }
                    };
                    if let Some(reconciled) = pending_sync {
                        let fresh_snapshot = {
                            let mut state = state_arc.write().await;
                            apply_reconciled_disk_state_to_pool(&mut state, reconciled);
                            *order
                                .pending_rollback
                                .lock()
                                .unwrap_or_else(|e| e.into_inner()) = None;
                            let mut persisted = state.persisted.clone();
                            let mut resumable = state.persisted_resumable.clone();
                            if state.reset_epoch(&commit.thread_id) == commit.origin_epoch
                                && state
                                    .active
                                    .get(&commit.thread_id)
                                    .is_some_and(|c| Arc::ptr_eq(c, &commit.conn_handle))
                            {
                                match &commit.session_id {
                                    Some(sid) => {
                                        persisted.insert(commit.thread_id.clone(), sid.clone());
                                        resumable
                                            .insert(commit.thread_id.clone(), commit.resumable);
                                    }
                                    None => {
                                        persisted.remove(&commit.thread_id);
                                        resumable.remove(&commit.thread_id);
                                    }
                                }
                                if meta.is_some() {
                                    meta = Some(meta_order.snapshot(build_persisted_workdir_map(
                                        &state,
                                        Some((
                                            commit.thread_id.as_str(),
                                            commit.session_id.as_deref(),
                                            commit.target_workdir.as_deref(),
                                        )),
                                    )));
                                }
                            }
                            target_fresh =
                                collect_fresh_markers(&state.unclaimed_fresh_sids, &persisted);
                            Self::build_mapping_snapshot(&order, persisted, &resumable)
                        };
                        needs_fresh_write =
                            !target_fresh.is_empty() || fresh_path_for(&path).is_file();
                        stage_res = Self::stage_mapping_snapshot_cancellable(
                            path.clone(),
                            Arc::clone(&order),
                            fresh_snapshot,
                            Arc::new(AtomicBool::new(false)),
                            PrevSideFilesCapture {
                                meta: meta.is_some(),
                                fresh: needs_fresh_write,
                            },
                            false,
                        )
                        .await;
                    }
                }
                match stage_res {
                    Ok(Some(staged_files)) => {
                        staged = Some(staged_files);
                    }
                    Ok(None) => {
                        final_res = Err(ActivePersistError::Io(std::io::Error::new(
                            std::io::ErrorKind::Interrupted,
                            "active-session mapping stage superseded before commit",
                        )));
                    }
                    Err(error) => {
                        final_res = Err(ActivePersistError::Io(error));
                    }
                }
            }

            // 2a. Confirm `session_meta.json` (`cwd`) ONLY after Phase 1 staging
            // has durably persisted `thread_map.rollback.json`, and BEFORE
            // promoting `thread_map.json`. Only update `state.persisted_workdirs`
            // immediately for metadata-only writes (`staged.is_none()`); when a
            // mapping promotion is staged, defer updating `persisted_workdirs`
            // until Phase 3 succeeds so concurrent snapshots never see an
            // unpromoted `(new_sid, cwd)`.
            if final_res.is_ok() {
                if let Some(meta_snapshot) = meta {
                    match Self::write_snapshot(
                        meta_path.clone(),
                        Arc::clone(&meta_order),
                        meta_snapshot,
                    )
                    .await
                    {
                        Ok(()) => {
                            wrote_meta = true;
                            if staged.is_none() {
                                let mut state = state_arc.write().await;
                                if state.reset_epoch(&commit.thread_id) == commit.origin_epoch
                                    && state.active.get(&commit.thread_id).is_some_and(|current| {
                                        Arc::ptr_eq(current, &commit.conn_handle)
                                    })
                                {
                                    if let Some(ref wd) = commit.target_workdir {
                                        state.persisted_workdirs.insert(
                                            commit.thread_id.clone(),
                                            (commit.session_id.clone(), wd.clone()),
                                        );
                                    }
                                    if state.unpersisted_meta_sids.get(&commit.thread_id)
                                        == Some(&commit.session_id)
                                    {
                                        state.unpersisted_meta_sids.remove(&commit.thread_id);
                                    }
                                    let remove_entry = state
                                        .unpersisted_active
                                        .get_mut(&commit.thread_id)
                                        .is_some_and(|entry| {
                                            entry.needs_meta = false;
                                            !entry.needs_mapping
                                        });
                                    if remove_entry {
                                        state.unpersisted_active.remove(&commit.thread_id);
                                    }
                                }
                            }
                            #[cfg(test)]
                            if staged.is_some() {
                                if let Some((reached, resume)) =
                                    take_after_active_meta_write_pause(&path)
                                {
                                    let _ = tokio::task::spawn_blocking(move || {
                                        reached.notify_one();
                                        let _ = resume.recv();
                                    })
                                    .await;
                                }
                            }
                        }
                        Err(error) => {
                            if let Some(staged_files) = staged.take() {
                                let _ = tokio::task::spawn_blocking(move || {
                                    staged_files.cleanup();
                                })
                                .await;
                            }
                            final_res = Err(ActivePersistError::Io(error));
                        }
                    }
                }
            }

            // 2b. Persist `thread_fresh.json` BEFORE promoting `thread_map.json`
            // so a new SID is never published on disk without its durable fresh
            // marker. On error (e.g. `EISDIR`), roll back `session_meta.json`
            // (if written) and abort without promoting `thread_map.json`.
            if final_res.is_ok() && needs_fresh_write {
                let fresh_path = path.clone();
                let markers = target_fresh;
                let fresh_res = tokio::task::spawn_blocking(move || {
                    write_fresh_markers_blocking(&fresh_path, &markers)
                })
                .await
                .unwrap_or_else(|e| Err(std::io::Error::other(e)));
                if let Err(error) = fresh_res {
                    if let Some(staged_files) = staged.take() {
                        let abort_order = Arc::clone(&order);
                        let abort_err = std::io::Error::new(error.kind(), error.to_string());
                        let _ = tokio::task::spawn_blocking(move || {
                            staged_files.abort_and_rollback(&abort_order, false, false, &abort_err);
                        })
                        .await;
                    }
                    final_res = if matches!(
                        error.kind(),
                        std::io::ErrorKind::IsADirectory | std::io::ErrorKind::PermissionDenied
                    ) {
                        Err(ActivePersistError::FreshSidecarBlocked(error))
                    } else {
                        Err(ActivePersistError::Io(error))
                    };
                }
            }

            // 3. Promote staged `(thread_map.json, thread_resumable.json)`.
            // On failure, `promote_staged_mapping_blocking` rolls back
            // `thread_map.json`, `session_meta.json`, and `thread_fresh.json`
            // (or preserves `thread_map.rollback.json` if rollback fails).
            if final_res.is_ok() {
                if let Some(staged_files) = staged.take() {
                    let promote_order = Arc::clone(&order);
                    let promote_res = tokio::task::spawn_blocking(move || {
                        promote_staged_mapping_blocking(&promote_order, staged_files)
                    })
                    .await
                    .unwrap_or_else(|e| Err(std::io::Error::other(e)));
                    match promote_res {
                        Ok(()) => {
                            let mut state = state_arc.write().await;
                            if state.reset_epoch(&commit.thread_id) == commit.origin_epoch
                                && state.active.get(&commit.thread_id).is_some_and(|current| {
                                    Arc::ptr_eq(current, &commit.conn_handle)
                                })
                            {
                                match &commit.session_id {
                                    Some(sid) => {
                                        state
                                            .persisted
                                            .insert(commit.thread_id.clone(), sid.clone());
                                        state
                                            .persisted_resumable
                                            .insert(commit.thread_id.clone(), commit.resumable);
                                    }
                                    None => {
                                        state.persisted.remove(&commit.thread_id);
                                        state.persisted_resumable.remove(&commit.thread_id);
                                    }
                                }
                                if wrote_meta {
                                    if let Some(ref wd) = commit.target_workdir {
                                        state.persisted_workdirs.insert(
                                            commit.thread_id.clone(),
                                            (commit.session_id.clone(), wd.clone()),
                                        );
                                    }
                                    if state.unpersisted_meta_sids.get(&commit.thread_id)
                                        == Some(&commit.session_id)
                                    {
                                        state.unpersisted_meta_sids.remove(&commit.thread_id);
                                    }
                                }
                                let remove_entry = state
                                    .unpersisted_active
                                    .get_mut(&commit.thread_id)
                                    .is_some_and(|entry| {
                                        entry.needs_mapping = false;
                                        if wrote_meta {
                                            entry.needs_meta = false;
                                        }
                                        !entry.needs_meta
                                    });
                                if remove_entry {
                                    state.unpersisted_active.remove(&commit.thread_id);
                                }
                            }
                        }
                        Err(error) => {
                            final_res = Err(ActivePersistError::Io(error));
                            let _ = &commit.prev_persisted_workdir;
                        }
                    }
                }
            }

            drop(persist_guard);
            let _ = done_tx.send(final_res);
        });
        match done_rx.await {
            Ok(res) => res,
            Err(_) => Err(ActivePersistError::Io(std::io::Error::new(
                std::io::ErrorKind::Interrupted,
                "shielded active-session mapping writer terminated unexpectedly",
            ))),
        }
    }

    /// Ensures an active connection's `(thread_id -> sid, resumable)` entry and
    /// any pending `session_meta.json` (`cwd`) override are durably persisted on
    /// disk before returning `Ok` from a reuse path.
    async fn ensure_active_session_persisted(
        &self,
        thread_id: &str,
        conn_handle: &Arc<Mutex<AcpConnection>>,
        sid: Option<&str>,
        resumable: bool,
    ) -> Result<(), SessionStartError> {
        let normalized_sid = sid.filter(|s| !s.is_empty());
        let target_sid_opt = normalized_sid.map(str::to_string);
        {
            let state = self.state.read().await;
            let has_pending_meta = state.session_workdirs.contains_key(thread_id)
                && state.unpersisted_meta_sids.get(thread_id) == Some(&target_sid_opt);
            let already_synced = !state.unpersisted_active.contains_key(thread_id)
                && !has_pending_meta
                && match normalized_sid {
                    Some(expected_sid) => {
                        state.persisted.get(thread_id).map(String::as_str) == Some(expected_sid)
                            && state.persisted_resumable.get(thread_id) == Some(&resumable)
                    }
                    None => !state.persisted.contains_key(thread_id),
                };
            if already_synced {
                return Ok(());
            }
        }

        let (persist_guard, rollback_reconcile) = self.lock_mapping_persist_and_reconcile().await;
        if let Err(error) = rollback_reconcile {
            drop(persist_guard);
            return Err(anyhow::Error::new(error)
                .context("Failed to reconcile pending session state rollback")
                .into());
        }

        let (origin_epoch, target_workdir, prev_persisted_workdir, mapping, meta) = {
            let mut state = self.state.write().await;
            let still_same = state
                .active
                .get(thread_id)
                .is_some_and(|current| Arc::ptr_eq(current, conn_handle));
            if !still_same {
                drop(state);
                drop(persist_guard);
                return Err(
                    anyhow!("Session state changed while persisting active session").into(),
                );
            }
            let mapping_matches = match normalized_sid {
                Some(expected_sid) => {
                    state.persisted.get(thread_id).map(String::as_str) == Some(expected_sid)
                        && state.persisted_resumable.get(thread_id) == Some(&resumable)
                }
                None => !state.persisted.contains_key(thread_id),
            };
            let pending_entry = state.unpersisted_active.get(thread_id).cloned();
            let needs_mapping =
                !mapping_matches || pending_entry.as_ref().is_some_and(|p| p.needs_mapping);
            let target_workdir = state.session_workdirs.get(thread_id).cloned();
            let meta_already_confirmed = target_workdir.as_ref().is_some_and(|wd| {
                state.persisted_workdirs.get(thread_id)
                    == Some(&(target_sid_opt.clone(), wd.clone()))
            });
            let needs_meta = !meta_already_confirmed
                && (pending_entry.as_ref().is_some_and(|p| p.needs_meta)
                    || target_workdir.is_some());
            if !needs_mapping && !needs_meta {
                state.unpersisted_active.remove(thread_id);
                if state.unpersisted_meta_sids.get(thread_id) == Some(&target_sid_opt) {
                    state.unpersisted_meta_sids.remove(thread_id);
                }
                drop(state);
                drop(persist_guard);
                return Ok(());
            }
            let origin_epoch = state.reset_epoch(thread_id);
            let prev_persisted_workdir = state.persisted_workdirs.get(thread_id).cloned();
            state.unpersisted_active.insert(
                thread_id.to_string(),
                UnpersistedActiveEntry {
                    session_id: target_sid_opt.clone(),
                    resumable,
                    needs_mapping,
                    needs_meta,
                },
            );
            if needs_meta {
                state
                    .unpersisted_meta_sids
                    .insert(thread_id.to_string(), target_sid_opt.clone());
            }
            let mapping = if needs_mapping {
                let mut persisted = state.persisted.clone();
                let mut resumable_map = state.persisted_resumable.clone();
                match normalized_sid {
                    Some(expected_sid) => {
                        persisted.insert(thread_id.to_string(), expected_sid.to_string());
                        resumable_map.insert(thread_id.to_string(), resumable);
                    }
                    None => {
                        persisted.remove(thread_id);
                        resumable_map.remove(thread_id);
                    }
                }
                Some(self.snapshot_mapping_parts(persisted, &resumable_map))
            } else {
                None
            };
            let meta = needs_meta.then(|| {
                self.snapshot_meta(
                    &state,
                    Some((thread_id, normalized_sid, target_workdir.as_deref())),
                )
            });
            (
                origin_epoch,
                target_workdir,
                prev_persisted_workdir,
                mapping,
                meta,
            )
        };

        self.save_active_session_mapping_owned(
            persist_guard,
            mapping,
            meta,
            ActiveSessionCommit {
                thread_id: thread_id.to_string(),
                conn_handle: Arc::clone(conn_handle),
                origin_epoch,
                session_id: target_sid_opt,
                resumable,
                target_workdir,
                prev_persisted_workdir,
            },
        )
        .await
        .map_err(|error| {
            anyhow::Error::new(error.into_io())
                .context("Failed to persist session state")
                .into()
        })
    }

    /// Variant of [`Self::ensure_active_session_persisted`] for busy active
    /// connections where `conn_handle.try_lock()` failed: inspects `PoolState`
    /// metadata (`unpersisted_active` / `unpersisted_meta_sids` /
    /// `cancel_handles`) without ever locking the connection mutex (F1) and
    /// guarantees persistence of SID and `cwd` metadata before returning `Ok`.
    async fn ensure_busy_active_session_persisted(
        &self,
        thread_id: &str,
        conn_handle: &Arc<Mutex<AcpConnection>>,
    ) -> Result<(), SessionStartError> {
        let pending_target: Option<(Option<String>, bool)> = {
            let state = self.state.read().await;
            if let Some(entry) = state.unpersisted_active.get(thread_id) {
                Some((entry.session_id.clone(), entry.resumable))
            } else if let Some(meta_sid) = state.unpersisted_meta_sids.get(thread_id) {
                let resumable = state
                    .persisted_resumable
                    .get(thread_id)
                    .copied()
                    .unwrap_or(false);
                Some((meta_sid.clone(), resumable))
            } else if let Some((_, cancel_sid)) = state.cancel_handles.get(thread_id) {
                if !cancel_sid.is_empty() && state.persisted.get(thread_id) != Some(cancel_sid) {
                    let resumable = state
                        .persisted_resumable
                        .get(thread_id)
                        .copied()
                        .unwrap_or(false);
                    Some((Some(cancel_sid.clone()), resumable))
                } else {
                    None
                }
            } else {
                None
            }
        };
        if let Some((sid, resumable)) = pending_target {
            self.ensure_active_session_persisted(thread_id, conn_handle, sid.as_deref(), resumable)
                .await?;
        }
        Ok(())
    }

    /// Atomically claims the pending `is_fresh = true` flag on the first
    /// successful delivery of an eligible (`!restore_only`) `SessionGuard` for
    /// a newly created session (including after suspend/resume or restart of
    /// the same SID), and clears the durable marker in `thread_fresh.json`
    /// under `mapping_persist_mu`.
    ///
    /// - If clearing/updating `thread_fresh.json` fails, propagates `Err` and
    ///   keeps `unclaimed_fresh_sids` intact (never delivering `is_fresh = true`
    ///   while a disk marker could cause a duplicate delivery after restart).
    /// - If the caller cancels while the shielded worker is clearing
    ///   `thread_fresh.json` or before accepting delivery, the worker restores
    ///   `unclaimed_fresh_sids` and `thread_fresh.json` *before* releasing
    ///   `mapping_persist_mu`.
    async fn claim_fresh_for_guard(
        &self,
        thread_id: &str,
        mut guard: SessionGuard,
    ) -> Result<SessionGuard, SessionStartError> {
        if self
            .mapping_order
            .pending_fresh_claims
            .load(Ordering::Acquire)
            == 0
        {
            let state = self.state.read().await;
            if !state.unclaimed_fresh_sids.contains_key(thread_id) {
                return Ok(guard);
            }
        }
        let persist_guard = Arc::clone(&self.mapping_persist_mu).lock_owned().await;
        let state_arc = Arc::clone(&self.state);
        let path = self.mapping_path.clone();
        let mapping_order = Arc::clone(&self.mapping_order);
        let thread_key = thread_id.to_string();
        let conn_ptr = guard.conn_handle().cloned();
        let (ready_tx, ready_rx) = tokio::sync::oneshot::channel::<std::io::Result<bool>>();
        let (accept_tx, accept_rx) = tokio::sync::oneshot::channel::<()>();

        struct PendingFreshClaimCounter(Arc<OrderedFile>);
        impl Drop for PendingFreshClaimCounter {
            fn drop(&mut self) {
                self.0.pending_fresh_claims.fetch_sub(1, Ordering::AcqRel);
            }
        }
        mapping_order
            .pending_fresh_claims
            .fetch_add(1, Ordering::AcqRel);
        let counter_guard = PendingFreshClaimCounter(Arc::clone(&mapping_order));

        tokio::spawn(async move {
            let _persist_guard = persist_guard;
            let _counter_guard = counter_guard;
            let claim_info = {
                let state = state_arc.read().await;
                let same_active = conn_ptr.as_ref().is_some_and(|c| {
                    state
                        .active
                        .get(&thread_key)
                        .is_some_and(|cur| Arc::ptr_eq(cur, c))
                });
                if same_active {
                    state
                        .unclaimed_fresh_sids
                        .get(&thread_key)
                        .cloned()
                        .map(|claimed_sid| {
                            let origin_epoch = state.reset_epoch(&thread_key);
                            let sid_is_persisted = claimed_sid.is_some()
                                && state.persisted.get(&thread_key) == claimed_sid.as_ref();
                            let mut remaining = state.unclaimed_fresh_sids.clone();
                            remaining.remove(&thread_key);
                            let next_markers = collect_fresh_markers(&remaining, &state.persisted);
                            (claimed_sid, origin_epoch, sid_is_persisted, next_markers)
                        })
                } else {
                    None
                }
            };
            let Some((claimed_sid, origin_epoch, sid_is_persisted, next_markers)) = claim_info
            else {
                drop(_counter_guard);
                drop(_persist_guard);
                let _ = ready_tx.send(Ok(false));
                return;
            };

            // If this new session was NOT published to `thread_map.json` (e.g.
            // `thread_fresh.json` is obstructed by `EISDIR`) and there is no
            // regular `thread_fresh.json` or pending journal to clear on disk,
            // complete the single-delivery claim in memory so unrelated threads
            // stay unblocked without risking duplicate `is_fresh` on restart.
            let in_memory_only_claim = !sid_is_persisted
                && next_markers.is_empty()
                && !fresh_path_for(&path).is_file()
                && !fresh_pending_path_for(&path).exists();
            if in_memory_only_claim {
                {
                    let mut state = state_arc.write().await;
                    if state.reset_epoch(&thread_key) == origin_epoch
                        && state.unclaimed_fresh_sids.get(&thread_key) == Some(&claimed_sid)
                    {
                        state.unclaimed_fresh_sids.remove(&thread_key);
                    }
                }
                let delivered = if ready_tx.send(Ok(true)).is_ok() {
                    #[cfg(test)]
                    notify_fresh_ready_sent(&path);
                    accept_rx.await.is_ok()
                } else {
                    false
                };
                if !delivered {
                    let mut state = state_arc.write().await;
                    if state.reset_epoch(&thread_key) == origin_epoch
                        && state.active.contains_key(&thread_key)
                    {
                        state
                            .unclaimed_fresh_sids
                            .insert(thread_key.clone(), claimed_sid.clone());
                    }
                }
                drop(_counter_guard);
                drop(_persist_guard);
                return;
            }

            let write_path = path.clone();
            let pending_key = thread_key.clone();
            let pending_sid = claimed_sid.clone();
            let write_res = tokio::task::spawn_blocking(move || -> std::io::Result<()> {
                if let Some(ref sid) = pending_sid {
                    record_pending_fresh_claim_blocking(&write_path, &pending_key, sid)?;
                }
                let res = write_fresh_markers_blocking(&write_path, &next_markers);
                if res.is_err() {
                    let _ = clear_pending_fresh_claim_blocking(&write_path, &pending_key);
                    return res;
                }
                #[cfg(test)]
                if let Some((reached, resume)) = take_after_fresh_clear_pause(&write_path) {
                    reached.notify_one();
                    let _ = resume.recv();
                }
                Ok(())
            })
            .await
            .unwrap_or_else(|e| Err(std::io::Error::other(e)));

            if let Err(error) = write_res {
                drop(_counter_guard);
                drop(_persist_guard);
                let _ = ready_tx.send(Err(error));
                return;
            }

            // If the caller already dropped the future while `thread_fresh.json`
            // was being updated, skip deleting `thread_fresh.pending.json` and
            // go straight to restoration while holding `persist_guard`.
            let mut failed_clear: Option<(
                tokio::sync::oneshot::Sender<std::io::Result<bool>>,
                std::io::Error,
            )> = None;
            let delivered = if ready_tx.is_closed() {
                false
            } else {
                let clear_path = path.clone();
                let clear_key = thread_key.clone();
                let clear_res = tokio::task::spawn_blocking(move || {
                    #[cfg(test)]
                    if let Some(hook) = take_before_pending_fresh_clear_hook(&clear_path) {
                        hook(&fresh_pending_path_for(&clear_path));
                    }
                    clear_pending_fresh_claim_blocking(&clear_path, &clear_key)
                })
                .await
                .unwrap_or_else(|e| Err(std::io::Error::other(e)));
                match clear_res {
                    Ok(()) => {
                        {
                            let mut state = state_arc.write().await;
                            if state.reset_epoch(&thread_key) == origin_epoch
                                && state.unclaimed_fresh_sids.get(&thread_key) == Some(&claimed_sid)
                            {
                                state.unclaimed_fresh_sids.remove(&thread_key);
                            }
                        }
                        // Both `thread_fresh.json` and `thread_fresh.pending.json`
                        // are now cleared on disk. Signal readiness to the caller
                        // and keep `persist_guard` held until the caller accepts
                        // delivery in the exact final `poll` that returns `Ok(guard)`.
                        if ready_tx.send(Ok(true)).is_ok() {
                            #[cfg(test)]
                            notify_fresh_ready_sent(&path);
                            accept_rx.await.is_ok()
                        } else {
                            false
                        }
                    }
                    Err(error) => {
                        failed_clear = Some((ready_tx, error));
                        false
                    }
                }
            };

            if !delivered {
                let restore_markers = {
                    let mut state = state_arc.write().await;
                    if state.reset_epoch(&thread_key) == origin_epoch
                        && (state.active.contains_key(&thread_key)
                            || state.persisted.get(&thread_key) == claimed_sid.as_ref())
                    {
                        state
                            .unclaimed_fresh_sids
                            .insert(thread_key.clone(), claimed_sid.clone());
                    }
                    collect_fresh_markers(&state.unclaimed_fresh_sids, &state.persisted)
                };
                let restore_path = path;
                let restore_key = thread_key;
                let restore_sid = claimed_sid;
                let restore_res = tokio::task::spawn_blocking(move || -> std::io::Result<()> {
                    if let Some(ref sid) = restore_sid {
                        let _ =
                            record_pending_fresh_claim_blocking(&restore_path, &restore_key, sid);
                    }
                    write_fresh_markers_blocking(&restore_path, &restore_markers)?;
                    clear_pending_fresh_claim_blocking(&restore_path, &restore_key)?;
                    Ok(())
                })
                .await
                .unwrap_or_else(|e| Err(std::io::Error::other(e)));
                if let Err(error) = restore_res {
                    warn!(%error, "failed to restore thread_fresh.json after cancelled or failed fresh claim; preserving durable thread_fresh.pending.json and blocking writes until reconciled");
                    *mapping_order
                        .pending_rollback
                        .lock()
                        .unwrap_or_else(|e| e.into_inner()) =
                        Some(PendingRollbackState::CorruptOrUnreadable);
                }
            }
            drop(_counter_guard);
            drop(_persist_guard);
            if let Some((ready_tx, error)) = failed_clear {
                let _ = ready_tx.send(Err(error));
            }
        });

        match ready_rx.await {
            Ok(Ok(true)) => {
                // Zero `.await` points remain: confirm delivery synchronously
                // inside the exact `poll` that returns `Ok(guard)`.
                guard.is_fresh = true;
                let _ = accept_tx.send(());
                Ok(guard)
            }
            Ok(Ok(false)) => {
                drop(accept_tx);
                Ok(guard)
            }
            Ok(Err(error)) => {
                drop(accept_tx);
                drop(guard);
                Err(anyhow::Error::new(error)
                    .context("Failed to clear fresh session marker")
                    .into())
            }
            Err(_) => {
                drop(accept_tx);
                drop(guard);
                Err(
                    anyhow!("Failed to clear fresh session marker: shielded worker terminated")
                        .into(),
                )
            }
        }
    }

    /// Phase 1 of two-phase capability transition persistence: writes ONLY
    /// `.tmp` staging files without touching `thread_map.json` or
    /// `thread_resumable.json`. Preflights both target paths so `EISDIR` aborts
    /// cleanly before commit.
    async fn stage_mapping_snapshot_cancellable(
        path: PathBuf,
        order: Arc<OrderedFile>,
        (seq, snapshot, resumable): PersistedMappingSnapshot,
        cancelled: Arc<AtomicBool>,
        prev_capture: PrevSideFilesCapture,
        skip_meta_reset_reconcile: bool,
    ) -> std::io::Result<Option<StagedMappingFiles>> {
        let task = tokio::task::spawn_blocking(
            move || -> std::io::Result<Option<StagedMappingFiles>> {
                #[cfg(test)]
                if let Some((reached, resume)) = take_mapping_write_pause(&path, seq) {
                    reached.notify_one();
                    let _ = resume.recv();
                }
                let superseded = {
                    let written = order.written.lock().unwrap_or_else(|e| e.into_inner());
                    if cancelled.load(Ordering::Acquire) {
                        return Err(std::io::Error::new(
                            std::io::ErrorKind::Interrupted,
                            "mapping stage cancelled before disk write",
                        ));
                    }
                    seq <= *written
                };
                if superseded {
                    return Ok(None);
                }
                if let Err(error) = resolve_pending_map_rollback_for_write(
                    &path,
                    &order,
                    false,
                    skip_meta_reset_reconcile,
                ) {
                    warn!(path = %path.display(), %error, "cannot stage session state while pending map rollback remains unresolved");
                    return Err(error);
                }
                let sidecar_path = resumable_path_for(&path);
                if path.is_dir() || sidecar_path.is_dir() {
                    return Err(std::io::Error::new(
                        std::io::ErrorKind::IsADirectory,
                        "session state target path is a directory",
                    ));
                }
                let prev_map_bytes = match std::fs::metadata(&path) {
                    Ok(meta) if meta.is_file() => match std::fs::read(&path) {
                        Ok(bytes) => Some(bytes),
                        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
                        Err(error) => {
                            warn!(path = %path.display(), %error, "failed to read existing session state before staging");
                            return Err(error);
                        }
                    },
                    Ok(_) => None,
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
                    Err(error) => {
                        warn!(path = %path.display(), %error, "failed to inspect existing session state before staging");
                        return Err(error);
                    }
                };
                let map_already_matches = prev_map_bytes
                    .as_deref()
                    .and_then(|bytes| serde_json::from_slice::<HashMap<String, String>>(bytes).ok())
                    .is_some_and(|existing| existing == snapshot);

                let (map_src, expected_map_json, prev_map_exists, prev_map_bytes, prev_map_backup) =
                    if map_already_matches {
                        let prev_exists = prev_map_bytes.is_some();
                        (None, None, prev_exists, prev_map_bytes, None)
                    } else {
                        let map_tmp = path.with_extension("json.tmp");
                        let map_data = serde_json::to_string_pretty(&snapshot)
                            .map_err(std::io::Error::other)?;
                        if let Err(error) = std::fs::write(&map_tmp, &map_data) {
                            warn!(path = %path.display(), %error, "failed to stage session state");
                            return Err(error);
                        }
                        let prev_exists = prev_map_bytes.is_some();
                        let backup = if let Some(ref prev_bytes) = prev_map_bytes {
                            let backup_path = path.with_file_name(format!(
                                "thread_map.rollback.{}.{}.tmp",
                                std::process::id(),
                                seq
                            ));
                            if let Err(error) = std::fs::write(&backup_path, prev_bytes) {
                                warn!(path = %backup_path.display(), %error, "failed to stage session state rollback backup");
                                let _ = std::fs::remove_file(&map_tmp);
                                return Err(error);
                            }
                            Some(backup_path)
                        } else {
                            None
                        };
                        (
                            Some(map_tmp),
                            Some(map_data),
                            prev_exists,
                            prev_map_bytes,
                            backup,
                        )
                    };

                let (sidecar_src, expected_sidecar_json) = if let Some(resumable) = resumable {
                    let sidecar_tmp = sidecar_path.with_extension("json.tmp");
                    let primary_res = serde_json::to_string_pretty(&resumable)
                        .map_err(std::io::Error::other)
                        .and_then(|data| std::fs::write(&sidecar_tmp, &data).map(|()| data));
                    match primary_res {
                        Ok(data) => (Some(sidecar_tmp), Some(data)),
                        Err(error) => {
                            warn!(path = %sidecar_path.display(), %error, "failed to stage session resumability sidecar");
                            match stage_selectively_invalidated_resumable_sidecar(
                                &sidecar_path,
                                &resumable,
                                seq,
                            ) {
                                Ok(Some((fallback_src, fallback_data))) => {
                                    warn!(
                                        path = %sidecar_path.display(),
                                        "staged selective invalidation for stale session resumability sidecar entries"
                                    );
                                    (Some(fallback_src), Some(fallback_data))
                                }
                                Ok(None) => {
                                    warn!(
                                        path = %sidecar_path.display(),
                                        "staged selective invalidation for stale session resumability sidecar entries"
                                    );
                                    (None, None)
                                }
                                Err(inv_err) => {
                                    warn!(
                                        path = %sidecar_path.display(),
                                        error = %inv_err,
                                        "failed to stage selective invalidation for stale session resumability sidecar"
                                    );
                                    if let Some(ref map_tmp) = map_src {
                                        let _ = std::fs::remove_file(map_tmp);
                                    }
                                    if let Some(ref backup) = prev_map_backup {
                                        let _ = std::fs::remove_file(backup);
                                    }
                                    return Err(error);
                                }
                            }
                        }
                    }
                } else {
                    (None, None)
                };

                let prev_sidecar_bytes = std::fs::read(&sidecar_path).ok();

                let (prev_meta_recorded, prev_meta_exists, prev_meta_bytes) = if prev_capture.meta {
                    match read_prev_meta_snapshot_blocking(&meta_path_for(&path)) {
                        Ok((exists, bytes)) => (true, exists, bytes),
                        Err(error) => {
                            warn!(path = %meta_path_for(&path).display(), %error, "failed to snapshot existing session_meta.json before staging");
                            return Err(error);
                        }
                    }
                } else {
                    (false, false, None)
                };

                let (prev_fresh_recorded, prev_fresh_exists, prev_fresh_bytes) = if prev_capture
                    .fresh
                {
                    match read_prev_meta_snapshot_blocking(&fresh_path_for(&path)) {
                        Ok((exists, bytes)) => (true, exists, bytes),
                        Err(error) => {
                            warn!(path = %fresh_path_for(&path).display(), %error, "failed to snapshot existing thread_fresh.json before staging");
                            return Err(error);
                        }
                    }
                } else {
                    (false, false, None)
                };

                let (rollback_record, rollback_record_path) = if let Some(expected_map_json) =
                    expected_map_json
                {
                    let requires_explicit_commit = prev_map_bytes.as_deref()
                        == Some(expected_map_json.as_bytes())
                        && prev_sidecar_bytes.as_deref()
                            == expected_sidecar_json.as_deref().map(str::as_bytes);
                    let record = PendingMapRollbackRecord {
                        expected_map_json,
                        expected_sidecar_json,
                        prev_map_exists,
                        prev_map_bytes,
                        prev_map_backup,
                        prev_meta_recorded,
                        prev_meta_exists,
                        prev_meta_bytes,
                        prev_fresh_recorded,
                        prev_fresh_exists,
                        prev_fresh_bytes,
                        requires_explicit_commit,
                        commit_confirmed: false,
                    };
                    if sidecar_src.is_some() || prev_meta_recorded || prev_fresh_recorded {
                        let record_path = rollback_record_path_for(&path);
                        let persist_rec = serde_json::to_vec_pretty(&record)
                            .map_err(std::io::Error::other)
                            .and_then(|data| {
                                atomic_restore_bytes(
                                    &record_path,
                                    "thread_map.rollback.record",
                                    &data,
                                )
                            });
                        if let Err(error) = persist_rec {
                            warn!(path = %record_path.display(), %error, "failed to stage durable map rollback record");
                            if let Some(ref map_tmp) = map_src {
                                let _ = std::fs::remove_file(map_tmp);
                            }
                            if let Some(ref backup) = record.prev_map_backup {
                                let _ = std::fs::remove_file(backup);
                            }
                            if let Some(ref sc_src) = sidecar_src {
                                let _ = std::fs::remove_file(sc_src);
                            }
                            return Err(error);
                        }
                        (Some(record), Some(record_path))
                    } else {
                        (Some(record), None)
                    }
                } else if prev_meta_recorded || prev_fresh_recorded {
                    let existing_map_json = match prev_map_bytes.as_deref() {
                        Some(bytes) => String::from_utf8(bytes.to_vec()).unwrap_or_else(|_| {
                            serde_json::to_string_pretty(&snapshot).unwrap_or_default()
                        }),
                        None => serde_json::to_string_pretty(&snapshot)
                            .map_err(std::io::Error::other)?,
                    };
                    let requires_explicit_commit = prev_map_bytes.as_deref()
                        == Some(existing_map_json.as_bytes())
                        && prev_sidecar_bytes.as_deref()
                            == expected_sidecar_json.as_deref().map(str::as_bytes);
                    let record = PendingMapRollbackRecord {
                        expected_map_json: existing_map_json,
                        expected_sidecar_json,
                        prev_map_exists,
                        prev_map_bytes,
                        prev_map_backup: None,
                        prev_meta_recorded,
                        prev_meta_exists,
                        prev_meta_bytes,
                        prev_fresh_recorded,
                        prev_fresh_exists,
                        prev_fresh_bytes,
                        requires_explicit_commit,
                        commit_confirmed: false,
                    };
                    let record_path = rollback_record_path_for(&path);
                    let persist_rec = serde_json::to_vec_pretty(&record)
                        .map_err(std::io::Error::other)
                        .and_then(|data| {
                            atomic_restore_bytes(&record_path, "thread_map.rollback.record", &data)
                        });
                    if let Err(error) = persist_rec {
                        warn!(path = %record_path.display(), %error, "failed to stage durable map rollback record");
                        if let Some(ref sc_src) = sidecar_src {
                            let _ = std::fs::remove_file(sc_src);
                        }
                        return Err(error);
                    }
                    (Some(record), Some(record_path))
                } else {
                    (None, None)
                };

                Ok(Some(StagedMappingFiles {
                    seq,
                    map_src,
                    map_dst: path,
                    rollback_record,
                    rollback_record_path,
                    sidecar_src,
                    sidecar_dst: sidecar_path,
                }))
            },
        );
        match task.await {
            Ok(res) => res,
            Err(error) => {
                warn!(%error, "session state staging writer failed");
                Err(std::io::Error::other(error))
            }
        }
    }

    /// Runs Phase 1 staging inside a shielded `tokio::spawn` worker owning
    /// `persist_guard`. The [`StagedTransitionGuard`] is constructed inside the
    /// worker before `reply_tx.send(...)`, so even if the caller cancels while
    /// the response sits unconsumed in `reply_rx`, [`StagedTransitionGuard::drop`]
    /// cleans up the unused `.tmp` staging files and releases `mapping_persist_mu`
    /// while `thread_map.json` and `thread_resumable.json` remain untouched.
    async fn run_shielded_transition_stage(
        &self,
        persist_guard: tokio::sync::OwnedMutexGuard<()>,
        snapshot: PersistedMappingSnapshot,
    ) -> std::io::Result<Result<StagedTransitionGuard, tokio::sync::OwnedMutexGuard<()>>> {
        struct CancelFlagGuard {
            flag: Arc<AtomicBool>,
            armed: bool,
        }
        impl Drop for CancelFlagGuard {
            fn drop(&mut self) {
                if self.armed {
                    self.flag.store(true, Ordering::Release);
                }
            }
        }

        let cancelled = Arc::new(AtomicBool::new(false));
        let mut cancel_guard = CancelFlagGuard {
            flag: Arc::clone(&cancelled),
            armed: true,
        };
        let (reply_tx, reply_rx) = tokio::sync::oneshot::channel();
        let mapping_path = self.mapping_path.clone();
        let mapping_order = Arc::clone(&self.mapping_order);
        let worker_cancelled = Arc::clone(&cancelled);
        #[cfg(test)]
        let consume_pause = take_stage_consume_pause(&self.mapping_path);
        #[cfg(test)]
        let sent_notify = consume_pause
            .as_ref()
            .map(|_| Arc::new(tokio::sync::Notify::new()));
        #[cfg(test)]
        let worker_sent_notify = sent_notify.clone();

        tokio::spawn(async move {
            let res = Self::stage_mapping_snapshot_cancellable(
                mapping_path,
                Arc::clone(&mapping_order),
                snapshot,
                Arc::clone(&worker_cancelled),
                PrevSideFilesCapture::META_ONLY,
                false,
            )
            .await;

            let reply = match res {
                Ok(Some(staged)) => {
                    let guard =
                        StagedTransitionGuard::with_staged(mapping_order, persist_guard, staged);
                    Ok(Ok(guard))
                }
                Ok(None) => Ok(Err(persist_guard)),
                Err(error) => Err(error),
            };
            let _ = reply_tx.send(reply);
            #[cfg(test)]
            if let Some(notify) = worker_sent_notify {
                notify.notify_one();
            }
        });

        #[cfg(test)]
        if let (Some((reached, resume)), Some(sent)) = (consume_pause, sent_notify) {
            // Wait until the worker has ALREADY sent `StagedTransitionGuard`
            // into `reply_rx`, then pause right before consuming `reply_rx`.
            sent.notified().await;
            reached.notify_one();
            resume.notified().await;
        }

        match reply_rx.await {
            Ok(res) => {
                cancel_guard.armed = false;
                res
            }
            Err(_) => {
                cancel_guard.armed = false;
                Err(std::io::Error::new(
                    std::io::ErrorKind::Interrupted,
                    "shielded mapping stager terminated before replying",
                ))
            }
        }
    }

    /// Cancel-safe pre-commit capability-transition helper holding an owned
    /// `mapping_persist_mu` guard. Stages `.tmp` files without modifying
    /// `thread_map.json` or `thread_resumable.json`, retries only if an
    /// out-of-band writer superseded our sequence before staging, and returns a
    /// [`StagedTransitionGuard`] promoted synchronously on commit.
    async fn persist_capability_transition_owned(
        &self,
        mut persist_guard: tokio::sync::OwnedMutexGuard<()>,
        mut build_snapshot: impl FnMut(&PoolState) -> Option<PersistedMappingSnapshot>,
    ) -> std::io::Result<StagedTransitionGuard> {
        const MAX_RETRIES: usize = 16;
        for _ in 0..=MAX_RETRIES {
            let snapshot = {
                let state = self.state.read().await;
                build_snapshot(&state)
            };
            let Some(mapping) = snapshot else {
                return Ok(StagedTransitionGuard::empty(
                    Arc::clone(&self.mapping_order),
                    persist_guard,
                ));
            };
            match self
                .run_shielded_transition_stage(persist_guard, mapping)
                .await?
            {
                Ok(staged_guard) => return Ok(staged_guard),
                Err(returned_guard) => {
                    persist_guard = returned_guard;
                    tokio::task::yield_now().await;
                }
            }
        }
        Err(std::io::Error::other(
            "failed to stage updated session resumability state after concurrent supersession",
        ))
    }

    async fn save_meta(&self, snapshot: WorkdirMetaSnapshot) -> std::io::Result<()> {
        Self::write_snapshot(
            self.meta_path.clone(),
            Arc::clone(&self.meta_order),
            snapshot,
        )
        .await
    }

    /// Reserve one pool slot before any ACP process is spawned.
    ///
    /// A dead connection being rebuilt keeps its existing slot. Otherwise a
    /// full pool may suspend the oldest idle connection to make room. The
    /// returned permit remains local while initialization is in flight, so a
    /// failed or cancelled creation releases capacity automatically.
    async fn reserve_admission(
        &self,
        thread_id: &str,
        eviction_candidate: Option<EvictionCandidate>,
        skipped_locked_candidates: usize,
    ) -> Result<OwnedSemaphorePermit, SessionStartError> {
        // Fast path: when rebuilding our own dead slot, when a free permit is
        // available, or when no eviction candidate exists, never touch
        // `mapping_persist_mu` so unrelated sessions cannot stall on another
        // session's mapping disk I/O.
        {
            let mut state = self.state.write().await;
            if let Some(permit) = state.admission_permits.remove(thread_id) {
                drop(state);
                if let Some((_, expected_conn, _, _)) = eviction_candidate {
                    drop_connections_blocking(vec![expected_conn]).await;
                }
                return Ok(permit);
            }
            if let Ok(permit) = Arc::clone(&self.admission).try_acquire_owned() {
                drop(state);
                if let Some((_, expected_conn, _, _)) = eviction_candidate {
                    drop_connections_blocking(vec![expected_conn]).await;
                }
                return Ok(permit);
            }
            if eviction_candidate.is_none() {
                drop(state);
                if skipped_locked_candidates > 0 {
                    warn!(
                        max_sessions = self.max_sessions,
                        skipped_locked_candidates,
                        "pool full but all other sessions were busy during eviction scan"
                    );
                }
                return Err(SessionStartError::PoolExhausted(self.max_sessions));
            }
        }

        // Eviction path: acquire `mapping_persist_mu` BEFORE `self.state.write()`
        // and always drop it BEFORE `drop_connections_blocking` or `teardown_task.await`.
        let mut conns_to_drop: Vec<Arc<Mutex<AcpConnection>>> = Vec::new();
        let (persist_guard, rollback_reconcile) = self.lock_mapping_persist_and_reconcile().await;
        let (permit, prepared_eviction, mapping) = {
            let mut state = self.state.write().await;

            if let Some(permit) = state.admission_permits.remove(thread_id) {
                if let Some((_, expected_conn, _, _)) = eviction_candidate {
                    conns_to_drop.push(expected_conn);
                }
                (Some(Ok(permit)), None, None)
            } else if let Ok(permit) = Arc::clone(&self.admission).try_acquire_owned() {
                if let Some((_, expected_conn, _, _)) = eviction_candidate {
                    conns_to_drop.push(expected_conn);
                }
                (Some(Ok(permit)), None, None)
            } else {
                let mut mapping = None;
                let mut early_err = None;
                let mut prepared_eviction = None;
                if let Some((key, expected_conn, _, sid)) = eviction_candidate {
                    // The candidate was idle when scanned, but it may have started a
                    // turn or been leased since then. Never evict a connection that is busy now.
                    let (busy_or_protected, evict_sid, evict_resumable) = match expected_conn
                        .try_lock()
                    {
                        Err(_) => {
                            warn!(
                                max_sessions = self.max_sessions,
                                "pool full but the idle eviction candidate became busy"
                            );
                            early_err = Some(SessionStartError::PoolExhausted(self.max_sessions));
                            (true, sid, true)
                        }
                        Ok(idle_guard) => {
                            let activity = state.activity.get(&key).map(Arc::as_ref);
                            if candidate_in_flight(activity)
                                || candidate_relaying(
                                    activity,
                                    std::time::Duration::from_secs(AGENT_RELAY_GRACE_SECS),
                                )
                                || candidate_awaiting_permission(
                                    activity,
                                    std::time::Duration::from_secs(self.hung_threshold_secs),
                                )
                                || activity.is_some_and(SessionActivity::has_pending_approval)
                                || activity.is_some_and(SessionActivity::has_active_lease)
                                || state.unpersisted_meta_sids.contains_key(&key)
                            {
                                early_err =
                                    Some(SessionStartError::PoolExhausted(self.max_sessions));
                                (true, sid, idle_guard.supports_load_session)
                            } else {
                                (
                                    false,
                                    idle_guard.acp_session_id.clone().or(sid),
                                    idle_guard.supports_load_session,
                                )
                            }
                        }
                    };
                    if !busy_or_protected {
                        if let Some(removed) =
                            remove_if_same_handle(&mut state.active, &key, &expected_conn)
                        {
                            // `removed` holds one Arc, so dropping `expected_conn` decrements
                            // 2 -> 1 without triggering Drop on the async worker.
                            drop(expected_conn);
                            info!(evicted = %crate::redact::redact_session_ids(&key), "pool full, suspending oldest idle session before replacement spawn");
                            prepared_eviction = Some(prepare_barriered_teardown(
                                &mut state,
                                self.session_registrar.as_ref(),
                                key,
                                removed,
                                evict_sid.as_deref(),
                                Some(evict_resumable),
                            ));
                            mapping = Some(self.snapshot_mapping_state(&state));
                        } else {
                            warn!(evicted = %crate::redact::redact_session_ids(&key), "pool full but eviction candidate changed before removal");
                            conns_to_drop.push(expected_conn);
                        }
                    } else {
                        conns_to_drop.push(expected_conn);
                    }
                } else if skipped_locked_candidates > 0 {
                    warn!(
                        max_sessions = self.max_sessions,
                        skipped_locked_candidates,
                        "pool full but all other sessions were busy during eviction scan"
                    );
                }

                let immediate_permit = if prepared_eviction.is_some() {
                    None
                } else {
                    Some(match early_err {
                        Some(err) => Err(err),
                        None => Arc::clone(&self.admission)
                            .try_acquire_owned()
                            .map_err(|_| SessionStartError::PoolExhausted(self.max_sessions)),
                    })
                };
                (immediate_permit, prepared_eviction, mapping)
            }
        };

        // Spawn non-cancellable barriered teardown *before* any `.await` so the
        // evicted session's process tree exits cleanly and its permit is never
        // leaked if this future is cancelled during `save_mapping`.
        let evicted_teardown = prepared_eviction.map(|prepared| {
            spawn_prepared_teardown_transferring_permit(Arc::clone(&self.state), prepared)
        });
        if let Err(error) = rollback_reconcile {
            warn!(
                path = %self.mapping_path.display(),
                %error,
                "skipping eviction mapping write while pending map rollback remains unresolved"
            );
            drop(persist_guard);
        } else if let Some(mapping) = mapping {
            let _ = self.save_mapping_owned(persist_guard, mapping).await;
        } else {
            drop(persist_guard);
        }
        drop_connections_blocking(conns_to_drop).await;
        if let Some((teardown_task, permit_rx)) = evicted_teardown {
            let exited = teardown_task.await.unwrap_or(false);
            if !exited {
                return Err(SessionStartError::PoolExhausted(self.max_sessions));
            }
            return permit_rx
                .await
                .ok()
                .or_else(|| Arc::clone(&self.admission).try_acquire_owned().ok())
                .ok_or(SessionStartError::PoolExhausted(self.max_sessions));
        }
        permit.unwrap_or_else(|| Err(SessionStartError::PoolExhausted(self.max_sessions)))
    }

    /// Check if session state exists for this thread (active, suspended, or persisted).
    #[allow(dead_code)]
    pub async fn has_active_session(&self, thread_id: &str) -> bool {
        let state = self.state.read().await;
        // Any of these means the thread already has session state.
        if state.suspended.contains_key(thread_id) || state.persisted.contains_key(thread_id) {
            return true;
        }
        if let Some(conn) = state.active.get(thread_id) {
            match conn.try_lock() {
                Ok(c) => return c.alive(),
                Err(_) => return true, // lock held = connection busy streaming = alive
            }
        }
        false
    }

    pub async fn get_or_create(
        &self,
        thread_id: &str,
        working_dir_override: Option<&str>,
        mcp_servers: &[serde_json::Value],
        session_meta: Option<&serde_json::Value>,
    ) -> Result<bool, SessionStartError> {
        self.acquire_session(thread_id, working_dir_override, mcp_servers, session_meta)
            .await
            .map(|guard| guard.is_fresh())
    }

    /// Ensure an active connection exists for `thread_id` and return an RAII
    /// [`SessionGuard`] pinning that connection against background cleanup and
    /// proactive hibernation until the caller starts using it.
    pub async fn acquire_session(
        &self,
        thread_id: &str,
        working_dir_override: Option<&str>,
        mcp_servers: &[serde_json::Value],
        session_meta: Option<&serde_json::Value>,
    ) -> Result<SessionGuard, SessionStartError> {
        let guard = self
            .get_or_restore(
                thread_id,
                working_dir_override,
                mcp_servers,
                session_meta,
                false,
            )
            .await?;
        // Checked on the very connection the prompt will use, so a reaped or respawned agent that
        // came back on another model is caught too.
        if let Some(model) = meta_required_model(session_meta) {
            guard.require_model(model).await?;
        }
        Ok(guard)
    }

    /// Removes an idle live connection whose MCP declaration or env is out of date, keeping its
    /// native session resumable behind a teardown barrier and waiting for the previous process
    /// tree to exit before returning the resumable session id.
    ///
    /// Keeps `guard` alive while acquiring `state.write()` so background sweeps (`cleanup_idle`,
    /// `hibernate_idle_sessions`, `reclaim_idle_session`, capacity eviction) cannot race in an
    /// unprotected window. If a concurrent `suspend_session_with_guard` or `reset_session` already
    /// removed the active entry, returns `ContextChangeSuspension::Removed(guard)` so the caller
    /// loops back to the atomic `state.hibernating` / `active` / `suspended` check.
    async fn suspend_for_context_change(
        &self,
        thread_id: &str,
        guard: SessionGuard,
        declared: &[serde_json::Value],
        session_meta: Option<&serde_json::Value>,
    ) -> Result<ContextChangeSuspension, SessionStartError> {
        let Some(handle) = guard.conn_handle().cloned() else {
            return Ok(ContextChangeSuspension::Removed(guard));
        };
        let (persist_guard, rollback_reconcile) = self.lock_mapping_persist_and_reconcile().await;
        if let Err(error) = rollback_reconcile {
            drop(persist_guard);
            return Err(anyhow::Error::new(error)
                .context("Failed to reconcile pending session state rollback")
                .into());
        }
        let mut validated_sid: Option<String> = None;
        let rollback_guard = self
            .persist_capability_transition_owned(persist_guard, |state| {
                validated_sid = None;
                let same_active = state
                    .active
                    .get(thread_id)
                    .is_some_and(|current| Arc::ptr_eq(current, &handle));
                if !same_active {
                    return None;
                }
                let activity = state.activity.get(thread_id).map(Arc::as_ref);
                if candidate_in_flight(activity)
                    || candidate_relaying(
                        activity,
                        std::time::Duration::from_secs(AGENT_RELAY_GRACE_SECS),
                    )
                    || candidate_awaiting_permission(
                        activity,
                        std::time::Duration::from_secs(self.hung_threshold_secs),
                    )
                    || activity.is_some_and(SessionActivity::has_pending_approval)
                    || activity.is_some_and(|a| a.active_lease_count() > 1)
                {
                    return None;
                }
                let sid = handle.try_lock().ok().and_then(|conn| {
                    let sid = conn.acp_session_id.clone()?;
                    (conn.supports_load_session
                        && (mcp_declaration_changed(&conn.mcp_servers, declared)
                            || env_changed(conn.stable_env.as_ref(), session_meta)))
                    .then_some(sid)
                })?;
                let snapshot =
                    self.same_sid_capability_transition_snapshot(state, thread_id, &sid, true)?;
                validated_sid = Some(sid);
                Some(snapshot)
            })
            .await
            .map_err(|error| {
                anyhow::Error::new(error)
                    .context("Failed to persist updated session resumability state")
            })?;

        let pre_suspend_persisted = rollback_guard.has_staged();
        let (expected_reset_epoch, pending_meta_sid, pending_meta_wd, pending_meta_snapshot) = {
            let state = self.state.read().await;
            let same_active = state
                .active
                .get(thread_id)
                .is_some_and(|current| Arc::ptr_eq(current, &handle));
            if !same_active {
                drop(state);
                drop(rollback_guard);
                return Ok(ContextChangeSuspension::Removed(guard));
            }
            let activity = state.activity.get(thread_id).map(Arc::as_ref);
            if candidate_in_flight(activity)
                || candidate_relaying(
                    activity,
                    std::time::Duration::from_secs(AGENT_RELAY_GRACE_SECS),
                )
                || candidate_awaiting_permission(
                    activity,
                    std::time::Duration::from_secs(self.hung_threshold_secs),
                )
                || activity.is_some_and(SessionActivity::has_pending_approval)
                || activity.is_some_and(|a| a.active_lease_count() > 1)
            {
                drop(state);
                drop(rollback_guard);
                return Ok(ContextChangeSuspension::Reuse(guard));
            }
            let checked_sid = if pre_suspend_persisted {
                let Some(sid) = validated_sid.clone() else {
                    drop(state);
                    drop(rollback_guard);
                    return Ok(ContextChangeSuspension::Reuse(guard));
                };
                sid
            } else {
                let maybe_sid = handle.try_lock().ok().and_then(|conn| {
                    let sid = conn.acp_session_id.clone()?;
                    if !conn.supports_load_session
                        || !(mcp_declaration_changed(&conn.mcp_servers, declared)
                            || env_changed(conn.stable_env.as_ref(), session_meta))
                    {
                        return None;
                    }
                    Some(sid)
                });
                let Some(sid) = maybe_sid else {
                    drop(state);
                    drop(rollback_guard);
                    return Ok(ContextChangeSuspension::Reuse(guard));
                };
                sid
            };
            let target_sid_opt = (!checked_sid.is_empty()).then_some(checked_sid);
            let pending_wd = state.session_workdirs.get(thread_id).cloned();
            let pending_meta = (pending_wd.is_some()
                && state.unpersisted_meta_sids.get(thread_id) == Some(&target_sid_opt))
            .then(|| {
                self.snapshot_meta(
                    &state,
                    Some((thread_id, target_sid_opt.as_deref(), pending_wd.as_deref())),
                )
            });
            (
                state.reset_epoch(thread_id),
                target_sid_opt,
                pending_wd,
                pending_meta,
            )
        };
        let mut pending_meta_confirmed = false;
        if let Some(meta_snapshot) = pending_meta_snapshot {
            if let Err(error) = self.save_meta(meta_snapshot).await {
                drop(rollback_guard);
                return Err(anyhow::Error::new(error)
                    .context("Failed to persist session metadata before suspend")
                    .into());
            }
            pending_meta_confirmed = true;
        }

        // Promote staged capability files in `spawn_blocking` WITHOUT holding `state.write()`.
        let staged_commit = pre_suspend_persisted
            .then(|| {
                validated_sid.as_ref().map(|sid| StagedCapabilityCommit {
                    thread_id: thread_id.to_string(),
                    session_id: sid.clone(),
                    next_resumable: true,
                    expected_reset_epoch,
                })
            })
            .flatten();
        let persist_guard = rollback_guard
            .commit_async(Arc::clone(&self.state), staged_commit)
            .await
            .map_err(|error| {
                anyhow::Error::new(error)
                    .context("Failed to commit updated session resumability state")
            })?;

        let (sid, prepared, mapping) = {
            let mut state = self.state.write().await;
            if pending_meta_confirmed && state.reset_epoch(thread_id) == expected_reset_epoch {
                if let Some(wd) = pending_meta_wd {
                    state
                        .persisted_workdirs
                        .insert(thread_id.to_string(), (pending_meta_sid.clone(), wd));
                }
                if state.unpersisted_meta_sids.get(thread_id) == Some(&pending_meta_sid) {
                    state.unpersisted_meta_sids.remove(thread_id);
                }
                if let Some(entry) = state.unpersisted_active.get_mut(thread_id) {
                    entry.needs_meta = false;
                }
            }
            let same_active = state
                .active
                .get(thread_id)
                .is_some_and(|current| Arc::ptr_eq(current, &handle));
            if !same_active {
                drop(state);
                drop(persist_guard);
                return Ok(ContextChangeSuspension::Removed(guard));
            }
            let activity = state.activity.get(thread_id).map(Arc::as_ref);
            if candidate_in_flight(activity)
                || candidate_relaying(
                    activity,
                    std::time::Duration::from_secs(AGENT_RELAY_GRACE_SECS),
                )
                || candidate_awaiting_permission(
                    activity,
                    std::time::Duration::from_secs(self.hung_threshold_secs),
                )
                || activity.is_some_and(SessionActivity::has_pending_approval)
                || activity.is_some_and(|a| a.active_lease_count() > 1)
            {
                drop(state);
                drop(persist_guard);
                return Ok(ContextChangeSuspension::Reuse(guard));
            }
            let should_suspend = if pre_suspend_persisted {
                let Some(sid) = validated_sid else {
                    drop(state);
                    drop(persist_guard);
                    return Ok(ContextChangeSuspension::Reuse(guard));
                };
                sid
            } else {
                let maybe_sid = handle.try_lock().ok().and_then(|conn| {
                    let sid = conn.acp_session_id.clone()?;
                    // Without session/load the replacement would start a new conversation.
                    if !conn.supports_load_session
                        || !(mcp_declaration_changed(&conn.mcp_servers, declared)
                            || env_changed(conn.stable_env.as_ref(), session_meta))
                    {
                        return None;
                    }
                    Some(sid)
                });
                let Some(should_suspend) = maybe_sid else {
                    drop(state);
                    drop(persist_guard);
                    return Ok(ContextChangeSuspension::Reuse(guard));
                };
                should_suspend
            };
            let Some(removed) = remove_if_same_handle(&mut state.active, thread_id, &handle) else {
                drop(state);
                drop(persist_guard);
                return Ok(ContextChangeSuspension::Removed(guard));
            };
            info!(thread_id = %crate::redact::redact_session_ids(thread_id), "MCP servers or env changed, respawning idle session");
            let prepared = prepare_barriered_teardown(
                &mut state,
                self.session_registrar.as_ref(),
                thread_id.to_string(),
                removed,
                Some(&should_suspend),
                Some(true),
            );
            let mapping = (!pre_suspend_persisted).then(|| self.snapshot_mapping_state(&state));
            (should_suspend, prepared, mapping)
        };
        // Release our duplicate Arcs (strong count 3 -> 2 -> 1 without triggering
        // Drop on the async worker) and launch non-cancellable teardown *before*
        // any `.await`.
        drop(handle);
        drop(guard.into_conn_handle());
        let teardown_task = spawn_prepared_teardown(Arc::clone(&self.state), prepared);
        if let Some(mapping) = mapping {
            let _ = self.save_mapping_owned(persist_guard, mapping).await;
        } else {
            drop(persist_guard);
        }
        let exited = teardown_task.await.unwrap_or(false);
        if exited {
            Ok(ContextChangeSuspension::Suspended(sid))
        } else {
            Err(anyhow!(
                "failed to terminate previous session process for {}",
                crate::redact::redact_session_ids(thread_id)
            )
            .into())
        }
    }

    /// Drops a thread's connection and waits for its child process group to exit,
    /// keeping its session id suspended behind a teardown barrier so concurrent
    /// acquisitions wait for exit before `session/load`.
    pub async fn suspend_session(&self, thread_id: &str) -> Result<()> {
        self.suspend_session_with_guard(thread_id, None).await
    }

    /// Variant of [`Self::suspend_session`] that takes ownership of an active
    /// [`SessionGuard`] held by the caller:
    /// - Validates handle identity (`Arc::ptr_eq`) under `state.write()` so a
    ///   stale guard from a connection superseded by `reset_session` never tears
    ///   down its successor.
    /// - Resolves the resumable `session_id` lock-free from `persisted` /
    ///   `cancel_handles` if `try_lock()` is busy so concurrent resumptions never
    ///   lose the SID.
    /// - Registers a `TeardownStatus::InProgress` barrier in `state.hibernating`
    ///   and retains the admission permit under `state.write()` before releasing
    ///   the lock.
    /// - Propagates teardown failure as `Err` so callers do not blindly run
    ///   `session/load` against a still-running predecessor.
    pub async fn suspend_session_with_guard(
        &self,
        thread_id: &str,
        guard: Option<SessionGuard>,
    ) -> Result<()> {
        let guard_conn = guard.and_then(SessionGuard::into_conn_handle);
        let (persist_guard, rollback_reconcile) = self.lock_mapping_persist_and_reconcile().await;
        if let Err(error) = rollback_reconcile {
            drop(persist_guard);
            if let Some(conn) = guard_conn {
                drop_connections_blocking(vec![conn]).await;
            }
            return Err(anyhow::Error::new(error)
                .context("Failed to reconcile pending session state rollback"));
        }
        let mut validated = None;
        let rollback_guard = match self
            .persist_capability_transition_owned(persist_guard, |state| {
                validated = None;
                let target = match guard_conn.as_ref() {
                    Some(expected) => state
                        .active
                        .get(thread_id)
                        .filter(|h| Arc::ptr_eq(h, expected))
                        .cloned(),
                    None => state.active.get(thread_id).cloned(),
                }?;
                let (sid, resumable) = match target.try_lock() {
                    Ok(conn) => (
                        conn.acp_session_id
                            .clone()
                            .or_else(|| state.persisted.get(thread_id).cloned())
                            .or_else(|| {
                                state
                                    .cancel_handles
                                    .get(thread_id)
                                    .map(|(_, sid)| sid.clone())
                            }),
                        Some(conn.supports_load_session),
                    ),
                    Err(_) => (
                        state.persisted.get(thread_id).cloned().or_else(|| {
                            state
                                .cancel_handles
                                .get(thread_id)
                                .map(|(_, sid)| sid.clone())
                        }),
                        state.persisted_resumable.get(thread_id).copied(),
                    ),
                };
                let snapshot = match (sid.as_deref(), resumable) {
                    (Some(s), Some(next)) => {
                        self.same_sid_capability_transition_snapshot(state, thread_id, s, next)
                    }
                    _ => None,
                };
                validated = Some((target, sid, resumable));
                snapshot
            })
            .await
        {
            Ok(guard) => guard,
            Err(error) => {
                let mut to_drop = Vec::new();
                if let Some((target, _, _)) = validated {
                    to_drop.push(target);
                }
                if let Some(conn) = guard_conn {
                    to_drop.push(conn);
                }
                drop_connections_blocking(to_drop).await;
                return Err(anyhow::Error::new(error)
                    .context("Failed to persist updated session resumability state"));
            }
        };

        let Some((target_handle, validated_sid, validated_resumable)) = validated else {
            drop(rollback_guard);
            if let Some(conn) = guard_conn {
                drop_connections_blocking(vec![conn]).await;
            }
            return Ok(());
        };

        let pre_suspend_persisted = rollback_guard.has_staged();
        let target_sid_opt = validated_sid
            .as_deref()
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let (expected_reset_epoch, pending_meta_wd, pending_meta_snapshot) = {
            let state = self.state.read().await;
            let still_same = state
                .active
                .get(thread_id)
                .is_some_and(|current| Arc::ptr_eq(current, &target_handle));
            if !still_same {
                drop(state);
                drop(rollback_guard);
                let mut to_drop = vec![target_handle];
                if let Some(conn) = guard_conn {
                    to_drop.push(conn);
                }
                drop_connections_blocking(to_drop).await;
                return Ok(());
            }
            let pending_wd = state.session_workdirs.get(thread_id).cloned();
            let pending_meta = (pending_wd.is_some()
                && state.unpersisted_meta_sids.get(thread_id) == Some(&target_sid_opt))
            .then(|| {
                self.snapshot_meta(
                    &state,
                    Some((thread_id, target_sid_opt.as_deref(), pending_wd.as_deref())),
                )
            });
            (state.reset_epoch(thread_id), pending_wd, pending_meta)
        };
        let mut pending_meta_confirmed = false;
        if let Some(meta_snapshot) = pending_meta_snapshot {
            if let Err(error) = self.save_meta(meta_snapshot).await {
                drop(rollback_guard);
                let mut to_drop = vec![target_handle];
                if let Some(conn) = guard_conn {
                    to_drop.push(conn);
                }
                drop_connections_blocking(to_drop).await;
                return Err(anyhow::Error::new(error)
                    .context("Failed to persist session metadata before suspend"));
            }
            pending_meta_confirmed = true;
        }

        // Promote staged capability files in `spawn_blocking` WITHOUT holding `state.write()`.
        let staged_commit = pre_suspend_persisted
            .then(|| {
                validated_sid
                    .as_ref()
                    .zip(validated_resumable)
                    .map(|(sid, next_resumable)| StagedCapabilityCommit {
                        thread_id: thread_id.to_string(),
                        session_id: sid.clone(),
                        next_resumable,
                        expected_reset_epoch,
                    })
            })
            .flatten();
        let persist_guard = match rollback_guard
            .commit_async(Arc::clone(&self.state), staged_commit)
            .await
        {
            Ok(guard) => guard,
            Err(error) => {
                let mut to_drop = vec![target_handle];
                if let Some(conn) = guard_conn {
                    to_drop.push(conn);
                }
                drop_connections_blocking(to_drop).await;
                return Err(anyhow::Error::new(error)
                    .context("Failed to commit updated session resumability state"));
            }
        };

        let (prepared, mapping) = {
            let mut state = self.state.write().await;
            if pending_meta_confirmed && state.reset_epoch(thread_id) == expected_reset_epoch {
                if let Some(wd) = pending_meta_wd {
                    state
                        .persisted_workdirs
                        .insert(thread_id.to_string(), (target_sid_opt.clone(), wd));
                }
                if state.unpersisted_meta_sids.get(thread_id) == Some(&target_sid_opt) {
                    state.unpersisted_meta_sids.remove(thread_id);
                }
                if let Some(entry) = state.unpersisted_active.get_mut(thread_id) {
                    entry.needs_meta = false;
                }
            }
            let Some(handle) = remove_if_same_handle(&mut state.active, thread_id, &target_handle)
            else {
                drop(state);
                drop(persist_guard);
                let mut to_drop = vec![target_handle];
                if let Some(conn) = guard_conn {
                    to_drop.push(conn);
                }
                drop_connections_blocking(to_drop).await;
                return Ok(());
            };
            // `handle` still owns an Arc, so dropping `target_handle` lowers the
            // strong count without running `AcpConnection::drop` on the async worker.
            drop(target_handle);
            if validated_sid.is_some() {
                info!(thread_id = %crate::redact::redact_session_ids(thread_id), "agent lost its session, restoring it");
            }
            let prepared = prepare_barriered_teardown(
                &mut state,
                self.session_registrar.as_ref(),
                thread_id.to_string(),
                handle,
                validated_sid.as_deref(),
                validated_resumable,
            );
            let mapping = (!pre_suspend_persisted).then(|| self.snapshot_mapping_state(&state));
            (prepared, mapping)
        };

        // Release `guard_conn` before spawning teardown so `prepared.conn` is the sole Arc
        // (strong count 2 -> 1 without triggering Drop on the async worker).
        let stale_drop_task = match guard_conn {
            Some(conn) if Arc::ptr_eq(&conn, &prepared.conn) => {
                drop(conn);
                None
            }
            Some(conn) => Some(tokio::spawn(drop_connections_blocking(vec![conn]))),
            None => None,
        };
        // Spawn detached teardown *before* any `.await` so cancelling this future
        // during `save_mapping_owned` still tears down the old process and resolves the barrier.
        let teardown_task = spawn_prepared_teardown(Arc::clone(&self.state), prepared);

        if let Some(mapping) = mapping {
            let _ = self.save_mapping_owned(persist_guard, mapping).await;
        } else {
            drop(persist_guard);
        }
        if let Some(task) = stale_drop_task {
            let _ = task.await;
        }
        let exited = teardown_task.await.unwrap_or(false);
        if exited {
            Ok(())
        } else {
            Err(anyhow!(
                "failed to terminate previous session process for {}",
                crate::redact::redact_session_ids(thread_id)
            ))
        }
    }

    /// Restore only a known native session, without a prompt or output attachment.
    pub async fn restore_for_config(
        &self,
        thread_id: &str,
        mcp_servers: &[serde_json::Value],
        meta: Option<&serde_json::Value>,
    ) -> Result<()> {
        self.get_or_restore(thread_id, None, mcp_servers, meta, true)
            .await?;
        Ok(())
    }

    async fn get_or_restore(
        &self,
        thread_id: &str,
        working_dir_override: Option<&str>,
        mcp_servers: &[serde_json::Value],
        session_meta: Option<&serde_json::Value>,
        restore_only: bool,
    ) -> Result<SessionGuard, SessionStartError> {
        const MAX_RECONCILE_RETRIES: usize = 4;
        for _ in 0..=MAX_RECONCILE_RETRIES {
            if let Some(guard) = self
                .get_or_restore_once(
                    thread_id,
                    working_dir_override,
                    mcp_servers,
                    session_meta,
                    restore_only,
                )
                .await?
            {
                return Ok(guard);
            }
        }
        Err(anyhow!("Session state changed during rollback reconciliation").into())
    }

    async fn get_or_restore_once(
        &self,
        thread_id: &str,
        working_dir_override: Option<&str>,
        mcp_servers: &[serde_json::Value],
        session_meta: Option<&serde_json::Value>,
        restore_only: bool,
    ) -> Result<Option<SessionGuard>, SessionStartError> {
        if self.has_pending_rollback() {
            let (persist_guard, reconcile_res) = self.lock_mapping_persist_and_reconcile().await;
            drop(persist_guard);
            if let Err(error) = reconcile_res {
                return Err(anyhow::Error::new(error)
                    .context("Failed to reconcile pending session state rollback")
                    .into());
            }
        }
        let working_dir_override = working_dir_override.or_else(|| meta_working_dir(session_meta));
        let credentials_lock = self.credentials_lock(thread_id);
        let credentials_guard = Arc::clone(&credentials_lock).lock_owned().await;
        let create_gate = {
            let mut state = self.state.write().await;
            if restore_only
                && !state.persisted.contains_key(thread_id)
                && !state.active.contains_key(thread_id)
            {
                return Err(anyhow!("No saved native session to restore").into());
            }
            // A non-empty declaration updates the stored set used by the next
            // spawn. An idle live agent is respawned below when it differs.
            if !restore_only
                && !mcp_servers.is_empty()
                && state.session_mcp_servers.get(thread_id).map(Vec::as_slice) != Some(mcp_servers)
            {
                state
                    .session_mcp_servers
                    .insert(thread_id.to_string(), mcp_servers.to_vec());
            }
            if let Some(meta) = session_meta.filter(|_| !restore_only) {
                if state.session_meta.get(thread_id) != Some(meta) {
                    state
                        .session_meta
                        .insert(thread_id.to_string(), meta.clone());
                }
            }
            get_or_insert_gate(&mut state.creating, thread_id)
        };
        // A live agent keeps its spawn-time env; credentials reach it through
        // these files, refreshed on every prompt.
        let (result, credentials_guard) = Self::write_credentials(
            self.credentials_root.clone(),
            thread_id.to_string(),
            session_meta.cloned(),
            credentials_guard,
        )
        .await;
        if let Err(error) = result {
            warn!(%error, "could not write session credentials");
        }
        drop(credentials_guard);
        let _create_guard = create_gate.lock().await;

        if self.has_pending_rollback() {
            let (persist_guard, reconcile_res) = self.lock_mapping_persist_and_reconcile().await;
            drop(persist_guard);
            if let Err(error) = reconcile_res {
                return Err(anyhow::Error::new(error)
                    .context("Failed to reconcile pending session state rollback")
                    .into());
            }
        }

        // Atomically check for an in-flight teardown barrier AND snapshot
        // `active`/`suspended` under the *same* `state.read()`. If a barrier is
        // present, or if an active connection is concurrently removed/replaced
        // before context-change respawn or dead-connection rebuild, loop back
        // (bounded by `MAX_RESTORE_RETRIES`) so we always wait for `Completed`
        // (or fail closed on `Failed`/closed) and recover `state.suspended`.
        const MAX_RESTORE_RETRIES: usize = 16;
        let mut had_existing = false;
        let mut attempts = 0usize;
        let (
            saved_session_id,
            saved_resumability,
            preserve_saved_sid,
            origin_reset_epoch,
            origin_persisted_sid,
            origin_persisted_resumable,
        ) = loop {
            attempts += 1;
            if attempts > MAX_RESTORE_RETRIES {
                return Err(anyhow!(
                    "session state changed repeatedly while restoring {}",
                    crate::redact::redact_session_ids(thread_id)
                )
                .into());
            }

            enum RestoreSnapshot {
                Wait(tokio::sync::watch::Receiver<TeardownStatus>),
                Ready(
                    Option<SessionGuard>,
                    Option<(String, SuspendedResumability, bool)>,
                    u64,
                    Option<String>,
                    Option<bool>,
                ),
            }

            let snapshot = {
                let state = self.state.read().await;
                if let Some(rx) = state.hibernating.get(thread_id).cloned() {
                    RestoreSnapshot::Wait(rx)
                } else {
                    let reset_epoch = state.reset_epoch(thread_id);
                    let persisted_sid = state.persisted.get(thread_id).cloned();
                    let persisted_resumable = state.persisted_resumable.get(thread_id).copied();
                    let existing = state.active.get(thread_id).cloned().and_then(|conn| {
                        let activity = state.activity.get(thread_id).cloned()?;
                        activity.acquire_lease();
                        Some(SessionGuard {
                            thread_id: thread_id.to_string(),
                            conn: Some(conn),
                            activity,
                            is_fresh: false,
                        })
                    });
                    let suspended = state.suspended.get(thread_id).cloned().map(|sid| {
                        let resumability = match persisted_resumable {
                            Some(true) => SuspendedResumability::Resumable,
                            Some(false) => SuspendedResumability::NonResumable,
                            None => SuspendedResumability::LegacyUnknown,
                        };
                        let from_dead_rebuild = state.suspended_dead_rebuild.contains(thread_id);
                        (sid, resumability, from_dead_rebuild)
                    });
                    RestoreSnapshot::Ready(
                        existing,
                        suspended,
                        reset_epoch,
                        persisted_sid,
                        persisted_resumable,
                    )
                }
            };

            let (existing, suspended_entry, reset_epoch, persisted_sid, persisted_resumable) =
                match snapshot {
                    RestoreSnapshot::Wait(mut rx) => {
                        match rx
                            .wait_for(|status| *status != TeardownStatus::InProgress)
                            .await
                        {
                            Ok(status) if *status == TeardownStatus::Completed => continue,
                            Ok(status) => {
                                return Err(anyhow!(
                                    "hibernating session teardown did not complete ({status:?})"
                                )
                                .into());
                            }
                            Err(_) => {
                                return Err(anyhow!(
                                    "hibernating session teardown channel closed before completion"
                                )
                                .into());
                            }
                        }
                    }
                    RestoreSnapshot::Ready(
                        existing,
                        suspended_entry,
                        reset_epoch,
                        persisted_sid,
                        persisted_resumable,
                    ) => (
                        existing,
                        suspended_entry,
                        reset_epoch,
                        persisted_sid,
                        persisted_resumable,
                    ),
                };

            let Some(guard) = existing else {
                let (saved_sid, resumability, from_dead_rebuild) = match suspended_entry {
                    Some((sid, resumability, from_dead_rebuild)) => {
                        (Some(sid), resumability, from_dead_rebuild)
                    }
                    None => (None, SuspendedResumability::LegacyUnknown, false),
                };
                // Preserve the saved SID on transient `session/load` failures when
                // the suspended session was cleanly suspended (not a dead-connection
                // crash rebuild, even if the initiating caller was cancelled) and
                // not known to be non-resumable.
                let preserve =
                    !from_dead_rebuild && resumability != SuspendedResumability::NonResumable;
                break (
                    saved_sid,
                    resumability,
                    preserve,
                    reset_epoch,
                    persisted_sid,
                    persisted_resumable,
                );
            };

            had_existing = true;
            // Never await the existing connection's mutex here: we hold the
            // per-thread creating gate, so blocking on a hung connection would
            // permanently jam ALL future messages for this thread_id (F1).
            // Lock held = busy streaming = alive (same convention as
            // has_active_session); cleanup_idle owns hung recovery.
            let conn_handle = guard.conn_handle().cloned().expect("live session guard");
            let Ok(mut conn) = conn_handle.try_lock() else {
                self.ensure_busy_active_session_persisted(thread_id, &conn_handle)
                    .await?;
                let guard = if restore_only {
                    guard
                } else {
                    self.claim_fresh_for_guard(thread_id, guard).await?
                };
                return Ok(Some(guard));
            };
            if conn.alive() {
                conn.last_active = Instant::now();
                guard.activity.touch();
                let reuse_sid = conn.acp_session_id.clone();
                let reuse_resumable = conn.supports_load_session;
                // The agent read its MCP tool lists and env when it
                // started. When either has changed since, suspend it between
                // turns, as the idle sweep does, so the spawn below resumes the
                // same conversation with them. Never mid-turn.
                let needs_context_respawn = !restore_only
                    && conn.supports_load_session
                    && (mcp_declaration_changed(&conn.mcp_servers, mcp_servers)
                        || env_changed(conn.stable_env.as_ref(), session_meta));
                drop(conn);
                if !needs_context_respawn {
                    self.ensure_active_session_persisted(
                        thread_id,
                        &conn_handle,
                        reuse_sid.as_deref(),
                        reuse_resumable,
                    )
                    .await?;
                    let guard = if restore_only {
                        guard
                    } else {
                        self.claim_fresh_for_guard(thread_id, guard).await?
                    };
                    return Ok(Some(guard));
                }
                drop(conn_handle);
                #[cfg(test)]
                if let Some((reached, resume)) = take_pause(&CONTEXT_RESPAWN_PAUSE, thread_id) {
                    reached.notify_one();
                    resume.notified().await;
                }
                match self
                    .suspend_for_context_change(thread_id, guard, mcp_servers, session_meta)
                    .await?
                {
                    ContextChangeSuspension::Suspended(sid) => {
                        break (
                            Some(sid.clone()),
                            SuspendedResumability::Resumable,
                            true,
                            reset_epoch,
                            Some(sid),
                            Some(true),
                        );
                    }
                    ContextChangeSuspension::Reuse(guard) => {
                        if let Some(reuse_conn) = guard.conn_handle().cloned() {
                            self.ensure_active_session_persisted(
                                thread_id,
                                &reuse_conn,
                                reuse_sid.as_deref(),
                                reuse_resumable,
                            )
                            .await?;
                        }
                        let guard = if restore_only {
                            guard
                        } else {
                            self.claim_fresh_for_guard(thread_id, guard).await?
                        };
                        return Ok(Some(guard));
                    }
                    ContextChangeSuspension::Removed(guard) => {
                        if let Some(conn) = guard.into_conn_handle() {
                            drop_connections_blocking(vec![conn]).await;
                        }
                        continue;
                    }
                }
            } else {
                let dead_sid = conn.acp_session_id.clone();
                let dead_resumable = conn.supports_load_session;
                drop(conn);
                #[cfg(test)]
                if let Some((reached, resume)) = take_pause(&DEAD_CONN_REBUILD_PAUSE, thread_id) {
                    reached.notify_one();
                    resume.notified().await;
                }
                // Under a single `state.write()`, verify this exact dead entry is
                // still registered in `state.active`, remove it, install a
                // barriered `PreparedTeardown` (retaining `admission_permit`,
                // publishing `state.hibernating`, and recording `suspended_dead_rebuild`
                // so fallback semantics survive caller cancellation), then await exit
                // confirmation before looping back to read the authoritative SID.
                let (persist_guard, rollback_reconcile) =
                    self.lock_mapping_persist_and_reconcile().await;
                let prepared_dead = {
                    let mut state = self.state.write().await;
                    if let Some(removed) =
                        remove_if_same_handle(&mut state.active, thread_id, &conn_handle)
                    {
                        let prepared = prepare_barriered_teardown(
                            &mut state,
                            self.session_registrar.as_ref(),
                            thread_id.to_string(),
                            removed,
                            dead_sid.as_deref(),
                            Some(dead_resumable),
                        );
                        if dead_sid.is_some() {
                            state.suspended_dead_rebuild.insert(thread_id.to_string());
                        }
                        let mapping = self.snapshot_mapping_state(&state);
                        Some((prepared, mapping))
                    } else {
                        None
                    }
                };
                if let Some((prepared, mapping)) = prepared_dead {
                    // Release our duplicate Arcs (strong count 3 -> 2 -> 1 without
                    // triggering Drop on the async worker) and launch non-cancellable
                    // teardown *before* any `.await`.
                    drop(conn_handle);
                    drop(guard.into_conn_handle());
                    let teardown_task = spawn_prepared_teardown(Arc::clone(&self.state), prepared);
                    if let Err(error) = rollback_reconcile {
                        warn!(
                            path = %self.mapping_path.display(),
                            %error,
                            "skipping dead-connection mapping write while pending map rollback remains unresolved"
                        );
                        drop(persist_guard);
                    } else {
                        let _ = self.save_mapping_owned(persist_guard, mapping).await;
                    }
                    let exited = teardown_task.await.unwrap_or(false);
                    if !exited {
                        return Err(anyhow!(
                            "failed to terminate dead session process for {}",
                            crate::redact::redact_session_ids(thread_id)
                        )
                        .into());
                    }
                } else {
                    // A concurrent path (`suspend_session_with_guard`, `cleanup_idle`,
                    // `reset_session`) already removed this dead connection; release
                    // `persist_guard` BEFORE offloading stale drops off the async worker,
                    // then loop back to await any barrier and read authoritative state.
                    drop(persist_guard);
                    drop(guard.into_conn_handle());
                    drop_connections_blocking(vec![conn_handle]).await;
                }
                continue;
            }
        };

        if restore_only {
            let _credentials_guard = credentials_lock.lock().await;
            if saved_session_id.is_none() {
                return Err(anyhow!("No saved native session to restore").into());
            }
            if !mcp_servers.is_empty() || session_meta.is_some() {
                let mut state = self.state.write().await;
                if !mcp_servers.is_empty() {
                    state
                        .session_mcp_servers
                        .insert(thread_id.to_string(), mcp_servers.to_vec());
                }
                if let Some(meta) = session_meta {
                    state
                        .session_meta
                        .insert(thread_id.to_string(), meta.clone());
                }
            }
        }

        // Snapshot active handles so we can inspect them outside the state lock.
        // The activity handle comes along because a session can be mid-turn while
        // its connection mutex is free: a turn parked on an out-of-band reply (for
        // example `session/request_permission`) holds no lock and emits no ACP
        // traffic, so `try_lock` and `last_active` both make it look like the
        // oldest idle session.
        let snapshot: ActiveWithActivity = {
            let state = self.state.read().await;
            state
                .active
                .iter()
                .filter(|(k, _)| !state.unpersisted_meta_sids.contains_key(*k))
                .map(|(k, v)| (k.clone(), Arc::clone(v), state.activity.get(k).cloned()))
                .collect()
        };

        let relay_grace = std::time::Duration::from_secs(AGENT_RELAY_GRACE_SECS);
        let hung_threshold = std::time::Duration::from_secs(self.hung_threshold_secs);
        let mut eviction_candidate: Option<EvictionCandidate> = None;
        let mut skipped_locked_candidates = 0usize;
        let mut skipped_in_flight_candidates = 0usize;
        let mut skipped_relaying_candidates = 0usize;
        let mut skipped_permission_candidates = 0usize;
        for (key, conn, activity) in snapshot {
            if key == thread_id {
                continue;
            }
            if activity
                .as_deref()
                .is_some_and(SessionActivity::has_active_lease)
            {
                skipped_locked_candidates += 1;
                continue;
            }
            // Never suspend a session whose agent-initiated turn is mid-relay.
            // That turn carries no client request id, so nothing downstream can
            // tell it apart from a turn that simply never ends: killing the agent
            // strands the consumer on a stream that stops without a terminal
            // update. `in_flight` does not cover this — it is false for the whole
            // relay — so the relay stamp is checked on its own.
            if candidate_relaying(activity.as_deref(), relay_grace) {
                skipped_relaying_candidates += 1;
                continue;
            }
            // The relay stamp ages out while a human is deciding; the wait
            // itself is what says the turn is still alive.
            if candidate_awaiting_permission(activity.as_deref(), hung_threshold)
                || activity
                    .as_deref()
                    .is_some_and(SessionActivity::has_pending_approval)
            {
                skipped_permission_candidates += 1;
                continue;
            }
            // Never suspend a session that still has a turn in flight. Doing so
            // kills the agent process mid-turn: every pending tool call fails with
            // "Tool use aborted", the client's replies are dropped as belonging to
            // a superseded turn, and the turn ends without a stop reason, so the
            // conversation appears stuck forever. Genuinely hung turns are still
            // reclaimed by `cleanup_idle` via `classify_hung`.
            if candidate_in_flight(activity.as_deref()) {
                skipped_in_flight_candidates += 1;
                continue;
            }
            let conn_handle = Arc::clone(&conn);
            let Ok(conn) = conn.try_lock() else {
                skipped_locked_candidates += 1;
                continue;
            };
            let effective_last =
                effective_last_active_instant(conn.last_active, activity.as_deref());
            let candidate = (
                key,
                conn_handle,
                effective_last,
                conn.acp_session_id.clone(),
            );
            if better_candidate(
                eviction_candidate.as_ref().map(|(_, _, t, _)| *t),
                candidate.2,
            ) {
                eviction_candidate = Some(candidate);
            }
        }

        let admission_permit = self
            .reserve_admission(
                thread_id,
                eviction_candidate,
                skipped_locked_candidates
                    + skipped_in_flight_candidates
                    + skipped_relaying_candidates
                    + skipped_permission_candidates,
            )
            .await?;

        // Resolve effective working directory: stored per-session > explicit override > global config.
        // Stored value has highest priority to enforce immutability (ADR §4.5),
        // but ONLY when the thread actually has a confirmed persisted/suspended/active
        // session — never let an orphaned `cwd` from a failed unconfirmed attempt
        // override a new explicit workspace request.
        let (stored_workdir, session_mcp_servers) = {
            let state = self.state.read().await;
            let has_confirmed_session = saved_session_id.is_some()
                || state.persisted.contains_key(thread_id)
                || state.active.contains_key(thread_id);
            let stored = if has_confirmed_session {
                state.session_workdirs.get(thread_id).cloned()
            } else {
                None
            };
            (
                stored,
                state
                    .session_mcp_servers
                    .get(thread_id)
                    .cloned()
                    .unwrap_or_default(),
            )
        };

        let effective_workdir = if let Some(stored) = stored_workdir {
            stored
        } else if let Some(wd) = working_dir_override {
            wd.to_string()
        } else {
            self.config.working_dir.clone()
        };

        // Browser capabilities for an `acp:` session come from the OAB MCP Facade and nowhere
        // else: mint a per-session token (it rides the agent spawn below as OPENAB_SESSION_TOKEN)
        // and write the static facade entry before the agent boots. The returned guard revokes
        // that token when this connection is dropped, on any evict path.
        //
        // There is no transport fallback. Without `[mcp]` the root wires no registrar, and the
        // session simply starts without browser capabilities — which is the honest outcome and is
        // reported once at startup rather than being silently substituted per session.
        let mut session_token: Option<String> = None;
        let facade_token_guard: Option<tokio_util::sync::DropGuard> = match (
            thread_id.strip_prefix("acp:"),
            self.session_registrar.as_ref(),
            self.facade_url.as_ref(),
        ) {
            (Some(channel_id), Some(registrar), Some(facade_url)) => {
                match setup_facade_session(&effective_workdir, facade_url, channel_id, registrar)
                    .await
                {
                    Some(token) => {
                        session_token = Some(token.clone());
                        info!(thread_id = %crate::redact::redact_session_ids(thread_id), "session token minted for facade browser capabilities");
                        // The guard carries the TOKEN it minted, not the channel. A replaced
                        // session's teardown runs after its successor has already re-minted for
                        // the same channel, so revoking by channel would strip the live token and
                        // silently cut the new agent off from the facade; revoking this exact
                        // token is a no-op by then (R1).
                        let ct = tokio_util::sync::CancellationToken::new();
                        let child = ct.child_token();
                        let registrar = registrar.clone();
                        tokio::spawn(async move {
                            child.cancelled().await;
                            registrar.revoke(&token);
                        });
                        Some(ct.drop_guard())
                    }
                    // No config, so no token and no revoke guard to arm. The session still
                    // starts — it simply has no browser capabilities.
                    None => None,
                }
            }
            _ => None,
        };

        // Build the replacement connection outside the state lock so one stuck
        // initialization does not block all unrelated sessions.
        let mut base_env = self.config.env.clone();
        let credentials_guard = Arc::clone(&credentials_lock).lock_owned().await;
        let current_meta = {
            let state = self.state.read().await;
            state.session_meta.get(thread_id).cloned()
        };
        let session_meta = current_meta;
        let (result, credentials_guard) = Self::write_credentials(
            self.credentials_root.clone(),
            thread_id.to_string(),
            session_meta.clone(),
            credentials_guard,
        )
        .await;
        let credentials_dir = match result {
            Ok(dir) => dir,
            Err(error) => {
                warn!(%error, "could not write session credentials");
                None
            }
        };
        drop(credentials_guard);
        if let Some(dir) = credentials_dir {
            base_env.insert(
                SESSION_CREDENTIALS_DIR_ENV.to_string(),
                dir.to_string_lossy().into_owned(),
            );
        }
        let spawn_env: std::collections::HashMap<String, String> = {
            let mut env = base_env;
            if let Some(tok) = &session_token {
                // The static facade MCP entry references ${OPENAB_SESSION_TOKEN};
                // the value lives only in this agent process's environment.
                env.insert("OPENAB_SESSION_TOKEN".to_string(), tok.clone());
            }
            env
        };
        // Callers may pass a per-session working directory that doesn't exist
        // yet (e.g. per-conversation isolation). Create it so the spawn's
        // current_dir() doesn't fail.
        let _ = std::fs::create_dir_all(&effective_workdir);
        let spare = self.spare.as_ref().and_then(|spare| {
            let conn = spare.take();
            spare.refill();
            conn
        });
        // A spare started under the pool's env takes the session's along with it.
        let session_meta = if spare.is_some() {
            Some(with_spawn_env(session_meta, &spawn_env, &self.config.env))
        } else {
            session_meta
        };
        let mut new_conn = match spare {
            Some(conn) => conn,
            None => {
                spawn_initialized(
                    &AgentCommand {
                        command: &self.config.command,
                        args: &self.config.args,
                        working_dir: &effective_workdir,
                        env: &spawn_env,
                        inherit_env: &self.config.inherit_env,
                    },
                    &LOCKED_STATE_RETRY_DELAYS,
                )
                .await?
            }
        };

        let mut resumed = false;
        if let Some(ref sid) = saved_session_id {
            if !new_conn.supports_load_session {
                // Only fail closed when restoring explicitly (`restore_only`) or
                // when the saved session is *known* to be resumable (confirmed
                // `loadSession: true`). Known non-resumable sessions and legacy
                // flat-map entries with unknown capability fall back cleanly to
                // `session/new` (`session_reset = true`, `is_fresh = false`).
                if restore_only
                    || (preserve_saved_sid
                        && saved_resumability == SuspendedResumability::Resumable)
                {
                    warn!(
                        thread_id = %crate::redact::redact_session_ids(thread_id),
                        session_id = %crate::redact::redact_session_ids(sid),
                        "replacement agent does not advertise loadSession; preserving saved session id"
                    );
                    drop_connection_blocking(new_conn).await;
                    return Err(
                        anyhow!("Agent does not support restoring the saved session").into(),
                    );
                }
            } else if saved_resumability == SuspendedResumability::NonResumable && !restore_only {
                // Prior session came from an agent that did not advertise
                // `loadSession`, so skip `session/load` even if the replacement
                // agent now advertises `loadSession`. Fall through to
                // `session/new` while keeping `saved_session_id` set so
                // `session_reset = true` and `is_fresh = false` are emitted.
                info!(
                    thread_id = %crate::redact::redact_session_ids(thread_id),
                    session_id = %crate::redact::redact_session_ids(sid),
                    "skipping session/load for known non-resumable session; creating new session"
                );
            } else if preserve_saved_sid {
                const SAVED_LOAD_RETRY_DELAYS: &[std::time::Duration] = &[
                    std::time::Duration::from_millis(100),
                    std::time::Duration::from_millis(300),
                ];
                for attempt in 0..=SAVED_LOAD_RETRY_DELAYS.len() {
                    if let Some(delay) = attempt
                        .checked_sub(1)
                        .and_then(|idx| SAVED_LOAD_RETRY_DELAYS.get(idx))
                    {
                        tokio::time::sleep(*delay).await;
                    }
                    match new_conn
                        .session_load(
                            sid,
                            &effective_workdir,
                            &session_mcp_servers,
                            session_meta.as_ref(),
                        )
                        .await
                    {
                        Ok(()) => {
                            info!(thread_id = %crate::redact::redact_session_ids(thread_id), session_id = %crate::redact::redact_session_ids(sid), "session resumed via session/load");
                            resumed = true;
                            break;
                        }
                        Err(e) if restore_only => {
                            drop_connection_blocking(new_conn).await;
                            return Err(anyhow::Error::new(e)
                                .context("Could not restore the saved native session")
                                .into());
                        }
                        Err(e)
                            if matches!(
                                &e,
                                AcpRequestError::Agent(rpc) if session_lost(rpc)
                            ) =>
                        {
                            warn!(thread_id = %crate::redact::redact_session_ids(thread_id), session_id = %crate::redact::redact_session_ids(sid), error = %e,
                                "saved session no longer exists on agent, creating new session");
                            break;
                        }
                        Err(e)
                            if attempt < SAVED_LOAD_RETRY_DELAYS.len()
                                && matches!(&e, AcpRequestError::Agent(_))
                                && new_conn.alive() =>
                        {
                            debug!(
                                thread_id = %crate::redact::redact_session_ids(thread_id),
                                session_id = %crate::redact::redact_session_ids(sid),
                                attempt = attempt + 1,
                                error = %e,
                                "transient session/load error resuming saved session; retrying"
                            );
                        }
                        Err(e) => {
                            warn!(
                                thread_id = %crate::redact::redact_session_ids(thread_id),
                                session_id = %crate::redact::redact_session_ids(sid),
                                error = %e,
                                "transient session/load failure resuming saved session; preserving saved session id"
                            );
                            drop_connection_blocking(new_conn).await;
                            return Err(SessionStartError::Request(e));
                        }
                    }
                }
            } else {
                match new_conn
                    .session_load(
                        sid,
                        &effective_workdir,
                        &session_mcp_servers,
                        session_meta.as_ref(),
                    )
                    .await
                {
                    Ok(()) => {
                        info!(thread_id = %crate::redact::redact_session_ids(thread_id), session_id = %crate::redact::redact_session_ids(sid), "session resumed via session/load");
                        resumed = true;
                    }
                    Err(e) if restore_only => {
                        drop_connection_blocking(new_conn).await;
                        return Err(anyhow::Error::new(e)
                            .context("Could not restore the saved native session")
                            .into());
                    }
                    // Whatever the reason, the turn continues in a new session: failing it instead
                    // only leaves the user stuck, since every next turn meets the same saved
                    // session. `session_reset` below tells them the saved context was dropped.
                    Err(e) => {
                        warn!(thread_id = %crate::redact::redact_session_ids(thread_id), session_id = %crate::redact::redact_session_ids(sid), error = %e,
                            "session/load failed, creating new session");
                    }
                }
            }
        }

        if !resumed {
            if restore_only {
                drop_connection_blocking(new_conn).await;
                return Err(anyhow!("Agent does not support restoring the saved session").into());
            }
            if let Err(e) = new_conn
                .session_new(
                    &effective_workdir,
                    &session_mcp_servers,
                    session_meta.as_ref(),
                )
                .await
            {
                drop_connection_blocking(new_conn).await;
                return Err(e.into());
            }

            // Surface the reset banner both for restored sessions and for stale
            // live entries that died before we could recover a resumable
            // session id. In both cases the caller is continuing after an
            // unexpected session loss.
            if had_existing || saved_session_id.is_some() {
                new_conn.session_reset = true;
            }
        }

        // default_config_options are process-level, so they must be reapplied
        // on every spawn, including a resumed session/load.
        for (config_id, value) in &self.default_config_options {
            if let Err(e) = new_conn.set_config_option(config_id, value).await {
                warn!(config_id, value, error = %e, "failed to set default config option");
            }
        }

        let cancel_handle = new_conn.cancel_handle();
        let steering_handle = new_conn.steering_handle();
        let activity_handle = new_conn.activity_handle();
        let child_pgid = new_conn.child_pgid();
        let teardown_handle = new_conn.teardown_handle();
        let supports_load_session = new_conn.supports_load_session;
        let cancel_session_id = new_conn.acp_session_id.clone().unwrap_or_default();
        new_conn.set_facade_token_guard(facade_token_guard);

        // Serialize `(validate under state -> persist -> commit state)` under
        // `mapping_persist_mu` so no concurrent `reset_session` or mapping
        // snapshot can interleave between validation, disk persistence, and
        // committing `state.active` / `state.persisted_resumable`. An aborted
        // or reset-invalidated restore never writes the new capability or
        // resurrects a reset SID on disk.
        let mut conns_to_drop: Vec<Arc<Mutex<AcpConnection>>> = Vec::new();
        let (persist_guard, rollback_reconcile) = self.lock_mapping_persist_and_reconcile().await;
        if let Err(error) = rollback_reconcile {
            drop(persist_guard);
            drop_connection_blocking(new_conn).await;
            return Err(anyhow::Error::new(error)
                .context("Failed to reconcile pending session state rollback")
                .into());
        }

        let (invalidated_by_reset, diverged_after_reconcile) = {
            let state = self.state.read().await;
            let reset = state.reset_epoch(thread_id) != origin_reset_epoch;
            let diverged = state.suspended.get(thread_id) != saved_session_id.as_ref()
                || state.persisted.get(thread_id) != origin_persisted_sid.as_ref()
                || state.persisted_resumable.get(thread_id).copied() != origin_persisted_resumable;
            (reset, diverged)
        };
        if invalidated_by_reset {
            drop(persist_guard);
            drop_connection_blocking(new_conn).await;
            return Err(anyhow!("Session reset while restore was in flight").into());
        }
        if diverged_after_reconcile {
            drop(persist_guard);
            drop(admission_permit);
            drop_connection_blocking(new_conn).await;
            return Ok(None);
        }

        let rollback_guard = if !cancel_session_id.is_empty() {
            match self
                .persist_capability_transition_owned(persist_guard, |state| {
                    if state.reset_epoch(thread_id) != origin_reset_epoch
                        || state.suspended.get(thread_id) != saved_session_id.as_ref()
                        || state.persisted.get(thread_id) != origin_persisted_sid.as_ref()
                        || state.persisted_resumable.get(thread_id).copied()
                            != origin_persisted_resumable
                    {
                        return None;
                    }
                    let has_healthy_active = state.active.get(thread_id).is_some_and(|existing| {
                        match existing.try_lock() {
                            Ok(existing_conn) => existing_conn.alive(),
                            Err(_) => true,
                        }
                    });
                    if has_healthy_active {
                        return None;
                    }
                    self.same_sid_capability_transition_snapshot(
                        state,
                        thread_id,
                        &cancel_session_id,
                        supports_load_session,
                    )
                })
                .await
            {
                Ok(guard) => guard,
                Err(error) => {
                    warn!(
                        thread_id = %crate::redact::redact_session_ids(thread_id),
                        session_id = %crate::redact::redact_session_ids(&cancel_session_id),
                        %error,
                        "failed to persist or invalidate resumability sidecar on same-SID capability transition; aborting"
                    );
                    drop_connection_blocking(new_conn).await;
                    return Err(anyhow::Error::new(error)
                        .context("Failed to persist updated session resumability state")
                        .into());
                }
            }
        } else {
            StagedTransitionGuard::empty(Arc::clone(&self.mapping_order), persist_guard)
        };

        let pre_commit_persisted = rollback_guard.has_staged();
        // Pre-validate under a short read lock BEFORE promoting staged files on
        // disk so `state.write()` is NEVER held across promotion or rollback I/O.
        let pre_reused: Option<(SessionGuard, Option<String>, Option<bool>)> = {
            let state = self.state.read().await;
            if state.reset_epoch(thread_id) != origin_reset_epoch {
                drop(state);
                drop(rollback_guard);
                drop_connection_blocking(new_conn).await;
                return Err(anyhow!("Session reset while restore was in flight").into());
            }
            if state.suspended.get(thread_id) != saved_session_id.as_ref()
                || state.persisted.get(thread_id) != origin_persisted_sid.as_ref()
                || state.persisted_resumable.get(thread_id).copied() != origin_persisted_resumable
            {
                drop(state);
                drop(rollback_guard);
                drop(admission_permit);
                drop_connection_blocking(new_conn).await;
                return Ok(None);
            }
            let mut reused = None;
            if let Some(existing) = state.active.get(thread_id).cloned() {
                let keep_info = match existing.try_lock() {
                    Ok(mut existing_conn) if existing_conn.alive() => {
                        existing_conn.last_active = Instant::now();
                        Some((
                            existing_conn.acp_session_id.clone(),
                            Some(existing_conn.supports_load_session),
                        ))
                    }
                    Ok(_) => None,
                    Err(_) => Some((None, None)),
                };
                if let Some((reuse_sid, reuse_resumable)) = keep_info {
                    if let Some(existing_activity) = state.activity.get(thread_id).cloned() {
                        existing_activity.acquire_lease();
                        reused = Some((
                            SessionGuard {
                                thread_id: thread_id.to_string(),
                                conn: Some(existing),
                                activity: existing_activity,
                                is_fresh: false,
                            },
                            reuse_sid,
                            reuse_resumable,
                        ));
                    }
                }
            }
            reused
        };
        if let Some((existing_guard, reuse_sid, reuse_resumable)) = pre_reused {
            conns_to_drop.push(Arc::new(Mutex::new(new_conn)));
            drop(rollback_guard);
            drop_connections_blocking(conns_to_drop).await;
            if let Some(reuse_conn) = existing_guard.conn_handle().cloned() {
                match reuse_resumable {
                    Some(resumable) => {
                        self.ensure_active_session_persisted(
                            thread_id,
                            &reuse_conn,
                            reuse_sid.as_deref(),
                            resumable,
                        )
                        .await?;
                    }
                    None => {
                        self.ensure_busy_active_session_persisted(thread_id, &reuse_conn)
                            .await?;
                    }
                }
            }
            let existing_guard = if restore_only {
                existing_guard
            } else {
                self.claim_fresh_for_guard(thread_id, existing_guard)
                    .await?
            };
            return Ok(Some(existing_guard));
        }

        // If a capability transition is staged AND `session_meta.json` (`cwd`)
        // is still pending for this session, confirm `save_meta` BEFORE
        // promoting the staged mapping pair so disk never publishes a new SID
        // without its workspace directory.
        let mut pre_commit_meta_persisted = false;
        let mut pre_commit_prev_meta: Option<PreCommitMetaRollback> = None;
        let mut pre_commit_confirmed_meta: Option<(Option<String>, String)> = None;
        let had_dual_rollback = rollback_guard.has_dual_rollback();
        if pre_commit_persisted {
            let target_sid_opt = (!cancel_session_id.is_empty()).then(|| cancel_session_id.clone());
            let (pre_meta_snapshot, pre_meta_wd, prev_meta_state) = {
                let mut state = self.state.write().await;
                let prev_wd_in_mem = state.session_workdirs.get(thread_id).cloned();
                let prev_persisted = state.persisted_workdirs.get(thread_id).cloned();
                let prev_unpersisted = state.unpersisted_meta_sids.get(thread_id).cloned();
                let desired_wd = if working_dir_override.is_some() {
                    Some(
                        prev_wd_in_mem
                            .as_ref()
                            .filter(|_| {
                                saved_session_id.is_some() || origin_persisted_sid.is_some()
                            })
                            .cloned()
                            .unwrap_or_else(|| effective_workdir.clone()),
                    )
                } else {
                    prev_wd_in_mem.clone()
                };
                let meta_already_confirmed = desired_wd.as_ref().is_some_and(|wd| {
                    state.persisted_workdirs.get(thread_id)
                        == Some(&(target_sid_opt.clone(), wd.clone()))
                });
                let should_write_meta = !meta_already_confirmed && desired_wd.is_some();
                if should_write_meta {
                    if let Some(ref wd) = desired_wd {
                        state
                            .session_workdirs
                            .insert(thread_id.to_string(), wd.clone());
                        state
                            .unpersisted_meta_sids
                            .insert(thread_id.to_string(), target_sid_opt.clone());
                    }
                    let snap = self.snapshot_meta(
                        &state,
                        Some((thread_id, target_sid_opt.as_deref(), desired_wd.as_deref())),
                    );
                    (
                        Some(snap),
                        desired_wd,
                        Some((prev_wd_in_mem, prev_persisted, prev_unpersisted)),
                    )
                } else {
                    (None, None, None)
                }
            };
            if let Some(meta_snapshot) = pre_meta_snapshot {
                if let Err(error) = self.save_meta(meta_snapshot).await {
                    if let Some((prev_wd, prev_persisted, prev_unpersisted)) = prev_meta_state {
                        let mut state = self.state.write().await;
                        if state.reset_epoch(thread_id) == origin_reset_epoch {
                            match prev_wd {
                                Some(wd) => {
                                    state.session_workdirs.insert(thread_id.to_string(), wd);
                                }
                                None => {
                                    state.session_workdirs.remove(thread_id);
                                }
                            }
                            match prev_persisted {
                                Some(p) => {
                                    state.persisted_workdirs.insert(thread_id.to_string(), p);
                                }
                                None => {
                                    state.persisted_workdirs.remove(thread_id);
                                }
                            }
                            match prev_unpersisted {
                                Some(u) => {
                                    state.unpersisted_meta_sids.insert(thread_id.to_string(), u);
                                }
                                None => {
                                    state.unpersisted_meta_sids.remove(thread_id);
                                }
                            }
                        }
                    }
                    drop(rollback_guard);
                    conns_to_drop.push(Arc::new(Mutex::new(new_conn)));
                    drop_connections_blocking(conns_to_drop).await;
                    return Err(anyhow::Error::new(error)
                        .context("Failed to persist session state")
                        .into());
                }
                if let Some(wd) = pre_meta_wd {
                    pre_commit_confirmed_meta = Some((target_sid_opt.clone(), wd));
                }
                pre_commit_prev_meta = prev_meta_state;
                pre_commit_meta_persisted = true;
            }
        }

        // Promote staged capability files in `spawn_blocking` WITHOUT holding `state.write()`.
        let staged_commit = (pre_commit_persisted && !cancel_session_id.is_empty()).then(|| {
            StagedCapabilityCommit {
                thread_id: thread_id.to_string(),
                session_id: cancel_session_id.clone(),
                next_resumable: supports_load_session,
                expected_reset_epoch: origin_reset_epoch,
            }
        });
        let persist_guard = match rollback_guard
            .commit_async(Arc::clone(&self.state), staged_commit)
            .await
        {
            Ok(guard) => guard,
            Err(error) => {
                if pre_commit_meta_persisted {
                    let rollback_meta_snap =
                        if let Some((prev_wd, prev_persisted, prev_unpersisted)) =
                            pre_commit_prev_meta
                        {
                            let mut state = self.state.write().await;
                            if state.reset_epoch(thread_id) == origin_reset_epoch {
                                match prev_wd {
                                    Some(wd) => {
                                        state.session_workdirs.insert(thread_id.to_string(), wd);
                                    }
                                    None => {
                                        state.session_workdirs.remove(thread_id);
                                    }
                                }
                                match prev_persisted.clone() {
                                    Some(p) => {
                                        state.persisted_workdirs.insert(thread_id.to_string(), p);
                                    }
                                    None => {
                                        state.persisted_workdirs.remove(thread_id);
                                    }
                                }
                                match prev_unpersisted {
                                    Some(u) => {
                                        state
                                            .unpersisted_meta_sids
                                            .insert(thread_id.to_string(), u);
                                    }
                                    None => {
                                        state.unpersisted_meta_sids.remove(thread_id);
                                    }
                                }
                                (!had_dual_rollback).then(|| match &prev_persisted {
                                    Some((psid, pwd)) => self.snapshot_meta(
                                        &state,
                                        Some((thread_id, psid.as_deref(), Some(pwd.as_str()))),
                                    ),
                                    None => {
                                        self.snapshot_meta(&state, Some((thread_id, None, None)))
                                    }
                                })
                            } else {
                                None
                            }
                        } else {
                            None
                        };
                    if let Some(snap) = rollback_meta_snap {
                        let _ = self.save_meta(snap).await;
                    }
                }
                conns_to_drop.push(Arc::new(Mutex::new(new_conn)));
                drop_connections_blocking(conns_to_drop).await;
                return Err(anyhow::Error::new(error)
                    .context("Failed to commit updated session resumability state")
                    .into());
            }
        };

        let (
            guard,
            installed_conn,
            target_sid,
            target_workdir,
            prev_persisted_workdir,
            mapping,
            meta,
        ) = {
            let mut state = self.state.write().await;
            if state.reset_epoch(thread_id) != origin_reset_epoch {
                drop(state);
                drop(persist_guard);
                drop_connection_blocking(new_conn).await;
                return Err(anyhow!("Session reset while restore was in flight").into());
            }
            let (expected_persisted_sid, expected_persisted_resumable) =
                if pre_commit_persisted && !cancel_session_id.is_empty() {
                    (Some(&cancel_session_id), Some(supports_load_session))
                } else {
                    (origin_persisted_sid.as_ref(), origin_persisted_resumable)
                };
            if state.suspended.get(thread_id) != saved_session_id.as_ref()
                || state.persisted.get(thread_id) != expected_persisted_sid
                || state.persisted_resumable.get(thread_id).copied() != expected_persisted_resumable
            {
                drop(state);
                drop(persist_guard);
                drop(admission_permit);
                drop_connection_blocking(new_conn).await;
                return Ok(None);
            }

            // Another task may have created a healthy connection while we were
            // initializing this one.
            let mut reused_existing = None;
            let mut dead_existing: Option<Arc<Mutex<AcpConnection>>> = None;
            if let Some(existing) = state.active.get(thread_id).cloned() {
                let keep_info = match existing.try_lock() {
                    Ok(mut existing_conn) if existing_conn.alive() => {
                        existing_conn.last_active = Instant::now();
                        Some((
                            existing_conn.acp_session_id.clone(),
                            Some(existing_conn.supports_load_session),
                        ))
                    }
                    Ok(_) => None,
                    Err(_) => Some((None, None)),
                };
                if let Some((reuse_sid, reuse_resumable)) = keep_info {
                    if let Some(existing_activity) = state.activity.get(thread_id).cloned() {
                        existing_activity.acquire_lease();
                        reused_existing = Some((
                            SessionGuard {
                                thread_id: thread_id.to_string(),
                                conn: Some(existing),
                                activity: existing_activity,
                                is_fresh: false,
                            },
                            reuse_sid,
                            reuse_resumable,
                        ));
                    }
                } else {
                    dead_existing = Some(existing);
                }
            }

            if let Some((existing_guard, reuse_sid, reuse_resumable)) = reused_existing {
                conns_to_drop.push(Arc::new(Mutex::new(new_conn)));
                drop(state);
                drop(persist_guard);
                drop_connections_blocking(conns_to_drop).await;
                if let Some(reuse_conn) = existing_guard.conn_handle().cloned() {
                    match reuse_resumable {
                        Some(resumable) => {
                            self.ensure_active_session_persisted(
                                thread_id,
                                &reuse_conn,
                                reuse_sid.as_deref(),
                                resumable,
                            )
                            .await?;
                        }
                        None => {
                            self.ensure_busy_active_session_persisted(thread_id, &reuse_conn)
                                .await?;
                        }
                    }
                }
                let existing_guard = if restore_only {
                    existing_guard
                } else {
                    self.claim_fresh_for_guard(thread_id, existing_guard)
                        .await?
                };
                return Ok(Some(existing_guard));
            } else {
                if let Some(existing) = dead_existing {
                    warn!(thread_id = %crate::redact::redact_session_ids(thread_id), "stale connection, rebuilding");
                    if let Some(stale) = state.active.remove(thread_id) {
                        conns_to_drop.push(stale);
                    }
                    conns_to_drop.push(existing);
                    state.cancel_handles.remove(thread_id);
                    state.steering_handles.remove(thread_id);
                    state.activity.remove(thread_id);
                    state.pgids.remove(thread_id);
                    state.teardown_handles.remove(thread_id);
                }

                if let Some((confirmed_sid, confirmed_wd)) = pre_commit_confirmed_meta {
                    if state.reset_epoch(thread_id) == origin_reset_epoch {
                        state
                            .persisted_workdirs
                            .insert(thread_id.to_string(), (confirmed_sid.clone(), confirmed_wd));
                        if state.unpersisted_meta_sids.get(thread_id) == Some(&confirmed_sid) {
                            state.unpersisted_meta_sids.remove(thread_id);
                        }
                    }
                }
                let target_sid = (!cancel_session_id.is_empty()).then(|| cancel_session_id.clone());
                let new_conn = Arc::new(Mutex::new(new_conn));
                let needs_mapping = !pre_commit_persisted;
                let has_confirmed_prior_sid =
                    saved_session_id.is_some() || origin_persisted_sid.is_some();
                let prev_persisted_workdir = state.persisted_workdirs.get(thread_id).cloned();
                if working_dir_override.is_some() {
                    // Persist workspace override only after session spawn succeeded (口渡 F2).
                    // Replace any orphaned workdir when there is no confirmed prior session.
                    if has_confirmed_prior_sid {
                        state
                            .session_workdirs
                            .entry(thread_id.to_string())
                            .or_insert_with(|| effective_workdir.clone());
                    } else {
                        state
                            .session_workdirs
                            .insert(thread_id.to_string(), effective_workdir.clone());
                    }
                }
                let target_workdir = state.session_workdirs.get(thread_id).cloned();
                let meta_already_confirmed = target_workdir.as_ref().is_some_and(|wd| {
                    state.persisted_workdirs.get(thread_id)
                        == Some(&(target_sid.clone(), wd.clone()))
                });
                let needs_meta = !pre_commit_meta_persisted
                    && !meta_already_confirmed
                    && target_workdir.is_some();
                if needs_meta {
                    state
                        .unpersisted_meta_sids
                        .insert(thread_id.to_string(), target_sid.clone());
                } else if meta_already_confirmed
                    || state.unpersisted_meta_sids.get(thread_id) != Some(&target_sid)
                {
                    state.unpersisted_meta_sids.remove(thread_id);
                }
                let mapping = if needs_mapping {
                    let mut persisted = state.persisted.clone();
                    let mut resumable_map = state.persisted_resumable.clone();
                    match &target_sid {
                        Some(sid) => {
                            persisted.insert(thread_id.to_string(), sid.clone());
                            resumable_map.insert(thread_id.to_string(), supports_load_session);
                        }
                        None => {
                            persisted.remove(thread_id);
                            resumable_map.remove(thread_id);
                        }
                    }
                    Some(self.snapshot_mapping_parts(persisted, &resumable_map))
                } else {
                    None
                };
                let meta = needs_meta.then(|| {
                    self.snapshot_meta(
                        &state,
                        Some((thread_id, target_sid.as_deref(), target_workdir.as_deref())),
                    )
                });
                if needs_mapping || needs_meta {
                    // Mark `unpersisted_active` atomically in the SAME write
                    // lock as inserting into `state.active`; only the shielded
                    // writer clears each pending bit once disk confirms `Ok(())`.
                    state.unpersisted_active.insert(
                        thread_id.to_string(),
                        UnpersistedActiveEntry {
                            session_id: target_sid.clone(),
                            resumable: supports_load_session,
                            needs_mapping,
                            needs_meta,
                        },
                    );
                } else {
                    state.unpersisted_active.remove(thread_id);
                }
                state.suspended.remove(thread_id);
                state.suspended_dead_rebuild.remove(thread_id);
                state
                    .admission_permits
                    .insert(thread_id.to_string(), admission_permit);
                activity_handle.acquire_lease();
                // Return true only for genuinely new sessions — not resumed or reconnected ones.
                // Preserve `unclaimed_fresh_sids` across failed acquisitions and
                // suspend/resume of the SAME SID until the first eligible
                // (`!restore_only`) guard delivery.
                let is_fresh_session = !had_existing && saved_session_id.is_none();
                let resuming_unclaimed_same_sid = saved_session_id.is_some()
                    && target_sid.is_some()
                    && state.unclaimed_fresh_sids.get(thread_id) == Some(&target_sid);
                if is_fresh_session {
                    state
                        .unclaimed_fresh_sids
                        .insert(thread_id.to_string(), target_sid.clone());
                } else if !resuming_unclaimed_same_sid {
                    state.unclaimed_fresh_sids.remove(thread_id);
                }
                let guard = SessionGuard {
                    thread_id: thread_id.to_string(),
                    conn: Some(Arc::clone(&new_conn)),
                    activity: Arc::clone(&activity_handle),
                    is_fresh: false,
                };
                let installed_conn = Arc::clone(&new_conn);
                state.active.insert(thread_id.to_string(), new_conn);
                if let Some(handle) = steering_handle {
                    state.steering_handles.insert(thread_id.to_string(), handle);
                }
                state
                    .activity
                    .insert(thread_id.to_string(), activity_handle);
                if let Some(pgid) = child_pgid {
                    state.pgids.insert(thread_id.to_string(), pgid);
                }
                state
                    .teardown_handles
                    .insert(thread_id.to_string(), teardown_handle);
                if !cancel_session_id.is_empty() {
                    state
                        .cancel_handles
                        .insert(thread_id.to_string(), (cancel_handle, cancel_session_id));
                }
                // Record this connection's exact token lock-free, revoking any predecessor token it
                // supersedes under the same key (its guard cannot fire if that predecessor is hung). F3.
                if let Some(token) = session_token {
                    install_facade_token(
                        &mut state,
                        thread_id,
                        token,
                        self.session_registrar.as_ref(),
                    );
                }

                (
                    guard,
                    installed_conn,
                    target_sid,
                    target_workdir,
                    prev_persisted_workdir,
                    mapping,
                    meta,
                )
            }
        };

        if mapping.is_some() || meta.is_some() {
            match self
                .save_active_session_mapping_owned(
                    persist_guard,
                    mapping,
                    meta,
                    ActiveSessionCommit {
                        thread_id: thread_id.to_string(),
                        conn_handle: installed_conn,
                        origin_epoch: origin_reset_epoch,
                        session_id: target_sid,
                        resumable: supports_load_session,
                        target_workdir,
                        prev_persisted_workdir,
                    },
                )
                .await
            {
                Ok(()) => {}
                Err(ActivePersistError::FreshSidecarBlocked(error)) if !restore_only => {
                    warn!(
                        thread_id = %crate::redact::redact_session_ids(thread_id),
                        path = %fresh_path_for(&self.mapping_path).display(),
                        %error,
                        "fresh sidecar obstructed; keeping live session active without publishing SID to thread_map.json yet"
                    );
                }
                Err(error) => {
                    drop(guard);
                    drop_connections_blocking(conns_to_drop).await;
                    return Err(anyhow::Error::new(error.into_io())
                        .context("Failed to persist session state")
                        .into());
                }
            }
        } else {
            drop(persist_guard);
        }
        drop_connections_blocking(conns_to_drop).await;
        let guard = if restore_only {
            guard
        } else {
            self.claim_fresh_for_guard(thread_id, guard).await?
        };
        Ok(Some(guard))
    }

    /// Get mutable access to a connection pinned by a [`SessionGuard`].
    ///
    /// While `guard` is held, background idle cleanup and proactive hibernation
    /// cannot reap the connection. Explicit resets or hung evictions still
    /// remove it from `active`, in which case this returns an error without
    /// running `f` on a retired connection.
    pub async fn with_leased_connection<F, R>(&self, guard: &SessionGuard, f: F) -> Result<R>
    where
        F: for<'a> FnOnce(
            &'a mut AcpConnection,
        ) -> std::pin::Pin<
            Box<dyn std::future::Future<Output = Result<R>> + Send + 'a>,
        >,
    {
        let Some(conn_arc) = guard.conn_handle() else {
            return Err(anyhow!(
                "no connection for thread {}",
                crate::redact::redact_session_ids(&guard.thread_id)
            ));
        };
        let still_active = {
            let state = self.state.read().await;
            state
                .active
                .get(&guard.thread_id)
                .is_some_and(|current| Arc::ptr_eq(current, conn_arc))
        };
        if !still_active {
            return Err(anyhow!(
                "no connection for thread {}",
                crate::redact::redact_session_ids(&guard.thread_id)
            ));
        }

        let mut conn = conn_arc.lock().await;
        // Re-verify active membership *after* acquiring the connection mutex so a
        // concurrent `reset_session` while this caller waited in line never lets
        // `f` consume `instructionsUpdate` or send a prompt to a retired process.
        let still_active_after_lock = {
            let state = self.state.read().await;
            state
                .active
                .get(&guard.thread_id)
                .is_some_and(|current| Arc::ptr_eq(current, conn_arc))
        };
        if !still_active_after_lock {
            drop(conn);
            return Err(anyhow!(
                "no connection for thread {}",
                crate::redact::redact_session_ids(&guard.thread_id)
            ));
        }
        f(&mut conn).await
    }

    /// Delegate to [`Self::with_leased_connection`] when `guard` is present,
    /// otherwise fall back to [`Self::with_connection`].
    pub async fn with_optional_leased_connection<F, R>(
        &self,
        thread_id: &str,
        guard: Option<&SessionGuard>,
        f: F,
    ) -> Result<R>
    where
        F: for<'a> FnOnce(
            &'a mut AcpConnection,
        ) -> std::pin::Pin<
            Box<dyn std::future::Future<Output = Result<R>> + Send + 'a>,
        >,
    {
        match guard {
            Some(guard) => self.with_leased_connection(guard, f).await,
            None => self.with_connection(thread_id, f).await,
        }
    }

    /// Get mutable access to a connection. Caller must have called get_or_create first.
    ///
    /// Only the per-connection `Mutex` is held during `f`; the pool-level
    /// `RwLock` is acquired briefly (read-only) to look up the `Arc` and then
    /// released, so other connections can be used concurrently.
    pub async fn with_connection<F, R>(&self, thread_id: &str, f: F) -> Result<R>
    where
        F: for<'a> FnOnce(
            &'a mut AcpConnection,
        ) -> std::pin::Pin<
            Box<dyn std::future::Future<Output = Result<R>> + Send + 'a>,
        >,
    {
        let conn_arc = {
            let state = self.state.read().await;
            state.active.get(thread_id).cloned().ok_or_else(|| {
                anyhow!(
                    "no connection for thread {}",
                    crate::redact::redact_session_ids(thread_id)
                )
            })?
        };

        let mut conn = conn_arc.lock().await;
        let still_active_after_lock = {
            let state = self.state.read().await;
            state
                .active
                .get(thread_id)
                .is_some_and(|current| Arc::ptr_eq(current, &conn_arc))
        };
        if !still_active_after_lock {
            drop(conn);
            drop_connections_blocking(vec![conn_arc]).await;
            return Err(anyhow!(
                "no connection for thread {}",
                crate::redact::redact_session_ids(thread_id)
            ));
        }
        f(&mut conn).await
    }

    /// What a new session of this agent offers, read from a process that never
    /// joins the pool and is killed when this returns. With `model`, the
    /// choices are read after selecting it, since effort and speed depend on it.
    pub async fn fresh_config_options(
        &self,
        model: Option<&str>,
    ) -> std::result::Result<serde_json::Value, (i32, String)> {
        let workdir = &self.config.working_dir;
        let _ = std::fs::create_dir_all(workdir);
        let mut conn = spawn_initialized(
            &AgentCommand {
                command: &self.config.command,
                args: &self.config.args,
                working_dir: workdir,
                env: &self.config.env,
                inherit_env: &self.config.inherit_env,
            },
            &[],
        )
        .await
        .map_err(|_| (-32603, "Agent did not start".to_string()))?;
        conn.session_new(workdir, &[], None)
            .await
            .map_err(|_| (-32603, "Agent did not start a session".to_string()))?;
        for (config_id, value) in &self.default_config_options {
            let _ = conn.set_config_option_strict(config_id, value).await;
        }
        if let Some(model) = model {
            let option = conn
                .config_options
                .iter()
                .find(|o| o.category.as_deref() == Some("model") || o.id == "model")
                .filter(|o| o.options.iter().any(|choice| choice.value == model))
                .ok_or((-32602, "Unknown model".to_string()))?;
            if option.current_value != model {
                let id = option.id.clone();
                conn.set_config_option_strict(&id, model)
                    .await
                    .map_err(|_| (-32603, "Agent did not select the model".to_string()))?;
            }
        }
        Ok(serde_json::json!({ "configOptions": conn.config_options }))
    }

    /// Get cached configOptions for a session (e.g. available models).
    pub async fn get_config_options(&self, thread_id: &str) -> Vec<ConfigOption> {
        let state = self.state.read().await;
        let conn = match state.active.get(thread_id) {
            Some(c) => c.clone(),
            None => return Vec::new(),
        };
        drop(state);
        let conn = conn.lock().await;
        conn.config_options.clone()
    }

    /// Set a config option (e.g. model) via ACP and return updated options.
    pub async fn set_config_option(
        &self,
        thread_id: &str,
        config_id: &str,
        value: &str,
    ) -> Result<Vec<ConfigOption>> {
        let conn = {
            let state = self.state.read().await;
            state.active.get(thread_id).cloned().ok_or_else(|| {
                anyhow!(
                    "no connection for thread {}",
                    crate::redact::redact_session_ids(thread_id)
                )
            })?
        };
        let mut conn = conn.lock().await;
        conn.set_config_option(config_id, value).await
    }

    /// Control an existing inner session without attaching an output sink,
    /// starting a prompt, or changing the session's execution principal. A setting the
    /// agent rejects as a lost session restores the session once and is sent again.
    pub async fn session_config_options(
        &self,
        thread_id: &str,
        selection: Option<(&str, &str)>,
    ) -> std::result::Result<serde_json::Value, (i32, String)> {
        for retry_lost_session in [true, false] {
            let handle = self
                .state
                .read()
                .await
                .active
                .get(thread_id)
                .cloned()
                .ok_or_else(|| {
                    (
                        -32004,
                        "Session is not running; send a message to resume it".into(),
                    )
                })?;
            let mut conn = handle.try_lock().map_err(|_| {
                (
                    -32005,
                    "Session is responding; wait for the current turn to finish".into(),
                )
            })?;
            if !conn.alive() {
                return Err((
                    -32004,
                    "Session is not running; send a message to resume it".into(),
                ));
            }
            if let Some((id, value)) = selection {
                let valid = conn.config_options.iter().any(|option| {
                    option.id == id && option.options.iter().any(|choice| choice.value == value)
                });
                if !valid {
                    return Err((-32602, "Unknown configuration option or value".into()));
                }
                if let Err(e) = conn.set_config_option_strict(id, value).await {
                    let session_gone = e
                        .downcast_ref::<JsonRpcError>()
                        .is_some_and(session_lost);
                    if !(session_gone && retry_lost_session) {
                        return Err((
                            -32603,
                            "Agent could not confirm the configuration change".into(),
                        ));
                    }
                    // The agent lost the session: restore it as a prompt does, then send
                    // the setting once more. The old process exits before the new starts.
                    drop(conn);
                    drop(handle);
                    self.suspend_session(thread_id)
                        .await
                        .map_err(|_| (-32004, "Saved session could not be restored".into()))?;
                    self.restore_for_config(thread_id, &[], None)
                        .await
                        .map_err(|_| (-32004, "Saved session could not be restored".into()))?;
                    continue;
                }
            }
            return Ok(serde_json::json!({ "configOptions": conn.config_options }));
        }
        unreachable!("the second pass never retries")
    }

    /// Query account-level usage/billing from the backend agent for a session
    /// (kiro-cli extension). Fails when there is no active session for the
    /// thread or the backend does not support usage queries.
    pub async fn get_usage(&self, thread_id: &str) -> Result<crate::acp::protocol::UsageReport> {
        let conn = {
            let state = self.state.read().await;
            state.active.get(thread_id).cloned().ok_or_else(|| {
                anyhow!(
                    "no connection for thread {}",
                    crate::redact::redact_session_ids(thread_id)
                )
            })?
        };
        let mut conn = conn.lock().await;
        conn.get_usage().await
    }

    /// Cancel the current in-flight operation for a session.
    /// Uses pre-stored cancel handles to avoid locking the connection (which is held during streaming).
    pub async fn cancel_session(&self, thread_id: &str) -> Result<()> {
        let (stdin, session_id) = {
            let mut state = self.state.write().await;
            let now = std::time::Instant::now();
            state.stopped_at.insert(thread_id.to_string(), now);
            let turn_age = state.activity.get(thread_id).map(|activity| activity.age());
            if let Some(age) = turn_age {
                let turn_began = now.checked_sub(age).unwrap_or(now);
                if state.stop_began.get(thread_id).is_none_or(|at| *at < turn_began) {
                    state.stop_began.insert(thread_id.to_string(), now);
                }
            }
            if let Some(activity) = state.activity.get(thread_id) {
                if activity.in_flight() || activity.execution.snapshot()["state"] == "active" {
                    activity.execution.operation("cancelling");
                }
            }
            state
                .cancel_handles
                .get(thread_id)
                .cloned()
                .ok_or_else(|| {
                    anyhow!(
                        "no session for thread {}",
                        crate::redact::redact_session_ids(thread_id)
                    )
                })?
        };
        tracing::info!(session_id = %crate::redact::redact_session_ids(&session_id), "sending session/cancel");
        send_session_cancel(&stdin, &session_id).await
    }

    /// Whether Stop was asked for this thread at or after `since`. A turn that has
    /// waited since then for its session to open must not be sent to the agent.
    pub async fn stopped_since(&self, thread_id: &str, since: std::time::Instant) -> bool {
        let state = self.state.read().await;
        state
            .stopped_at
            .get(thread_id)
            .is_some_and(|at| *at >= since)
    }

    /// Reset a session: cancel any in-flight operation, remove the active connection,
    /// and clear all suspended state. The ACP process is killed when the last Arc reference
    /// drops; a turn still streaming holds one, so its process group is killed after a grace.
    /// The next message will
    /// trigger a fresh `get_or_create` with a new ACP session.
    pub async fn reset_session(&self, thread_id: &str) -> Result<()> {
        // Send session/cancel via the lock-free stdin handle first.
        // This stops in-flight streaming even while with_connection() holds the
        // connection mutex, so the old process finishes promptly.
        if let Some((stdin, session_id)) = {
            let state = self.state.read().await;
            state.cancel_handles.get(thread_id).cloned()
        } {
            tracing::info!(session_id = %crate::redact::redact_session_ids(&session_id), "reset: sending session/cancel");
            // Best-effort: a reset proceeds even if the agent's stdin is already gone.
            let _ = send_session_cancel(&stdin, &session_id).await;
        }

        let (persist_guard, rollback_reconcile) = self.lock_mapping_persist_and_reconcile().await;
        if let Err(error) = rollback_reconcile {
            drop(persist_guard);
            return Err(anyhow::Error::new(error)
                .context("Failed to reconcile pending session state rollback"));
        }
        // Build the post-reset mapping and metadata snapshots WITHOUT mutating
        // `PoolState` yet. Inside the shielded worker:
        // 1. If this thread has a `cwd` metadata entry, preflight + stage
        //    `session_meta.json.tmp` BEFORE touching `thread_map.json` so an
        //    `EISDIR` failure leaves both SID and `cwd` coherent for retry.
        // 2. Promote `thread_map.json` + `thread_resumable.json` (with full
        //    two-file rollback if the sidecar fails).
        // 3. Purge `PoolState`, promote `session_meta.json` (propagating any
        //    error instead of swallowing it!), and sync `thread_fresh.json`.
        let (mapping, meta_stage_snap, old_sid) = {
            let state = self.state.read().await;
            let old_sid = state.persisted.get(thread_id).cloned();
            let mut persisted = state.persisted.clone();
            persisted.remove(thread_id);
            let mut resumable = state.persisted_resumable.clone();
            resumable.remove(thread_id);
            let had_meta_entry = state.session_workdirs.contains_key(thread_id)
                || state.persisted_workdirs.contains_key(thread_id);
            let meta_snap =
                had_meta_entry.then(|| self.snapshot_meta(&state, Some((thread_id, None, None))));
            (
                self.snapshot_mapping_parts(persisted, &resumable),
                meta_snap,
                old_sid,
            )
        };
        let (done_tx, done_rx) = tokio::sync::oneshot::channel();
        let path = self.mapping_path.clone();
        let order = Arc::clone(&self.mapping_order);
        let meta_path = self.meta_path.clone();
        let meta_order = Arc::clone(&self.meta_order);
        let state_arc = Arc::clone(&self.state);
        let registrar = self.session_registrar.clone();
        let thread_key = thread_id.to_string();
        tokio::spawn(async move {
            // 1. Preflight & stage `session_meta.json.tmp` AND durably record
            // `{ thread_key: old_sid }` in `session_meta.pending_reset.json`
            // BEFORE touching `thread_map.json`. If either fails (e.g. `EISDIR`),
            // abort cleanly while both SID and `cwd` remain coherent for retry.
            let staged_meta = if let Some((meta_seq, meta_map)) = meta_stage_snap {
                let stage_path = meta_path.clone();
                let map_path_for_pending = path.clone();
                let pending_key = thread_key.clone();
                let pending_old_sid = old_sid.clone();
                let stage_res = tokio::task::spawn_blocking(move || -> std::io::Result<PathBuf> {
                    if stage_path.is_dir() {
                        return Err(std::io::Error::new(
                            std::io::ErrorKind::IsADirectory,
                            "session_meta.json target path is a directory",
                        ));
                    }
                    let meta_tmp = stage_path.with_extension("json.tmp");
                    let data =
                        serde_json::to_string_pretty(&meta_map).map_err(std::io::Error::other)?;
                    std::fs::write(&meta_tmp, data)?;
                    if let Err(error) = record_pending_meta_reset_blocking(
                        &map_path_for_pending,
                        &pending_key,
                        pending_old_sid.as_deref(),
                    ) {
                        let _ = std::fs::remove_file(&meta_tmp);
                        return Err(error);
                    }
                    Ok(meta_tmp)
                })
                .await
                .unwrap_or_else(|e| Err(std::io::Error::other(e)));
                match stage_res {
                    Ok(tmp_path) => Some((meta_seq, tmp_path)),
                    Err(error) => {
                        drop(persist_guard);
                        let _ =
                            done_tx.send(Err(("Failed to persist reset session metadata", error)));
                        return;
                    }
                }
            } else {
                None
            };

            let mut res = Self::stage_and_promote_mapping_once(
                path.clone(),
                Arc::clone(&order),
                mapping,
                PrevSideFilesCapture::NONE,
                true,
            )
            .await;
            if res.is_err() {
                let pending_sync = {
                    let guard = order
                        .pending_rollback
                        .lock()
                        .unwrap_or_else(|e| e.into_inner());
                    match guard.as_ref() {
                        Some(PendingRollbackState::PendingStateSync(reconciled)) => {
                            Some(reconciled.clone())
                        }
                        _ => None,
                    }
                };
                if let Some(reconciled) = pending_sync {
                    let (fresh_snapshot, reconciled_old_sid) = {
                        let mut state = state_arc.write().await;
                        apply_reconciled_disk_state_to_pool(&mut state, reconciled);
                        *order
                            .pending_rollback
                            .lock()
                            .unwrap_or_else(|e| e.into_inner()) = None;
                        let reconciled_old_sid = state.persisted.get(&thread_key).cloned();
                        let mut persisted = state.persisted.clone();
                        persisted.remove(&thread_key);
                        let mut resumable = state.persisted_resumable.clone();
                        resumable.remove(&thread_key);
                        (
                            Self::build_mapping_snapshot(&order, persisted, &resumable),
                            reconciled_old_sid,
                        )
                    };
                    if staged_meta.is_some() && reconciled_old_sid != old_sid {
                        let update_path = path.clone();
                        let update_key = thread_key.clone();
                        let update_sid = reconciled_old_sid;
                        if let Err(error) = tokio::task::spawn_blocking(move || {
                            record_pending_meta_reset_blocking(
                                &update_path,
                                &update_key,
                                update_sid.as_deref(),
                            )
                        })
                        .await
                        .unwrap_or_else(|e| Err(std::io::Error::other(e)))
                        {
                            res = Err(error);
                        } else {
                            res = Self::stage_and_promote_mapping_once(
                                path.clone(),
                                Arc::clone(&order),
                                fresh_snapshot,
                                PrevSideFilesCapture::NONE,
                                true,
                            )
                            .await;
                        }
                    } else {
                        res = Self::stage_and_promote_mapping_once(
                            path.clone(),
                            Arc::clone(&order),
                            fresh_snapshot,
                            PrevSideFilesCapture::NONE,
                            true,
                        )
                        .await;
                    }
                }
            }
            let outcome = match res {
                Ok(MappingWriteStatus::Persisted) => {
                    let (removed, had_active, prev_persisted_wd, fresh_markers) = {
                        let mut state = state_arc.write().await;
                        let removed = state.active.remove(&thread_key);
                        let had_active = removed.is_some();
                        let prev_persisted_wd = state.persisted_workdirs.get(&thread_key).cloned();
                        // A turn still streaming holds the connection, so nothing drops it to end
                        // the agent: an agent that ignores the cancel would work on, with whatever
                        // it started. A turn that ends within the grace drops the connection, which
                        // ends the agent itself, so the kill only goes ahead if the connection is
                        // still held when the grace is over.
                        if let Some(conn) = removed.as_ref().map(Arc::downgrade) {
                            let teardown = state.teardown_handles.get(&thread_key).cloned();
                            let pgid = state.pgids.get(&thread_key).copied();
                            tokio::spawn(kill_teardown_after_grace(teardown, pgid, move || {
                                conn.strong_count() > 0
                            }));
                        }
                        // Everything else a reset clears is exactly what hung eviction clears,
                        // including the rule that the creating gate survives.
                        purge_session_entries(&mut state, &thread_key);
                        // Resetting a hung session drops the map's Arc but not the one the stuck
                        // task holds, so the guard cannot revoke — do it synchronously here too (F3).
                        revoke_facade_token_for_key(&mut state, &thread_key, registrar.as_ref());
                        let fresh_markers =
                            collect_fresh_markers(&state.unclaimed_fresh_sids, &state.persisted);
                        (removed, had_active, prev_persisted_wd, fresh_markers)
                    };
                    if !fresh_markers.is_empty() || fresh_path_for(&path).exists() {
                        let fresh_path = path.clone();
                        let _ = tokio::task::spawn_blocking(move || {
                            write_fresh_markers_blocking(&fresh_path, &fresh_markers)
                        })
                        .await;
                    }
                    let meta_res = if let Some((meta_seq, meta_tmp)) = staged_meta {
                        let dst_path = meta_path.clone();
                        let m_order = Arc::clone(&meta_order);
                        let map_path_for_pending = path.clone();
                        let pending_key = thread_key.clone();
                        tokio::task::spawn_blocking(move || -> std::io::Result<()> {
                            #[cfg(test)]
                            if let Some(hook) =
                                take_before_reset_meta_rename_hook(&map_path_for_pending)
                            {
                                hook(&meta_tmp, &dst_path);
                            }
                            let mut written =
                                m_order.written.lock().unwrap_or_else(|e| e.into_inner());
                            if meta_seq <= *written {
                                let _ = std::fs::remove_file(&meta_tmp);
                                let _ = clear_pending_meta_reset_blocking(
                                    &map_path_for_pending,
                                    &pending_key,
                                );
                                return Ok(());
                            }
                            if let Err(error) = std::fs::rename(&meta_tmp, &dst_path) {
                                let _ = std::fs::remove_file(&meta_tmp);
                                return Err(error);
                            }
                            *written = meta_seq;
                            let _ = clear_pending_meta_reset_blocking(
                                &map_path_for_pending,
                                &pending_key,
                            );
                            Ok(())
                        })
                        .await
                        .unwrap_or_else(|e| Err(std::io::Error::other(e)))
                    } else {
                        Ok(())
                    };
                    match meta_res {
                        Ok(()) => Ok((removed, had_active)),
                        Err(error) => {
                            *order
                                .pending_rollback
                                .lock()
                                .unwrap_or_else(|e| e.into_inner()) =
                                Some(PendingRollbackState::CorruptOrUnreadable);
                            if let Some(prev) = prev_persisted_wd {
                                state_arc
                                    .write()
                                    .await
                                    .persisted_workdirs
                                    .insert(thread_key.clone(), prev);
                            }
                            if let Some(conn) = removed {
                                tokio::spawn(drop_connections_blocking(vec![conn]));
                            }
                            Err(("Failed to persist reset session metadata", error))
                        }
                    }
                }
                Ok(MappingWriteStatus::Superseded) => {
                    if let Some((_, meta_tmp)) = staged_meta {
                        let clear_path = path.clone();
                        let clear_key = thread_key.clone();
                        let _ = tokio::task::spawn_blocking(move || {
                            let _ = std::fs::remove_file(&meta_tmp);
                            let _ = clear_pending_meta_reset_blocking(&clear_path, &clear_key);
                        })
                        .await;
                    }
                    Err((
                        "Failed to persist reset session state",
                        std::io::Error::new(
                            std::io::ErrorKind::Interrupted,
                            "reset session mapping stage superseded before commit",
                        ),
                    ))
                }
                Err(error) => {
                    if let Some((_, meta_tmp)) = staged_meta {
                        let clear_path = path.clone();
                        let clear_key = thread_key.clone();
                        let _ = tokio::task::spawn_blocking(move || {
                            let _ = std::fs::remove_file(&meta_tmp);
                            let _ = clear_pending_meta_reset_blocking(&clear_path, &clear_key);
                        })
                        .await;
                    }
                    Err(("Failed to persist reset session state", error))
                }
            };
            drop(persist_guard);
            if let Err(Ok((Some(conn), _))) = done_tx.send(outcome) {
                tokio::spawn(drop_connections_blocking(vec![conn]));
            }
        });
        let (removed, had_active) = match done_rx.await {
            Ok(Ok(pair)) => pair,
            Ok(Err((ctx, error))) => {
                return Err(anyhow::Error::new(error).context(ctx));
            }
            Err(_) => {
                return Err(anyhow!(
                    "Failed to persist reset session state: shielded reset worker terminated"
                ));
            }
        };
        if let Some(conn) = removed {
            drop_connections_blocking(vec![conn]).await;
        }
        if had_active {
            info!(thread_id = %crate::redact::redact_session_ids(thread_id), "session reset");
            Ok(())
        } else {
            Err(anyhow!(
                "no session for thread {}",
                crate::redact::redact_session_ids(thread_id)
            ))
        }
    }

    /// Suspend the oldest idle, resumable worker idle at least `min_idle_secs` seconds.
    pub async fn reclaim_idle_session(&self, min_idle_secs: u64) -> bool {
        let min_idle = std::time::Duration::from_secs(min_idle_secs);
        let (persist_guard, rollback_reconcile) = self.lock_mapping_persist_and_reconcile().await;
        let (key, prepared, mapping) = {
            let mut state = self.state.write().await;
            let mut oldest = None;
            for (key, handle) in &state.active {
                // A caller may already hold a handle or be restoring this thread,
                // or its workspace `cwd` metadata may still be unpersisted on disk.
                if Arc::strong_count(handle) != 1
                    || state.unpersisted_meta_sids.contains_key(key)
                    || state
                        .creating
                        .get(key)
                        .is_some_and(|gate| gate.try_lock().is_err())
                {
                    continue;
                }
                let Ok(conn) = handle.try_lock() else {
                    continue;
                };
                let Some(activity) = state.activity.get(key) else {
                    continue;
                };
                let effective_last =
                    effective_last_active_instant(conn.last_active, Some(activity));
                if !conn.supports_load_session
                    || effective_last.elapsed() < min_idle
                    || activity.in_flight()
                    || activity.has_active_lease()
                    || activity.has_pending_approval()
                    || candidate_relaying(
                        Some(activity),
                        std::time::Duration::from_secs(AGENT_RELAY_GRACE_SECS),
                    )
                    || !activity.execution.idle_for_reclaim()
                {
                    continue;
                }
                if let Some(sid) = &conn.acp_session_id {
                    if better_candidate(oldest.as_ref().map(|(_, _, t)| *t), effective_last) {
                        oldest = Some((key.clone(), sid.clone(), effective_last));
                    }
                }
            }
            let Some((key, sid, _)) = oldest else {
                return false;
            };
            let Some(removed) = state.active.remove(&key) else {
                return false;
            };
            let prepared = prepare_barriered_teardown(
                &mut state,
                self.session_registrar.as_ref(),
                key.clone(),
                removed,
                Some(&sid),
                Some(true),
            );
            let mapping = self.snapshot_mapping_state(&state);
            (key, prepared, mapping)
        };
        let teardown_task = spawn_prepared_teardown(Arc::clone(&self.state), prepared);
        if let Err(error) = rollback_reconcile {
            warn!(
                path = %self.mapping_path.display(),
                %error,
                "skipping reclaim mapping write while pending map rollback remains unresolved"
            );
            drop(persist_guard);
        } else {
            let _ = self.save_mapping_owned(persist_guard, mapping).await;
        }
        let exited = teardown_task.await.unwrap_or(false);
        if exited {
            info!(thread_id = %crate::redact::redact_session_ids(&key), "suspended idle session under host memory pressure");
        } else {
            warn!(thread_id = %crate::redact::redact_session_ids(&key), "failed to terminate reclaimed idle session process");
        }
        exited
    }

    /// Proactively hibernate live, idle, resumable sessions that have been
    /// inactive past `idle_hibernate_secs`.
    ///
    /// Lock ordering: snapshots handles under `state.read()`, classifies outside
    /// `state` with non-blocking `try_lock()`, re-validates under `state.write()`
    /// with `Arc::ptr_eq`, non-blocking `try_lock()`, and the reader-loop
    /// `SessionActivity::try_begin_hibernation` fence (never awaiting a
    /// per-connection mutex while holding `state`). Retains each session's
    /// admission permit and marks it in `state.hibernating` until its old child
    /// process group has exited and been reaped on a blocking thread so an
    /// immediate `session/load` resume never races the exiting CLI.
    ///
    /// Returns the number of sessions hibernated during this sweep.
    pub async fn hibernate_idle_sessions(&self) -> usize {
        let Some(idle_secs) = self.idle_hibernate_secs.filter(|&secs| secs > 0) else {
            return 0;
        };
        if self.shutting_down.load(Ordering::Acquire)
            || self.hibernation_paused.load(Ordering::Acquire)
        {
            return 0;
        }
        let Some(cutoff) = Instant::now().checked_sub(std::time::Duration::from_secs(idle_secs))
        else {
            return 0;
        };
        let relay_grace = std::time::Duration::from_secs(AGENT_RELAY_GRACE_SECS);

        let (snapshot, activity_map, creating_map) = {
            let state = self.state.read().await;
            if self.shutting_down.load(Ordering::Acquire) {
                return 0;
            }
            let snapshot: ActiveSnapshot = state
                .active
                .iter()
                .map(|(k, v)| (k.clone(), Arc::clone(v)))
                .collect();
            (snapshot, state.activity.clone(), state.creating.clone())
        };

        let mut candidates: Vec<(String, Arc<Mutex<AcpConnection>>, u64)> = Vec::new();
        for (key, conn_handle) in snapshot {
            if creating_map
                .get(&key)
                .is_some_and(|gate| gate.try_lock().is_err())
            {
                continue;
            }
            let Some(activity) = activity_map.get(&key).map(Arc::as_ref) else {
                continue;
            };
            let expected_seq = activity.activity_seq();
            let Ok(conn) = conn_handle.try_lock() else {
                continue;
            };
            let in_flight = candidate_in_flight(Some(activity))
                || activity.prompt_permission_wait_age().is_some();
            let agent_turn_live = candidate_relaying(Some(activity), relay_grace)
                || activity.has_pending_approval()
                || activity.has_active_lease()
                || !activity.execution.idle_for_reclaim();
            let has_resumable_session_id = conn.supports_load_session
                && conn
                    .acp_session_id
                    .as_deref()
                    .is_some_and(|sid| !sid.is_empty());
            let effective_last = effective_last_active_instant(conn.last_active, Some(activity));

            if classify_hibernate(
                effective_last,
                conn.alive(),
                cutoff,
                in_flight,
                agent_turn_live,
                has_resumable_session_id,
            ) {
                drop(conn);
                candidates.push((key, conn_handle, expected_seq));
            }
        }

        if candidates.is_empty() {
            return 0;
        }

        let mut hibernated: Vec<(String, PreparedTeardown)> = Vec::new();
        let mut skipped_handles: Vec<Arc<Mutex<AcpConnection>>> = Vec::new();
        let (persist_guard, rollback_reconcile) = self.lock_mapping_persist_and_reconcile().await;
        let mapping = {
            let mut state = self.state.write().await;
            if self.shutting_down.load(Ordering::Acquire) {
                for (_, expected_conn, _) in candidates {
                    skipped_handles.push(expected_conn);
                }
                None
            } else {
                for (key, expected_conn, expected_seq) in candidates {
                    let is_same = state
                        .active
                        .get(&key)
                        .is_some_and(|current| Arc::ptr_eq(current, &expected_conn));
                    if !is_same {
                        debug!(
                            thread_id = %crate::redact::redact_session_ids(&key),
                            "skipping hibernation: session connection changed before write lock"
                        );
                        skipped_handles.push(expected_conn);
                        continue;
                    }
                    // One Arc lives in `state.active` and one in `expected_conn`. A higher
                    // strong count means another caller (e.g. `with_connection` or a
                    // `SessionGuard`) holds the handle, so defer hibernation safely.
                    if Arc::strong_count(&expected_conn) > 2
                        || state.unpersisted_meta_sids.contains_key(&key)
                        || state
                            .creating
                            .get(&key)
                            .is_some_and(|gate| gate.try_lock().is_err())
                    {
                        debug!(
                            thread_id = %crate::redact::redact_session_ids(&key),
                            "skipping hibernation: session became referenced or is restoring"
                        );
                        skipped_handles.push(expected_conn);
                        continue;
                    }
                    let Some(activity) = state.activity.get(&key).cloned() else {
                        skipped_handles.push(expected_conn);
                        continue;
                    };
                    let Ok(conn) = expected_conn.try_lock() else {
                        debug!(
                            thread_id = %crate::redact::redact_session_ids(&key),
                            "skipping hibernation: session lock acquired before write lock"
                        );
                        skipped_handles.push(expected_conn);
                        continue;
                    };
                    let in_flight = candidate_in_flight(Some(activity.as_ref()))
                        || activity.prompt_permission_wait_age().is_some();
                    let agent_turn_live = candidate_relaying(Some(activity.as_ref()), relay_grace)
                        || activity.has_pending_approval()
                        || activity.has_active_lease()
                        || !activity.execution.idle_for_reclaim();
                    let resumable_sid = conn
                        .supports_load_session
                        .then(|| conn.acp_session_id.clone())
                        .flatten()
                        .filter(|sid| !sid.is_empty());
                    let effective_last =
                        effective_last_active_instant(conn.last_active, Some(activity.as_ref()));

                    if !classify_hibernate(
                        effective_last,
                        conn.alive(),
                        cutoff,
                        in_flight,
                        agent_turn_live,
                        resumable_sid.is_some(),
                    ) {
                        drop(conn);
                        skipped_handles.push(expected_conn);
                        continue;
                    }
                    let Some(sid) = resumable_sid else {
                        drop(conn);
                        skipped_handles.push(expected_conn);
                        continue;
                    };
                    // Atomically claim hibernation against the ACP reader loop. If any
                    // autonomous frame, permission request, or lease arrived since our
                    // snapshot, abort hibernation cleanly with zero dropped traffic.
                    if !activity.try_begin_hibernation(expected_seq, relay_grace) {
                        debug!(
                            thread_id = %crate::redact::redact_session_ids(&key),
                            "skipping hibernation: concurrent activity arrived before cutover"
                        );
                        drop(conn);
                        skipped_handles.push(expected_conn);
                        continue;
                    }
                    drop(conn);

                    if let Some(removed_conn) =
                        remove_if_same_handle(&mut state.active, &key, &expected_conn)
                    {
                        // `removed_conn` still holds one Arc, so dropping `expected_conn`
                        // decrements the strong count from 2 -> 1 without running Drop.
                        drop(expected_conn);
                        // Preserve `session_workdirs`, `session_mcp_servers`, and `session_meta`
                        // intact for the next `session/load` resumption.
                        let prepared = prepare_barriered_teardown(
                            &mut state,
                            self.session_registrar.as_ref(),
                            key,
                            removed_conn,
                            Some(&sid),
                            Some(true),
                        );
                        hibernated.push((sid, prepared));
                    } else {
                        skipped_handles.push(expected_conn);
                    }
                }

                if hibernated.is_empty() {
                    None
                } else {
                    Some(self.snapshot_mapping_state(&state))
                }
            }
        };

        // Immediately transfer ownership of every hibernating connection, its
        // admission permit, and its completion watch sender to non-cancellable
        // detached tasks *before* any `.await` (including `save_mapping`). If
        // this sweep future is aborted mid-flight (e.g. `cleanup_handle.abort()`
        // during shutdown or blocked disk I/O), teardown still runs to completion
        // and releases/signals in strict order (permit -> status -> barrier removal).
        let skipped_drop_task = (!skipped_handles.is_empty())
            .then(|| tokio::spawn(drop_connections_blocking(skipped_handles)));
        let count = hibernated.len();
        let mut teardown_tasks = Vec::with_capacity(count);
        for (session_id, prepared) in hibernated {
            info_hibernating_session(&prepared.key, &session_id, idle_secs);
            teardown_tasks.push(spawn_prepared_teardown(Arc::clone(&self.state), prepared));
        }

        if let Some(mapping) = mapping {
            if let Err(error) = rollback_reconcile {
                warn!(
                    path = %self.mapping_path.display(),
                    %error,
                    "skipping hibernation mapping write while pending map rollback remains unresolved"
                );
                drop(persist_guard);
            } else {
                let _ = self.save_mapping_owned(persist_guard, mapping).await;
            }
        } else {
            drop(persist_guard);
            if let Some(task) = skipped_drop_task {
                let _ = task.await;
            }
            return 0;
        }
        if let Some(task) = skipped_drop_task {
            let _ = task.await;
        }
        for task in teardown_tasks {
            let _ = task.await;
        }
        count
    }

    pub async fn cleanup_idle(&self, ttl_secs: u64) {
        let cutoff = Instant::now() - std::time::Duration::from_secs(ttl_secs);
        let hung_threshold = std::time::Duration::from_secs(self.hung_threshold_secs);
        let relay_grace = std::time::Duration::from_secs(AGENT_RELAY_GRACE_SECS);

        let (snapshot, activity_map, cancel_map, pgid_map, teardown_map, stopped_map) = {
            let state = self.state.read().await;
            let snapshot: ActiveSnapshot = state
                .active
                .iter()
                .map(|(k, v)| (k.clone(), Arc::clone(v)))
                .collect();
            (
                snapshot,
                state.activity.clone(),
                state.cancel_handles.clone(),
                state.pgids.clone(),
                state.teardown_handles.clone(),
                state.stop_began.clone(),
            )
        };

        let mut stale = Vec::new();
        let mut hung: Vec<(String, Arc<Mutex<AcpConnection>>)> = Vec::new();
        for (key, conn) in snapshot {
            // Skip active sessions for this cleanup round instead of waiting on
            // their per-connection mutex. A busy session is not idle unless hung.
            let conn_handle = Arc::clone(&conn);
            let activity = activity_map.get(&key).map(Arc::as_ref);
            let expected_seq = activity.map(SessionActivity::activity_seq);
            let Ok(conn) = conn.try_lock() else {
                if let Some(activity) = activity_map.get(&key) {
                    if let Some(reason) = classify_hung_or_stop_ignored(
                        activity.in_flight(),
                        activity.has_pending_approval(),
                        activity.age(),
                        hung_threshold,
                        activity.prompt_permission_wait_age(),
                        stopped_map.get(&key).copied(),
                    ) {
                        let session_id = cancel_map.get(&key).map(|(_, sid)| sid.clone());
                        warn_force_evicting_hung(
                            &key,
                            session_id.as_deref(),
                            activity.age().as_secs(),
                            self.hung_threshold_secs,
                            reason,
                        );
                        // Best-effort session/cancel via the lock-free stdin
                        // handle, detached so a wedged stdin can never block
                        // cleanup (and never while holding `state`). The hung
                        // task never unwinds, so AcpConnection::Drop never
                        // fires; after the cancel attempt, kill the child
                        // process group directly or the agent leaks forever (F4).
                        let stdin_handle = cancel_map.get(&key).map(|(stdin, _)| Arc::clone(stdin));
                        let pgid = pgid_map.get(&key).copied();
                        let teardown = teardown_map.get(&key).cloned();
                        let still_open = Arc::downgrade(&conn_handle);
                        tokio::spawn(async move {
                            if let (Some(stdin), Some(session_id)) = (stdin_handle, session_id) {
                                let _ = tokio::time::timeout(
                                    std::time::Duration::from_secs(5),
                                    async move {
                                        if let Ok(data) =
                                            serde_json::to_string(&serde_json::json!({
                                                "jsonrpc": "2.0",
                                                "method": "session/cancel",
                                                "params": {"sessionId": session_id}
                                            }))
                                        {
                                            use tokio::io::AsyncWriteExt;
                                            let mut w = stdin.lock().await;
                                            let _ = w.write_all(data.as_bytes()).await;
                                            let _ = w.write_all(b"\n").await;
                                            let _ = w.flush().await;
                                        }
                                    },
                                )
                                .await;
                            }
                            kill_teardown_after_grace(teardown, pgid, move || {
                                still_open.strong_count() > 0
                            })
                            .await;
                        });
                        hung.push((key, conn_handle));
                    }
                }
                continue;
            };
            // try_lock success means no turn is streaming under
            // with_connection, so a true in_flight flag is stale (the turn
            // aborted without prompt_done). Self-heal it unless an approval
            // wait is currently open so the session is never falsely classified
            // as hung later.
            let activity = activity_map.get(&key).map(Arc::as_ref);
            if let Some(activity) = activity {
                if activity.in_flight() && !activity.has_pending_approval() {
                    activity.set_in_flight(false);
                    activity.touch();
                }
            }
            // The same guards the pool-full eviction scan applies.
            let agent_turn_live = candidate_relaying(activity, relay_grace)
                || candidate_awaiting_permission(activity, hung_threshold)
                || activity.is_some_and(SessionActivity::has_pending_approval)
                || activity.is_some_and(SessionActivity::has_active_lease);
            let effective_last = effective_last_active_instant(conn.last_active, activity);
            if classify_idle(effective_last, conn.alive(), cutoff, agent_turn_live) {
                stale.push((key, conn_handle, expected_seq));
            }
        }

        if !stale.is_empty() || !hung.is_empty() {
            #[cfg(test)]
            if let Some((reached, resume)) = take_matching_pause(
                &CLEANUP_IDLE_BEFORE_WRITE_PAUSE,
                stale.iter().map(|(k, _, _)| k.as_str()),
            ) {
                reached.notify_one();
                resume.notified().await;
            }
            let mut conns_to_drop: Vec<Arc<Mutex<AcpConnection>>> = Vec::new();
            let mut prepared_teardowns: Vec<PreparedTeardown> = Vec::new();
            let (persist_guard, rollback_reconcile) =
                self.lock_mapping_persist_and_reconcile().await;
            let (mapping, meta) = {
                let mut state = self.state.write().await;
                for (key, expected_conn, expected_seq) in stale {
                    let same_active = state
                        .active
                        .get(&key)
                        .is_some_and(|current| Arc::ptr_eq(current, &expected_conn));
                    if !same_active {
                        conns_to_drop.push(expected_conn);
                        continue;
                    }
                    let Ok(conn) = expected_conn.try_lock() else {
                        conns_to_drop.push(expected_conn);
                        continue;
                    };
                    let is_alive = conn.alive();
                    let sid = conn.acp_session_id.clone();
                    let resumable = conn.supports_load_session;
                    let last_active = conn.last_active;
                    drop(conn);

                    let activity = state.activity.get(&key).map(Arc::as_ref);
                    if activity.is_some_and(|a| a.has_active_lease() || a.has_pending_approval()) {
                        conns_to_drop.push(expected_conn);
                        continue;
                    }
                    if is_alive {
                        let agent_turn_live = candidate_relaying(activity, relay_grace)
                            || candidate_awaiting_permission(activity, hung_threshold)
                            || activity.is_some_and(SessionActivity::has_pending_approval)
                            || activity.is_some_and(SessionActivity::has_active_lease);
                        let effective_last = effective_last_active_instant(last_active, activity);
                        if !classify_idle(effective_last, true, cutoff, agent_turn_live) {
                            conns_to_drop.push(expected_conn);
                            continue;
                        }
                        if let (Some(activity), Some(seq)) = (activity, expected_seq) {
                            if !activity.try_begin_hibernation(seq, relay_grace) {
                                conns_to_drop.push(expected_conn);
                                continue;
                            }
                        }
                    }

                    if let Some(removed) =
                        remove_if_same_handle(&mut state.active, &key, &expected_conn)
                    {
                        // `removed` still holds one Arc, so dropping `expected_conn`
                        // decrements 2 -> 1 without triggering Drop on the async worker.
                        drop(expected_conn);
                        info!(thread_id = %crate::redact::redact_session_ids(&key), "cleaning up idle session");
                        if sid.is_none() {
                            state.session_workdirs.remove(&key);
                            state.persisted_workdirs.remove(&key);
                        }
                        prepared_teardowns.push(prepare_barriered_teardown(
                            &mut state,
                            self.session_registrar.as_ref(),
                            key,
                            removed,
                            sid.as_deref(),
                            Some(resumable),
                        ));
                    } else {
                        conns_to_drop.push(expected_conn);
                    }
                }
                for (key, expected_conn) in hung {
                    if let Some(removed) = apply_hung_eviction(&mut state, &key, &expected_conn) {
                        conns_to_drop.push(removed);
                        conns_to_drop.push(expected_conn);
                        // The DropGuard cannot fire — the hung streaming task still holds an Arc, so the
                        // connection never drops. Revoke the exact token synchronously, or it keeps
                        // resolving to the channel and a successor's tunnel becomes reachable by the hung
                        // predecessor (F3). Safe after `apply_hung_eviction`: its `purge_session_entries`
                        // leaves `facade_tokens` alone.
                        revoke_facade_token_for_key(
                            &mut state,
                            &key,
                            self.session_registrar.as_ref(),
                        );
                    } else {
                        conns_to_drop.push(expected_conn);
                        warn!(thread_id = %crate::redact::redact_session_ids(&key), "hung session was replaced before eviction; maps untouched");
                    }
                }
                let mapping = self.snapshot_mapping_state(&state);
                let meta = self.snapshot_meta(&state, None);
                (mapping, meta)
            };
            // Spawn detached barriered teardowns *before* any `.await` so an
            // immediate resume waits for process exit before `session/load`.
            let teardown_tasks: Vec<_> = prepared_teardowns
                .into_iter()
                .map(|prepared| spawn_prepared_teardown(Arc::clone(&self.state), prepared))
                .collect();
            if let Err(error) = rollback_reconcile {
                warn!(
                    path = %self.mapping_path.display(),
                    %error,
                    "skipping cleanup_idle mapping write while pending map rollback remains unresolved"
                );
                drop(persist_guard);
            } else {
                let _ = self.save_mapping_owned(persist_guard, mapping).await;
            }
            drop_connections_blocking(conns_to_drop).await;
            let _ = self.save_meta(meta).await;
            for task in teardown_tasks {
                let _ = task.await;
            }
        }

        if self.idle_hibernate_secs.is_some() {
            self.hibernate_idle_sessions().await;
        }
    }

    pub async fn shutdown(&self) {
        self.shutting_down.store(true, Ordering::Release);
        if let Some(spare) = &self.spare {
            if let Some(conn) = spare.slot.lock().await.take() {
                drop_connection_blocking(conn).await;
            }
        }
        // Snapshot active handles + origin `reset_epoch`, then drop state lock
        // before awaiting per-connection mutexes (lock ordering: never hold
        // state while awaiting a connection lock).
        let snapshot: Vec<(String, Arc<Mutex<AcpConnection>>, u64)> = {
            let state = self.state.read().await;
            state
                .active
                .iter()
                .map(|(k, v)| (k.clone(), Arc::clone(v), state.reset_epoch(k)))
                .collect()
        };

        let mut session_ids = Vec::new();
        let mut stale_snapshot_handles: Vec<Arc<Mutex<AcpConnection>>> = Vec::new();
        for (key, conn_handle, origin_reset_epoch) in snapshot {
            let (sid, resumable) = {
                let conn = conn_handle.lock().await;
                (conn.acp_session_id.clone(), conn.supports_load_session)
            };
            if let Some(sid) = sid {
                session_ids.push((key, conn_handle, origin_reset_epoch, sid, resumable));
            } else {
                stale_snapshot_handles.push(conn_handle);
            }
        }

        #[cfg(test)]
        if let Some((reached, resume)) = take_matching_pause(
            &SHUTDOWN_BEFORE_PERSIST_PAUSE,
            session_ids.iter().map(|(k, _, _, _, _)| k.as_str()),
        ) {
            reached.notify_one();
            resume.notified().await;
        }

        let (persist_guard, rollback_reconcile) = self.lock_mapping_persist_and_reconcile().await;
        // Attempt to persist any pending `session_meta.json` (`cwd`) overrides
        // BEFORE snapshotting `thread_map.json`; any SID whose `cwd` remains
        // unconfirmed is omitted from the shutdown map so restart never sees
        // an orphaned SID lacking its explicit workspace directory.
        if rollback_reconcile.is_ok() {
            let pending_meta_snapshot = {
                let state = self.state.read().await;
                let active_sids: HashMap<&str, &str> = session_ids
                    .iter()
                    .map(|(k, _, _, sid, _)| (k.as_str(), sid.as_str()))
                    .collect();
                let mut pending_entries: Vec<(String, Option<String>, String)> = Vec::new();
                for (k, sid_opt) in &state.unpersisted_meta_sids {
                    let Some(wd) = state.session_workdirs.get(k) else {
                        continue;
                    };
                    let sid_matches_active =
                        active_sids.get(k.as_str()).copied() == sid_opt.as_deref();
                    let sid_matches_persisted = sid_opt.as_deref().is_some()
                        && state.persisted.get(k).map(String::as_str) == sid_opt.as_deref();
                    if sid_matches_active || sid_matches_persisted {
                        pending_entries.push((k.clone(), sid_opt.clone(), wd.clone()));
                    }
                }
                if pending_entries.is_empty() {
                    None
                } else {
                    let mut out = build_persisted_workdir_map(&state, None);
                    for (k, sid_opt, wd) in &pending_entries {
                        let val = match sid_opt.as_deref().filter(|s| !s.is_empty()) {
                            Some(sid) => PersistedWorkdirValue::Bound {
                                session_id: sid.to_string(),
                                cwd: wd.clone(),
                            },
                            None => PersistedWorkdirValue::Legacy(wd.clone()),
                        };
                        out.insert(k.clone(), val);
                    }
                    Some((self.meta_order.snapshot(out), pending_entries))
                }
            };
            if let Some((meta_snapshot, pending_entries)) = pending_meta_snapshot {
                match self.save_meta(meta_snapshot).await {
                    Ok(()) => {
                        let mut state = self.state.write().await;
                        for (k, sid, wd) in pending_entries {
                            if state.unpersisted_meta_sids.get(&k) == Some(&sid) {
                                state.persisted_workdirs.insert(k.clone(), (sid, wd));
                                state.unpersisted_meta_sids.remove(&k);
                            }
                        }
                    }
                    Err(error) => {
                        warn!(
                            path = %self.meta_path.display(),
                            %error,
                            "failed to persist pending session_meta.json during shutdown; omitting unconfirmed SIDs from thread_map.json"
                        );
                    }
                }
            }
        }
        let (mut drained, pending_hibernations, mapping, count) = {
            let mut state = self.state.write().await;
            for (key, conn_handle, origin_reset_epoch, sid, resumable) in session_ids {
                let still_same_active = state
                    .active
                    .get(&key)
                    .is_some_and(|cur| Arc::ptr_eq(cur, &conn_handle));
                let meta_unconfirmed = state.unpersisted_meta_sids.get(&key)
                    == Some(&Some(sid.clone()))
                    && state
                        .persisted_workdirs
                        .get(&key)
                        .and_then(|(confirmed_sid, _)| confirmed_sid.as_ref())
                        != Some(&sid);
                if still_same_active
                    && state.reset_epoch(&key) == origin_reset_epoch
                    && !meta_unconfirmed
                {
                    state.persisted.insert(key.clone(), sid.clone());
                    state.persisted_resumable.insert(key.clone(), resumable);
                    state.suspended.insert(key, sid);
                }
                stale_snapshot_handles.push(conn_handle);
            }
            // Omit any key whose currently persisted SID still lacks confirmed `cwd` metadata
            // (preserving any `(SID, cwd)` already confirmed in `persisted_workdirs`).
            let unconfirmed_keys: Vec<String> = state
                .persisted
                .iter()
                .filter(|(k, sid)| {
                    state.unpersisted_meta_sids.get(*k) == Some(&Some((*sid).clone()))
                        && state
                            .persisted_workdirs
                            .get(*k)
                            .and_then(|(confirmed_sid, _)| confirmed_sid.as_ref())
                            != Some(*sid)
                })
                .map(|(k, _)| k.clone())
                .collect();
            for key in unconfirmed_keys {
                state.persisted.remove(&key);
                state.persisted_resumable.remove(&key);
                state.suspended.remove(&key);
            }
            state.suspended_dead_rebuild.clear();
            state.unpersisted_active.clear();
            // Keep `unclaimed_fresh_sids` intact until `save_mapping_owned`
            // flushes `thread_fresh.json` for restart recovery.
            let mapping = self.snapshot_mapping_state(&state);
            let drained: Vec<Arc<Mutex<AcpConnection>>> =
                state.active.drain().map(|(_, conn)| conn).collect();
            let count = drained.len();
            let pending_hibernations: Vec<tokio::sync::watch::Receiver<TeardownStatus>> =
                state.hibernating.values().cloned().collect();
            state.admission_permits.clear();
            state.cancel_handles.clear();
            state.steering_handles.clear();
            state.activity.clear();
            state.pgids.clear();
            state.teardown_handles.clear();
            (drained, pending_hibernations, mapping, count)
        };
        drained.extend(stale_snapshot_handles);
        if let Err(error) = rollback_reconcile {
            warn!(
                path = %self.mapping_path.display(),
                %error,
                "skipping shutdown mapping write while pending map rollback remains unresolved"
            );
            drop(persist_guard);
        } else {
            let _ = self.save_mapping_owned(persist_guard, mapping).await;
        }
        // Drop drained connections outside `state.write()` and off the async
        // executor so synchronous teardown I/O never blocks pool state or workers.
        drop_connections_blocking(drained).await;
        for mut rx in pending_hibernations {
            let _ = rx
                .wait_for(|status| *status != TeardownStatus::InProgress)
                .await;
        }
        {
            let mut state = self.state.write().await;
            state.suspended_dead_rebuild.clear();
            state.unpersisted_meta_sids.clear();
            state.unclaimed_fresh_sids.clear();
        }
        info!(count, "pool shutdown complete");
    }
}

/// `_meta` key a client uses to choose the folder a session runs in. Like a
/// `[[ws:...]]` directive it applies only when the session is first spawned, and
/// the stored workdir keeps it fixed afterwards.
const WORKING_DIR_META_KEY: &str = "dev.openab/workingDir";

/// Mexerica (MEP-1539): the model a session must be on before anything is sent to it.
const REQUIRED_MODEL_META_KEY: &str = "dev.openab/requiredModel";

/// The session could not be put on the required model, so nothing was sent to it.
pub const REQUIRED_MODEL_UNAVAILABLE: i64 = -32011;

fn meta_required_model(meta: Option<&serde_json::Value>) -> Option<&str> {
    meta?.get(REQUIRED_MODEL_META_KEY)?.as_str()
}

fn meta_working_dir(meta: Option<&serde_json::Value>) -> Option<&str> {
    meta?
        .get(WORKING_DIR_META_KEY)?
        .as_str()
        .filter(|dir| Path::new(dir).is_absolute())
}

#[cfg(test)]
mod tests {
    async fn wait_notified(notify: &tokio::sync::Notify, label: &str) {
        tokio::time::timeout(std::time::Duration::from_secs(10), notify.notified())
            .await
            .unwrap_or_else(|_| panic!("timed out waiting for test notification: {label}"));
    }
    /// A turn that ends within the grace has dropped its connection, which ended and reaped the
    /// agent's group; the delayed kill must then signal nothing, as that pgid may be reused.
    #[cfg(target_os = "linux")]
    #[tokio::test(start_paused = true)]
    async fn delayed_kill_signals_nothing_once_the_connection_is_gone() {
        use std::os::unix::process::CommandExt;
        let mut child = std::process::Command::new("sleep")
            .arg("60")
            .process_group(0)
            .spawn()
            .unwrap();
        let pgid = child.id() as i32;
        kill_pgid_after_grace(Some(pgid), || false).await;
        // Real time: a killed child needs a moment to become waitable, and tokio's clock is paused.
        std::thread::sleep(std::time::Duration::from_millis(300));
        assert!(child.try_wait().unwrap().is_none(), "the group was signalled");
        kill_pgid_after_grace(Some(pgid), || true).await;
        assert_eq!(
            std::os::unix::process::ExitStatusExt::signal(&child.wait().unwrap()),
            Some(libc::SIGTERM),
            "the group was not killed"
        );
    }

    use super::{
        better_candidate, candidate_awaiting_permission, candidate_in_flight, candidate_relaying,
        classify_hibernate, classify_hung, classify_idle, cleanup_sweep_interval, env_changed,
        get_or_insert_gate, kill_pgid_after_grace, mcp_declaration_changed, meta_working_dir,
        purge_session_entries, relay_is_streaming, remove_if_same_handle, PoolState,
        AGENT_RELAY_GRACE_SECS,
    };
    use crate::acp::connection::{ContentBlock, SessionActivity};
    use crate::acp::protocol::JsonRpcError;
    use std::collections::HashMap;
    use std::sync::atomic::AtomicBool;
    use std::sync::Arc;
    use tokio::sync::Mutex;
    use tokio::time::Instant;

    /// Registrar double that records every mint, so a test can assert one never happened.
    #[derive(Default)]
    struct CountingRegistrar {
        minted: std::sync::Mutex<Vec<String>>,
        revoked: std::sync::Mutex<Vec<String>>,
    }
    impl CountingRegistrar {
        fn revoked(&self) -> Vec<String> {
            self.revoked.lock().unwrap().clone()
        }
    }
    impl crate::acp_mcp::SessionTokenRegistrar for CountingRegistrar {
        fn mint(&self, channel_id: &str) -> String {
            self.minted.lock().unwrap().push(channel_id.to_string());
            "token-xyz".to_string()
        }
        fn revoke(&self, token: &str) {
            self.revoked.lock().unwrap().push(token.to_string());
        }
    }

    /// Build an empty `PoolState` for a helper-level test.
    fn empty_pool_state() -> super::PoolState {
        super::PoolState {
            active: HashMap::new(),
            admission_permits: HashMap::new(),
            cancel_handles: HashMap::new(),
            steering_handles: HashMap::new(),
            facade_tokens: HashMap::new(),
            activity: HashMap::new(),
            pgids: HashMap::new(),
            teardown_handles: HashMap::new(),
            suspended: HashMap::new(),
            persisted_resumable: HashMap::new(),
            suspended_dead_rebuild: std::collections::HashSet::new(),
            unpersisted_active: HashMap::new(),
            unpersisted_meta_sids: HashMap::new(),
            unclaimed_fresh_sids: HashMap::new(),
            hibernating: HashMap::new(),
            persisted: HashMap::new(),
            creating: HashMap::new(),
            stopped_at: HashMap::new(),
            stop_began: HashMap::new(),
            session_workdirs: HashMap::new(),
            persisted_workdirs: HashMap::new(),
            session_mcp_servers: HashMap::new(),
            session_meta: HashMap::new(),
            reset_epochs: HashMap::new(),
        }
    }

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn state_probe_survives_a_blocked_mapping_write() {
        use std::io::Read;
        use std::time::Duration;
        let dir = tempfile::tempdir().unwrap();
        let mapping = dir.path().join("thread_map.json");
        let fifo = mapping.with_extension("json.tmp");
        assert!(std::process::Command::new("mkfifo")
            .arg(&fifo)
            .status()
            .unwrap()
            .success());
        let pool = Arc::new(super::SessionPool {
            state: Arc::new(tokio::sync::RwLock::new(empty_pool_state())),
            config: crate::config::AgentConfig::default(),
            max_sessions: 4,
            admission: Arc::new(tokio::sync::Semaphore::new(4)),
            hung_threshold_secs: 60,
            idle_hibernate_secs: None,
            hibernation_paused: AtomicBool::new(false),
            shutting_down: AtomicBool::new(false),
            mapping_path: mapping,
            meta_path: dir.path().join("session_meta.json"),
            mapping_order: Arc::new(super::OrderedFile::default()),
            mapping_persist_mu: Arc::new(tokio::sync::Mutex::new(())),
            meta_order: Arc::new(super::OrderedFile::default()),
            credentials_root: dir.path().join("credentials"),
            credentials_locks: std::sync::Mutex::new(HashMap::new()),
            default_config_options: HashMap::new(),
            session_registrar: None,
            facade_url: None,
            spare: None,
        });
        let writer_pool = Arc::clone(&pool);
        let writer = tokio::spawn(async move { writer_pool.reset_session("first").await });
        tokio::time::timeout(Duration::from_secs(5), async {
            while pool.mapping_persist_mu.try_lock().is_ok() || pool.mapping_order.latest_seq() == 0
            {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .unwrap();
        let result =
            tokio::time::timeout(Duration::from_secs(3), pool.execution_snapshot("other")).await;
        let reader = std::thread::spawn(move || {
            let mut data = String::new();
            std::fs::File::open(fifo)
                .unwrap()
                .read_to_string(&mut data)
                .unwrap();
        });
        let _ = tokio::time::timeout(Duration::from_secs(5), writer)
            .await
            .unwrap();
        reader.join().unwrap();
        assert!(
            result.is_ok(),
            "a blocked state-file write blocked another session's probe"
        );
    }

    #[tokio::test]
    async fn concurrent_saves_keep_the_newest_snapshot() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("thread_map.json");
        let pool = super::SessionPool {
            state: Arc::new(tokio::sync::RwLock::new(empty_pool_state())),
            config: crate::config::AgentConfig::default(),
            max_sessions: 4,
            admission: Arc::new(tokio::sync::Semaphore::new(4)),
            hung_threshold_secs: 60,
            idle_hibernate_secs: None,
            hibernation_paused: AtomicBool::new(false),
            shutting_down: AtomicBool::new(false),
            mapping_path: path.clone(),
            meta_path: dir.path().join("session_meta.json"),
            mapping_order: Arc::new(super::OrderedFile::default()),
            mapping_persist_mu: Arc::new(tokio::sync::Mutex::new(())),
            meta_order: Arc::new(super::OrderedFile::default()),
            credentials_root: dir.path().join("credentials"),
            credentials_locks: std::sync::Mutex::new(HashMap::new()),
            default_config_options: HashMap::new(),
            session_registrar: None,
            facade_url: None,
            spare: None,
        };
        let older = HashMap::from([("session".into(), "old".into())]);
        let newer = HashMap::from([("session".into(), "new".into())]);
        // Simulate a newer snapshot winning the race to disk.
        let older = pool.snapshot_mapping(&older);
        let newer = pool.snapshot_mapping(&newer);
        let pool = Arc::new(pool);
        let slow_pool = Arc::clone(&pool);
        let (release, wait) = tokio::sync::oneshot::channel::<()>();
        let slow = tokio::spawn(async move {
            wait.await.unwrap();
            slow_pool.save_mapping(older).await;
        });
        pool.save_mapping(newer).await;
        release.send(()).unwrap();
        slow.await.unwrap();
        let saved: HashMap<String, String> =
            serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        assert_eq!(saved.get("session").map(String::as_str), Some("new"));
    }

    #[tokio::test]
    async fn concurrent_credential_refreshes_keep_expected_value_and_disk_consistent() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("credentials");
        let mut state = empty_pool_state();
        state.session_meta.insert(
            "session".into(),
            serde_json::json!({
                "dev.openab/credentials": {"TOKEN": "initial"}
            }),
        );
        let pool = super::SessionPool {
            state: Arc::new(tokio::sync::RwLock::new(state)),
            config: crate::config::AgentConfig::default(),
            max_sessions: 4,
            admission: Arc::new(tokio::sync::Semaphore::new(4)),
            hung_threshold_secs: 60,
            idle_hibernate_secs: None,
            hibernation_paused: AtomicBool::new(false),
            shutting_down: AtomicBool::new(false),
            mapping_path: dir.path().join("thread_map.json"),
            meta_path: dir.path().join("session_meta.json"),
            mapping_order: Arc::new(super::OrderedFile::default()),
            mapping_persist_mu: Arc::new(tokio::sync::Mutex::new(())),
            meta_order: Arc::new(super::OrderedFile::default()),
            credentials_root: root.clone(),
            credentials_locks: std::sync::Mutex::new(HashMap::new()),
            default_config_options: HashMap::new(),
            session_registrar: None,
            facade_url: None,
            spare: None,
        };
        let expected = serde_json::json!({"TOKEN": "initial"});
        let (first, second) = tokio::join!(
            pool.refresh_session_credentials(
                "session",
                &expected,
                serde_json::json!({"TOKEN": "one"})
            ),
            pool.refresh_session_credentials(
                "session",
                &expected,
                serde_json::json!({"TOKEN": "two"})
            ),
        );
        assert_ne!(first.is_ok(), second.is_ok());
        let state = pool.state.read().await;
        let expected_token = state.session_meta["session"]["dev.openab/credentials"]["TOKEN"]
            .as_str()
            .unwrap();
        let file = crate::acp::session_credentials::session_credentials_dir(&root, "session")
            .join("TOKEN");
        assert_eq!(std::fs::read_to_string(file).unwrap(), expected_token);
    }

    /// A prompt that brings no session meta, or a restore, keeps the stored meta; the
    /// instructions update in it must reach the agent once, not again on those turns.
    #[tokio::test]
    async fn an_instructions_update_is_delivered_once() {
        let dir = tempfile::tempdir().unwrap();
        let mut state = empty_pool_state();
        state.session_meta.insert(
            "session".into(),
            serde_json::json!({ "ai.nuphos/instructionsUpdate": "Ship on Mondays." }),
        );
        let pool = super::SessionPool {
            state: Arc::new(tokio::sync::RwLock::new(state)),
            config: crate::config::AgentConfig::default(),
            max_sessions: 4,
            admission: Arc::new(tokio::sync::Semaphore::new(4)),
            hung_threshold_secs: 60,
            idle_hibernate_secs: None,
            hibernation_paused: AtomicBool::new(false),
            shutting_down: AtomicBool::new(false),
            mapping_path: dir.path().join("thread_map.json"),
            meta_path: dir.path().join("session_meta.json"),
            mapping_order: Arc::new(super::OrderedFile::default()),
            mapping_persist_mu: Arc::new(tokio::sync::Mutex::new(())),
            meta_order: Arc::new(super::OrderedFile::default()),
            credentials_root: dir.path().join("credentials"),
            credentials_locks: std::sync::Mutex::new(HashMap::new()),
            default_config_options: HashMap::new(),
            session_registrar: None,
            facade_url: None,
            spare: None,
        };
        assert_eq!(
            pool.take_instructions_update("session").await.as_deref(),
            Some("Ship on Mondays.")
        );
        assert_eq!(pool.take_instructions_update("session").await, None);
        assert_eq!(pool.take_instructions_update("unknown").await, None);
    }

    /// F3: replacing a hung predecessor's token revokes the predecessor's EXACT token and leaves
    /// the successor's standing. Without the revoke the predecessor token keeps resolving to the
    /// channel and — since `AcpTunnelSource` authorizes by channel — could reach the successor's
    /// tunnel. Exercises the production `install_facade_token`.
    #[test]
    fn installing_a_successor_token_revokes_only_the_superseded_predecessor() {
        let reg = Arc::new(CountingRegistrar::default());
        let registrar: Arc<dyn crate::acp_mcp::SessionTokenRegistrar> = reg.clone();
        let mut state = empty_pool_state();

        // Predecessor registers, then a successor takes over the SAME key.
        super::install_facade_token(
            &mut state,
            "discord:acp_x",
            "T_pred".into(),
            Some(&registrar),
        );
        assert!(
            reg.revoked().is_empty(),
            "nothing to revoke on the first install"
        );
        super::install_facade_token(
            &mut state,
            "discord:acp_x",
            "T_succ".into(),
            Some(&registrar),
        );

        assert_eq!(
            reg.revoked(),
            vec!["T_pred"],
            "the predecessor token must be revoked"
        );
        assert_eq!(
            state.facade_tokens.get("discord:acp_x").map(String::as_str),
            Some("T_succ"),
            "the successor's token stands"
        );
    }

    /// F3: hung eviction revokes the exact facade token synchronously (the DropGuard cannot fire
    /// while the hung task holds an Arc). Exercises the production `revoke_facade_token_for_key`,
    /// which the hung-eviction loop calls after `apply_hung_eviction`.
    #[test]
    fn hung_eviction_revokes_the_exact_facade_token_and_forgets_it() {
        let reg = Arc::new(CountingRegistrar::default());
        let registrar: Arc<dyn crate::acp_mcp::SessionTokenRegistrar> = reg.clone();
        let mut state = empty_pool_state();
        state
            .facade_tokens
            .insert("discord:acp_x".into(), "T_hung".into());
        // A different session's token must be untouched.
        state
            .facade_tokens
            .insert("discord:acp_y".into(), "T_other".into());

        super::revoke_facade_token_for_key(&mut state, "discord:acp_x", Some(&registrar));

        assert_eq!(
            reg.revoked(),
            vec!["T_hung"],
            "only the evicted session's token is revoked"
        );
        assert!(
            !state.facade_tokens.contains_key("discord:acp_x"),
            "and it is forgotten"
        );
        assert_eq!(
            state.facade_tokens.get("discord:acp_y").map(String::as_str),
            Some("T_other"),
            "an unrelated session's token is untouched"
        );
    }

    /// A failed facade config write must not mint a token. The agent has no `openab` entry, so it
    /// can never present one; minting anyway would leave a live credential registered for a
    /// session that cannot use it until eviction.
    #[tokio::test]
    async fn no_token_is_minted_when_the_facade_config_write_fails() {
        let dir = tempfile::tempdir().unwrap();
        // Make `<workdir>/.openab` a FILE, so `create_dir_all` inside the writer fails.
        //
        // This used to block on `.cursor`, which openab no longer creates: since D-15 it authors
        // only `.openab/mcp-facade.json` and never touches a vendor directory. Left pointing at
        // `.cursor` the write would SUCCEED, the test would fail, and — worse if it had been
        // written the other way round — a test asserting "no mint on failure" would have been
        // passing against a call that never failed.
        std::fs::write(dir.path().join(".openab"), b"not a directory").unwrap();

        let counting = Arc::new(CountingRegistrar::default());
        let registrar: Arc<dyn crate::acp_mcp::SessionTokenRegistrar> = counting.clone();
        let token = super::setup_facade_session(
            dir.path().to_str().unwrap(),
            "http://127.0.0.1:8848/mcp",
            "acp_x",
            &registrar,
        )
        .await;

        assert!(token.is_none(), "a failed config write must yield no token");
        assert!(
            counting.minted.lock().unwrap().is_empty(),
            "the registrar must never be asked to mint when the config could not be written"
        );
    }

    /// #2872: a Stop pressed while the session is still opening has no agent to reach yet.
    #[tokio::test]
    async fn a_stop_before_the_session_exists_is_remembered() {
        let pool = super::SessionPool::new(
            crate::config::AgentConfig::default(),
            1,
            60,
            HashMap::new(),
        );
        let before = std::time::Instant::now();

        assert!(
            pool.cancel_session("acp:opening").await.is_err(),
            "there is no agent session to cancel yet"
        );

        assert!(pool.stopped_since("acp:opening", before).await);
        assert!(!pool.stopped_since("acp:other", before).await);
        let later = std::time::Instant::now() + std::time::Duration::from_millis(1);
        assert!(!pool.stopped_since("acp:opening", later).await);
    }

    /// The happy path still mints exactly once, for the right channel.
    #[tokio::test]
    async fn a_successful_facade_config_write_mints_one_token() {
        let dir = tempfile::tempdir().unwrap();
        let counting = Arc::new(CountingRegistrar::default());
        let registrar: Arc<dyn crate::acp_mcp::SessionTokenRegistrar> = counting.clone();
        let token = super::setup_facade_session(
            dir.path().to_str().unwrap(),
            "http://127.0.0.1:8848/mcp",
            "acp_x",
            &registrar,
        )
        .await;

        assert_eq!(token.as_deref(), Some("token-xyz"));
        assert_eq!(counting.minted.lock().unwrap().as_slice(), ["acp_x"]);
    }

    #[test]
    fn mcp_declaration_changes_ignore_headers_and_empty_declarations() {
        let server = |url: &str, token: &str| {
            serde_json::json!({
                "name": "nuphos-tools",
                "type": "http",
                "url": url,
                "headers": [{"name": "Authorization", "value": token}],
            })
        };
        let started = vec![server("https://x/mcp-tools?tools=a", "t1")];
        assert!(!mcp_declaration_changed(
            &started,
            &[server("https://x/mcp-tools?tools=a", "t2")]
        ));
        assert!(!mcp_declaration_changed(&started, &[]));
        assert!(mcp_declaration_changed(
            &started,
            &[server("https://x/mcp-tools?tools=b", "t1")]
        ));
        assert!(mcp_declaration_changed(&[], &started));
    }

    #[test]
    fn env_changes_respawn_only_when_a_setting_differs() {
        use super::super::connection::meta_stable_env;
        let claude = |window: &str, token: &str| {
            serde_json::json!({
                "claudeCode": {"options": {"env": {
                    "CLAUDE_CODE_AUTO_COMPACT_WINDOW": window,
                    "NUPHOS_TOKEN": token,
                }}},
                "dev.openab/credentials": {"NUPHOS_TOKEN": token},
            })
        };
        let started = meta_stable_env(Some(&claude("100000", "t1")));
        // A turn's fresh credentials alone never respawn.
        assert!(!env_changed(
            started.as_ref(),
            Some(&claude("100000", "t2"))
        ));
        assert!(!env_changed(started.as_ref(), None));
        // A changed setting does, as does an env the agent started without.
        assert!(env_changed(started.as_ref(), Some(&claude("200000", "t2"))));
        assert!(env_changed(None, Some(&claude("100000", "t1"))));
        // Codex and the ACP shim carry env in their own shapes.
        let codex = |actor: &str| serde_json::json!({"ai.nuphos/codex": {"env": {"NUPHOS_SESSION_ACTOR": actor}}});
        let shim = |actor: &str| serde_json::json!({"ai.nuphos/session": {"env": {"NUPHOS_SESSION_ACTOR": actor}}});
        let owner = meta_stable_env(Some(&codex("owner")));
        assert!(!env_changed(owner.as_ref(), Some(&codex("owner"))));
        assert!(env_changed(owner.as_ref(), Some(&codex("guest"))));
        assert!(!env_changed(owner.as_ref(), Some(&shim("owner"))));
    }

    #[test]
    fn remove_if_same_handle_removes_matching_entry() {
        let expected = Arc::new(Mutex::new(1_u8));
        let mut map = HashMap::from([("thread".to_string(), Arc::clone(&expected))]);

        let removed = remove_if_same_handle(&mut map, "thread", &expected);

        assert!(removed.is_some());
        assert!(map.is_empty());
    }

    #[test]
    fn remove_if_same_handle_keeps_replaced_entry() {
        let stale = Arc::new(Mutex::new(1_u8));
        let fresh = Arc::new(Mutex::new(2_u8));
        let mut map = HashMap::from([("thread".to_string(), Arc::clone(&fresh))]);

        let removed = remove_if_same_handle(&mut map, "thread", &stale);

        assert!(removed.is_none());
        let current = map.get("thread").expect("entry should remain");
        assert!(Arc::ptr_eq(current, &fresh));
    }

    #[test]
    fn get_or_insert_gate_reuses_gate_for_same_thread() {
        let mut map = HashMap::new();

        let first = get_or_insert_gate(&mut map, "thread");
        let second = get_or_insert_gate(&mut map, "thread");

        assert!(Arc::ptr_eq(&first, &second));
        assert_eq!(map.len(), 1);
    }

    #[test]
    fn classify_idle_marks_stale_by_time() {
        let now = Instant::now();
        let cutoff = now - std::time::Duration::from_secs(60);
        let last_active = now - std::time::Duration::from_secs(120);
        assert!(classify_idle(last_active, true, cutoff, false));
    }

    #[test]
    fn classify_idle_marks_stale_by_death() {
        let now = Instant::now();
        let cutoff = now - std::time::Duration::from_secs(60);
        assert!(classify_idle(now, false, cutoff, false));
    }

    #[test]
    fn classify_idle_keeps_fresh_alive_sessions() {
        let now = Instant::now();
        let cutoff = now - std::time::Duration::from_secs(60);
        assert!(!classify_idle(now, true, cutoff, false));
    }

    #[test]
    fn classify_idle_spares_a_stale_session_with_a_live_agent_turn() {
        let now = Instant::now();
        let cutoff = now - std::time::Duration::from_secs(60);
        let last_active = now - std::time::Duration::from_secs(120);
        assert!(!classify_idle(last_active, true, cutoff, true));
    }

    /// A dead agent is reclaimed even if its relay stamp is still fresh.
    #[test]
    fn classify_idle_reaps_a_dead_session_with_a_live_agent_turn() {
        let now = Instant::now();
        let cutoff = now - std::time::Duration::from_secs(60);
        assert!(classify_idle(now, false, cutoff, true));
    }

    #[test]
    fn better_candidate_prefers_empty_current() {
        assert!(better_candidate(None, Instant::now()));
    }

    #[test]
    fn better_candidate_prefers_older_last_active() {
        let older = Instant::now() - std::time::Duration::from_secs(120);
        let newer = Instant::now() - std::time::Duration::from_secs(30);
        assert!(better_candidate(Some(newer), older));
    }

    #[test]
    fn better_candidate_rejects_newer_last_active() {
        let older = Instant::now() - std::time::Duration::from_secs(120);
        let newer = Instant::now() - std::time::Duration::from_secs(30);
        assert!(!better_candidate(Some(older), newer));
    }

    #[test]
    fn classify_hung_detects_in_flight_session_past_threshold() {
        assert!(classify_hung(
            true,
            std::time::Duration::from_secs(200),
            std::time::Duration::from_secs(120),
            None,
        ));
    }

    #[test]
    fn classify_hung_ignores_in_flight_session_within_threshold() {
        assert!(!classify_hung(
            true,
            std::time::Duration::from_secs(30),
            std::time::Duration::from_secs(120),
            None,
        ));
    }

    #[test]
    fn classify_hung_never_marks_idle_sessions() {
        assert!(!classify_hung(
            false,
            std::time::Duration::from_secs(200),
            std::time::Duration::from_secs(120),
            None,
        ));
    }

    #[test]
    fn classify_hung_ignores_recent_prompt_permission_wait() {
        assert!(!classify_hung(
            true,
            std::time::Duration::from_secs(200),
            std::time::Duration::from_secs(120),
            Some(std::time::Duration::from_secs(30)),
        ));
    }

    #[test]
    fn classify_hung_bounds_prompt_permission_wait() {
        assert!(classify_hung(
            true,
            std::time::Duration::from_secs(200),
            std::time::Duration::from_secs(120),
            Some(std::time::Duration::from_secs(200)),
        ));
    }

    #[test]
    fn better_candidate_keeps_existing_on_equal_last_active() {
        let ts = Instant::now() - std::time::Duration::from_secs(60);
        assert!(!better_candidate(Some(ts), ts));
    }

    /// A session parked on `session/request_permission` holds no connection lock
    /// and stops touching `last_active`, so the pool-full scan used to pick it as
    /// the "oldest idle" victim and kill its agent mid-turn. `in_flight` is the
    /// only signal that survives that parking, so it is what the scan must use.
    #[test]
    fn candidate_in_flight_protects_parked_turn() {
        let activity = SessionActivity::new();
        activity.set_in_flight(true);
        assert!(candidate_in_flight(Some(&activity)));
    }

    #[test]
    fn candidate_in_flight_allows_idle_session() {
        let activity = SessionActivity::new();
        assert!(!candidate_in_flight(Some(&activity)));
    }

    /// No handle means the scan cannot inspect the entry; keep the old behaviour
    /// of treating it as evictable rather than pinning the pool shut.
    #[test]
    fn candidate_in_flight_treats_missing_handle_as_evictable() {
        assert!(!candidate_in_flight(None));
    }

    /// An agent-initiated turn (scheduled wakeup, post-turn write-back) streams
    /// through the idle subscriber: no mutex held, `in_flight` false, and
    /// `last_active` frozen at the end of the last client prompt. Only the relay
    /// stamp keeps such a session out of the victim set.
    #[test]
    fn candidate_relaying_protects_a_session_mid_agent_turn() {
        let activity = SessionActivity::new();
        activity.mark_agent_relay();
        assert!(!candidate_in_flight(Some(&activity)));
        assert!(candidate_relaying(
            Some(&activity),
            std::time::Duration::from_secs(AGENT_RELAY_GRACE_SECS),
        ));
    }

    #[test]
    fn candidate_relaying_allows_a_session_that_never_relayed() {
        let activity = SessionActivity::new();
        activity.touch();
        assert!(!candidate_relaying(
            Some(&activity),
            std::time::Duration::from_secs(AGENT_RELAY_GRACE_SECS),
        ));
    }

    #[test]
    fn candidate_relaying_treats_missing_handle_as_evictable() {
        assert!(!candidate_relaying(
            None,
            std::time::Duration::from_secs(AGENT_RELAY_GRACE_SECS),
        ));
    }

    /// The gap the relay freshness window alone leaves open: a turn parked on a
    /// permission request forwards nothing, so its relay stamp ages past the
    /// grace while the user is still deciding.
    #[test]
    fn candidate_awaiting_permission_protects_a_turn_parked_on_a_decision() {
        let activity = SessionActivity::new();
        let hung = std::time::Duration::from_secs(1_920);

        activity.mark_agent_relay();
        activity.begin_agent_permission_wait();
        assert!(candidate_awaiting_permission(Some(&activity), hung));
        // And the protection is not permanent: a wait older than the hung
        // threshold stops holding the slot.
        assert!(!candidate_awaiting_permission(
            Some(&activity),
            std::time::Duration::ZERO,
        ));
    }

    #[test]
    fn candidate_awaiting_permission_is_false_once_the_decision_lands() {
        let activity = SessionActivity::new();
        let hung = std::time::Duration::from_secs(1_920);

        activity.begin_agent_permission_wait();
        activity.end_agent_permission_wait();
        assert!(!candidate_awaiting_permission(Some(&activity), hung));
    }

    #[test]
    fn candidate_awaiting_permission_ignores_sessions_that_never_waited() {
        let activity = SessionActivity::new();
        let hung = std::time::Duration::from_secs(1_920);

        activity.mark_agent_relay();
        assert!(!candidate_awaiting_permission(Some(&activity), hung));
        assert!(!candidate_awaiting_permission(None, hung));
    }

    #[test]
    fn relay_is_streaming_releases_a_session_silent_past_the_grace() {
        let grace = std::time::Duration::from_secs(AGENT_RELAY_GRACE_SECS);
        assert!(relay_is_streaming(std::time::Duration::from_secs(3), grace));
        assert!(!relay_is_streaming(grace, grace));
        assert!(!relay_is_streaming(
            grace + std::time::Duration::from_secs(1),
            grace,
        ));
    }

    /// The force-evict warning must log NEITHER id raw — both the `acp_<uuid>` channel (inside the
    /// `<platform>:<channel_id>` pool key) and the `sess_<uuid>` session id resume the session. A
    /// capture subscriber exercises the real `warn!` macro, so a revert to raw fields fails here
    /// rather than silently shipping a credential to the logs (F6 / round 6).
    #[test]
    fn force_evict_warning_redacts_both_ids() {
        use std::io::Write;
        use std::sync::{Arc as StdArc, Mutex as StdMutex};

        #[derive(Clone)]
        struct Cap(StdArc<StdMutex<Vec<u8>>>);
        impl Write for Cap {
            fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
                self.0.lock().unwrap().extend_from_slice(b);
                Ok(b.len())
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }

        let uuid = "00000000-0000-0000-0000-000000000000";
        let buf = StdArc::new(StdMutex::new(Vec::new()));
        let cap = Cap(buf.clone());
        let sub = tracing_subscriber::fmt()
            .with_writer(move || cap.clone())
            .with_ansi(false)
            .finish();
        tracing::subscriber::with_default(sub, || {
            super::warn_force_evicting_hung(
                &format!("discord:acp_{uuid}"),
                Some(&format!("sess_{uuid}")),
                999,
                600,
                "hung",
            );
        });

        let out = String::from_utf8(buf.lock().unwrap().clone()).unwrap();
        assert!(
            out.contains("force-evicting hung session"),
            "the warning must fire: {out}"
        );
        assert!(!out.contains(uuid), "no raw uuid may reach the log: {out}");
        assert!(
            !out.contains("acp_") && !out.contains("sess_"),
            "no raw id prefix either: {out}"
        );
        assert!(
            out.contains('#'),
            "the redaction tag must be present: {out}"
        );
        assert!(
            out.contains("discord"),
            "the readable platform half must survive: {out}"
        );
    }

    #[test]
    fn purge_session_entries_drops_all_entries_for_evicted_key_only() {
        let admission = Arc::new(tokio::sync::Semaphore::new(1));
        let admission_permit = Arc::clone(&admission)
            .try_acquire_owned()
            .expect("test permit");
        let mut state = PoolState {
            active: HashMap::new(),
            admission_permits: HashMap::from([("hung".to_string(), admission_permit)]),
            cancel_handles: HashMap::new(),
            steering_handles: HashMap::new(),
            facade_tokens: HashMap::new(),
            activity: HashMap::from([
                ("hung".to_string(), Arc::new(SessionActivity::new())),
                ("other".to_string(), Arc::new(SessionActivity::new())),
            ]),
            pgids: HashMap::from([("hung".to_string(), 1234), ("other".to_string(), 5678)]),
            teardown_handles: HashMap::new(),
            suspended: HashMap::from([
                ("hung".to_string(), "session-hung".to_string()),
                ("other".to_string(), "session-other".to_string()),
            ]),
            persisted_resumable: HashMap::from([
                ("hung".to_string(), true),
                ("other".to_string(), true),
            ]),
            suspended_dead_rebuild: std::collections::HashSet::new(),
            unpersisted_active: HashMap::new(),
            unpersisted_meta_sids: HashMap::new(),
            unclaimed_fresh_sids: HashMap::new(),
            hibernating: HashMap::new(),
            persisted: HashMap::from([
                ("hung".to_string(), "session-hung".to_string()),
                ("other".to_string(), "session-other".to_string()),
            ]),
            creating: HashMap::from([("hung".to_string(), Arc::new(Mutex::new(())))]),
            stopped_at: HashMap::new(),
            stop_began: HashMap::new(),
            session_workdirs: HashMap::from([("hung".to_string(), "/tmp/ws".to_string())]),
            persisted_workdirs: HashMap::new(),
            session_mcp_servers: HashMap::from([(
                "hung".to_string(),
                vec![serde_json::json!({"type": "http", "name": "x", "url": "http://x"})],
            )]),
            session_meta: HashMap::from([(
                "hung".to_string(),
                serde_json::json!({"systemPrompt": "x"}),
            )]),
            reset_epochs: HashMap::new(),
        };

        purge_session_entries(&mut state, "hung");

        assert_eq!(
            admission.available_permits(),
            1,
            "evicting logical session state must release its pool slot"
        );
        // Evicted key must not be resumable: no suspended/persisted entry left.
        assert!(!state.activity.contains_key("hung"));
        assert!(!state.cancel_handles.contains_key("hung"));
        assert!(!state.pgids.contains_key("hung"));
        assert!(!state.suspended.contains_key("hung"));
        assert!(!state.persisted.contains_key("hung"));
        assert!(!state.session_workdirs.contains_key("hung"));
        assert!(!state.session_mcp_servers.contains_key("hung"));
        assert!(!state.session_meta.contains_key("hung"));
        // The creating gate is concurrency control, not session state: it must
        // survive so an in-flight get_or_create holder stays serialized.
        assert!(state.creating.contains_key("hung"));
        assert_eq!(state.pgids.get("other"), Some(&5678));
        // Other keys survive untouched.
        assert_eq!(
            state.persisted.get("other"),
            Some(&"session-other".to_string())
        );
        assert_eq!(
            state.suspended.get("other"),
            Some(&"session-other".to_string())
        );
        assert!(state.activity.contains_key("other"));
    }

    #[test]
    fn persisted_mapping_can_include_active_and_suspended_sessions() {
        let persisted = HashMap::from([
            ("active-thread".to_string(), "session-active".to_string()),
            (
                "suspended-thread".to_string(),
                "session-suspended".to_string(),
            ),
        ]);

        let serialized =
            serde_json::to_string_pretty(&persisted).expect("serialize persisted mapping");
        let roundtrip: HashMap<String, String> =
            serde_json::from_str(&serialized).expect("deserialize persisted mapping");

        assert_eq!(
            roundtrip.get("active-thread"),
            Some(&"session-active".to_string())
        );
        assert_eq!(
            roundtrip.get("suspended-thread"),
            Some(&"session-suspended".to_string())
        );
    }

    #[test]
    fn meta_working_dir_takes_only_an_absolute_path() {
        let meta = |dir: serde_json::Value| serde_json::json!({ "dev.openab/workingDir": dir });
        assert_eq!(
            meta_working_dir(Some(&meta("/home/me/infra".into()))),
            Some("/home/me/infra")
        );
        assert_eq!(meta_working_dir(Some(&meta("infra".into()))), None);
        assert_eq!(meta_working_dir(Some(&meta(1.into()))), None);
        assert_eq!(meta_working_dir(Some(&serde_json::json!({}))), None);
        assert_eq!(meta_working_dir(None), None);
    }

    /// The agent does not hold the session: ACP's "resource not found", or a code and wording that
    /// name a missing session. Anything else says nothing about the session.
    #[test]
    fn session_lost_recognizes_each_agents_wording() {
        let agent_error = |code: i64, message: &str, detail: Option<&str>| JsonRpcError {
            code,
            message: message.into(),
            data: detail.map(|detail| serde_json::json!({ "details": detail })),
        };

        for gone in [
            // claude-agent-acp: ACP's "resource not found", whatever its message says.
            agent_error(-32002, "Resource not found: sess_1", None),
            // claude-agent-acp: a plain "Session not found", relayed as an internal error.
            agent_error(-32603, "Internal error", Some("Session not found")),
            // codex-acp: invalid params that names the session.
            agent_error(-32602, "Invalid params: Unknown session: sess_1", None),
            agent_error(-32602, "INVALID PARAMS: UNKNOWN SESSION: sess_1", None),
            agent_error(-32602, "Session not found", None),
            agent_error(-32602, "No such session", None),
            // codex's app-server, which codex-acp relays as an internal error.
            agent_error(
                -32603,
                "Internal error",
                Some("no rollout found for thread id 3f2a"),
            ),
        ] {
            assert!(super::session_lost(&gone), "{gone} must mean the session is gone");
        }

        for other in [
            agent_error(-32603, "Internal error", Some("session store is locked")),
            agent_error(-32603, "Internal error", None),
            agent_error(-32602, "Invalid params: cwd must be an absolute path", None),
        ] {
            assert!(!super::session_lost(&other), "{other} names no missing session");
        }
    }

    #[tokio::test]
    async fn steer_session_without_native_handle_returns_typed_pre_delivery_refusal() {
        let pool = super::SessionPool::new(
            crate::config::AgentConfig::default(),
            1,
            60,
            HashMap::new(),
        );
        let result = pool
            .steer_session(
                "acp:no-handle",
                serde_json::json!([{"type": "text", "text": "Focus"}]),
            )
            .await
            .expect("missing steering handle must return a typed pre-delivery refusal");
        assert_eq!(result["outcome"], "refused");
        assert_eq!(result["preDeliveryRefusal"], true);
        assert_eq!(
            result["reason"],
            "This session does not support native steering"
        );
    }

    #[test]
    fn classify_hibernate_marks_alive_idle_resumable_session_past_cutoff() {
        let now = Instant::now();
        let cutoff = now - std::time::Duration::from_secs(300);
        let last_active = now - std::time::Duration::from_secs(600);
        assert!(classify_hibernate(
            last_active,
            true,
            cutoff,
            false,
            false,
            true
        ));
    }

    #[test]
    fn classify_hibernate_skips_dead_sessions() {
        let now = Instant::now();
        let cutoff = now - std::time::Duration::from_secs(300);
        let last_active = now - std::time::Duration::from_secs(600);
        assert!(!classify_hibernate(
            last_active,
            false,
            cutoff,
            false,
            false,
            true
        ));
    }

    #[test]
    fn classify_hibernate_skips_in_flight_sessions() {
        let now = Instant::now();
        let cutoff = now - std::time::Duration::from_secs(300);
        let last_active = now - std::time::Duration::from_secs(600);
        assert!(!classify_hibernate(
            last_active,
            true,
            cutoff,
            true,
            false,
            true
        ));
    }

    #[test]
    fn classify_hibernate_skips_live_agent_turn_sessions() {
        let now = Instant::now();
        let cutoff = now - std::time::Duration::from_secs(300);
        let last_active = now - std::time::Duration::from_secs(600);
        assert!(!classify_hibernate(
            last_active,
            true,
            cutoff,
            false,
            true,
            true
        ));
    }

    #[test]
    fn classify_hibernate_skips_sessions_without_resumable_id() {
        let now = Instant::now();
        let cutoff = now - std::time::Duration::from_secs(300);
        let last_active = now - std::time::Duration::from_secs(600);
        assert!(!classify_hibernate(
            last_active,
            true,
            cutoff,
            false,
            false,
            false
        ));
    }

    #[test]
    fn classify_hibernate_skips_fresh_sessions_within_window() {
        let now = Instant::now();
        let cutoff = now - std::time::Duration::from_secs(300);
        assert!(!classify_hibernate(now, true, cutoff, false, false, true));
        // Exact boundary is still within the window.
        assert!(!classify_hibernate(
            cutoff, true, cutoff, false, false, true
        ));
    }

    #[test]
    fn cleanup_sweep_interval_scales_without_busy_loop() {
        assert_eq!(cleanup_sweep_interval(None).as_secs(), 60);
        assert_eq!(cleanup_sweep_interval(Some(0)).as_secs(), 60);
        assert_eq!(cleanup_sweep_interval(Some(900)).as_secs(), 60);
        assert_eq!(cleanup_sweep_interval(Some(300)).as_secs(), 60);
        assert_eq!(cleanup_sweep_interval(Some(120)).as_secs(), 60);
        assert_eq!(cleanup_sweep_interval(Some(60)).as_secs(), 30);
        assert_eq!(cleanup_sweep_interval(Some(20)).as_secs(), 10);
        assert_eq!(cleanup_sweep_interval(Some(4)).as_secs(), 5);
    }

    #[test]
    fn hibernate_log_redacts_both_ids() {
        use std::io::Write;
        use std::sync::{Arc as StdArc, Mutex as StdMutex};

        #[derive(Clone)]
        struct Cap(StdArc<StdMutex<Vec<u8>>>);
        impl Write for Cap {
            fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
                self.0.lock().unwrap().extend_from_slice(b);
                Ok(b.len())
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }

        let uuid = "11111111-2222-3333-4444-555555555555";
        let buf = StdArc::new(StdMutex::new(Vec::new()));
        let cap = Cap(buf.clone());
        let sub = tracing_subscriber::fmt()
            .with_writer(move || cap.clone())
            .with_ansi(false)
            .finish();
        tracing::subscriber::with_default(sub, || {
            super::info_hibernating_session(
                &format!("acp:acp_{uuid}"),
                &format!("sess_{uuid}"),
                300,
            );
        });

        let out = String::from_utf8(buf.lock().unwrap().clone()).unwrap();
        assert!(
            out.contains("proactively hibernating idle session"),
            "hibernation log must fire: {out}"
        );
        assert!(!out.contains(uuid), "no raw uuid may reach the log: {out}");
        assert!(
            !out.contains("acp_") && !out.contains("sess_"),
            "no raw id prefix either: {out}"
        );
        assert!(out.contains('#'), "redaction tag must be present: {out}");
    }

    const MOCK_HIBERNATE_AGENT: &str = r#"#!/usr/bin/env python3
import json, os, sys
from pathlib import Path

load_supported = os.environ.get("MOCK_LOAD_SESSION", "1") == "1"
sid = None

def send(**fields):
    print(json.dumps({"jsonrpc": "2.0", **fields}), flush=True)

for line in sys.stdin:
    req = json.loads(line)
    method = req.get("method")
    if method == "initialize":
        send(id=req["id"], result={"agentCapabilities": {"loadSession": load_supported}})
    elif method == "session/new":
        sid = "sess_" + str(os.getpid())
        Path(sid).write_text("[]")
        send(id=req["id"], result={"sessionId": sid})
    elif method == "session/load":
        sid = req["params"]["sessionId"]
        assert Path(sid).is_file(), f"missing persisted session file {sid}"
        send(id=req["id"], result={})
    elif method == "session/prompt":
        text = req["params"]["prompt"][0]["text"]
        history = json.loads(Path(sid).read_text()) + [text]
        Path(sid).write_text(json.dumps(history))
        send(id=req["id"], result={"stopReason": "end_turn", "history": history})
"#;

    async fn mock_prompt(
        pool: &super::SessionPool,
        key: &str,
        text: &'static str,
    ) -> serde_json::Value {
        pool.with_connection(key, |conn| {
            Box::pin(async move {
                let (mut frames, id) = conn
                    .session_prompt(vec![ContentBlock::Text { text: text.into() }], None)
                    .await?;
                while let Some(frame) = frames.recv().await {
                    if frame.method.is_none() && frame.id == Some(id.into()) {
                        conn.prompt_done(None).await;
                        return Ok(frame.result.unwrap_or(serde_json::Value::Null));
                    }
                }
                anyhow::bail!("mock agent exited before returning prompt response")
            })
        })
        .await
        .expect("mock prompt succeeds")
    }

    fn test_pool_with_mock_agent(
        dir: &tempfile::TempDir,
        max_sessions: usize,
        idle_hibernate_secs: Option<u64>,
        registrar: Option<Arc<dyn crate::acp_mcp::SessionTokenRegistrar>>,
        load_session: bool,
    ) -> super::SessionPool {
        let script = dir.path().join("mock_agent.py");
        std::fs::write(&script, MOCK_HIBERNATE_AGENT).unwrap();
        let mut env = HashMap::new();
        env.insert(
            "MOCK_LOAD_SESSION".into(),
            if load_session { "1" } else { "0" }.into(),
        );
        let config = crate::config::AgentConfig {
            command: "python3".into(),
            args: vec![script.to_string_lossy().into_owned()],
            working_dir: dir.path().to_string_lossy().into_owned(),
            env,
            inherit_env: vec![],
            command_explicit: true,
        };
        let facade_url = registrar
            .as_ref()
            .map(|_| "http://127.0.0.1:8848/mcp".to_string());
        super::SessionPool {
            state: Arc::new(tokio::sync::RwLock::new(empty_pool_state())),
            config,
            max_sessions,
            admission: Arc::new(tokio::sync::Semaphore::new(max_sessions)),
            hung_threshold_secs: 60,
            idle_hibernate_secs: idle_hibernate_secs.filter(|&s| s > 0),
            hibernation_paused: AtomicBool::new(false),
            shutting_down: AtomicBool::new(false),
            mapping_path: dir.path().join("thread_map.json"),
            meta_path: dir.path().join("session_meta.json"),
            mapping_order: Arc::new(super::OrderedFile::default()),
            mapping_persist_mu: Arc::new(tokio::sync::Mutex::new(())),
            meta_order: Arc::new(super::OrderedFile::default()),
            credentials_root: dir.path().join("credentials"),
            credentials_locks: std::sync::Mutex::new(HashMap::new()),
            default_config_options: HashMap::new(),
            session_registrar: registrar,
            facade_url,
            spare: None,
        }
    }

    fn test_pool_with_mock_agent_restarted(
        dir: &tempfile::TempDir,
        max_sessions: usize,
        idle_hibernate_secs: Option<u64>,
        registrar: Option<Arc<dyn crate::acp_mcp::SessionTokenRegistrar>>,
        load_session: bool,
    ) -> super::SessionPool {
        let mut pool = test_pool_with_mock_agent(
            dir,
            max_sessions,
            idle_hibernate_secs,
            registrar,
            load_session,
        );
        let (initial_state, mapping_order) =
            super::SessionPool::load_initial_pool_state(&pool.mapping_path, &pool.meta_path);
        pool.state = Arc::new(tokio::sync::RwLock::new(initial_state));
        pool.mapping_order = mapping_order;
        pool
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn hibernate_idle_sessions_transitions_active_to_suspended_preserves_metadata_and_resumes(
    ) {
        let dir = tempfile::tempdir().unwrap();
        let workdir = dir.path().join("workspace");
        std::fs::create_dir_all(&workdir).unwrap();
        let workdir_str = workdir.to_string_lossy().into_owned();

        let counting = Arc::new(CountingRegistrar::default());
        let registrar: Arc<dyn crate::acp_mcp::SessionTokenRegistrar> = counting.clone();
        let pool = test_pool_with_mock_agent(&dir, 2, Some(5), Some(registrar), true);

        let key = "acp:hibernate_lifecycle";
        let mcp_servers = vec![serde_json::json!({
            "name": "tools",
            "type": "http",
            "url": "http://127.0.0.1:9999/mcp"
        })];
        let meta = serde_json::json!({
            "systemPrompt": "stay concise"
        });

        let fresh = pool
            .get_or_create(key, Some(&workdir_str), &mcp_servers, Some(&meta))
            .await
            .unwrap();
        assert!(fresh, "first creation must be fresh");
        assert_eq!(pool.admission.available_permits(), 1);

        let first_reply = mock_prompt(&pool, key, "first").await;
        assert_eq!(first_reply["history"], serde_json::json!(["first"]));

        let (original_sid, original_pgid) = pool
            .with_connection(key, |conn| {
                Box::pin(async move {
                    Ok((
                        conn.acp_session_id.clone().unwrap(),
                        conn.child_pgid().unwrap(),
                    ))
                })
            })
            .await
            .unwrap();

        // Within window: must not hibernate.
        assert_eq!(pool.hibernate_idle_sessions().await, 0);

        // Age the connection past the 5s hibernation window.
        pool.with_connection(key, |conn| {
            Box::pin(async move {
                conn.last_active = Instant::now() - std::time::Duration::from_secs(30);
                Ok(())
            })
        })
        .await
        .unwrap();

        assert_eq!(pool.hibernate_idle_sessions().await, 1);

        // Admission slot released and facade token synchronously revoked
        // (the connection's DropGuard may also fire an idempotent second revoke).
        assert_eq!(pool.admission.available_permits(), 2);
        let revoked = counting.revoked();
        assert!(
            !revoked.is_empty() && revoked.iter().all(|t| t == "token-xyz"),
            "expected minted facade token to be revoked, got {revoked:?}"
        );

        // Active runtime handles cleared; suspended/persisted + session metadata preserved.
        {
            let state = pool.state.read().await;
            assert!(!state.active.contains_key(key));
            assert!(!state.admission_permits.contains_key(key));
            assert!(!state.cancel_handles.contains_key(key));
            assert!(!state.steering_handles.contains_key(key));
            assert!(!state.activity.contains_key(key));
            assert!(!state.pgids.contains_key(key));
            assert!(!state.facade_tokens.contains_key(key));
            assert_eq!(state.suspended.get(key), Some(&original_sid));
            assert_eq!(state.persisted.get(key), Some(&original_sid));
            assert_eq!(state.session_workdirs.get(key), Some(&workdir_str));
            assert_eq!(state.session_mcp_servers.get(key), Some(&mcp_servers));
            assert_eq!(state.session_meta.get(key), Some(&meta));
        }

        // Persisted mapping written to disk.
        let saved: HashMap<String, String> =
            serde_json::from_slice(&std::fs::read(&pool.mapping_path).unwrap()).unwrap();
        assert_eq!(saved.get(key), Some(&original_sid));

        // Next prompt resumes transparently via session/load on a new process.
        let resumed_fresh = pool.get_or_create(key, None, &[], None).await.unwrap();
        assert!(!resumed_fresh, "resuming a hibernated session is not fresh");

        let (resumed_sid, resumed_pgid, was_reset) = pool
            .with_connection(key, |conn| {
                Box::pin(async move {
                    Ok((
                        conn.acp_session_id.clone().unwrap(),
                        conn.child_pgid().unwrap(),
                        conn.session_reset,
                    ))
                })
            })
            .await
            .unwrap();
        assert_eq!(resumed_sid, original_sid);
        assert_ne!(resumed_pgid, original_pgid);
        assert!(!was_reset);

        let second_reply = mock_prompt(&pool, key, "second").await;
        assert_eq!(
            second_reply["history"],
            serde_json::json!(["first", "second"])
        );

        pool.shutdown().await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn hibernate_idle_sessions_protects_busy_non_resumable_and_shutting_down_sessions() {
        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_mock_agent(&dir, 6, Some(5), None, true);

        for key in [
            "acp:inflight",
            "acp:relay",
            "acp:perm",
            "acp:no_sid",
            "acp:ok",
        ] {
            pool.get_or_create(key, None, &[], None).await.unwrap();
            pool.with_connection(key, |conn| {
                Box::pin(async move {
                    conn.last_active = Instant::now() - std::time::Duration::from_secs(30);
                    Ok(())
                })
            })
            .await
            .unwrap();
        }

        pool.with_connection("acp:inflight", |conn| {
            Box::pin(async move {
                conn.activity_handle().set_in_flight(true);
                Ok(())
            })
        })
        .await
        .unwrap();
        pool.with_connection("acp:relay", |conn| {
            Box::pin(async move {
                conn.activity_handle().mark_agent_relay();
                Ok(())
            })
        })
        .await
        .unwrap();
        pool.with_connection("acp:perm", |conn| {
            Box::pin(async move {
                conn.activity_handle().begin_agent_permission_wait();
                Ok(())
            })
        })
        .await
        .unwrap();
        pool.with_connection("acp:no_sid", |conn| {
            Box::pin(async move {
                conn.acp_session_id = None;
                Ok(())
            })
        })
        .await
        .unwrap();

        // Only `acp:ok` is eligible; all busy/non-resumable sessions stay active.
        assert_eq!(pool.hibernate_idle_sessions().await, 1);
        {
            let state = pool.state.read().await;
            assert!(!state.active.contains_key("acp:ok"));
            assert!(state.suspended.contains_key("acp:ok"));
            for protected in ["acp:inflight", "acp:relay", "acp:perm", "acp:no_sid"] {
                assert!(
                    state.active.contains_key(protected),
                    "{protected} must remain active"
                );
            }
        }

        // Shutdown prevents subsequent hibernation passes.
        pool.shutdown().await;
        assert_eq!(pool.hibernate_idle_sessions().await, 0);

        // Agents without `loadSession` capability must never be proactively hibernated.
        let dir_no_load = tempfile::tempdir().unwrap();
        let no_load_pool = test_pool_with_mock_agent(&dir_no_load, 2, Some(5), None, false);
        no_load_pool
            .get_or_create("acp:no_load", None, &[], None)
            .await
            .unwrap();
        no_load_pool
            .with_connection("acp:no_load", |conn| {
                Box::pin(async move {
                    conn.last_active = Instant::now() - std::time::Duration::from_secs(30);
                    Ok(())
                })
            })
            .await
            .unwrap();
        assert_eq!(no_load_pool.hibernate_idle_sessions().await, 0);
        assert!(no_load_pool
            .state
            .read()
            .await
            .active
            .contains_key("acp:no_load"));
        no_load_pool.shutdown().await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cleanup_idle_runs_proactive_hibernation_before_long_ttl() {
        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_mock_agent(&dir, 2, Some(5), None, true);
        let key = "acp:cleanup_hib";
        pool.get_or_create(key, None, &[], None).await.unwrap();
        pool.with_connection(key, |conn| {
            Box::pin(async move {
                conn.last_active = Instant::now() - std::time::Duration::from_secs(30);
                Ok(())
            })
        })
        .await
        .unwrap();

        // The server's emergency switch holds the sweep back until it is released.
        pool.set_hibernation_paused(true);
        pool.cleanup_idle(14_400).await;
        assert!(pool.state.read().await.active.contains_key(key));
        pool.set_hibernation_paused(false);

        // 4h TTL has not expired, but 5s proactive hibernation has.
        pool.cleanup_idle(14_400).await;
        let state = pool.state.read().await;
        assert!(!state.active.contains_key(key));
        assert!(state.suspended.contains_key(key));
        drop(state);
        pool.shutdown().await;
    }

    const SLOW_SIGTERM_LOCK_AGENT: &str = r#"#!/usr/bin/env python3
import json, os, signal, sys, time
from pathlib import Path

sid = None
lock_path = None
exiting = False

def send(**fields):
    print(json.dumps({"jsonrpc": "2.0", **fields}), flush=True)

def handle_sigterm(signum, frame):
    global exiting
    if exiting:
        return
    exiting = True
    Path("sigterm_seen").write_text(str(os.getpid()))
    time.sleep(0.35)
    if lock_path is not None and lock_path.exists():
        lock_path.unlink()
    sys.exit(0)

signal.signal(signal.SIGTERM, handle_sigterm)

for line in sys.stdin:
    req = json.loads(line)
    method = req.get("method")
    if method == "initialize":
        send(id=req["id"], result={"agentCapabilities": {"loadSession": True}})
    elif method == "session/new":
        sid = "sess_" + str(os.getpid())
        Path(sid).write_text("[]")
        lock_path = Path(sid + ".lock")
        lock_path.write_text(str(os.getpid()))
        send(id=req["id"], result={"sessionId": sid})
    elif method == "session/load":
        req_sid = req["params"]["sessionId"]
        if Path("session_gone").exists():
            send(id=req["id"], error={"code": -32002, "message": "Resource not found: " + req_sid})
            continue
        if Path("transient_fail").exists():
            send(id=req["id"], error={"code": -32603, "message": "Internal error", "data": {"details": "session store temporarily locked"}})
            continue
        candidate_lock = Path(req_sid + ".lock")
        if candidate_lock.exists():
            send(id=req["id"], error={"code": -32603, "message": "Internal error", "data": {"details": "session lock still held by exiting process"}})
            continue
        sid = req_sid
        lock_path = candidate_lock
        lock_path.write_text(str(os.getpid()))
        send(id=req["id"], result={})
    elif method == "session/prompt":
        text = req["params"]["prompt"][0]["text"]
        history = json.loads(Path(sid).read_text()) + [text]
        Path(sid).write_text(json.dumps(history))
        send(id=req["id"], result={"stopReason": "end_turn", "history": history})
"#;

    fn test_pool_with_custom_agent(
        dir: &tempfile::TempDir,
        script_source: &str,
        max_sessions: usize,
        hung_threshold_secs: u64,
        idle_hibernate_secs: Option<u64>,
    ) -> Arc<super::SessionPool> {
        let script = dir.path().join("custom_agent.py");
        std::fs::write(&script, script_source).unwrap();
        let config = crate::config::AgentConfig {
            command: "python3".into(),
            args: vec![script.to_string_lossy().into_owned()],
            working_dir: dir.path().to_string_lossy().into_owned(),
            env: HashMap::new(),
            inherit_env: vec![],
            command_explicit: true,
        };
        Arc::new(super::SessionPool {
            state: Arc::new(tokio::sync::RwLock::new(empty_pool_state())),
            config,
            max_sessions,
            admission: Arc::new(tokio::sync::Semaphore::new(max_sessions)),
            hung_threshold_secs,
            idle_hibernate_secs: idle_hibernate_secs.filter(|&s| s > 0),
            hibernation_paused: AtomicBool::new(false),
            shutting_down: AtomicBool::new(false),
            mapping_path: dir.path().join("thread_map.json"),
            meta_path: dir.path().join("session_meta.json"),
            mapping_order: Arc::new(super::OrderedFile::default()),
            mapping_persist_mu: Arc::new(tokio::sync::Mutex::new(())),
            meta_order: Arc::new(super::OrderedFile::default()),
            credentials_root: dir.path().join("credentials"),
            credentials_locks: std::sync::Mutex::new(HashMap::new()),
            default_config_options: HashMap::new(),
            session_registrar: None,
            facade_url: None,
            spare: None,
        })
    }

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn hibernate_resume_waits_for_slow_sigterm_exit_and_preserves_sid() {
        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_custom_agent(&dir, SLOW_SIGTERM_LOCK_AGENT, 1, 60, Some(5));
        let key = "acp:slow_exit";

        let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        assert!(guard.is_fresh());
        drop(guard);

        let first = mock_prompt(&pool, key, "one").await;
        assert_eq!(first["history"], serde_json::json!(["one"]));

        let (original_sid, original_pgid) = pool
            .with_connection(key, |conn| {
                Box::pin(async move {
                    conn.last_active = Instant::now() - std::time::Duration::from_secs(30);
                    Ok((
                        conn.acp_session_id.clone().unwrap(),
                        conn.child_pgid().unwrap(),
                    ))
                })
            })
            .await
            .unwrap();

        let pool_hib = Arc::clone(&pool);
        let hib_task = tokio::spawn(async move { pool_hib.hibernate_idle_sessions().await });

        // Wait until the old process has received SIGTERM and is mid-grace holding its lockfile.
        let sigterm_marker = dir.path().join("sigterm_seen");
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while !sigterm_marker.exists() {
            assert!(
                std::time::Instant::now() < deadline,
                "timed out waiting for slow agent to receive SIGTERM"
            );
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }

        // While the old process is still exiting, its admission permit must stay held
        // and the session must be tracked in `hibernating`.
        assert_eq!(
            pool.admission.available_permits(),
            0,
            "admission permit must stay held until old process exits"
        );
        assert!(
            pool.state.read().await.hibernating.contains_key(key),
            "hibernating transition must stay active until teardown completes"
        );

        // Immediately resume while the old process is still holding the lockfile:
        // `acquire_session` must wait for teardown, preserve the same SID, and avoid reset.
        let resumed_guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        assert!(!resumed_guard.is_fresh());
        assert_eq!(hib_task.await.unwrap(), 1);

        let (resumed_sid, resumed_pgid, was_reset) = pool
            .with_leased_connection(&resumed_guard, |conn| {
                Box::pin(async move {
                    Ok((
                        conn.acp_session_id.clone().unwrap(),
                        conn.child_pgid().unwrap(),
                        conn.session_reset,
                    ))
                })
            })
            .await
            .unwrap();
        drop(resumed_guard);

        assert_eq!(resumed_sid, original_sid, "same_sid must be true");
        assert!(!was_reset, "session_reset must be false");
        assert_ne!(resumed_pgid, original_pgid);

        let second = mock_prompt(&pool, key, "two").await;
        assert_eq!(second["history"], serde_json::json!(["one", "two"]));

        pool.shutdown().await;
    }

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn hibernated_transient_load_failure_preserves_sid_and_session_lost_falls_back() {
        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_custom_agent(&dir, SLOW_SIGTERM_LOCK_AGENT, 2, 60, Some(5));
        let key = "acp:transient_resume";

        pool.get_or_create(key, None, &[], None).await.unwrap();
        let _ = mock_prompt(&pool, key, "one").await;
        let original_sid = pool
            .with_connection(key, |conn| {
                Box::pin(async move {
                    conn.last_active = Instant::now() - std::time::Duration::from_secs(30);
                    Ok(conn.acp_session_id.clone().unwrap())
                })
            })
            .await
            .unwrap();

        assert_eq!(pool.hibernate_idle_sessions().await, 1);

        // Transient non-session_lost error: must fail and preserve the saved SID rather than
        // silently falling back to `session/new`.
        let transient_marker = dir.path().join("transient_fail");
        std::fs::write(&transient_marker, "1").unwrap();
        let err = pool
            .acquire_session(key, None, &[], None)
            .await
            .err()
            .expect("transient load failure must propagate error");
        assert!(
            matches!(err, super::SessionStartError::Request(_)),
            "expected ACP request error, got {err:?}"
        );
        {
            let state = pool.state.read().await;
            assert!(!state.active.contains_key(key));
            assert_eq!(state.suspended.get(key), Some(&original_sid));
            assert_eq!(state.persisted.get(key), Some(&original_sid));
        }

        // Once transient failure clears, resume succeeds with the original SID intact.
        std::fs::remove_file(&transient_marker).unwrap();
        let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        let (resumed_sid, was_reset) = pool
            .with_leased_connection(&guard, |conn| {
                Box::pin(async move {
                    conn.last_active = Instant::now() - std::time::Duration::from_secs(30);
                    Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset))
                })
            })
            .await
            .unwrap();
        drop(guard);
        assert_eq!(resumed_sid, original_sid);
        assert!(!was_reset);

        let second = mock_prompt(&pool, key, "two").await;
        assert_eq!(second["history"], serde_json::json!(["one", "two"]));

        // Hibernate again, then simulate agent confirming the session no longer exists (-32002).
        pool.with_connection(key, |conn| {
            Box::pin(async move {
                conn.last_active = Instant::now() - std::time::Duration::from_secs(30);
                Ok(())
            })
        })
        .await
        .unwrap();
        assert_eq!(pool.hibernate_idle_sessions().await, 1);

        std::fs::write(dir.path().join("session_gone"), "1").unwrap();
        let fallback_guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        let (fallback_sid, fallback_reset) = pool
            .with_leased_connection(&fallback_guard, |conn| {
                Box::pin(
                    async move { Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset)) },
                )
            })
            .await
            .unwrap();
        drop(fallback_guard);
        assert_ne!(fallback_sid, original_sid);
        assert!(fallback_reset);

        pool.shutdown().await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn acquire_session_guard_prevents_reaper_and_hibernation_until_prompt_runs() {
        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_mock_agent(&dir, 2, Some(5), None, true);
        let key = "acp:leased_handoff";

        pool.get_or_create(key, None, &[], None).await.unwrap();
        pool.with_connection(key, |conn| {
            Box::pin(async move {
                conn.last_active = Instant::now() - std::time::Duration::from_secs(60);
                Ok(())
            })
        })
        .await
        .unwrap();

        // Acquire a protected lease as the dispatcher does right before running a prompt.
        let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        assert!(!guard.is_fresh());

        // Even if the connection appears aged past every cutoff while the guard is held,
        // none of the reapers may evict it before `with_leased_connection` runs.
        pool.with_leased_connection(&guard, |conn| {
            Box::pin(async move {
                conn.last_active = Instant::now() - std::time::Duration::from_secs(60);
                Ok(())
            })
        })
        .await
        .unwrap();

        assert_eq!(pool.hibernate_idle_sessions().await, 0);
        pool.cleanup_idle(0).await;
        assert!(!pool.reclaim_idle_session(0).await);

        let sid = pool
            .with_leased_connection(&guard, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone()) })
            })
            .await
            .expect("leased connection must remain available without 'no connection for thread'");
        assert!(sid.is_some());

        // Once the lease drops, the aged idle session can be hibernated normally.
        drop(guard);
        assert_eq!(pool.hibernate_idle_sessions().await, 1);

        pool.shutdown().await;
    }

    #[test]
    fn hibernation_fence_aborts_on_reader_activity_and_rejects_post_cutover_frames() {
        use crate::acp::protocol::JsonRpcMessage;

        let relay_grace = std::time::Duration::from_secs(AGENT_RELAY_GRACE_SECS);
        let activity = Arc::new(SessionActivity::new());
        activity.execution.initialized();
        let seq = activity.activity_seq();

        let mut autonomous_update = JsonRpcMessage {
            id: None,
            method: Some("session/update".into()),
            params: Some(serde_json::json!({
                "update": { "sessionUpdate": "agent_message_chunk" }
            })),
            result: None,
            error: None,
            approval_token: None,
        };
        assert!(activity.note_reader_message(&mut autonomous_update));
        assert!(
            !activity.try_begin_hibernation(seq, relay_grace),
            "hibernation must abort when reader activity arrived after snapshot"
        );
        assert!(activity.autonomous_activity_age().is_some());

        // Fresh idle activity with no intervening frames succeeds at cutover and fences
        // out any subsequent reader frame cleanly.
        let idle_activity = Arc::new(SessionActivity::new());
        idle_activity.execution.initialized();
        let idle_seq = idle_activity.activity_seq();
        assert!(idle_activity.try_begin_hibernation(idle_seq, relay_grace));
        assert!(
            !idle_activity.note_reader_message(&mut autonomous_update),
            "reader loop must observe hibernation cutover and stop processing frames"
        );
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn pending_approval_protects_session_past_short_hibernate_and_hung_thresholds() {
        use crate::acp::protocol::JsonRpcMessage;

        let dir = tempfile::tempdir().unwrap();
        // Configure both hung and hibernation windows to 1s (far shorter than approval relay timeout).
        let pool = test_pool_with_custom_agent(&dir, MOCK_HIBERNATE_AGENT, 2, 1, Some(1));
        let key = "acp:pending_approval";

        pool.get_or_create(key, None, &[], None).await.unwrap();
        let activity = pool
            .with_connection(key, |conn| {
                Box::pin(async move {
                    conn.last_active = Instant::now() - std::time::Duration::from_secs(120);
                    Ok(conn.activity_handle())
                })
            })
            .await
            .unwrap();

        let mut permission_req = JsonRpcMessage {
            id: Some(serde_json::json!(77)),
            method: Some("session/request_permission".into()),
            params: Some(serde_json::json!({"sessionId": "sess_x", "options": []})),
            result: None,
            error: None,
            approval_token: None,
        };
        assert!(activity.note_reader_message(&mut permission_req));
        activity.begin_agent_permission_wait();

        // Wait past both 1s hung_threshold_secs and 1s idle_hibernate_secs.
        tokio::time::sleep(std::time::Duration::from_millis(1100)).await;

        assert!(activity.has_pending_approval());
        assert_eq!(
            pool.hibernate_idle_sessions().await,
            0,
            "open pending approval must never be hibernated"
        );
        pool.cleanup_idle(0).await;
        assert!(
            pool.state.read().await.active.contains_key(key),
            "open pending approval must remain active through cleanup_idle"
        );

        // Resolving the approval refreshes effective idle time so the session is not
        // reaped immediately on the very next sweep.
        permission_req.release_approval_token();
        activity.end_agent_permission_wait();
        assert!(!activity.has_pending_approval());
        assert_eq!(
            pool.hibernate_idle_sessions().await,
            0,
            "approval resolution must refresh effective idle time"
        );

        pool.shutdown().await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cleanup_idle_and_shutdown_release_state_before_dropping_connections() {
        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_mock_agent(&dir, 4, None, None, true);

        for key in ["acp:drop_cleanup", "acp:drop_shutdown"] {
            pool.get_or_create(key, None, &[], None).await.unwrap();
        }
        let cleanup_conn = pool
            .state
            .read()
            .await
            .active
            .get("acp:drop_cleanup")
            .cloned()
            .unwrap();
        {
            let mut conn = cleanup_conn.lock().await;
            conn.last_active = Instant::now() - std::time::Duration::from_secs(120);
        }

        // Verify `apply_hung_eviction` hands the removed Arc back instead of dropping it
        // inside `state.write()`.
        let mut isolated_state = empty_pool_state();
        isolated_state
            .active
            .insert("acp:hung_check".into(), Arc::clone(&cleanup_conn));
        let count_before = Arc::strong_count(&cleanup_conn);
        let removed =
            super::apply_hung_eviction(&mut isolated_state, "acp:hung_check", &cleanup_conn)
                .expect("exact handle must be returned for off-lock drop");
        assert_eq!(
            Arc::strong_count(&cleanup_conn),
            count_before,
            "apply_hung_eviction must not drop the removed Arc while state is held"
        );
        drop(removed);
        drop(cleanup_conn);

        pool.cleanup_idle(60).await;
        assert!(
            !pool
                .state
                .read()
                .await
                .active
                .contains_key("acp:drop_cleanup"),
            "idle connection must be removed by cleanup_idle"
        );
        assert!(
            pool.state
                .read()
                .await
                .active
                .contains_key("acp:drop_shutdown"),
            "fresh connection must remain active until shutdown"
        );

        pool.shutdown().await;
        assert!(pool.state.read().await.active.is_empty());
        assert!(pool.state.read().await.hibernating.is_empty());
    }

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn restarted_pool_from_thread_map_preserves_sid_on_transient_load_error_and_missing_load_cap(
    ) {
        let dir = tempfile::tempdir().unwrap();
        let key = "acp:restart_resume";

        let pool1 = test_pool_with_custom_agent(&dir, SLOW_SIGTERM_LOCK_AGENT, 2, 60, Some(5));
        pool1.get_or_create(key, None, &[], None).await.unwrap();
        let _ = mock_prompt(&pool1, key, "one").await;
        let original_sid = pool1
            .with_connection(key, |conn| {
                Box::pin(async move {
                    conn.last_active = Instant::now() - std::time::Duration::from_secs(30);
                    Ok(conn.acp_session_id.clone().unwrap())
                })
            })
            .await
            .unwrap();
        assert_eq!(pool1.hibernate_idle_sessions().await, 1);
        let mapping_path = pool1.mapping_path.clone();
        drop(pool1);

        // Rebuild a brand-new pool from `thread_map.json` (simulating a full runtime restart).
        let build_restarted_pool = |script_src: &str| {
            let script = dir.path().join("restarted_agent.py");
            std::fs::write(&script, script_src).unwrap();
            let (loaded_suspended, loaded_resumable) =
                super::SessionPool::load_persisted_state(&mapping_path);
            let mut state = empty_pool_state();
            state.persisted = loaded_suspended.clone();
            state.persisted_resumable = loaded_resumable;
            state.suspended = loaded_suspended;
            super::SessionPool {
                state: Arc::new(tokio::sync::RwLock::new(state)),
                config: crate::config::AgentConfig {
                    command: "python3".into(),
                    args: vec![script.to_string_lossy().into_owned()],
                    working_dir: dir.path().to_string_lossy().into_owned(),
                    env: HashMap::new(),
                    inherit_env: vec![],
                    command_explicit: true,
                },
                max_sessions: 2,
                admission: Arc::new(tokio::sync::Semaphore::new(2)),
                hung_threshold_secs: 60,
                idle_hibernate_secs: Some(5),
                hibernation_paused: AtomicBool::new(false),
                shutting_down: AtomicBool::new(false),
                mapping_path: mapping_path.clone(),
                meta_path: dir.path().join("session_meta.json"),
                mapping_order: Arc::new(super::OrderedFile::default()),
                mapping_persist_mu: Arc::new(tokio::sync::Mutex::new(())),
                meta_order: Arc::new(super::OrderedFile::default()),
                credentials_root: dir.path().join("credentials"),
                credentials_locks: std::sync::Mutex::new(HashMap::new()),
                default_config_options: HashMap::new(),
                session_registrar: None,
                facade_url: None,
                spare: None,
            }
        };

        // 1. Transient session/load error after restart must fail closed and preserve the SID.
        let transient_marker = dir.path().join("transient_fail");
        std::fs::write(&transient_marker, "1").unwrap();
        let pool2 = build_restarted_pool(SLOW_SIGTERM_LOCK_AGENT);
        let err = pool2
            .acquire_session(key, None, &[], None)
            .await
            .err()
            .expect("transient load failure after restart must propagate error");
        assert!(matches!(err, super::SessionStartError::Request(_)));
        {
            let state = pool2.state.read().await;
            assert!(!state.active.contains_key(key));
            assert_eq!(state.suspended.get(key), Some(&original_sid));
            assert_eq!(state.persisted.get(key), Some(&original_sid));
        }
        std::fs::remove_file(&transient_marker).unwrap();

        // 2. Replacement agent without `loadSession` must also fail closed and preserve the SID.
        let no_load_script = MOCK_HIBERNATE_AGENT.replace(
            "\"MOCK_LOAD_SESSION\", \"1\"",
            "\"MOCK_LOAD_SESSION\", \"0\"",
        );
        let pool_no_load = build_restarted_pool(&no_load_script);
        assert!(
            pool_no_load
                .acquire_session(key, None, &[], None)
                .await
                .is_err(),
            "missing loadSession capability must not silently swap saved SID"
        );
        assert_eq!(
            pool_no_load.state.read().await.suspended.get(key),
            Some(&original_sid)
        );
        pool_no_load.shutdown().await;

        // 3. Once the loadable agent is healthy again, resume succeeds with the original SID.
        let pool3 = build_restarted_pool(SLOW_SIGTERM_LOCK_AGENT);
        let guard = pool3.acquire_session(key, None, &[], None).await.unwrap();
        let (resumed_sid, was_reset) = pool3
            .with_leased_connection(&guard, |conn| {
                Box::pin(
                    async move { Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset)) },
                )
            })
            .await
            .unwrap();
        drop(guard);
        assert_eq!(resumed_sid, original_sid);
        assert!(!was_reset);
        let reply = mock_prompt(&pool3, key, "two").await;
        assert_eq!(reply["history"], serde_json::json!(["one", "two"]));

        pool3.shutdown().await;
        pool2.shutdown().await;
    }

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cancelling_hibernate_during_blocked_save_mapping_still_finishes_teardown_and_closed_watch_fails_closed(
    ) {
        use std::io::Read;

        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_custom_agent(&dir, SLOW_SIGTERM_LOCK_AGENT, 1, 60, Some(5));
        let key = "acp:cancel_save_mapping";

        pool.get_or_create(key, None, &[], None).await.unwrap();
        let _ = mock_prompt(&pool, key, "one").await;
        let original_sid = pool
            .with_connection(key, |conn| {
                Box::pin(async move {
                    conn.last_active = Instant::now() - std::time::Duration::from_secs(30);
                    Ok(conn.acp_session_id.clone().unwrap())
                })
            })
            .await
            .unwrap();

        // Block `save_mapping` on a FIFO so the sweep task is guaranteed to be parked
        // in `save_mapping` when we abort it. Remove the pre-existing `thread_map.json`
        // so staged persistence takes the dual-file path and writes `thread_map.json.tmp`.
        let _ = std::fs::remove_file(&pool.mapping_path);
        let fifo = pool.mapping_path.with_extension("json.tmp");
        assert!(std::process::Command::new("mkfifo")
            .arg(&fifo)
            .status()
            .unwrap()
            .success());

        let pool_hib = Arc::clone(&pool);
        let hib_handle = tokio::spawn(async move { pool_hib.hibernate_idle_sessions().await });

        let sigterm_marker = dir.path().join("sigterm_seen");
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while !sigterm_marker.exists() {
            assert!(
                std::time::Instant::now() < deadline,
                "detached teardown must start even while save_mapping is blocked"
            );
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }

        // Abort the sweep task while `save_mapping` is still blocked on the FIFO.
        assert!(
            !hib_handle.is_finished(),
            "sweep task should still be parked in blocked save_mapping"
        );
        hib_handle.abort();
        let join_err = hib_handle.await.unwrap_err();
        assert!(join_err.is_cancelled());

        // Start resuming immediately while the old process is still exiting and
        // holding its lockfile, then drain the FIFO in a background thread so
        // the blocked mapping writer (and resume's own save_mapping) can finish.
        let pool_resume = Arc::clone(&pool);
        let resume_task =
            tokio::spawn(async move { pool_resume.acquire_session(key, None, &[], None).await });

        let fifo_drain = fifo.clone();
        let drain_handle = std::thread::spawn(move || {
            if let Ok(mut file) = std::fs::File::open(&fifo_drain) {
                let mut sink = Vec::new();
                let _ = file.read_to_end(&mut sink);
            }
        });

        let guard = resume_task.await.unwrap().unwrap();
        let _ = drain_handle.join();
        let (resumed_sid, was_reset) = pool
            .with_leased_connection(&guard, |conn| {
                Box::pin(
                    async move { Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset)) },
                )
            })
            .await
            .unwrap();
        drop(guard);
        assert_eq!(resumed_sid, original_sid);
        assert!(!was_reset);

        // Verify that a closed or Failed watch channel never counts as completed teardown.
        {
            let (tx, rx) = tokio::sync::watch::channel(super::TeardownStatus::InProgress);
            drop(tx);
            pool.state
                .write()
                .await
                .hibernating
                .insert("acp:closed_watch".into(), rx);
        }
        assert!(
            pool.acquire_session("acp:closed_watch", None, &[], None)
                .await
                .is_err(),
            "closed hibernation watch channel must fail closed"
        );

        {
            let (tx, rx) = tokio::sync::watch::channel(super::TeardownStatus::InProgress);
            let _ = tx.send(super::TeardownStatus::Failed);
            pool.state
                .write()
                .await
                .hibernating
                .insert("acp:failed_watch".into(), rx);
        }
        assert!(
            pool.acquire_session("acp:failed_watch", None, &[], None)
                .await
                .is_err(),
            "failed hibernation teardown must fail closed"
        );

        pool.shutdown().await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn waiting_with_leased_connection_rejects_prompt_after_concurrent_reset() {
        let dir = tempfile::tempdir().unwrap();
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key = "acp:reset_while_waiting_lock";

        let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        pool.restore_instructions_update(key, "must not be consumed".into())
            .await;

        // Hold the per-connection mutex (simulating turn 1 in flight).
        let conn_arc = Arc::clone(guard.conn_handle().unwrap());
        let first_turn_lock = conn_arc.lock().await;

        // Spawn turn 2 calling `with_leased_connection`: passes the pre-lock active
        // check and parks waiting for `conn_arc.lock().await`.
        let ran_closure = Arc::new(AtomicBool::new(false));
        let ran_clone = Arc::clone(&ran_closure);
        let pool_waiter = Arc::clone(&pool);
        let waiter = tokio::spawn(async move {
            let res = pool_waiter
                .with_leased_connection(&guard, |_conn| {
                    Box::pin(async move {
                        ran_clone.store(true, std::sync::atomic::Ordering::Release);
                        Ok(())
                    })
                })
                .await;
            (res, guard)
        });

        // Give the waiter task time to pass the pre-lock check and park on the mutex.
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;

        // Concurrently reset the session while turn 2 is parked on the mutex.
        pool.reset_session(key).await.unwrap();

        // Release turn 1's lock; turn 2 must re-check active membership and abort
        // without invoking the closure on the reset connection.
        drop(first_turn_lock);
        let (waiter_res, guard) = waiter.await.unwrap();
        drop(guard);
        let err = waiter_res.expect_err("waiter must fail after concurrent reset");
        assert!(
            err.to_string().contains("no connection for thread"),
            "unexpected error: {err}"
        );
        assert!(
            !ran_closure.load(std::sync::atomic::Ordering::Acquire),
            "closure must never run on a connection removed by reset_session"
        );

        pool.shutdown().await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cleanup_idle_hung_path_protects_open_approval_while_stop_still_evicts() {
        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_custom_agent(&dir, MOCK_HIBERNATE_AGENT, 2, 1, Some(1));
        let key = "acp:hung_approval_guard";

        pool.get_or_create(key, None, &[], None).await.unwrap();
        let (conn_arc, activity) = {
            let state = pool.state.read().await;
            (
                state.active.get(key).cloned().unwrap(),
                state.activity.get(key).cloned().unwrap(),
            )
        };

        // Simulate an in-flight prompt holding the connection mutex and waiting on human approval.
        let held_lock = conn_arc.lock().await;
        activity.set_in_flight(true);
        activity.begin_prompt_permission_wait();

        // Wait past the 1s hung_threshold_secs.
        tokio::time::sleep(std::time::Duration::from_millis(1150)).await;

        pool.cleanup_idle(0).await;
        assert!(
            pool.state.read().await.active.contains_key(key),
            "open approval wait must protect a locked in-flight session from hung eviction"
        );

        // An explicit Stop ignored past the 30s stop grace must still trigger eviction
        // even while an approval wait is open.
        assert_eq!(
            super::classify_hung_or_stop_ignored(
                true,
                true,
                std::time::Duration::from_secs(60),
                std::time::Duration::from_secs(1),
                Some(std::time::Duration::from_secs(50)),
                Some(std::time::Instant::now() - std::time::Duration::from_secs(35)),
            ),
            Some("stop ignored")
        );

        // Once the approval resolves, a locked turn that stays wedged past the hung
        // threshold is evicted normally by `cleanup_idle`.
        activity.end_prompt_permission_wait();
        tokio::time::sleep(std::time::Duration::from_millis(1150)).await;
        pool.cleanup_idle(0).await;
        assert!(
            !pool.state.read().await.active.contains_key(key),
            "after approval resolves, a wedged turn past hung_threshold_secs must be evicted"
        );

        drop(held_lock);
        pool.shutdown().await;
    }

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn session_guard_outliving_reset_offloads_final_arc_drop_off_async_worker() {
        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_mock_agent(&dir, 2, None, None, true);
        let key = "acp:guard_outlives_reset";

        let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        let weak = Arc::downgrade(guard.conn_handle().unwrap());
        let activity = Arc::clone(&guard.activity);

        // Remove the session from `state.active` so `guard` now holds the final Arc.
        pool.reset_session(key).await.unwrap();
        assert_eq!(weak.strong_count(), 1);
        assert!(activity.has_active_lease());

        // Dropping `guard` on the async worker releases the lease immediately and
        // offloads the final `AcpConnection` drop onto `spawn_blocking`.
        drop(guard);
        assert!(!activity.has_active_lease());

        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
        while weak.strong_count() > 0 {
            assert!(
                std::time::Instant::now() < deadline,
                "offloaded final Arc drop did not complete"
            );
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        pool.shutdown().await;
    }

    /// Mexerica (MEP-1539): comes up on its own model and offers `pinned` until retired.
    const MODEL_AGENT: &str = r#"#!/usr/bin/env python3
import json, os, sys

current = "own"

def options():
    offered = ["own"] if os.path.exists("retired") else ["own", "pinned"]
    return {"configOptions": [{"id": "model", "name": "Model", "category": "model",
        "type": "select", "currentValue": current,
        "options": [{"value": v, "name": v} for v in offered]}]}

for raw in sys.stdin:
    req = json.loads(raw)
    mid, method = req.get("id"), req.get("method")
    if mid is None:
        continue
    if method == "initialize":
        result = {"protocolVersion": 1, "agentCapabilities": {"loadSession": True},
                  "agentInfo": {"name": "model-mock", "version": "1.0"}}
    elif method == "session/new":
        result = {"sessionId": "model-session", **options()}
    elif method == "session/load":
        result = options()
    elif method == "session/set_config_option":
        current = req["params"]["value"]
        result = options()
    else:
        result = {}
    print(json.dumps({"jsonrpc": "2.0", "id": mid, "result": result}), flush=True)
"#;

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_required_model_is_applied_before_and_after_the_agent_is_recreated() {
        async fn model(pool: &super::SessionPool, key: &str) -> String {
            let options = pool.session_config_options(key, None).await.unwrap();
            options["configOptions"][0]["currentValue"]
                .as_str()
                .unwrap()
                .to_owned()
        }
        fn refused(result: Result<super::SessionGuard, super::SessionStartError>) {
            let error = result.map(|_| ()).expect_err("must refuse");
            assert_eq!(
                error.config_refusal().0,
                super::REQUIRED_MODEL_UNAVAILABLE as i32
            );
        }

        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_custom_agent(&dir, MODEL_AGENT, 3, 60, Some(5));
        let pinned = serde_json::json!({ "dev.openab/requiredModel": "pinned" });
        let key = "acp:required_model";

        // Without the requirement the agent keeps its own model.
        drop(
            pool.acquire_session("acp:free", None, &[], None)
                .await
                .unwrap(),
        );
        assert_eq!(model(&pool, "acp:free").await, "own");

        drop(
            pool.acquire_session(key, None, &[], Some(&pinned))
                .await
                .unwrap(),
        );
        assert_eq!(model(&pool, key).await, "pinned");

        // Recreated from its saved session, it comes back on its own model and is put right again.
        pool.suspend_session(key).await.unwrap();
        drop(
            pool.acquire_session(key, None, &[], Some(&pinned))
                .await
                .unwrap(),
        );
        assert_eq!(model(&pool, key).await, "pinned");

        // The model is gone: refused when recreated and on a first start alike.
        std::fs::write(dir.path().join("retired"), "").unwrap();
        pool.suspend_session(key).await.unwrap();
        refused(pool.acquire_session(key, None, &[], Some(&pinned)).await);
        refused(
            pool.acquire_session("acp:never_run", None, &[], Some(&pinned))
                .await,
        );
        pool.shutdown().await;
    }

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn suspend_session_with_guard_blocks_concurrent_acquire_and_preserves_sid() {
        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_custom_agent(&dir, SLOW_SIGTERM_LOCK_AGENT, 1, 60, Some(5));
        let key = "acp:suspend_concurrent";

        let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        let (original_sid, original_pgid) = pool
            .with_leased_connection(&guard, |conn| {
                Box::pin(async move {
                    Ok((
                        conn.acp_session_id.clone().unwrap(),
                        conn.child_pgid().unwrap(),
                    ))
                })
            })
            .await
            .unwrap();
        drop(guard);

        let _ = mock_prompt(&pool, key, "one").await;

        let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        let pool_suspend = Arc::clone(&pool);
        let suspend_task = tokio::spawn(async move {
            pool_suspend
                .suspend_session_with_guard(key, Some(guard))
                .await
        });

        // Wait until the old process receives SIGTERM and is still holding its lockfile.
        let sigterm_marker = dir.path().join("sigterm_seen");
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while !sigterm_marker.exists() {
            assert!(
                std::time::Instant::now() < deadline,
                "timed out waiting for slow agent SIGTERM during suspend_session_with_guard"
            );
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }

        // Barrier must be present and permit held while old process is still exiting.
        assert!(pool.state.read().await.hibernating.contains_key(key));
        assert_eq!(pool.admission.available_permits(), 0);

        // Concurrent acquisition must wait on the barrier and resume the exact same SID.
        let resumed_guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        assert!(!resumed_guard.is_fresh());
        suspend_task.await.unwrap().unwrap();

        let (resumed_sid, resumed_pgid, was_reset) = pool
            .with_leased_connection(&resumed_guard, |conn| {
                Box::pin(async move {
                    Ok((
                        conn.acp_session_id.clone().unwrap(),
                        conn.child_pgid().unwrap(),
                        conn.session_reset,
                    ))
                })
            })
            .await
            .unwrap();
        drop(resumed_guard);

        assert_eq!(resumed_sid, original_sid);
        assert!(!was_reset);
        assert_ne!(resumed_pgid, original_pgid);

        let second = mock_prompt(&pool, key, "two").await;
        assert_eq!(second["history"], serde_json::json!(["one", "two"]));
        pool.shutdown().await;
    }

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn stale_session_guard_after_reset_does_not_tear_down_successor() {
        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_mock_agent(&dir, 2, None, None, true);
        let key = "acp:stale_guard_successor";

        let stale_guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        let orig_sid = pool
            .with_leased_connection(&stale_guard, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();

        pool.reset_session(key).await.unwrap();

        let successor_guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        let (succ_sid, succ_pgid) = pool
            .with_leased_connection(&successor_guard, |conn| {
                Box::pin(async move {
                    Ok((
                        conn.acp_session_id.clone().unwrap(),
                        conn.child_pgid().unwrap(),
                    ))
                })
            })
            .await
            .unwrap();
        assert_ne!(succ_sid, orig_sid);
        drop(successor_guard);

        // Stale guard attempting `suspend_session_with_guard` must not remove or kill successor.
        pool.suspend_session_with_guard(key, Some(stale_guard))
            .await
            .unwrap();

        let (still_sid, still_pgid, still_alive) = pool
            .with_connection(key, |conn| {
                Box::pin(async move {
                    Ok((
                        conn.acp_session_id.clone().unwrap(),
                        conn.child_pgid().unwrap(),
                        conn.alive(),
                    ))
                })
            })
            .await
            .expect("successor connection must remain active");
        assert_eq!(still_sid, succ_sid);
        assert_eq!(still_pgid, succ_pgid);
        assert!(still_alive);
        assert!(!pool.state.read().await.hibernating.contains_key(key));

        pool.shutdown().await;
    }

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn teardown_failure_propagates_error_and_retains_failed_barrier_until_reset() {
        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_mock_agent(&dir, 2, None, None, true);
        let key = "acp:teardown_failed_barrier";

        let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        let original_sid = pool
            .with_leased_connection(&guard, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();

        // Hold an extra Arc clone and clear teardown handle so
        // `terminate_connection_and_wait` deterministically reports teardown
        // failure (`false`) without blocking 10s.
        let leaked_ref = {
            let mut state = pool.state.write().await;
            state.pgids.remove(key);
            state.teardown_handles.remove(key);
            state.active.get(key).cloned().unwrap()
        };

        let err = pool
            .suspend_session_with_guard(key, Some(guard))
            .await
            .expect_err("failed teardown must propagate error instead of allowing blind load");
        assert!(
            err.to_string().contains("failed to terminate"),
            "unexpected error: {err}"
        );

        // Barrier must remain sticky in `Failed` so subsequent acquisitions fail closed
        // and never run `session/load` against the still-alive predecessor.
        {
            let state = pool.state.read().await;
            let rx = state
                .hibernating
                .get(key)
                .expect("Failed barrier must be retained in state.hibernating");
            assert_eq!(*rx.borrow(), super::TeardownStatus::Failed);
            assert_eq!(state.suspended.get(key), Some(&original_sid));
        }

        assert!(
            pool.acquire_session(key, None, &[], None).await.is_err(),
            "subsequent acquire_session must fail closed while Failed barrier is retained"
        );

        // Explicit `reset_session` clears the sticky Failed barrier and lets the thread recover.
        drop(leaked_ref);
        let _ = pool.reset_session(key).await;
        assert!(!pool.state.read().await.hibernating.contains_key(key));

        let fresh_guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        assert!(fresh_guard.is_fresh());
        drop(fresh_guard);
        pool.shutdown().await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn dropped_queued_permission_request_releases_pool_capacity() {
        use crate::acp::protocol::JsonRpcMessage;

        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_mock_agent(&dir, 1, None, None, true);
        let first = "acp:perm_queue_first";
        let second = "acp:perm_queue_second";

        pool.get_or_create(first, None, &[], None).await.unwrap();
        let activity = pool
            .with_connection(first, |conn| {
                Box::pin(async move { Ok(conn.activity_handle()) })
            })
            .await
            .unwrap();

        let (tx, rx) = tokio::sync::mpsc::channel::<JsonRpcMessage>(4);
        let mut perm_msg = JsonRpcMessage {
            id: Some(serde_json::json!(55)),
            method: Some("session/request_permission".into()),
            params: Some(serde_json::json!({"sessionId": "sess_1", "options": []})),
            result: None,
            error: None,
            approval_token: None,
        };
        assert!(activity.note_reader_message(&mut perm_msg));
        tx.send(perm_msg).await.unwrap();
        assert!(activity.has_pending_approval());

        // While the permission request is queued, pool eviction must protect `first`.
        let exhausted = pool
            .acquire_session(second, None, &[], None)
            .await
            .err()
            .expect("queued approval must protect active session from eviction");
        assert!(matches!(
            exhausted,
            super::SessionStartError::PoolExhausted(1)
        ));

        // Drop the queue receiver WITHOUT reading the permission request:
        // RAII token drops with the buffered message and releases capacity.
        drop(rx);
        drop(tx);
        assert!(
            !activity.has_pending_approval(),
            "dropping unread queued permission request must clear pending approval"
        );

        let guard = pool
            .acquire_session(second, None, &[], None)
            .await
            .expect("pool must reclaim idle session once unread approval is dropped");
        drop(guard);
        pool.shutdown().await;
    }

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn get_or_restore_rechecks_barrier_and_snapshot_under_same_read_lock() {
        const COUNTING_LOCK_AGENT: &str = r#"#!/usr/bin/env python3
import json, os, signal, sys, time
from pathlib import Path

sid = None
lock_path = None
exiting = False

def send(**fields):
    print(json.dumps({"jsonrpc": "2.0", **fields}), flush=True)

def handle_sigterm(signum, frame):
    global exiting
    if exiting:
        return
    exiting = True
    Path("sigterm_seen").write_text(str(os.getpid()))
    time.sleep(0.35)
    if lock_path is not None and lock_path.exists():
        lock_path.unlink()
    sys.exit(0)

signal.signal(signal.SIGTERM, handle_sigterm)

for line in sys.stdin:
    req = json.loads(line)
    method = req.get("method")
    if method == "initialize":
        send(id=req["id"], result={"agentCapabilities": {"loadSession": True}})
    elif method == "session/new":
        sid = "sess_" + str(os.getpid())
        Path(sid).write_text("[]")
        lock_path = Path(sid + ".lock")
        lock_path.write_text(str(os.getpid()))
        send(id=req["id"], result={"sessionId": sid})
    elif method == "session/load":
        req_sid = req["params"]["sessionId"]
        with open("load_calls.log", "a") as f:
            f.write(req_sid + "\n")
        candidate_lock = Path(req_sid + ".lock")
        if candidate_lock.exists():
            with open("lock_errors.log", "a") as f:
                f.write("locked\n")
            send(id=req["id"], error={"code": -32603, "message": "Internal error", "data": {"details": "temporarily locked by previous process"}})
            continue
        sid = req_sid
        lock_path = candidate_lock
        lock_path.write_text(str(os.getpid()))
        send(id=req["id"], result={})
    elif method == "session/prompt":
        text = req["params"]["prompt"][0]["text"]
        history = json.loads(Path(sid).read_text()) + [text]
        Path(sid).write_text(json.dumps(history))
        send(id=req["id"], result={"stopReason": "end_turn", "history": history})
"#;

        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_custom_agent(&dir, COUNTING_LOCK_AGENT, 1, 60, Some(5));
        let key = "acp:unified_barrier_loop";

        let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        let original_sid = pool
            .with_leased_connection(&guard, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();

        // Park `acquire_session` right at `_create_guard`, then publish the barrier
        // via `suspend_session_with_guard` before releasing `_create_guard` so
        // `get_or_restore` enters its unified `state.read()` loop mid-teardown.
        let gate = {
            let state = pool.state.read().await;
            state.creating.get(key).cloned().unwrap()
        };
        let held_gate = gate.lock().await;

        let pool_acq = Arc::clone(&pool);
        let acq_task =
            tokio::spawn(async move { pool_acq.acquire_session(key, None, &[], None).await });
        tokio::time::sleep(std::time::Duration::from_millis(30)).await;

        let pool_sus = Arc::clone(&pool);
        let sus_task =
            tokio::spawn(
                async move { pool_sus.suspend_session_with_guard(key, Some(guard)).await },
            );

        let sigterm_marker = dir.path().join("sigterm_seen");
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while !sigterm_marker.exists() {
            assert!(std::time::Instant::now() < deadline);
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }

        // Release `_create_guard` while teardown is actively running: `get_or_restore`
        // must see the barrier under the same `state.read()`, wait for `Completed`,
        // and execute `session/load` with zero lock-contention errors.
        drop(held_gate);
        let resumed_guard = acq_task.await.unwrap().unwrap();
        sus_task.await.unwrap().unwrap();

        let (resumed_sid, was_reset) = pool
            .with_leased_connection(&resumed_guard, |conn| {
                Box::pin(
                    async move { Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset)) },
                )
            })
            .await
            .unwrap();
        drop(resumed_guard);

        assert_eq!(resumed_sid, original_sid);
        assert!(!was_reset);
        assert!(
            !dir.path().join("lock_errors.log").exists(),
            "session/load must never fire while previous process still holds the lock"
        );
        let loads = std::fs::read_to_string(dir.path().join("load_calls.log")).unwrap();
        assert_eq!(loads.lines().count(), 1, "expected exactly 1 session/load");

        // Verify the loop re-checks `state.hibernating` after a barrier completes:
        // when barrier 1 finishes and barrier 2 is installed as `Failed` before the
        // next iteration's `state.read()`, `acquire_session` must fail closed.
        let key2 = "acp:back_to_back_barriers";
        let (tx1, rx1) = tokio::sync::watch::channel(super::TeardownStatus::InProgress);
        pool.state
            .write()
            .await
            .hibernating
            .insert(key2.into(), rx1);

        let pool_acq2 = Arc::clone(&pool);
        let acq2 =
            tokio::spawn(async move { pool_acq2.acquire_session(key2, None, &[], None).await });
        tokio::time::sleep(std::time::Duration::from_millis(30)).await;

        let (tx2, rx2) = tokio::sync::watch::channel(super::TeardownStatus::Failed);
        pool.state
            .write()
            .await
            .hibernating
            .insert(key2.into(), rx2);
        let _ = tx1.send(super::TeardownStatus::Completed);
        drop(tx2);

        assert!(
            acq2.await.unwrap().is_err(),
            "loop must re-read state.hibernating after barrier 1 and fail closed on barrier 2"
        );

        pool.shutdown().await;
    }

    /// Reproduces the Windows `Arc::try_unwrap` fallback race (#6): when a
    /// concurrent `Arc` clone prevents `Arc::try_unwrap`, the last holder's
    /// `Drop` initiates teardown via the shared `ProcessTeardownHandle` (e.g.
    /// Windows Job Object), and `terminate_connection_and_wait` observes the
    /// exact same handle's confirmation (`true`) without falling back to a
    /// root-PID `taskkill` probe that would fail with exit code `128`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn suspend_with_concurrent_arc_clone_confirms_exit_via_shared_teardown_handle() {
        use crate::acp::connection::ProcessTeardownHandle;
        use std::sync::atomic::{AtomicUsize, Ordering};

        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_mock_agent(&dir, 2, None, None, true);
        let key = "acp:shared_teardown_concurrent_arc";

        let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        let (original_sid, real_pgid) = pool
            .with_leased_connection(&guard, |conn| {
                Box::pin(async move {
                    Ok((
                        conn.acp_session_id.clone().unwrap(),
                        conn.child_pgid().unwrap(),
                    ))
                })
            })
            .await
            .unwrap();

        let calls = Arc::new(AtomicUsize::new(0));
        let calls_run = Arc::clone(&calls);
        let shared_mock = ProcessTeardownHandle::mock(move || {
            calls_run.fetch_add(1, Ordering::SeqCst);
            // Terminate the real child process group and simulate Job Object exit poll.
            crate::acp::connection::kill_process_group(real_pgid);
            std::thread::sleep(std::time::Duration::from_millis(60));
            true
        });

        // Install the shared teardown handle on both the connection and PoolState,
        // and grab an extra Arc clone so `Arc::try_unwrap` in `terminate_connection_and_wait`
        // deterministically fails.
        let extra_arc = {
            let mut state = pool.state.write().await;
            state
                .teardown_handles
                .insert(key.to_string(), shared_mock.clone());
            state.active.get(key).cloned().unwrap()
        };
        extra_arc.lock().await.replace_teardown_handle(shared_mock);

        // Drop the extra Arc 40ms later so `AcpConnection::drop` initiates detached
        // teardown while `terminate_connection_and_wait` is waiting on the shared handle.
        let releaser = tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(40)).await;
            drop(extra_arc);
        });

        let started = std::time::Instant::now();
        pool.suspend_session_with_guard(key, Some(guard))
            .await
            .expect("shared teardown handle must confirm Drop exit");
        releaser.await.unwrap();

        assert!(
            started.elapsed() < std::time::Duration::from_secs(3),
            "transient concurrent Arc clone must not stall for the 10s grace period"
        );
        assert_eq!(
            calls.load(Ordering::SeqCst),
            1,
            "shared teardown backend must execute strictly once across Drop and pool waiter"
        );
        assert!(
            !pool.state.read().await.hibernating.contains_key(key),
            "confirmed teardown must clear the hibernating barrier"
        );

        // Subsequent acquire resumes the original session cleanly with no reset.
        let resumed = pool.acquire_session(key, None, &[], None).await.unwrap();
        let (resumed_sid, was_reset) = pool
            .with_leased_connection(&resumed, |conn| {
                Box::pin(
                    async move { Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset)) },
                )
            })
            .await
            .unwrap();
        drop(resumed);
        assert_eq!(resumed_sid, original_sid);
        assert!(!was_reset);

        pool.shutdown().await;
    }

    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn suspend_with_concurrent_arc_clone_propagates_shared_teardown_failure() {
        use crate::acp::connection::ProcessTeardownHandle;
        use std::sync::atomic::{AtomicUsize, Ordering};

        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_mock_agent(&dir, 2, None, None, true);
        let key = "acp:shared_teardown_failure";

        let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        let real_pgid = pool
            .with_leased_connection(&guard, |conn| {
                Box::pin(async move { Ok(conn.child_pgid().unwrap()) })
            })
            .await
            .unwrap();

        let calls = Arc::new(AtomicUsize::new(0));
        let calls_run = Arc::clone(&calls);
        let failing_mock = ProcessTeardownHandle::mock(move || {
            calls_run.fetch_add(1, Ordering::SeqCst);
            crate::acp::connection::kill_process_group(real_pgid);
            std::thread::sleep(std::time::Duration::from_millis(40));
            false
        });

        let extra_arc = {
            let mut state = pool.state.write().await;
            state
                .teardown_handles
                .insert(key.to_string(), failing_mock.clone());
            state.active.get(key).cloned().unwrap()
        };
        extra_arc.lock().await.replace_teardown_handle(failing_mock);

        let releaser = tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(30)).await;
            drop(extra_arc);
        });

        let err = pool
            .suspend_session_with_guard(key, Some(guard))
            .await
            .expect_err("shared teardown returning false must fail closed");
        releaser.await.unwrap();
        assert!(err.to_string().contains("failed to terminate"));
        assert_eq!(calls.load(Ordering::SeqCst), 1);

        {
            let state = pool.state.read().await;
            let rx = state
                .hibernating
                .get(key)
                .expect("Failed barrier must stay sticky until reset");
            assert_eq!(*rx.borrow(), super::TeardownStatus::Failed);
        }
        assert!(pool.acquire_session(key, None, &[], None).await.is_err());

        let _ = pool.reset_session(key).await;
        pool.shutdown().await;
    }

    /// Verifies that all four remaining suspension paths register a `hibernating`
    /// teardown barrier and retain the admission permit until the previous CLI
    /// process exits, so an immediate `acquire_session` never hits
    /// `temporarily locked by previous process` during `session/load`:
    /// 1. TTL cleanup (`cleanup_idle`)
    /// 2. Memory-pressure eviction (`suspend_oldest_idle_for_pressure`)
    /// 3. Capacity eviction (`reserve_admission`)
    /// 4. MCP/env context-change respawn (`suspend_for_context_change`)
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn all_four_suspension_paths_enforce_teardown_barrier_before_session_load() {
        let dir = tempfile::tempdir().unwrap();
        let script = dir.path().join("slow_lock_agent.py");
        std::fs::write(
            &script,
            r#"#!/usr/bin/env python3
import fcntl, json, os, signal, sys, time

lock_dir = sys.argv[1]
lock_file = None
current_sid = None

def acquire_lock(sid):
    global lock_file, current_sid
    path = os.path.join(lock_dir, f"{sid}.lock")
    f = open(path, "a+")
    try:
        fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        f.close()
        with open(os.path.join(lock_dir, "lock_errors.log"), "a") as err:
            err.write(f"LOCK_BUSY:{sid}\n")
        return False
    lock_file = f
    current_sid = sid
    return True

def on_term(_sig, _frame):
    # Hold the session lock briefly during shutdown to expose any barrier gap.
    time.sleep(0.20)
    if lock_file is not None:
        lock_file.close()
    os._exit(0)

signal.signal(signal.SIGTERM, on_term)

counter_path = os.path.join(lock_dir, "sid_counter")
def next_sid():
    n = 0
    if os.path.exists(counter_path):
        n = int(open(counter_path).read().strip() or "0")
    n += 1
    with open(counter_path, "w") as f:
        f.write(str(n))
    return f"sess_four_paths_{n}"

for raw in sys.stdin:
    msg = json.loads(raw)
    mid = msg.get("id")
    method = msg.get("method")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
                "agentInfo": {"name": "slow-lock-mock", "version": "1.0"},
            },
        }
    elif method == "session/new":
        sid = next_sid()
        acquire_lock(sid)
        resp = {"jsonrpc": "2.0", "id": mid, "result": {"sessionId": sid}}
    elif method == "session/load":
        sid = msg["params"]["sessionId"]
        if acquire_lock(sid):
            resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
        else:
            resp = {
                "jsonrpc": "2.0",
                "id": mid,
                "error": {"code": -32000, "message": "temporarily locked by previous process"},
            }
    else:
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#,
        )
        .unwrap();

        let make_pool = |max_sessions: usize, tag: &str| {
            let pool_dir = dir.path().join(tag);
            std::fs::create_dir_all(&pool_dir).unwrap();
            let mut config = crate::config::AgentConfig::default();
            config.command = "python3".into();
            config.args = vec![
                script.to_string_lossy().to_string(),
                dir.path().to_string_lossy().to_string(),
            ];
            config.working_dir = dir.path().to_string_lossy().to_string();
            Arc::new(super::SessionPool {
                state: Arc::new(tokio::sync::RwLock::new(empty_pool_state())),
                config,
                max_sessions,
                admission: Arc::new(tokio::sync::Semaphore::new(max_sessions)),
                hung_threshold_secs: 60,
                idle_hibernate_secs: None,
                hibernation_paused: AtomicBool::new(false),
                shutting_down: AtomicBool::new(false),
                mapping_path: pool_dir.join("thread_map.json"),
                meta_path: pool_dir.join("session_meta.json"),
                mapping_order: Arc::new(super::OrderedFile::default()),
                mapping_persist_mu: Arc::new(tokio::sync::Mutex::new(())),
                meta_order: Arc::new(super::OrderedFile::default()),
                credentials_root: pool_dir.join("credentials"),
                credentials_locks: std::sync::Mutex::new(HashMap::new()),
                default_config_options: HashMap::new(),
                session_registrar: None,
                facade_url: None,
                spare: None,
            })
        };

        // Helper: wait until `state.hibernating` shows `InProgress` for `key` (proving
        // the barrier was registered before teardown completed), then immediately call
        // `acquire_session` so it must wait on the barrier before `session/load`.
        let wait_for_barrier = |pool: Arc<super::SessionPool>, key: &'static str| async move {
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
            loop {
                {
                    let state = pool.state.read().await;
                    if state
                        .hibernating
                        .get(key)
                        .is_some_and(|rx| *rx.borrow() == super::TeardownStatus::InProgress)
                    {
                        return;
                    }
                }
                assert!(
                    std::time::Instant::now() < deadline,
                    "expected InProgress hibernating barrier for {key}"
                );
                tokio::time::sleep(std::time::Duration::from_millis(5)).await;
            }
        };

        // 1. TTL cleanup (`cleanup_idle`) + immediate concurrent resume.
        {
            let pool = make_pool(2, "ttl");
            let key = "acp:barrier_ttl";
            let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
            let sid = pool
                .with_leased_connection(&guard, |conn| {
                    Box::pin(async move {
                        conn.last_active = Instant::now() - std::time::Duration::from_secs(10);
                        Ok(conn.acp_session_id.clone().unwrap())
                    })
                })
                .await
                .unwrap();
            drop(guard);

            let p_clean = Arc::clone(&pool);
            let clean_task = tokio::spawn(async move { p_clean.cleanup_idle(1).await });
            wait_for_barrier(Arc::clone(&pool), key).await;
            let resumed = pool.acquire_session(key, None, &[], None).await.unwrap();
            clean_task.await.unwrap();

            let (resumed_sid, was_reset) = pool
                .with_leased_connection(&resumed, |conn| {
                    Box::pin(async move {
                        Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset))
                    })
                })
                .await
                .unwrap();
            drop(resumed);
            assert_eq!(resumed_sid, sid, "TTL cleanup must preserve SID");
            assert!(!was_reset, "TTL cleanup resume must not reset session");
            pool.shutdown().await;
        }

        // 2. Memory-pressure eviction (`suspend_oldest_idle_for_pressure`) + immediate resume.
        {
            let pool = make_pool(2, "pressure");
            let key = "acp:barrier_pressure";
            let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
            let sid = pool
                .with_leased_connection(&guard, |conn| {
                    Box::pin(async move {
                        conn.last_active = Instant::now() - std::time::Duration::from_secs(10);
                        Ok(conn.acp_session_id.clone().unwrap())
                    })
                })
                .await
                .unwrap();
            drop(guard);

            let p_press = Arc::clone(&pool);
            let press_task = tokio::spawn(async move { p_press.reclaim_idle_session(1).await });
            wait_for_barrier(Arc::clone(&pool), key).await;
            let resumed = pool.acquire_session(key, None, &[], None).await.unwrap();
            assert!(press_task.await.unwrap());

            let (resumed_sid, was_reset) = pool
                .with_leased_connection(&resumed, |conn| {
                    Box::pin(async move {
                        Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset))
                    })
                })
                .await
                .unwrap();
            drop(resumed);
            assert_eq!(resumed_sid, sid, "pressure suspend must preserve SID");
            assert!(!was_reset, "pressure suspend resume must not reset session");
            pool.shutdown().await;
        }

        // 3. Capacity eviction (`reserve_admission`, max_sessions = 1) + immediate resume.
        {
            let pool = make_pool(1, "cap");
            let key_a = "acp:barrier_cap_a";
            let key_b = "acp:barrier_cap_b";
            let guard_a = pool.acquire_session(key_a, None, &[], None).await.unwrap();
            let sid_a = pool
                .with_leased_connection(&guard_a, |conn| {
                    Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
                })
                .await
                .unwrap();
            drop(guard_a);

            let p_b = Arc::clone(&pool);
            let b_task =
                tokio::spawn(async move { p_b.acquire_session(key_b, None, &[], None).await });
            wait_for_barrier(Arc::clone(&pool), key_a).await;
            // While `key_a` is tearing down behind its barrier, its admission permit
            // must remain held so the pool never oversubscribes.
            assert_eq!(pool.admission.available_permits(), 0);
            let guard_b = b_task.await.unwrap().unwrap();
            drop(guard_b);

            let resumed_a = pool.acquire_session(key_a, None, &[], None).await.unwrap();
            let (resumed_sid, was_reset) = pool
                .with_leased_connection(&resumed_a, |conn| {
                    Box::pin(async move {
                        Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset))
                    })
                })
                .await
                .unwrap();
            drop(resumed_a);
            assert_eq!(resumed_sid, sid_a, "capacity eviction must preserve SID");
            assert!(!was_reset, "capacity eviction resume must not reset");
            pool.shutdown().await;
        }

        // 4. MCP/env context change (`suspend_for_context_change`) waits for old process exit
        //    before spawning the replacement and issuing `session/load`.
        {
            let pool = make_pool(1, "mcp");
            let key = "acp:barrier_mcp_change";
            let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
            let sid = pool
                .with_leased_connection(&guard, |conn| {
                    Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
                })
                .await
                .unwrap();
            drop(guard);

            let new_mcp = vec![serde_json::json!({
                "name": "extra-tool",
                "type": "http",
                "url": "https://example.invalid/mcp"
            })];
            let resumed = pool
                .acquire_session(key, None, &new_mcp, None)
                .await
                .unwrap();
            let (resumed_sid, was_reset) = pool
                .with_leased_connection(&resumed, |conn| {
                    Box::pin(async move {
                        Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset))
                    })
                })
                .await
                .unwrap();
            drop(resumed);
            assert_eq!(resumed_sid, sid, "context-change respawn must preserve SID");
            assert!(!was_reset, "context-change respawn must not reset session");
            pool.shutdown().await;
        }

        assert!(
            !dir.path().join("lock_errors.log").exists(),
            "none of the 4 suspension paths may run session/load before previous process exits"
        );
    }

    /// Reproduces the exact race between MCP/env context-change respawn in
    /// `get_or_restore` and a concurrent `suspend_session_with_guard` (e.g.
    /// `-32002` `SessionGone` retry holding an active teardown barrier):
    /// - `get_or_restore` detects `needs_context_respawn` and pauses before
    ///   `suspend_for_context_change` acquires `state.write()`.
    /// - `suspend_session_with_guard` removes `state.active`, inserts an
    ///   `InProgress` barrier in `state.hibernating`, preserves the SID in
    ///   `state.suspended`, and holds the old process teardown blocked.
    /// - `get_or_restore` must observe `ContextChangeSuspension::Removed`,
    ///   drop its stale guard, loop back to wait on `state.hibernating` until
    ///   `Completed`, never issue `session/new` before old process exit, and
    ///   resume with a single `session/load` keeping the original SID and
    ///   `session_reset == false`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn context_change_respawn_racing_with_suspend_session_waits_for_barrier_and_preserves_sid(
    ) {
        use crate::acp::connection::ProcessTeardownHandle;

        let dir = tempfile::tempdir().unwrap();
        let script = dir.path().join("race_context_agent.py");
        std::fs::write(
            &script,
            r#"#!/usr/bin/env python3
import fcntl, json, os, signal, sys

log_dir = sys.argv[1]
lock_file = None

def acquire_lock(sid):
    global lock_file
    path = os.path.join(log_dir, f"{sid}.lock")
    f = open(path, "a+")
    try:
        fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        f.close()
        with open(os.path.join(log_dir, "lock_errors.log"), "a") as err:
            err.write(f"LOCK_BUSY:{sid}\n")
        return False
    lock_file = f
    return True

def on_term(_sig, _frame):
    if lock_file is not None:
        lock_file.close()
    os._exit(0)

signal.signal(signal.SIGTERM, on_term)

counter_path = os.path.join(log_dir, "sid_counter")
def next_sid():
    n = 0
    if os.path.exists(counter_path):
        n = int(open(counter_path).read().strip() or "0")
    n += 1
    with open(counter_path, "w") as f:
        f.write(str(n))
    return f"sess_ctx_race_{n}"

for raw in sys.stdin:
    msg = json.loads(raw)
    mid = msg.get("id")
    method = msg.get("method")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
                "agentInfo": {"name": "race-context-mock", "version": "1.0"},
            },
        }
    elif method == "session/new":
        sid = next_sid()
        with open(os.path.join(log_dir, "new_calls.log"), "a") as f:
            f.write(sid + "\n")
        acquire_lock(sid)
        resp = {"jsonrpc": "2.0", "id": mid, "result": {"sessionId": sid}}
    elif method == "session/load":
        sid = msg["params"]["sessionId"]
        with open(os.path.join(log_dir, "load_calls.log"), "a") as f:
            f.write(sid + "\n")
        if acquire_lock(sid):
            resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
        else:
            resp = {
                "jsonrpc": "2.0",
                "id": mid,
                "error": {"code": -32000, "message": "temporarily locked by previous process"},
            }
    else:
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#,
        )
        .unwrap();

        let mut config = crate::config::AgentConfig::default();
        config.command = "python3".into();
        config.args = vec![
            script.to_string_lossy().to_string(),
            dir.path().to_string_lossy().to_string(),
        ];
        config.working_dir = dir.path().to_string_lossy().to_string();
        let pool = Arc::new(super::SessionPool {
            state: Arc::new(tokio::sync::RwLock::new(empty_pool_state())),
            config,
            max_sessions: 2,
            admission: Arc::new(tokio::sync::Semaphore::new(2)),
            hung_threshold_secs: 60,
            idle_hibernate_secs: None,
            hibernation_paused: AtomicBool::new(false),
            shutting_down: AtomicBool::new(false),
            mapping_path: dir.path().join("thread_map.json"),
            meta_path: dir.path().join("session_meta.json"),
            mapping_order: Arc::new(super::OrderedFile::default()),
            mapping_persist_mu: Arc::new(tokio::sync::Mutex::new(())),
            meta_order: Arc::new(super::OrderedFile::default()),
            credentials_root: dir.path().join("credentials"),
            credentials_locks: std::sync::Mutex::new(HashMap::new()),
            default_config_options: HashMap::new(),
            session_registrar: None,
            facade_url: None,
            spare: None,
        });
        let key = "acp:ctx_change_vs_suspend_race";

        // 1. Create the live session and keep `guard1` (representing the turn
        //    that will receive `-32002` SessionGone and call `suspend_session_with_guard`).
        let guard1 = pool.acquire_session(key, None, &[], None).await.unwrap();
        let (original_sid, real_pgid) = pool
            .with_leased_connection(&guard1, |conn| {
                Box::pin(async move {
                    Ok((
                        conn.acp_session_id.clone().unwrap(),
                        conn.child_pgid().unwrap(),
                    ))
                })
            })
            .await
            .unwrap();

        // 2. Replace the teardown handle with a deterministic channel-gated mock
        //    so we hold the predecessor's teardown `InProgress` while `get_or_restore`
        //    runs `suspend_for_context_change`.
        let (entered_tx, entered_rx) = std::sync::mpsc::channel::<()>();
        let (release_tx, release_rx) = std::sync::mpsc::channel::<()>();
        let entered_tx = std::sync::Mutex::new(Some(entered_tx));
        let release_rx = std::sync::Mutex::new(release_rx);
        let gated_teardown = ProcessTeardownHandle::mock(move || {
            if let Some(tx) = entered_tx.lock().unwrap().take() {
                let _ = tx.send(());
            }
            let _ = release_rx
                .lock()
                .unwrap()
                .recv_timeout(std::time::Duration::from_secs(5));
            unsafe {
                libc::kill(-real_pgid, libc::SIGTERM);
            }
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
            loop {
                unsafe {
                    while libc::waitpid(-real_pgid, std::ptr::null_mut(), libc::WNOHANG) > 0 {}
                }
                if unsafe { libc::kill(-real_pgid, 0) } != 0 {
                    return true;
                }
                if std::time::Instant::now() >= deadline {
                    return false;
                }
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
        });
        {
            let mut state = pool.state.write().await;
            state
                .teardown_handles
                .insert(key.to_string(), gated_teardown.clone());
            let conn = state.active.get(key).cloned().unwrap();
            drop(state);
            conn.lock().await.replace_teardown_handle(gated_teardown);
        }

        // 3. Arm the deterministic pause right after `needs_context_respawn == true`
        //    and start a concurrent `acquire_session` with a changed MCP server set.
        let reached = Arc::new(tokio::sync::Notify::new());
        let resume = Arc::new(tokio::sync::Notify::new());
        super::arm_pause(
            &super::CONTEXT_RESPAWN_PAUSE,
            key,
            Arc::clone(&reached),
            Arc::clone(&resume),
        );

        let new_mcp = vec![serde_json::json!({
            "name": "race-mcp-server",
            "type": "http",
            "url": "https://example.invalid/mcp"
        })];
        let pool_ctx = Arc::clone(&pool);
        let new_mcp_task = new_mcp.clone();
        let ctx_task = tokio::spawn(async move {
            pool_ctx
                .acquire_session(key, None, &new_mcp_task, None)
                .await
        });
        wait_notified(&reached, "reached").await;

        // 4. While `ctx_task` is paused right before `suspend_for_context_change`,
        //    simulate `-32002` `SessionGone` calling `suspend_session_with_guard`.
        let pool_sus = Arc::clone(&pool);
        let sus_task =
            tokio::spawn(
                async move { pool_sus.suspend_session_with_guard(key, Some(guard1)).await },
            );

        // Wait until `suspend_session_with_guard` has removed `active` and
        // registered the `InProgress` barrier in `state.hibernating`.
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
        loop {
            {
                let state = pool.state.read().await;
                if !state.active.contains_key(key)
                    && state
                        .hibernating
                        .get(key)
                        .is_some_and(|rx| *rx.borrow() == super::TeardownStatus::InProgress)
                {
                    break;
                }
            }
            assert!(
                std::time::Instant::now() < deadline,
                "suspend_session_with_guard did not register InProgress barrier"
            );
            tokio::time::sleep(std::time::Duration::from_millis(5)).await;
        }

        // 5. Release `ctx_task` into `suspend_for_context_change`. It must observe
        //    `Removed`, drop its stale guard (allowing teardown to enter the mock),
        //    and block on `state.hibernating` WITHOUT starting `session/new`.
        resume.notify_one();
        tokio::task::spawn_blocking(move || {
            entered_rx
                .recv_timeout(std::time::Duration::from_secs(5))
                .expect("teardown mock must start after ctx_task drops stale guard");
        })
        .await
        .unwrap();

        tokio::time::sleep(std::time::Duration::from_millis(80)).await;
        assert!(
            !ctx_task.is_finished(),
            "get_or_restore must wait on state.hibernating instead of spawning before teardown exits"
        );
        let new_before_exit = std::fs::read_to_string(dir.path().join("new_calls.log")).unwrap();
        assert_eq!(
            new_before_exit.lines().count(),
            1,
            "no session/new may run while previous process is still tearing down"
        );
        assert!(
            !dir.path().join("load_calls.log").exists(),
            "no session/load may run before teardown barrier completes"
        );

        // 6. Release teardown -> old process exits -> `ctx_task` resumes with a
        //    single `session/load`, original SID, `session_reset == false`, and `new_mcp`.
        release_tx.send(()).unwrap();
        sus_task.await.unwrap().unwrap();
        let resumed_guard = ctx_task.await.unwrap().unwrap();

        let (resumed_sid, was_reset, resumed_mcp) = pool
            .with_leased_connection(&resumed_guard, |conn| {
                Box::pin(async move {
                    Ok((
                        conn.acp_session_id.clone().unwrap(),
                        conn.session_reset,
                        conn.mcp_servers.clone(),
                    ))
                })
            })
            .await
            .unwrap();
        drop(resumed_guard);

        assert_eq!(resumed_sid, original_sid);
        assert!(!was_reset, "resumed session must not report session_reset");
        assert_eq!(resumed_mcp, new_mcp);
        let new_after = std::fs::read_to_string(dir.path().join("new_calls.log")).unwrap();
        assert_eq!(
            new_after.lines().count(),
            1,
            "expected zero extra session/new calls"
        );
        let load_after = std::fs::read_to_string(dir.path().join("load_calls.log")).unwrap();
        assert_eq!(
            load_after.lines().collect::<Vec<_>>(),
            vec![original_sid.as_str()]
        );
        assert!(
            !dir.path().join("lock_errors.log").exists(),
            "no lock contention error may occur on resumed session/load"
        );

        pool.shutdown().await;
    }

    /// Reproduces Blocker #1 (R8): when `get_or_restore` sees `!conn.alive()`,
    /// (a) if a concurrent `suspend_session_with_guard` races before `state.write()`,
    /// `get_or_restore` observes `None` from `remove_if_same_handle`, drops its stale
    /// guard, loops back to wait on `state.hibernating` until `Completed`, and resumes
    /// the authoritative SID without premature `session/new`;
    /// (b) when `get_or_restore` removes the dead connection itself under `state.write()`,
    /// it installs `PreparedTeardown` + `state.hibernating` barrier, retains the
    /// `admission_permit` during teardown, waits for confirmed exit, and only then
    /// reserves admission and runs `session/load`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn dead_connection_rebuild_barriers_teardown_and_waits_for_concurrent_suspend() {
        use crate::acp::connection::ProcessTeardownHandle;

        let dir = tempfile::tempdir().unwrap();
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 1, None, None, true));

        // --- Subcase (a): concurrent `suspend_session_with_guard` races between
        // `!conn.alive()` detection and `state.write()` ---
        let key_a = "acp:dead_conn_race_concurrent";
        let guard_a = pool.acquire_session(key_a, None, &[], None).await.unwrap();
        let (sid_a, pgid_a) = pool
            .with_leased_connection(&guard_a, |conn| {
                Box::pin(async move {
                    // Mark connection retired so `conn.alive() == false` while the
                    // teardown handle still simulates a slow-exiting child process.
                    conn.retire();
                    Ok((
                        conn.acp_session_id.clone().unwrap(),
                        conn.child_pgid().unwrap(),
                    ))
                })
            })
            .await
            .unwrap();

        let (entered_tx, entered_rx) = std::sync::mpsc::channel::<()>();
        let (release_tx, release_rx) = std::sync::mpsc::channel::<()>();
        let entered_tx = std::sync::Mutex::new(Some(entered_tx));
        let release_rx = std::sync::Mutex::new(release_rx);
        let gated_a = ProcessTeardownHandle::mock(move || {
            if let Some(tx) = entered_tx.lock().unwrap().take() {
                let _ = tx.send(());
            }
            let _ = release_rx
                .lock()
                .unwrap()
                .recv_timeout(std::time::Duration::from_secs(5));
            crate::acp::connection::kill_process_group(pgid_a);
            true
        });
        {
            let mut state = pool.state.write().await;
            state
                .teardown_handles
                .insert(key_a.to_string(), gated_a.clone());
            let conn = state.active.get(key_a).cloned().unwrap();
            drop(state);
            conn.lock().await.replace_teardown_handle(gated_a);
        }

        let reached = Arc::new(tokio::sync::Notify::new());
        let resume = Arc::new(tokio::sync::Notify::new());
        super::arm_pause(
            &super::DEAD_CONN_REBUILD_PAUSE,
            key_a,
            Arc::clone(&reached),
            Arc::clone(&resume),
        );

        let pool_acq = Arc::clone(&pool);
        let acq_task =
            tokio::spawn(async move { pool_acq.acquire_session(key_a, None, &[], None).await });
        wait_notified(&reached, "reached").await;

        // While `acq_task` is paused right after `!conn.alive()`, `suspend_session_with_guard`
        // removes the dead entry and installs the `InProgress` barrier.
        let pool_sus = Arc::clone(&pool);
        let sus_task = tokio::spawn(async move {
            pool_sus
                .suspend_session_with_guard(key_a, Some(guard_a))
                .await
        });
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
        loop {
            {
                let state = pool.state.read().await;
                if !state.active.contains_key(key_a)
                    && state
                        .hibernating
                        .get(key_a)
                        .is_some_and(|rx| *rx.borrow() == super::TeardownStatus::InProgress)
                {
                    break;
                }
            }
            assert!(std::time::Instant::now() < deadline);
            tokio::time::sleep(std::time::Duration::from_millis(5)).await;
        }

        // Release `acq_task`: it must drop its stale refs, let teardown start, and
        // wait on `state.hibernating` (never reserving admission or spawning early).
        resume.notify_one();
        tokio::task::spawn_blocking(move || {
            entered_rx
                .recv_timeout(std::time::Duration::from_secs(5))
                .expect("teardown must start once dead-conn rebuild drops stale refs");
        })
        .await
        .unwrap();
        tokio::time::sleep(std::time::Duration::from_millis(60)).await;
        assert!(!acq_task.is_finished());
        assert_eq!(pool.admission.available_permits(), 0);

        release_tx.send(()).unwrap();
        sus_task.await.unwrap().unwrap();
        let resumed_a = acq_task.await.unwrap().unwrap();
        let (resumed_sid_a, was_reset_a) = pool
            .with_leased_connection(&resumed_a, |conn| {
                Box::pin(
                    async move { Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset)) },
                )
            })
            .await
            .unwrap();
        drop(resumed_a);
        assert_eq!(resumed_sid_a, sid_a);
        assert!(!was_reset_a);
        assert!(!pool.state.read().await.hibernating.contains_key(key_a));

        // --- Subcase (b): `get_or_restore` itself tears down a dead connection
        // behind `state.hibernating` and retains its permit until exit ---
        let (entered_tx2, entered_rx2) = std::sync::mpsc::channel::<()>();
        let (release_tx2, release_rx2) = std::sync::mpsc::channel::<()>();
        let entered_tx2 = std::sync::Mutex::new(Some(entered_tx2));
        let release_rx2 = std::sync::Mutex::new(release_rx2);
        let pgid_a2 = {
            let conn = pool.state.read().await.active.get(key_a).cloned().unwrap();
            let mut c = conn.lock().await;
            let pgid = c.child_pgid().unwrap();
            c.retire();
            pgid
        };
        let gated_b = ProcessTeardownHandle::mock(move || {
            if let Some(tx) = entered_tx2.lock().unwrap().take() {
                let _ = tx.send(());
            }
            let _ = release_rx2
                .lock()
                .unwrap()
                .recv_timeout(std::time::Duration::from_secs(5));
            crate::acp::connection::kill_process_group(pgid_a2);
            true
        });
        {
            let mut state = pool.state.write().await;
            state
                .teardown_handles
                .insert(key_a.to_string(), gated_b.clone());
            let conn = state.active.get(key_a).cloned().unwrap();
            drop(state);
            conn.lock().await.replace_teardown_handle(gated_b);
        }

        let pool_rebuild = Arc::clone(&pool);
        let rebuild_task =
            tokio::spawn(async move { pool_rebuild.acquire_session(key_a, None, &[], None).await });
        tokio::task::spawn_blocking(move || {
            entered_rx2
                .recv_timeout(std::time::Duration::from_secs(5))
                .expect("dead-conn self-teardown must execute before replacement spawn");
        })
        .await
        .unwrap();
        {
            let state = pool.state.read().await;
            assert!(
                state
                    .hibernating
                    .get(key_a)
                    .is_some_and(|rx| *rx.borrow() == super::TeardownStatus::InProgress),
                "dead-conn rebuild must register InProgress barrier while tearing down"
            );
            assert_eq!(pool.admission.available_permits(), 0);
        }
        release_tx2.send(()).unwrap();
        let rebuilt = rebuild_task.await.unwrap().unwrap();
        let (rebuilt_sid, rebuilt_reset) = pool
            .with_leased_connection(&rebuilt, |conn| {
                Box::pin(
                    async move { Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset)) },
                )
            })
            .await
            .unwrap();
        drop(rebuilt);
        assert_eq!(rebuilt_sid, sid_a);
        assert!(!rebuilt_reset);
        assert!(!pool.state.read().await.hibernating.contains_key(key_a));

        pool.shutdown().await;
    }

    /// Reproduces Important #2 (R8): an agent without `loadSession` must never
    /// get stuck after TTL cleanup, capacity eviction, or pool restart.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn non_resumable_agent_falls_back_to_session_new_after_ttl_capacity_and_restart() {
        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_mock_agent(&dir, 1, None, None, false);

        // 1. TTL cleanup (`cleanup_idle`) on a non-resumable agent.
        let key_ttl = "acp:no_load_ttl";
        let g1 = pool
            .acquire_session(key_ttl, None, &[], None)
            .await
            .unwrap();
        let sid1 = pool
            .with_leased_connection(&g1, |conn| {
                Box::pin(async move {
                    conn.last_active = Instant::now() - std::time::Duration::from_secs(30);
                    Ok(conn.acp_session_id.clone().unwrap())
                })
            })
            .await
            .unwrap();
        drop(g1);
        pool.cleanup_idle(1).await;

        let g2 = pool
            .acquire_session(key_ttl, None, &[], None)
            .await
            .expect("non-resumable agent must fall back cleanly to session/new after TTL");
        assert!(
            !g2.is_fresh(),
            "post-TTL fallback for non-resumable session must report is_fresh == false"
        );
        let (sid2, reset2) = pool
            .with_leased_connection(&g2, |conn| {
                Box::pin(
                    async move { Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset)) },
                )
            })
            .await
            .unwrap();
        drop(g2);
        assert_ne!(sid2, sid1);
        assert!(reset2, "fallback to session/new must mark session_reset");

        // 2. Capacity eviction (`max_sessions = 1`) on a non-resumable agent.
        let key_other = "acp:no_load_other";
        let g_other = pool
            .acquire_session(key_other, None, &[], None)
            .await
            .unwrap();
        drop(g_other);
        let g3 = pool
            .acquire_session(key_ttl, None, &[], None)
            .await
            .expect("non-resumable agent must fall back cleanly after capacity eviction");
        assert!(
            !g3.is_fresh(),
            "post-eviction fallback for non-resumable session must report is_fresh == false"
        );
        let (sid3, reset3) = pool
            .with_leased_connection(&g3, |conn| {
                Box::pin(
                    async move { Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset)) },
                )
            })
            .await
            .unwrap();
        drop(g3);
        assert_ne!(sid3, sid2);
        assert!(reset3);

        // 3. Shutdown + restart from flat `thread_map.json` + `thread_resumable.json` sidecar:
        //    known non-resumable session must stay in flat `thread_map.json`, record `false`
        //    in the sidecar, and restore via `session/new` with `session_reset == true` and
        //    `is_fresh == false`.
        pool.shutdown().await;
        let mapping_path = dir.path().join("thread_map.json");
        let (persisted_on_disk, resumable_on_disk) =
            super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(persisted_on_disk.get(key_ttl), Some(&sid3));
        assert_eq!(resumable_on_disk.get(key_ttl), Some(&false));

        let restarted = test_pool_with_mock_agent(&dir, 1, None, None, false);
        {
            let mut state = restarted.state.write().await;
            state.persisted = persisted_on_disk.clone();
            state.persisted_resumable = resumable_on_disk;
            state.suspended = persisted_on_disk;
        }
        let g4 = restarted
            .acquire_session(key_ttl, None, &[], None)
            .await
            .expect("restarted pool must fall back cleanly for known non-resumable session");
        assert!(
            !g4.is_fresh(),
            "restarted known non-resumable session must report is_fresh == false"
        );
        let (sid4, reset4) = restarted
            .with_leased_connection(&g4, |conn| {
                Box::pin(
                    async move { Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset)) },
                )
            })
            .await
            .unwrap();
        drop(g4);
        assert_ne!(sid4, sid3);
        assert!(
            reset4,
            "restarted known non-resumable session must report session_reset == true"
        );
        restarted.shutdown().await;

        // 4. Legacy flat `thread_map.json` with NO sidecar (`LegacyUnknown`) on a
        //    non-`loadSession` agent must fall back cleanly instead of getting stuck,
        //    reporting `session_reset == true` and `is_fresh == false`.
        let legacy_dir = tempfile::tempdir().unwrap();
        let legacy_key = "acp:legacy_no_load";
        let legacy_sid = "sess_legacy_flat_1".to_string();
        let legacy_mapping_path = legacy_dir.path().join("thread_map.json");
        std::fs::write(
            &legacy_mapping_path,
            serde_json::to_string(&HashMap::from([(legacy_key, &legacy_sid)])).unwrap(),
        )
        .unwrap();
        let (legacy_suspended, legacy_resumable) =
            super::SessionPool::load_persisted_state(&legacy_mapping_path);
        assert!(legacy_resumable.is_empty());
        let legacy_pool = test_pool_with_mock_agent(&legacy_dir, 1, None, None, false);
        {
            let mut state = legacy_pool.state.write().await;
            state.persisted = legacy_suspended.clone();
            state.persisted_resumable = legacy_resumable;
            state.suspended = legacy_suspended;
        }
        let g_legacy = legacy_pool
            .acquire_session(legacy_key, None, &[], None)
            .await
            .expect("legacy flat entry on non-loadSession agent must fall back cleanly");
        assert!(
            !g_legacy.is_fresh(),
            "legacy flat fallback must report is_fresh == false"
        );
        let (sid_legacy, reset_legacy) = legacy_pool
            .with_leased_connection(&g_legacy, |conn| {
                Box::pin(
                    async move { Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset)) },
                )
            })
            .await
            .unwrap();
        drop(g_legacy);
        assert_ne!(sid_legacy, legacy_sid);
        assert!(
            reset_legacy,
            "legacy flat fallback must report session_reset == true"
        );
        legacy_pool.shutdown().await;

        // 5. Known `NonResumable` (`Some(false)`) session acquired by a replacement
        //    agent that DOES advertise `loadSession: true` must skip `session/load`
        //    on normal acquisition and go straight to `session/new` (`session_reset == true`,
        //    `is_fresh == false`), while `restore_only == true` still attempts
        //    `session/load` and fails closed when restoration fails.
        const LOGGING_LOAD_MOCK: &str = r#"#!/usr/bin/env python3
import json, os, sys
from pathlib import Path

log_path = Path(os.environ["RPC_LOG_PATH"])
fail_load = os.environ.get("FAIL_LOAD", "0") == "1"
counter_path = Path(os.getcwd()) / "upgrade_sid_counter"

def next_sid():
    n = int(counter_path.read_text().strip()) if counter_path.exists() else 0
    n += 1
    counter_path.write_text(str(n))
    return f"sess_upgraded_{n}"

for raw in sys.stdin:
    req = json.loads(raw)
    mid = req.get("id")
    method = req.get("method")
    if method:
        with open(log_path, "a") as f:
            f.write(method + "\n")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
                "agentInfo": {"name": "logging-load-mock", "version": "1.0"},
            },
        }
    elif method == "session/new":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {"sessionId": next_sid()}}
    elif method == "session/load":
        if fail_load:
            resp = {
                "jsonrpc": "2.0",
                "id": mid,
                "error": {"code": -32002, "message": "Session not found"},
            }
        else:
            resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    else:
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#;

        let (upgrade_persisted, upgrade_resumable) =
            super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(upgrade_persisted.get(key_ttl), Some(&sid4));
        assert_eq!(upgrade_resumable.get(key_ttl), Some(&false));

        let upgrade_log = dir.path().join("upgrade_rpc_log.txt");
        let mut upgraded = test_pool_with_custom_agent(&dir, LOGGING_LOAD_MOCK, 1, 60, None);
        Arc::get_mut(&mut upgraded).unwrap().config.env.insert(
            "RPC_LOG_PATH".into(),
            upgrade_log.to_string_lossy().into_owned(),
        );
        {
            let mut state = upgraded.state.write().await;
            state.persisted = upgrade_persisted.clone();
            state.persisted_resumable = upgrade_resumable.clone();
            state.suspended = upgrade_persisted.clone();
        }
        let g5 = upgraded
            .acquire_session(key_ttl, None, &[], None)
            .await
            .expect("normal acquisition of NonResumable session on loadSession agent must create new session");
        assert!(
            !g5.is_fresh(),
            "upgraded non-resumable acquisition must report is_fresh == false"
        );
        let (sid5, reset5) = upgraded
            .with_leased_connection(&g5, |conn| {
                Box::pin(
                    async move { Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset)) },
                )
            })
            .await
            .unwrap();
        drop(g5);
        assert_ne!(sid5, sid4);
        assert!(
            reset5,
            "upgraded non-resumable acquisition must report session_reset == true"
        );
        let upgrade_methods: Vec<String> = std::fs::read_to_string(&upgrade_log)
            .unwrap()
            .lines()
            .map(str::to_string)
            .collect();
        assert!(
            !upgrade_methods.iter().any(|m| m == "session/load"),
            "normal acquisition of known NonResumable session must NOT call session/load, got {upgrade_methods:?}"
        );
        assert!(
            upgrade_methods.iter().any(|m| m == "session/new"),
            "normal acquisition of known NonResumable session must call session/new, got {upgrade_methods:?}"
        );
        upgraded.shutdown().await;
        let (post_upgrade_persisted, post_upgrade_resumable) =
            super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(post_upgrade_persisted.get(key_ttl), Some(&sid5));
        assert_eq!(
            post_upgrade_resumable.get(key_ttl),
            Some(&true),
            "new session created on loadSession-capable replacement agent must persist resumable == true"
        );

        // `restore_only == true` (`restore_for_config`) must still attempt `session/load`
        // and fail closed when restoration fails instead of creating a new session.
        let restore_only_dir = tempfile::tempdir().unwrap();
        let restore_only_log = restore_only_dir.path().join("restore_only_rpc_log.txt");
        let mut restore_only_pool =
            test_pool_with_custom_agent(&restore_only_dir, LOGGING_LOAD_MOCK, 1, 60, None);
        let restore_only_env = &mut Arc::get_mut(&mut restore_only_pool).unwrap().config.env;
        restore_only_env.insert(
            "RPC_LOG_PATH".into(),
            restore_only_log.to_string_lossy().into_owned(),
        );
        restore_only_env.insert("FAIL_LOAD".into(), "1".into());
        {
            let mut state = restore_only_pool.state.write().await;
            state.persisted.insert(key_ttl.to_string(), sid4.clone());
            state.persisted_resumable.insert(key_ttl.to_string(), false);
            state.suspended.insert(key_ttl.to_string(), sid4.clone());
        }
        let restore_err = restore_only_pool
            .restore_for_config(key_ttl, &[], None)
            .await
            .expect_err(
                "restore_only on NonResumable session must fail closed when session/load fails",
            );
        assert!(
            restore_err
                .to_string()
                .contains("Could not restore the saved native session"),
            "unexpected restore_only error: {restore_err}"
        );
        let restore_methods: Vec<String> = std::fs::read_to_string(&restore_only_log)
            .unwrap()
            .lines()
            .map(str::to_string)
            .collect();
        assert!(
            restore_methods.iter().any(|m| m == "session/load"),
            "restore_only must still attempt session/load, got {restore_methods:?}"
        );
        assert!(
            !restore_methods.iter().any(|m| m == "session/new"),
            "restore_only must not fall back to session/new, got {restore_methods:?}"
        );
        restore_only_pool.shutdown().await;
    }

    /// Reproduces Important #1 (R10): if writing `thread_resumable.json` fails
    /// after `thread_map.json` is updated with a new SID from a non-`loadSession`
    /// agent, the stale sidecar still records the earlier SID as `resumable: true`.
    /// Because sidecar entries are bound to their exact `session_id`, restart
    /// rejects the mismatched sidecar entry (`LegacyUnknown`) and falls back
    /// cleanly without `"Agent does not support restoring the saved session"`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn stale_sidecar_after_partial_write_failure_falls_back_cleanly_on_restart() {
        const COUNTER_AGENT: &str = r#"#!/usr/bin/env python3
import json, os, sys
from pathlib import Path

load_supported = os.environ.get("MOCK_LOAD_SESSION", "1") == "1"
counter_path = Path(os.getcwd()) / "partial_write_sid_counter"

def next_sid():
    n = int(counter_path.read_text().strip()) if counter_path.exists() else 0
    n += 1
    counter_path.write_text(str(n))
    return f"sess_partial_{n}"

for raw in sys.stdin:
    req = json.loads(raw)
    mid = req.get("id")
    method = req.get("method")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": load_supported},
                "agentInfo": {"name": "counter-mock", "version": "1.0"},
            },
        }
    elif method == "session/new":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {"sessionId": next_sid()}}
    elif method == "session/load":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    else:
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#;

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let key = "acp:partial_sidecar_write";

        // 1. Initial `loadSession: true` session persists `sid1` + `{ sid1, resumable: true }`.
        let mut pool1 = test_pool_with_custom_agent(&dir, COUNTER_AGENT, 1, 60, None);
        Arc::get_mut(&mut pool1)
            .unwrap()
            .config
            .env
            .insert("MOCK_LOAD_SESSION".into(), "1".into());
        let g1 = pool1.acquire_session(key, None, &[], None).await.unwrap();
        let sid1 = pool1
            .with_leased_connection(&g1, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(g1);
        pool1.shutdown().await;

        let (p1, r1) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(p1.get(key), Some(&sid1));
        assert_eq!(r1.get(key), Some(&true));

        // 2. Simulate a write failure on the second file (`thread_resumable.json`):
        //    placing a directory at `thread_resumable.json.tmp` causes the sidecar
        //    write to fail with EISDIR while `thread_map.json` updates to `sid2`.
        let sidecar_tmp = sidecar_path.with_extension("json.tmp");
        std::fs::create_dir(&sidecar_tmp).unwrap();

        let mut pool2 = test_pool_with_custom_agent(&dir, COUNTER_AGENT, 1, 60, None);
        Arc::get_mut(&mut pool2)
            .unwrap()
            .config
            .env
            .insert("MOCK_LOAD_SESSION".into(), "0".into());
        let g2 = pool2.acquire_session(key, None, &[], None).await.unwrap();
        let sid2 = pool2
            .with_leased_connection(&g2, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(g2);
        assert_ne!(sid2, sid1);
        pool2.shutdown().await;

        std::fs::remove_dir(&sidecar_tmp).unwrap();

        // `thread_map.json` has `sid2`, and the failed sidecar write selectively
        // invalidated only `key`'s stale entry in `thread_resumable.json`.
        let raw_map = super::SessionPool::load_mapping(&mapping_path);
        assert_eq!(raw_map.get(key), Some(&sid2));
        let raw_sidecar = super::SessionPool::load_resumable_mapping(&sidecar_path);
        assert_eq!(
            raw_sidecar.get(key),
            None,
            "failed sidecar write must selectively invalidate stale entry for affected key"
        );

        // Even if a process crash left behind a stale sidecar from `sid1` next
        // to `sid2` in `thread_map.json`, `load_persisted_state` still rejects
        // the mismatched SID entry (`LegacyUnknown`) on restart.
        let stale_sidecar = HashMap::from([(
            key.to_string(),
            super::PersistedResumabilityEntry {
                session_id: sid1.clone(),
                resumable: true,
            },
        )]);
        std::fs::write(
            &sidecar_path,
            serde_json::to_string_pretty(&stale_sidecar).unwrap(),
        )
        .unwrap();

        // 3. On restart, `load_persisted_state` rejects the mismatched SID entry
        //    (`LegacyUnknown`), so the non-`loadSession` agent falls back cleanly.
        let (p2, r2) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(p2.get(key), Some(&sid2));
        assert_eq!(
            r2.get(key),
            None,
            "stale sidecar from earlier SID must be rejected on load"
        );

        let mut pool3 = test_pool_with_custom_agent(&dir, COUNTER_AGENT, 1, 60, None);
        Arc::get_mut(&mut pool3)
            .unwrap()
            .config
            .env
            .insert("MOCK_LOAD_SESSION".into(), "0".into());
        {
            let mut state = pool3.state.write().await;
            state.persisted = p2.clone();
            state.persisted_resumable = r2;
            state.suspended = p2;
        }
        let g3 = pool3
            .acquire_session(key, None, &[], None)
            .await
            .expect("stale sidecar must not block fallback with missing loadSession error");
        assert!(
            !g3.is_fresh(),
            "post-restart fallback with stale sidecar must report is_fresh == false"
        );
        let (sid3, reset3) = pool3
            .with_leased_connection(&g3, |conn| {
                Box::pin(
                    async move { Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset)) },
                )
            })
            .await
            .unwrap();
        drop(g3);
        assert_ne!(sid3, sid2);
        assert!(
            reset3,
            "post-restart fallback with stale sidecar must report session_reset == true"
        );
        pool3.shutdown().await;
    }

    /// Reproduces Important #1 (R11 + R12): when Session A transitions
    /// resumability capability (`false -> true` or `true -> false`) while
    /// unrelated Session B has a confirmed `resumable: true` sidecar record and
    /// writing `thread_resumable.json` fails:
    /// 1. Selective invalidation removes ONLY Session A's stale record while
    ///    preserving Session B's confirmed `resumable: true` on disk; after
    ///    restart, Session B still preserves its SID on a non-`loadSession`
    ///    config, and Session A (`LegacyUnknown`) resumes its SID via
    ///    `session/load` on a `loadSession: true` agent.
    /// 2. If BOTH primary sidecar write AND selective invalidation fail,
    ///    `restore_for_config` (and `suspend_session_with_guard` for
    ///    `true -> false`) aborts and propagates `Err` without mutating
    ///    `active`/`suspended` and without wiping Session B on disk.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn same_sid_capability_transition_invalidates_or_aborts_on_sidecar_write_failure() {
        struct FailInvalidateGuard(std::path::PathBuf);
        impl FailInvalidateGuard {
            fn arm(path: std::path::PathBuf) -> Self {
                let mut guard = super::FAIL_SIDECAR_INVALIDATE_PATHS
                    .lock()
                    .unwrap_or_else(|e| e.into_inner());
                guard
                    .get_or_insert_with(std::collections::HashSet::new)
                    .insert(path.clone());
                Self(path)
            }
        }
        impl Drop for FailInvalidateGuard {
            fn drop(&mut self) {
                let mut guard = super::FAIL_SIDECAR_INVALIDATE_PATHS
                    .lock()
                    .unwrap_or_else(|e| e.into_inner());
                if let Some(set) = guard.as_mut() {
                    set.remove(&self.0);
                }
            }
        }

        const CONSTANT_SID_LOAD_MOCK: &str = r#"#!/usr/bin/env python3
import json, os, sys
from pathlib import Path

log_path = Path(os.environ["RPC_LOG_PATH"])
expected_sid = os.environ["EXPECTED_SID"]

for raw in sys.stdin:
    req = json.loads(raw)
    mid = req.get("id")
    method = req.get("method")
    if method:
        with open(log_path, "a") as f:
            f.write(method + "\n")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
                "agentInfo": {"name": "const-sid-load-mock", "version": "1.0"},
            },
        }
    elif method == "session/load":
        sid = req["params"]["sessionId"]
        assert sid == expected_sid, f"unexpected sid {sid}"
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    elif method == "session/new":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {"sessionId": "sess_unexpected_new"}}
    else:
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#;

        // 1. Two sessions A (`false`) and B (`true`): A transitions `false -> true`
        //    across `restore_for_config` with `EISDIR` on `thread_resumable.json.tmp`.
        //    Selective invalidation must remove ONLY A and preserve B intact on disk.
        let dir1 = tempfile::tempdir().unwrap();
        let mapping_path1 = dir1.path().join("thread_map.json");
        let sidecar_path1 = super::resumable_path_for(&mapping_path1);
        let key_a1 = "acp:same_sid_a_invalidate";
        let key_b1 = "acp:unrelated_b_preserved";
        let sid_a1 = "sess_const_a_1".to_string();
        let sid_b1 = "sess_const_b_1".to_string();
        std::fs::write(
            &mapping_path1,
            serde_json::to_string_pretty(&HashMap::from([(key_a1, &sid_a1), (key_b1, &sid_b1)]))
                .unwrap(),
        )
        .unwrap();
        std::fs::write(
            &sidecar_path1,
            serde_json::to_string_pretty(&HashMap::from([
                (
                    key_a1,
                    super::PersistedResumabilityEntry {
                        session_id: sid_a1.clone(),
                        resumable: false,
                    },
                ),
                (
                    key_b1,
                    super::PersistedResumabilityEntry {
                        session_id: sid_b1.clone(),
                        resumable: true,
                    },
                ),
            ]))
            .unwrap(),
        )
        .unwrap();

        let sidecar_tmp1 = sidecar_path1.with_extension("json.tmp");
        std::fs::create_dir(&sidecar_tmp1).unwrap();

        let log1 = dir1.path().join("rpc_log1.txt");
        let mut pool1 = test_pool_with_custom_agent(&dir1, CONSTANT_SID_LOAD_MOCK, 2, 60, None);
        {
            let env = &mut Arc::get_mut(&mut pool1).unwrap().config.env;
            env.insert("RPC_LOG_PATH".into(), log1.to_string_lossy().into_owned());
            env.insert("EXPECTED_SID".into(), sid_a1.clone());
        }
        let (p1, r1) = super::SessionPool::load_persisted_state(&mapping_path1);
        assert_eq!(p1.get(key_a1), Some(&sid_a1));
        assert_eq!(r1.get(key_a1), Some(&false));
        assert_eq!(p1.get(key_b1), Some(&sid_b1));
        assert_eq!(r1.get(key_b1), Some(&true));
        {
            let mut state = pool1.state.write().await;
            state.persisted = p1.clone();
            state.persisted_resumable = r1;
            state.suspended = p1;
        }

        pool1
            .restore_for_config(key_a1, &[], None)
            .await
            .expect("restore_for_config must succeed when selective invalidation succeeds");
        assert!(
            sidecar_path1.exists(),
            "selective invalidation must NOT delete thread_resumable.json when unrelated Session B exists"
        );
        let raw_sidecar_after1 = super::SessionPool::load_resumable_mapping(&sidecar_path1);
        assert_eq!(
            raw_sidecar_after1.get(key_a1),
            None,
            "Session A's stale resumable:false record must be selectively invalidated"
        );
        assert_eq!(
            raw_sidecar_after1.get(key_b1),
            Some(&super::PersistedResumabilityEntry {
                session_id: sid_b1.clone(),
                resumable: true,
            }),
            "Session B's confirmed resumable:true record must remain intact on disk"
        );
        pool1.shutdown().await;
        std::fs::remove_dir(&sidecar_tmp1).unwrap();

        // After restart:
        // - Session B still has confirmed `resumable == true` and preserves its SID
        //   on a non-`loadSession` config (failing closed instead of resetting).
        let (p1_after, r1_after) = super::SessionPool::load_persisted_state(&mapping_path1);
        assert_eq!(p1_after.get(key_a1), Some(&sid_a1));
        assert_eq!(r1_after.get(key_a1), None);
        assert_eq!(p1_after.get(key_b1), Some(&sid_b1));
        assert_eq!(r1_after.get(key_b1), Some(&true));

        let restarted_no_load = test_pool_with_mock_agent(&dir1, 2, None, None, false);
        {
            let mut state = restarted_no_load.state.write().await;
            state.persisted = p1_after.clone();
            state.persisted_resumable = r1_after.clone();
            state.suspended = p1_after.clone();
        }
        let b_err = restarted_no_load
            .acquire_session(key_b1, None, &[], None)
            .await
            .err()
            .expect("Session B must still fail closed on non-loadSession agent");
        assert!(
            b_err
                .to_string()
                .contains("Agent does not support restoring the saved session"),
            "unexpected Session B error: {b_err}"
        );
        assert_eq!(
            restarted_no_load.state.read().await.persisted.get(key_b1),
            Some(&sid_b1),
            "Session B's original SID must remain preserved"
        );
        restarted_no_load.shutdown().await;

        // - Session A (`LegacyUnknown`) on a `loadSession: true` agent calls
        //   `session/load` and resumes `sid_a1` with `session_reset == false`.
        let log1_restart = dir1.path().join("rpc_log1_restart.txt");
        let mut restarted1 =
            test_pool_with_custom_agent(&dir1, CONSTANT_SID_LOAD_MOCK, 2, 60, None);
        {
            let env = &mut Arc::get_mut(&mut restarted1).unwrap().config.env;
            env.insert(
                "RPC_LOG_PATH".into(),
                log1_restart.to_string_lossy().into_owned(),
            );
            env.insert("EXPECTED_SID".into(), sid_a1.clone());
        }
        {
            let mut state = restarted1.state.write().await;
            state.persisted = p1_after.clone();
            state.persisted_resumable = r1_after;
            state.suspended = p1_after;
        }
        let g_restarted = restarted1
            .acquire_session(key_a1, None, &[], None)
            .await
            .expect("restarted pool must resume sid_a1 cleanly after selective invalidation");
        assert!(!g_restarted.is_fresh());
        let (resumed_sid, resumed_reset) = restarted1
            .with_leased_connection(&g_restarted, |conn| {
                Box::pin(
                    async move { Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset)) },
                )
            })
            .await
            .unwrap();
        drop(g_restarted);
        assert_eq!(resumed_sid, sid_a1);
        assert!(
            !resumed_reset,
            "restarted Session A must be resumed via session/load, not replaced"
        );
        let restart_methods: Vec<String> = std::fs::read_to_string(&log1_restart)
            .unwrap()
            .lines()
            .map(str::to_string)
            .collect();
        assert!(restart_methods.iter().any(|m| m == "session/load"));
        assert!(!restart_methods.iter().any(|m| m == "session/new"));
        restarted1.shutdown().await;

        // 2. `resumable: false -> true` when BOTH primary sidecar write (`EISDIR`)
        //    AND selective invalidation (`PermissionDenied`) fail: `restore_for_config`
        //    aborts without mutating state AND leaves Session B intact on disk.
        let dir2 = tempfile::tempdir().unwrap();
        let mapping_path2 = dir2.path().join("thread_map.json");
        let sidecar_path2 = super::resumable_path_for(&mapping_path2);
        let key_a2 = "acp:same_sid_a_abort";
        let key_b2 = "acp:unrelated_b_abort_intact";
        let sid_a2 = "sess_const_a_abort_2".to_string();
        let sid_b2 = "sess_const_b_abort_2".to_string();
        std::fs::write(
            &mapping_path2,
            serde_json::to_string_pretty(&HashMap::from([(key_a2, &sid_a2), (key_b2, &sid_b2)]))
                .unwrap(),
        )
        .unwrap();
        std::fs::write(
            &sidecar_path2,
            serde_json::to_string_pretty(&HashMap::from([
                (
                    key_a2,
                    super::PersistedResumabilityEntry {
                        session_id: sid_a2.clone(),
                        resumable: false,
                    },
                ),
                (
                    key_b2,
                    super::PersistedResumabilityEntry {
                        session_id: sid_b2.clone(),
                        resumable: true,
                    },
                ),
            ]))
            .unwrap(),
        )
        .unwrap();

        let sidecar_tmp2 = sidecar_path2.with_extension("json.tmp");
        std::fs::create_dir(&sidecar_tmp2).unwrap();
        let _fail_invalidate2 = FailInvalidateGuard::arm(sidecar_path2.clone());

        let log2 = dir2.path().join("rpc_log2.txt");
        let mut pool2 = test_pool_with_custom_agent(&dir2, CONSTANT_SID_LOAD_MOCK, 2, 60, None);
        {
            let env = &mut Arc::get_mut(&mut pool2).unwrap().config.env;
            env.insert("RPC_LOG_PATH".into(), log2.to_string_lossy().into_owned());
            env.insert("EXPECTED_SID".into(), sid_a2.clone());
        }
        let (p2, r2) = super::SessionPool::load_persisted_state(&mapping_path2);
        {
            let mut state = pool2.state.write().await;
            state.persisted = p2.clone();
            state.persisted_resumable = r2;
            state.suspended = p2;
        }

        let err2 = pool2.restore_for_config(key_a2, &[], None).await.expect_err(
            "restore_for_config must abort when both sidecar update and selective invalidation fail",
        );
        assert!(
            err2.to_string()
                .contains("Failed to persist updated session resumability state"),
            "unexpected error: {err2}"
        );
        {
            let state = pool2.state.read().await;
            assert!(
                !state.active.contains_key(key_a2),
                "aborted restore_for_config must not commit connection into active"
            );
            assert_eq!(state.suspended.get(key_a2), Some(&sid_a2));
            assert_eq!(state.persisted_resumable.get(key_a2), Some(&false));
        }
        assert!(
            sidecar_path2.exists(),
            "failed selective invalidation must never delete thread_resumable.json"
        );
        let raw_sidecar_after2 = super::SessionPool::load_resumable_mapping(&sidecar_path2);
        assert_eq!(
            raw_sidecar_after2.get(key_b2),
            Some(&super::PersistedResumabilityEntry {
                session_id: sid_b2.clone(),
                resumable: true,
            }),
            "Session B must stay intact on disk when Session A's selective invalidation fails"
        );
        drop(_fail_invalidate2);
        std::fs::remove_dir(&sidecar_tmp2).unwrap();
        pool2.shutdown().await;

        // 3. `resumable: true -> false` with constant SID on `suspend_session_with_guard`
        //    when both sidecar update and selective invalidation fail: aborts without
        //    tearing down or leaving a silent mismatch.
        let dir3 = tempfile::tempdir().unwrap();
        let mapping_path3 = dir3.path().join("thread_map.json");
        let sidecar_path3 = super::resumable_path_for(&mapping_path3);
        let key3 = "acp:same_sid_suspend_abort";
        let pool3 = test_pool_with_mock_agent(&dir3, 1, None, None, true);
        let g3 = pool3.acquire_session(key3, None, &[], None).await.unwrap();
        pool3
            .with_leased_connection(&g3, |conn| {
                Box::pin(async move {
                    conn.supports_load_session = false;
                    Ok(())
                })
            })
            .await
            .unwrap();

        let sidecar_tmp3 = sidecar_path3.with_extension("json.tmp");
        std::fs::create_dir(&sidecar_tmp3).unwrap();
        let _fail_invalidate3 = FailInvalidateGuard::arm(sidecar_path3.clone());

        let err3 = pool3
            .suspend_session_with_guard(key3, Some(g3))
            .await
            .expect_err("suspend must abort on true->false same-SID transition when both update and invalidation fail");
        assert!(
            err3.to_string()
                .contains("Failed to persist updated session resumability state"),
            "unexpected suspend error: {err3}"
        );
        {
            let state = pool3.state.read().await;
            assert!(
                state.active.contains_key(key3),
                "aborted suspend must keep session active rather than committing stale sidecar"
            );
            assert_eq!(state.persisted_resumable.get(key3), Some(&true));
        }
        drop(_fail_invalidate3);
        std::fs::remove_dir(&sidecar_tmp3).unwrap();
        pool3.shutdown().await;
    }

    /// Reproduces Important #2 (R12): verifies that capability transitions
    /// distinguish `MappingWriteStatus::Superseded` from `Persisted`, retry
    /// from current state, and revalidate `latest_seq()` under `state.write()`:
    /// - Interleaving A: `N+1` carrying A's stale `false` flag writes before `N`
    ///   -> `N` observes `Superseded` -> A retries `N+2` -> `Persisted`, commits,
    ///   and disk reflects `A = true` (preserving unrelated Session B).
    /// - Interleaving B: same supersession, then retry `N+2` fails both write &
    ///   selective invalidation -> A aborts cleanly without mutating `active`/
    ///   `suspended` and leaves Session B intact on disk.
    /// - Interleaving C: `N` returns `Persisted`, then concurrent `N+1` (with A's
    ///   stale `false`) is minted BEFORE A acquires `state.write()` -> A sees
    ///   `latest_seq() != N`, retries `N+2` -> `Persisted`, commits, and delayed
    ///   `N+1` is rejected as `Superseded` so disk retains `A = true`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn superseded_capability_transition_retries_revalidates_and_aborts_on_retry_failure() {
        struct FailInvalidateGuard(std::path::PathBuf);
        impl FailInvalidateGuard {
            fn arm(path: std::path::PathBuf) -> Self {
                let mut guard = super::FAIL_SIDECAR_INVALIDATE_PATHS
                    .lock()
                    .unwrap_or_else(|e| e.into_inner());
                guard
                    .get_or_insert_with(std::collections::HashSet::new)
                    .insert(path.clone());
                Self(path)
            }
        }
        impl Drop for FailInvalidateGuard {
            fn drop(&mut self) {
                let mut guard = super::FAIL_SIDECAR_INVALIDATE_PATHS
                    .lock()
                    .unwrap_or_else(|e| e.into_inner());
                if let Some(set) = guard.as_mut() {
                    set.remove(&self.0);
                }
            }
        }

        const LOAD_OK_MOCK: &str = r#"#!/usr/bin/env python3
import json, sys

for raw in sys.stdin:
    req = json.loads(raw)
    mid = req.get("id")
    method = req.get("method")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
                "agentInfo": {"name": "load-ok-mock", "version": "1.0"},
            },
        }
    elif method == "session/load":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    elif method == "session/new":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {"sessionId": "sess_unused_new"}}
    else:
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#;

        let setup_two_sessions =
            |dir: &tempfile::TempDir, key_a: &str, sid_a: &str, key_b: &str, sid_b: &str| {
                let mapping_path = dir.path().join("thread_map.json");
                let sidecar_path = super::resumable_path_for(&mapping_path);
                std::fs::write(
                    &mapping_path,
                    serde_json::to_string_pretty(&HashMap::from([(key_a, sid_a), (key_b, sid_b)]))
                        .unwrap(),
                )
                .unwrap();
                std::fs::write(
                    &sidecar_path,
                    serde_json::to_string_pretty(&HashMap::from([
                        (
                            key_a,
                            super::PersistedResumabilityEntry {
                                session_id: sid_a.to_string(),
                                resumable: false,
                            },
                        ),
                        (
                            key_b,
                            super::PersistedResumabilityEntry {
                                session_id: sid_b.to_string(),
                                resumable: true,
                            },
                        ),
                    ]))
                    .unwrap(),
                )
                .unwrap();
                (mapping_path, sidecar_path)
            };

        // Interleaving A: `N+1` (stale A = false) writes before `N` -> `N` is
        // `Superseded` -> A retries `N+2` -> `Persisted` -> disk has A = true.
        {
            let dir = tempfile::tempdir().unwrap();
            let key_a = "acp:superseded_a_retry_ok";
            let key_b = "acp:superseded_b_retry_ok";
            let sid_a = "sess_sup_a_1";
            let sid_b = "sess_sup_b_1";
            let (mapping_path, _) = setup_two_sessions(&dir, key_a, sid_a, key_b, sid_b);
            let pool = test_pool_with_custom_agent(&dir, LOAD_OK_MOCK, 2, 60, None);
            let (p, r) = super::SessionPool::load_persisted_state(&mapping_path);
            {
                let mut state = pool.state.write().await;
                state.persisted = p.clone();
                state.persisted_resumable = r;
                state.suspended = p;
            }

            let seq_n = pool.mapping_order.latest_seq() + 1;
            let reached = Arc::new(tokio::sync::Notify::new());
            let (resume_tx, resume_rx) = std::sync::mpsc::channel();
            super::arm_mapping_write_pause(
                mapping_path.clone(),
                seq_n,
                Arc::clone(&reached),
                resume_rx,
            );

            let pool_a = Arc::clone(&pool);
            let task_a =
                tokio::spawn(async move { pool_a.restore_for_config(key_a, &[], None).await });
            wait_notified(&reached, "reached").await;

            // Interleaved Task B captures `N+1` from pre-mutation state (still
            // carrying A = false!) and persists it before A writes `N`.
            let snap_b = {
                let state = pool.state.read().await;
                pool.snapshot_mapping_state(&state)
            };
            assert_eq!(snap_b.0, seq_n + 1);
            assert_eq!(
                pool.try_save_mapping(snap_b).await.unwrap(),
                super::MappingWriteStatus::Persisted
            );

            // Unblock A: `N` gets `Superseded`, so A must retry `N+2` and persist A = true.
            resume_tx.send(()).unwrap();
            task_a
                .await
                .unwrap()
                .expect("superseded transition must retry and succeed");

            assert!(
                pool.mapping_order.latest_seq() >= seq_n + 2,
                "transition must have minted retry snapshot >= N+2"
            );
            assert!(pool.state.read().await.active.contains_key(key_a));
            let (p_after, r_after) = super::SessionPool::load_persisted_state(&mapping_path);
            assert_eq!(p_after.get(key_a).map(String::as_str), Some(sid_a));
            assert_eq!(r_after.get(key_a), Some(&true));
            assert_eq!(p_after.get(key_b).map(String::as_str), Some(sid_b));
            assert_eq!(r_after.get(key_b), Some(&true));
            pool.shutdown().await;
        }

        // Interleaving B: `N` is superseded by `N+1`, and retry `N+2` fails both
        // sidecar write & selective invalidation -> A aborts without mutating state.
        {
            let dir = tempfile::tempdir().unwrap();
            let key_a = "acp:superseded_a_retry_fail";
            let key_b = "acp:superseded_b_retry_fail";
            let sid_a = "sess_sup_a_2";
            let sid_b = "sess_sup_b_2";
            let (mapping_path, sidecar_path) = setup_two_sessions(&dir, key_a, sid_a, key_b, sid_b);
            let pool = test_pool_with_custom_agent(&dir, LOAD_OK_MOCK, 2, 60, None);
            let (p, r) = super::SessionPool::load_persisted_state(&mapping_path);
            {
                let mut state = pool.state.write().await;
                state.persisted = p.clone();
                state.persisted_resumable = r;
                state.suspended = p;
            }

            let seq_n = pool.mapping_order.latest_seq() + 1;
            let reached = Arc::new(tokio::sync::Notify::new());
            let (resume_tx, resume_rx) = std::sync::mpsc::channel();
            super::arm_mapping_write_pause(
                mapping_path.clone(),
                seq_n,
                Arc::clone(&reached),
                resume_rx,
            );

            let pool_a = Arc::clone(&pool);
            let task_a =
                tokio::spawn(async move { pool_a.restore_for_config(key_a, &[], None).await });
            wait_notified(&reached, "reached").await;

            let snap_b = {
                let state = pool.state.read().await;
                pool.snapshot_mapping_state(&state)
            };
            assert_eq!(snap_b.0, seq_n + 1);
            assert_eq!(
                pool.try_save_mapping(snap_b).await.unwrap(),
                super::MappingWriteStatus::Persisted
            );

            // Now force retry `N+2` to fail both primary write and selective invalidation.
            let sidecar_tmp = sidecar_path.with_extension("json.tmp");
            std::fs::create_dir(&sidecar_tmp).unwrap();
            let _fail_invalidate = FailInvalidateGuard::arm(sidecar_path.clone());

            resume_tx.send(()).unwrap();
            let err = task_a
                .await
                .unwrap()
                .expect_err("failed retry after supersession must abort cleanly");
            assert!(
                err.to_string()
                    .contains("Failed to persist updated session resumability state"),
                "unexpected retry failure error: {err}"
            );
            {
                let state = pool.state.read().await;
                assert!(!state.active.contains_key(key_a));
                assert_eq!(state.suspended.get(key_a).map(String::as_str), Some(sid_a));
                assert_eq!(state.persisted_resumable.get(key_a), Some(&false));
            }
            let (_, r_disk) = super::SessionPool::load_persisted_state(&mapping_path);
            assert_eq!(
                r_disk.get(key_a),
                Some(&false),
                "aborted false->true transition must NEVER leave A = true on disk"
            );
            assert_eq!(
                r_disk.get(key_b),
                Some(&true),
                "unrelated Session B must remain intact on disk"
            );
            drop(_fail_invalidate);
            std::fs::remove_dir(&sidecar_tmp).unwrap();
            pool.shutdown().await;
        }

        // Interleaving C: `mapping_persist_mu` serializes concurrent pool mapping
        // writers so a concurrent `reset_session(key_b)` cannot interleave `N+1`
        // (carrying A's stale `false` flag) between A's validation, persistence,
        // and commit; once A commits `A = true`, B resets cleanly while A stays `true`.
        {
            let dir = tempfile::tempdir().unwrap();
            let key_a = "acp:serialized_a_transition";
            let key_b = "acp:serialized_b_reset";
            let sid_a = "sess_ser_a_3";
            let sid_b = "sess_ser_b_3";
            let (mapping_path, _) = setup_two_sessions(&dir, key_a, sid_a, key_b, sid_b);
            let pool = test_pool_with_custom_agent(&dir, LOAD_OK_MOCK, 2, 60, None);
            let (p, r) = super::SessionPool::load_persisted_state(&mapping_path);
            {
                let mut state = pool.state.write().await;
                state.persisted = p.clone();
                state.persisted_resumable = r;
                state.suspended = p;
            }

            let seq_n = pool.mapping_order.latest_seq() + 1;
            let reached = Arc::new(tokio::sync::Notify::new());
            let (resume_tx, resume_rx) = std::sync::mpsc::channel();
            super::arm_mapping_write_pause(
                mapping_path.clone(),
                seq_n,
                Arc::clone(&reached),
                resume_rx,
            );

            let pool_a = Arc::clone(&pool);
            let task_a =
                tokio::spawn(async move { pool_a.restore_for_config(key_a, &[], None).await });
            wait_notified(&reached, "reached").await;

            // Spawn a concurrent real pool mapping writer (`reset_session(key_b)`):
            // it must block on `mapping_persist_mu` and cannot mint `N+1` with A's
            // stale `false` flag while A holds `mapping_persist_mu`.
            let pool_b = Arc::clone(&pool);
            let task_b = tokio::spawn(async move { pool_b.reset_session(key_b).await });
            tokio::time::sleep(std::time::Duration::from_millis(30)).await;
            assert!(
                !task_b.is_finished(),
                "concurrent mapping writer must wait for mapping_persist_mu"
            );
            assert_eq!(
                pool.mapping_order.latest_seq(),
                seq_n,
                "concurrent writer must not mint N+1 while A holds mapping_persist_mu"
            );

            resume_tx.send(()).unwrap();
            task_a
                .await
                .unwrap()
                .expect("serialized transition must persist and commit cleanly");
            let _ = task_b.await.unwrap();

            let (p_after, r_after) = super::SessionPool::load_persisted_state(&mapping_path);
            assert_eq!(p_after.get(key_a).map(String::as_str), Some(sid_a));
            assert_eq!(r_after.get(key_a), Some(&true));
            assert_eq!(p_after.get(key_b), None);
            assert_eq!(r_after.get(key_b), None);
            pool.shutdown().await;
        }
    }

    /// Reproduces Important #2 (R13): if `reset_session(key)` runs while
    /// `get_or_restore` / `restore_for_config` is outside `self.state` running
    /// `session/load` on `"saved-audit"`, commit validation observes the
    /// incremented `reset_epochs[key]`, aborts cleanly with `Err`, does NOT
    /// install `new_conn` into `state.active`, and leaves `thread_map.json`
    /// wiped (zero resurrection) while preserving unrelated sessions.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn concurrent_reset_session_during_restore_aborts_without_resurrecting_sid() {
        const PAUSED_LOAD_MOCK: &str = r#"#!/usr/bin/env python3
import json, os, sys, time
from pathlib import Path

started_path = Path(os.environ["LOAD_STARTED_PATH"])
release_path = Path(os.environ["LOAD_RELEASE_PATH"])

for raw in sys.stdin:
    req = json.loads(raw)
    mid = req.get("id")
    method = req.get("method")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
                "agentInfo": {"name": "paused-load-mock", "version": "1.0"},
            },
        }
    elif method == "session/load":
        started_path.write_text(req["params"]["sessionId"])
        deadline = time.time() + 10.0
        while not release_path.exists() and time.time() < deadline:
            time.sleep(0.01)
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    elif method == "session/new":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {"sessionId": "sess_unused"}}
    else:
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#;

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let key = "acp:reset_during_restore";
        let other_key = "acp:unrelated_kept";
        let saved_sid = "saved-audit".to_string();
        let other_sid = "saved-other".to_string();
        std::fs::write(
            &mapping_path,
            serde_json::to_string_pretty(&HashMap::from([
                (key, &saved_sid),
                (other_key, &other_sid),
            ]))
            .unwrap(),
        )
        .unwrap();
        std::fs::write(
            &sidecar_path,
            serde_json::to_string_pretty(&HashMap::from([
                (
                    key,
                    super::PersistedResumabilityEntry {
                        session_id: saved_sid.clone(),
                        resumable: true,
                    },
                ),
                (
                    other_key,
                    super::PersistedResumabilityEntry {
                        session_id: other_sid.clone(),
                        resumable: true,
                    },
                ),
            ]))
            .unwrap(),
        )
        .unwrap();

        let started_path = dir.path().join("load_started");
        let release_path = dir.path().join("load_release");
        let mut pool = test_pool_with_custom_agent(&dir, PAUSED_LOAD_MOCK, 2, 60, None);
        {
            let env = &mut Arc::get_mut(&mut pool).unwrap().config.env;
            env.insert(
                "LOAD_STARTED_PATH".into(),
                started_path.to_string_lossy().into_owned(),
            );
            env.insert(
                "LOAD_RELEASE_PATH".into(),
                release_path.to_string_lossy().into_owned(),
            );
        }
        let (p, r) = super::SessionPool::load_persisted_state(&mapping_path);
        {
            let mut state = pool.state.write().await;
            state.persisted = p.clone();
            state.persisted_resumable = r;
            state.suspended = p;
        }

        let pool_restore = Arc::clone(&pool);
        let restore_task =
            tokio::spawn(async move { pool_restore.restore_for_config(key, &[], None).await });

        // Wait until `session/load("saved-audit")` is in flight outside `self.state`.
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while !started_path.exists() {
            assert!(
                std::time::Instant::now() < deadline,
                "session/load did not start in time"
            );
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        assert_eq!(std::fs::read_to_string(&started_path).unwrap(), saved_sid);

        // Reset the session while `restore_for_config` is mid-`session/load`.
        let _ = pool.reset_session(key).await;
        assert_eq!(pool.state.read().await.reset_epoch(key), 1);
        assert_eq!(
            super::SessionPool::load_mapping(&mapping_path).get(key),
            None
        );

        // Release `session/load`: commit validation must abort without resurrecting `"saved-audit"`.
        std::fs::write(&release_path, "go").unwrap();
        let err = restore_task
            .await
            .unwrap()
            .expect_err("restore must abort when reset_session invalidated its origin");
        assert!(
            err.to_string()
                .contains("Session reset while restore was in flight"),
            "unexpected error: {err}"
        );

        {
            let state = pool.state.read().await;
            assert!(
                !state.active.contains_key(key),
                "reset session must not be installed into state.active"
            );
            assert!(
                !state.persisted.contains_key(key),
                "reset session must not be resurrected in state.persisted"
            );
            assert!(
                !state.suspended.contains_key(key),
                "reset session must not be resurrected in state.suspended"
            );
        }
        let (p_disk, r_disk) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(
            p_disk.get(key),
            None,
            "thread_map.json must stay wiped after concurrent reset"
        );
        assert_eq!(r_disk.get(key), None);
        assert_eq!(p_disk.get(other_key), Some(&other_sid));
        assert_eq!(r_disk.get(other_key), Some(&true));

        pool.shutdown().await;
    }

    /// Reproduces Important #1 (R14): if `reset_session(key)` runs while
    /// `shutdown()` is between connection inspection and acquiring
    /// `mapping_persist_mu`, `shutdown()` must revalidate handle identity and
    /// `reset_epoch` and NOT reinsert the deleted SID into `suspended` or
    /// `thread_map.json`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn shutdown_revalidates_handle_and_reset_epoch_before_persisting() {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key = "acp:shutdown_reset_race";
        let other_key = "acp:shutdown_other_kept";

        let g1 = pool.acquire_session(key, None, &[], None).await.unwrap();
        let g2 = pool
            .acquire_session(other_key, None, &[], None)
            .await
            .unwrap();
        let other_sid = pool
            .with_leased_connection(&g2, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(g1);
        drop(g2);

        let reached = Arc::new(tokio::sync::Notify::new());
        let resume = Arc::new(tokio::sync::Notify::new());
        super::arm_pause(
            &super::SHUTDOWN_BEFORE_PERSIST_PAUSE,
            key,
            Arc::clone(&reached),
            Arc::clone(&resume),
        );

        let pool_shut = Arc::clone(&pool);
        let shut_task = tokio::spawn(async move { pool_shut.shutdown().await });
        wait_notified(&reached, "reached").await;

        // Reset `key` after `shutdown()` inspected its connection but before
        // `shutdown()` acquires `mapping_persist_mu` + `state.write()`.
        pool.reset_session(key).await.unwrap();
        assert_eq!(pool.state.read().await.reset_epoch(key), 1);

        resume.notify_one();
        shut_task.await.unwrap();

        {
            let state = pool.state.read().await;
            assert!(
                !state.suspended.contains_key(key),
                "shutdown must not reinsert reset session into suspended"
            );
            assert!(
                !state.persisted.contains_key(key),
                "shutdown must not reinsert reset session into persisted"
            );
            assert_eq!(state.suspended.get(other_key), Some(&other_sid));
        }
        let (p_disk, r_disk) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(
            p_disk.get(key),
            None,
            "shutdown must keep reset session deleted from thread_map.json"
        );
        assert_eq!(r_disk.get(key), None);
        assert_eq!(p_disk.get(other_key), Some(&other_sid));
        assert_eq!(r_disk.get(other_key), Some(&true));
    }

    /// Reproduces Important #2 (R14): if a caller running a `false -> true`
    /// capability transition (`restore_for_config`) is cancelled/dropped while
    /// `write_mapping_snapshot` is paused before writing disk, the cancelled
    /// `spawn_blocking` task must NOT publish `A = true` to disk and must
    /// release `mapping_persist_mu` cleanly.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cancelled_capability_transition_never_publishes_provisional_disk_flag() {
        const LOAD_OK_MOCK: &str = r#"#!/usr/bin/env python3
import json, sys

for raw in sys.stdin:
    req = json.loads(raw)
    mid = req.get("id")
    method = req.get("method")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
                "agentInfo": {"name": "cancel-safe-mock", "version": "1.0"},
            },
        }
    elif method == "session/load":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    else:
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#;

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let key_a = "acp:cancel_cap_a";
        let key_b = "acp:cancel_cap_b";
        let sid_a = "sess_cancel_a_1".to_string();
        let sid_b = "sess_cancel_b_1".to_string();
        std::fs::write(
            &mapping_path,
            serde_json::to_string_pretty(&HashMap::from([(key_a, &sid_a), (key_b, &sid_b)]))
                .unwrap(),
        )
        .unwrap();
        std::fs::write(
            &sidecar_path,
            serde_json::to_string_pretty(&HashMap::from([
                (
                    key_a,
                    super::PersistedResumabilityEntry {
                        session_id: sid_a.clone(),
                        resumable: false,
                    },
                ),
                (
                    key_b,
                    super::PersistedResumabilityEntry {
                        session_id: sid_b.clone(),
                        resumable: true,
                    },
                ),
            ]))
            .unwrap(),
        )
        .unwrap();

        let pool = test_pool_with_custom_agent(&dir, LOAD_OK_MOCK, 2, 60, None);
        let (p, r) = super::SessionPool::load_persisted_state(&mapping_path);
        {
            let mut state = pool.state.write().await;
            state.persisted = p.clone();
            state.persisted_resumable = r;
            state.suspended = p;
        }

        let seq_n = pool.mapping_order.latest_seq() + 1;
        let reached = Arc::new(tokio::sync::Notify::new());
        let (resume_tx, resume_rx) = std::sync::mpsc::channel();
        super::arm_mapping_write_pause(
            mapping_path.clone(),
            seq_n,
            Arc::clone(&reached),
            resume_rx,
        );

        let pool_a = Arc::clone(&pool);
        let restore_task =
            tokio::spawn(async move { pool_a.restore_for_config(key_a, &[], None).await });
        wait_notified(&reached, "reached").await;

        // Abort the caller future while `spawn_blocking` is paused before disk write.
        restore_task.abort();
        let join_err = restore_task.await.unwrap_err();
        assert!(join_err.is_cancelled());

        // Resume `spawn_blocking` and wait for the shielded worker to release `mapping_persist_mu`.
        resume_tx.send(()).unwrap();
        let guard = tokio::time::timeout(
            std::time::Duration::from_secs(2),
            pool.mapping_persist_mu.lock(),
        )
        .await
        .expect("mapping_persist_mu must be released cleanly after caller cancellation");
        drop(guard);

        {
            let state = pool.state.read().await;
            assert!(!state.active.contains_key(key_a));
            assert_eq!(state.persisted_resumable.get(key_a), Some(&false));
        }
        let (p_disk, r_disk) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(p_disk.get(key_a), Some(&sid_a));
        assert_eq!(
            r_disk.get(key_a),
            Some(&false),
            "cancelled restore must NEVER publish provisional resumable:true on disk"
        );
        assert_eq!(p_disk.get(key_b), Some(&sid_b));
        assert_eq!(r_disk.get(key_b), Some(&true));

        pool.shutdown().await;
    }

    /// Reproduces Important #3 (R14): when `suspend_session_with_guard`
    /// validates and pre-persists a `true -> false` capability transition and
    /// another task then locks `handle` before `state.write()`, the suspend
    /// must commit the EXACT validated `(sid, resumable)` so `in_memory == on_disk`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn suspend_session_with_guard_preserves_validated_capability_under_handle_lock_contention(
    ) {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key = "acp:suspend_lock_contention";

        let g = pool.acquire_session(key, None, &[], None).await.unwrap();
        let handle = g.conn_handle().cloned().unwrap();
        pool.with_leased_connection(&g, |conn| {
            Box::pin(async move {
                conn.supports_load_session = false;
                Ok(())
            })
        })
        .await
        .unwrap();

        let seq_n = pool.mapping_order.latest_seq() + 1;
        let reached = Arc::new(tokio::sync::Notify::new());
        let (resume_tx, resume_rx) = std::sync::mpsc::channel();
        super::arm_mapping_write_pause(
            mapping_path.clone(),
            seq_n,
            Arc::clone(&reached),
            resume_rx,
        );

        let pool_s = Arc::clone(&pool);
        let suspend_task =
            tokio::spawn(async move { pool_s.suspend_session_with_guard(key, Some(g)).await });
        wait_notified(&reached, "reached").await;

        // Hold `handle.lock()` across the post-persist `state.write()` commit
        // so any second `try_lock()` would fail with `Err(_)`.
        let held_conn_lock = handle.lock().await;
        resume_tx.send(()).unwrap();

        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
        while !pool.state.read().await.suspended.contains_key(key) {
            assert!(
                std::time::Instant::now() < deadline,
                "suspend did not commit while handle lock was held"
            );
            tokio::time::sleep(std::time::Duration::from_millis(5)).await;
        }
        drop(held_conn_lock);
        drop(handle);

        suspend_task
            .await
            .unwrap()
            .expect("suspend_session_with_guard must succeed");

        let in_memory = pool
            .state
            .read()
            .await
            .persisted_resumable
            .get(key)
            .copied();
        let (_, r_disk) = super::SessionPool::load_persisted_state(&mapping_path);
        let on_disk = r_disk.get(key).copied();
        assert_eq!(in_memory, Some(false));
        assert_eq!(
            on_disk,
            Some(false),
            "in_memory and on_disk resumability must match under handle lock contention"
        );

        pool.shutdown().await;
    }

    /// Reproduces Important #4 (R14): when Session A holds `mapping_persist_mu`
    /// during a paused mapping disk write, Session B calling `reserve_admission`
    /// with a free pool slot must proceed immediately without blocking on
    /// Session A's disk I/O.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn non_evicting_reserve_admission_does_not_block_on_paused_mapping_write() {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key_a = "acp:paused_writer_a";
        let key_b = "acp:free_slot_b";

        let seq_n = pool.mapping_order.latest_seq() + 1;
        let reached = Arc::new(tokio::sync::Notify::new());
        let (resume_tx, resume_rx) = std::sync::mpsc::channel();
        super::arm_mapping_write_pause(
            mapping_path.clone(),
            seq_n,
            Arc::clone(&reached),
            resume_rx,
        );

        // Park Session A inside `reset_session` holding `mapping_persist_mu` across disk write.
        let pool_a = Arc::clone(&pool);
        let task_a = tokio::spawn(async move { pool_a.reset_session(key_a).await });
        wait_notified(&reached, "reached").await;

        // Session B has a free pool slot (`max_sessions = 2`) and must acquire
        // its admission permit immediately without blocking on `mapping_persist_mu`.
        let permit = tokio::time::timeout(
            std::time::Duration::from_secs(1),
            pool.reserve_admission(key_b, None, 0),
        )
        .await
        .expect("non-evicting reserve_admission must not stall on another session's mapping write")
        .expect("free pool slot must be granted");
        drop(permit);

        resume_tx.send(()).unwrap();
        let _ = task_a.await.unwrap();
        pool.shutdown().await;
    }

    /// Reproduces Important #1 (R15): cancelling a `false -> true` capability
    /// transition *after* the shielded staging worker calls `reply_tx.send(...)`
    /// and *before* the caller consumes `reply_rx` must leave `thread_map.json`
    /// and `thread_resumable.json` untouched (`on_disk == in_memory == false`),
    /// clean up all `.tmp` staging files via `StagedTransitionGuard::drop`, and
    /// release `mapping_persist_mu`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cancelling_after_stage_reply_sent_before_consume_leaves_disk_untouched_and_cleans_tmp()
    {
        const LOAD_OK_MOCK: &str = r#"#!/usr/bin/env python3
import json, sys

for raw in sys.stdin:
    req = json.loads(raw)
    mid = req.get("id")
    method = req.get("method")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
                "agentInfo": {"name": "stage-cancel-mock", "version": "1.0"},
            },
        }
    elif method == "session/load":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    else:
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#;

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let map_tmp = mapping_path.with_extension("json.tmp");
        let sidecar_tmp = sidecar_path.with_extension("json.tmp");
        let key_a = "acp:stage_cancel_a";
        let key_b = "acp:stage_cancel_b";
        let sid_a = "sess_stage_cancel_a".to_string();
        let sid_b = "sess_stage_cancel_b".to_string();
        std::fs::write(
            &mapping_path,
            serde_json::to_string_pretty(&HashMap::from([(key_a, &sid_a), (key_b, &sid_b)]))
                .unwrap(),
        )
        .unwrap();
        std::fs::write(
            &sidecar_path,
            serde_json::to_string_pretty(&HashMap::from([
                (
                    key_a,
                    super::PersistedResumabilityEntry {
                        session_id: sid_a.clone(),
                        resumable: false,
                    },
                ),
                (
                    key_b,
                    super::PersistedResumabilityEntry {
                        session_id: sid_b.clone(),
                        resumable: true,
                    },
                ),
            ]))
            .unwrap(),
        )
        .unwrap();

        let pool = test_pool_with_custom_agent(&dir, LOAD_OK_MOCK, 2, 60, None);
        let (p, r) = super::SessionPool::load_persisted_state(&mapping_path);
        {
            let mut state = pool.state.write().await;
            state.persisted = p.clone();
            state.persisted_resumable = r;
            state.suspended = p;
        }

        let reached = Arc::new(tokio::sync::Notify::new());
        let resume = Arc::new(tokio::sync::Notify::new());
        super::arm_stage_consume_pause(
            mapping_path.clone(),
            Arc::clone(&reached),
            Arc::clone(&resume),
        );

        let pool_a = Arc::clone(&pool);
        let restore_task =
            tokio::spawn(async move { pool_a.restore_for_config(key_a, &[], None).await });
        wait_notified(&reached, "reached").await;

        // Staging finished and `StagedTransitionGuard` is sitting unconsumed in `reply_rx`.
        // Since `thread_map.json` already matches disk, only the sidecar `.tmp` is staged.
        assert!(
            !map_tmp.exists() && sidecar_tmp.exists(),
            "single-rename fast path must stage only sidecar .tmp when thread_map.json matches"
        );
        let (_, r_mid) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(
            r_mid.get(key_a),
            Some(&false),
            "live thread_resumable.json must stay untouched before synchronous commit"
        );

        // Cancel caller before consuming `reply_rx`.
        restore_task.abort();
        let join_err = restore_task.await.unwrap_err();
        assert!(join_err.is_cancelled());

        let guard = tokio::time::timeout(
            std::time::Duration::from_secs(2),
            pool.mapping_persist_mu.lock(),
        )
        .await
        .expect("mapping_persist_mu must be released when unconsumed StagedTransitionGuard drops");
        drop(guard);

        assert!(
            !map_tmp.exists() && !sidecar_tmp.exists(),
            "dropping unconsumed StagedTransitionGuard must clean up staged .tmp files"
        );
        {
            let state = pool.state.read().await;
            assert!(!state.active.contains_key(key_a));
            assert_eq!(state.persisted_resumable.get(key_a), Some(&false));
        }
        let (p_disk, r_disk) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(p_disk.get(key_a), Some(&sid_a));
        assert_eq!(r_disk.get(key_a), Some(&false));
        assert_eq!(p_disk.get(key_b), Some(&sid_b));
        assert_eq!(r_disk.get(key_b), Some(&true));

        pool.shutdown().await;
    }

    /// Reproduces Important #2 (R15): `EISDIR` during Phase 1 staging or Phase 2
    /// synchronous commit must never leave a provisional `resumable: true` on
    /// disk while in-memory remains `false`, must clean up `.tmp` staging files,
    /// and must release `mapping_persist_mu`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn capability_transition_eisdir_aborts_cleanly_leaving_disk_and_memory_consistent() {
        const LOAD_OK_MOCK: &str = r#"#!/usr/bin/env python3
import json, sys

for raw in sys.stdin:
    req = json.loads(raw)
    mid = req.get("id")
    method = req.get("method")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
                "agentInfo": {"name": "eisdir-stage-mock", "version": "1.0"},
            },
        }
    elif method == "session/load":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    else:
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#;

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let map_tmp = mapping_path.with_extension("json.tmp");
        let sidecar_tmp = sidecar_path.with_extension("json.tmp");
        let key_a = "acp:eisdir_cap_a";
        let key_b = "acp:eisdir_cap_b";
        let sid_a = "sess_eisdir_a".to_string();
        let sid_b = "sess_eisdir_b".to_string();
        std::fs::write(
            &mapping_path,
            serde_json::to_string_pretty(&HashMap::from([(key_a, &sid_a), (key_b, &sid_b)]))
                .unwrap(),
        )
        .unwrap();
        std::fs::write(
            &sidecar_path,
            serde_json::to_string_pretty(&HashMap::from([
                (
                    key_a,
                    super::PersistedResumabilityEntry {
                        session_id: sid_a.clone(),
                        resumable: false,
                    },
                ),
                (
                    key_b,
                    super::PersistedResumabilityEntry {
                        session_id: sid_b.clone(),
                        resumable: true,
                    },
                ),
            ]))
            .unwrap(),
        )
        .unwrap();

        let pool = test_pool_with_custom_agent(&dir, LOAD_OK_MOCK, 2, 60, None);
        let (p, r) = super::SessionPool::load_persisted_state(&mapping_path);
        {
            let mut state = pool.state.write().await;
            state.persisted = p.clone();
            state.persisted_resumable = r;
            state.suspended = p;
        }

        // Case 1: Phase 1 staging hits EISDIR on `thread_resumable.json.tmp` and
        // selective invalidation fails -> live sidecar stays `false`, `.tmp` map
        // file is removed, and `mapping_persist_mu` is released.
        std::fs::create_dir(&sidecar_tmp).unwrap();
        super::FAIL_SIDECAR_INVALIDATE_PATHS
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get_or_insert_with(std::collections::HashSet::new)
            .insert(sidecar_path.clone());
        let err1 = pool
            .restore_for_config(key_a, &[], None)
            .await
            .expect_err("Phase 1 EISDIR must abort restore");
        assert!(
            err1.to_string()
                .contains("Failed to persist updated session resumability state"),
            "unexpected error: {err1}"
        );
        super::FAIL_SIDECAR_INVALIDATE_PATHS
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_mut()
            .map(|s| s.remove(&sidecar_path));
        std::fs::remove_dir(&sidecar_tmp).unwrap();

        assert!(
            !map_tmp.exists(),
            "Phase 1 error must remove staged thread_map.json.tmp"
        );
        {
            let guard = tokio::time::timeout(
                std::time::Duration::from_secs(2),
                pool.mapping_persist_mu.lock(),
            )
            .await
            .expect("mapping_persist_mu must be released after Phase 1 EISDIR");
            drop(guard);
            let state = pool.state.read().await;
            assert!(!state.active.contains_key(key_a));
            assert_eq!(state.persisted_resumable.get(key_a), Some(&false));
        }
        let (p_disk, r_disk) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(p_disk.get(key_a), Some(&sid_a));
        assert_eq!(r_disk.get(key_a), Some(&false));
        assert_eq!(r_disk.get(key_b), Some(&true));

        // Case 2: Phase 1 succeeds, then target `thread_resumable.json` becomes a
        // directory before Phase 2 synchronous `rename(2)` commit -> commit fails
        // with EISDIR without mutating `PoolState` and cleans up `.tmp` files.
        let reached = Arc::new(tokio::sync::Notify::new());
        let resume = Arc::new(tokio::sync::Notify::new());
        super::arm_stage_consume_pause(
            mapping_path.clone(),
            Arc::clone(&reached),
            Arc::clone(&resume),
        );

        let pool_a = Arc::clone(&pool);
        let restore_task =
            tokio::spawn(async move { pool_a.restore_for_config(key_a, &[], None).await });
        wait_notified(&reached, "reached").await;

        std::fs::remove_file(&sidecar_path).unwrap();
        std::fs::create_dir(&sidecar_path).unwrap();
        resume.notify_one();

        let err2 = restore_task
            .await
            .unwrap()
            .expect_err("Phase 2 EISDIR on thread_resumable.json must abort commit");
        assert!(
            err2.to_string()
                .contains("Failed to commit updated session resumability state"),
            "unexpected error: {err2}"
        );
        assert!(
            !map_tmp.exists() && !sidecar_tmp.exists(),
            "Phase 2 EISDIR must clean up staged .tmp files"
        );
        {
            let guard = tokio::time::timeout(
                std::time::Duration::from_secs(2),
                pool.mapping_persist_mu.lock(),
            )
            .await
            .expect("mapping_persist_mu must be released after Phase 2 EISDIR");
            drop(guard);
            let state = pool.state.read().await;
            assert!(!state.active.contains_key(key_a));
            assert_eq!(state.persisted_resumable.get(key_a), Some(&false));
        }

        std::fs::remove_dir(&sidecar_path).unwrap();
        pool.shutdown().await;
    }

    /// Reproduces the ordinary-write shielding gap (R15): cancelling an ordinary
    /// `reset_session` mapping write while its `spawn_blocking` write is paused
    /// must keep `mapping_persist_mu` held inside the shielded worker until the
    /// disk write finishes, then release the lock cleanly.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cancelling_ordinary_reset_mapping_write_keeps_persist_lock_until_disk_write_finishes()
    {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key_a = "acp:shielded_reset_a";
        let key_b = "acp:shielded_reset_b";

        let ga = pool.acquire_session(key_a, None, &[], None).await.unwrap();
        let gb = pool.acquire_session(key_b, None, &[], None).await.unwrap();
        let sid_b = pool
            .with_leased_connection(&gb, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(ga);
        drop(gb);

        let seq_n = pool.mapping_order.latest_seq() + 1;
        let reached = Arc::new(tokio::sync::Notify::new());
        let (resume_tx, resume_rx) = std::sync::mpsc::channel();
        super::arm_mapping_write_pause(
            mapping_path.clone(),
            seq_n,
            Arc::clone(&reached),
            resume_rx,
        );

        let pool_a = Arc::clone(&pool);
        let reset_task = tokio::spawn(async move { pool_a.reset_session(key_a).await });
        wait_notified(&reached, "reached").await;

        // Abort the caller while `save_mapping_owned`'s shielded worker is in `spawn_blocking`.
        reset_task.abort();
        let join_err = reset_task.await.unwrap_err();
        assert!(join_err.is_cancelled());

        // `mapping_persist_mu` MUST still be held until the blocking write finishes.
        assert!(
            pool.mapping_persist_mu.try_lock().is_err(),
            "mapping_persist_mu must stay held while shielded ordinary mapping write is in flight"
        );

        resume_tx.send(()).unwrap();
        let guard = tokio::time::timeout(
            std::time::Duration::from_secs(2),
            pool.mapping_persist_mu.lock(),
        )
        .await
        .expect("mapping_persist_mu must be released once shielded ordinary write completes");
        drop(guard);

        let (p_disk, r_disk) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(
            p_disk.get(key_a),
            None,
            "reset session must be removed from thread_map.json once shielded write completes"
        );
        assert_eq!(r_disk.get(key_a), None);
        assert_eq!(p_disk.get(key_b), Some(&sid_b));
        assert_eq!(r_disk.get(key_b), Some(&true));

        pool.shutdown().await;
    }

    /// Reproduces Important #1 (R16, part 1): when a same-SID capability
    /// transition runs and `thread_map.json` already matches disk, Phase 1
    /// stages ONLY `thread_resumable.json.tmp` and Phase 2 performs a single
    /// atomic `rename(2)` of the sidecar — leaving `thread_map.json`'s inode
    /// untouched on both `EISDIR` abort and successful commit.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn same_sid_transition_with_unchanged_map_uses_single_sidecar_rename() {
        use std::os::unix::fs::MetadataExt;

        const LOAD_OK_MOCK: &str = r#"#!/usr/bin/env python3
import json, sys

for raw in sys.stdin:
    req = json.loads(raw)
    mid = req.get("id")
    method = req.get("method")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
                "agentInfo": {"name": "single-rename-mock", "version": "1.0"},
            },
        }
    elif method == "session/load":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    else:
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#;

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let map_tmp = mapping_path.with_extension("json.tmp");
        let sidecar_tmp = sidecar_path.with_extension("json.tmp");
        let key_a = "acp:single_rename_a";
        let key_b = "acp:single_rename_b";
        let sid_a = "sess_single_a".to_string();
        let sid_b = "sess_single_b".to_string();
        let initial_map_bytes =
            serde_json::to_string_pretty(&HashMap::from([(key_a, &sid_a), (key_b, &sid_b)]))
                .unwrap();
        let initial_sidecar_bytes = serde_json::to_string_pretty(&HashMap::from([
            (
                key_a,
                super::PersistedResumabilityEntry {
                    session_id: sid_a.clone(),
                    resumable: false,
                },
            ),
            (
                key_b,
                super::PersistedResumabilityEntry {
                    session_id: sid_b.clone(),
                    resumable: true,
                },
            ),
        ]))
        .unwrap();
        std::fs::write(&mapping_path, &initial_map_bytes).unwrap();
        std::fs::write(&sidecar_path, &initial_sidecar_bytes).unwrap();
        let orig_map_ino = std::fs::metadata(&mapping_path).unwrap().ino();

        let pool = test_pool_with_custom_agent(&dir, LOAD_OK_MOCK, 2, 60, None);
        let (p, r) = super::SessionPool::load_persisted_state(&mapping_path);
        {
            let mut state = pool.state.write().await;
            state.persisted = p.clone();
            state.persisted_resumable = r;
            state.suspended = p;
        }

        // Pause after Phase 1 staging: verify `thread_map.json.tmp` was NOT created,
        // then turn `thread_resumable.json` into a directory to trigger `EISDIR`.
        let reached = Arc::new(tokio::sync::Notify::new());
        let resume = Arc::new(tokio::sync::Notify::new());
        super::arm_stage_consume_pause(
            mapping_path.clone(),
            Arc::clone(&reached),
            Arc::clone(&resume),
        );

        let pool_a = Arc::clone(&pool);
        let restore_task =
            tokio::spawn(async move { pool_a.restore_for_config(key_a, &[], None).await });
        wait_notified(&reached, "reached").await;

        assert!(!map_tmp.exists());
        assert!(sidecar_tmp.exists());
        std::fs::remove_file(&sidecar_path).unwrap();
        std::fs::create_dir(&sidecar_path).unwrap();
        resume.notify_one();

        let err = restore_task
            .await
            .unwrap()
            .expect_err("EISDIR on sidecar_dst must abort commit");
        assert!(err
            .to_string()
            .contains("Failed to commit updated session resumability state"));
        assert_eq!(
            std::fs::metadata(&mapping_path).unwrap().ino(),
            orig_map_ino,
            "thread_map.json inode must stay untouched on EISDIR abort"
        );
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            initial_map_bytes
        );
        assert!(!sidecar_tmp.exists());
        assert_eq!(*pool.mapping_order.written.lock().unwrap(), 0);
        {
            let state = pool.state.read().await;
            assert!(!state.active.contains_key(key_a));
            assert_eq!(state.persisted_resumable.get(key_a), Some(&false));
        }

        // Restore sidecar file and run a succeeding commit: `thread_map.json`
        // inode must STILL remain untouched (single atomic sidecar rename).
        std::fs::remove_dir(&sidecar_path).unwrap();
        std::fs::write(&sidecar_path, &initial_sidecar_bytes).unwrap();
        pool.restore_for_config(key_a, &[], None).await.unwrap();

        assert_eq!(
            std::fs::metadata(&mapping_path).unwrap().ino(),
            orig_map_ino,
            "single-rename commit must not replace unchanged thread_map.json"
        );
        let (_, r_disk) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(r_disk.get(key_a), Some(&true));
        assert_eq!(r_disk.get(key_b), Some(&true));

        pool.shutdown().await;
    }

    /// Reproduces Important #1 (R16, part 2): when a capability transition must
    /// update BOTH `thread_map.json` and `thread_resumable.json` and the second
    /// `rename(sidecar_src, sidecar_dst)` fails (`ENOENT` or `EISDIR`) *after*
    /// `thread_map.json` has already been replaced, `StagedTransitionGuard::commit()`
    /// must roll `thread_map.json` back to its exact pre-commit state (or absent
    /// if no file existed before), leave `*written == 0` and `PoolState`
    /// unchanged, clean up all temp files, and release `mapping_persist_mu`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn dual_file_transition_rolls_back_thread_map_when_second_rename_fails() {
        const LOAD_OK_MOCK: &str = r#"#!/usr/bin/env python3
import json, sys

for raw in sys.stdin:
    req = json.loads(raw)
    mid = req.get("id")
    method = req.get("method")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
                "agentInfo": {"name": "dual-rollback-mock", "version": "1.0"},
            },
        }
    elif method == "session/load":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    else:
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#;

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let key_a = "acp:dual_rb_a";
        let key_b = "acp:dual_rb_b";
        let sid_a = "sess_dual_rb_a".to_string();
        let sid_b = "sess_dual_rb_b".to_string();

        // Disk `thread_map.json` intentionally differs from in-memory `persisted`
        // (only `key_b` on disk, while in-memory has both `key_a` and `key_b`)
        // so `stage_mapping_snapshot_cancellable` stages BOTH files.
        let prev_map_bytes =
            serde_json::to_string_pretty(&HashMap::from([(key_b, &sid_b)])).unwrap();
        let prev_sidecar_bytes = serde_json::to_string_pretty(&HashMap::from([
            (
                key_a,
                super::PersistedResumabilityEntry {
                    session_id: sid_a.clone(),
                    resumable: false,
                },
            ),
            (
                key_b,
                super::PersistedResumabilityEntry {
                    session_id: sid_b.clone(),
                    resumable: true,
                },
            ),
        ]))
        .unwrap();
        std::fs::write(&mapping_path, &prev_map_bytes).unwrap();
        std::fs::write(&sidecar_path, &prev_sidecar_bytes).unwrap();

        let pool = test_pool_with_custom_agent(&dir, LOAD_OK_MOCK, 2, 60, None);
        {
            let mut state = pool.state.write().await;
            state.persisted.insert(key_a.to_string(), sid_a.clone());
            state.persisted.insert(key_b.to_string(), sid_b.clone());
            state.persisted_resumable.insert(key_a.to_string(), false);
            state.persisted_resumable.insert(key_b.to_string(), true);
            state.suspended.insert(key_a.to_string(), sid_a.clone());
            state.suspended.insert(key_b.to_string(), sid_b.clone());
        }

        // Case 1: Second rename fails with `ENOENT` right after `map_src -> map_dst` succeeds.
        super::arm_commit_after_map_rename_hook(
            mapping_path.clone(),
            Box::new(|sidecar_src, _sidecar_dst| {
                let _ = std::fs::remove_file(sidecar_src);
            }),
        );
        let err_enoent = pool
            .restore_for_config(key_a, &[], None)
            .await
            .expect_err("ENOENT on second rename must abort commit");
        assert!(err_enoent
            .to_string()
            .contains("Failed to commit updated session resumability state"));
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            prev_map_bytes,
            "thread_map.json must roll back to exact pre-commit contents after ENOENT"
        );
        assert_eq!(
            std::fs::read_to_string(&sidecar_path).unwrap(),
            prev_sidecar_bytes
        );
        assert_eq!(*pool.mapping_order.written.lock().unwrap(), 0);
        {
            let guard = tokio::time::timeout(
                std::time::Duration::from_secs(2),
                pool.mapping_persist_mu.lock(),
            )
            .await
            .expect("mapping_persist_mu must be released after ENOENT rollback");
            drop(guard);
            let state = pool.state.read().await;
            assert!(!state.active.contains_key(key_a));
            assert_eq!(state.persisted_resumable.get(key_a), Some(&false));
        }
        assert!(
            std::fs::read_dir(dir.path())
                .unwrap()
                .filter_map(|e| e.ok())
                .all(|e| !e.file_name().to_string_lossy().ends_with(".tmp")),
            "no .tmp or rollback files may remain after ENOENT rollback"
        );

        // Case 2: Second rename fails with `EISDIR` right after `map_src -> map_dst` succeeds.
        super::arm_commit_after_map_rename_hook(
            mapping_path.clone(),
            Box::new(|_sidecar_src, sidecar_dst| {
                let _ = std::fs::remove_file(sidecar_dst);
                let _ = std::fs::create_dir(sidecar_dst);
            }),
        );
        let err_eisdir = pool
            .restore_for_config(key_a, &[], None)
            .await
            .expect_err("EISDIR on second rename must abort commit");
        assert!(err_eisdir
            .to_string()
            .contains("Failed to commit updated session resumability state"));
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            prev_map_bytes,
            "thread_map.json must roll back to exact pre-commit contents after EISDIR"
        );
        assert_eq!(*pool.mapping_order.written.lock().unwrap(), 0);
        {
            let guard = tokio::time::timeout(
                std::time::Duration::from_secs(2),
                pool.mapping_persist_mu.lock(),
            )
            .await
            .expect("mapping_persist_mu must be released after EISDIR rollback");
            drop(guard);
            let state = pool.state.read().await;
            assert!(!state.active.contains_key(key_a));
            assert_eq!(state.persisted_resumable.get(key_a), Some(&false));
        }
        assert!(
            std::fs::read_dir(dir.path())
                .unwrap()
                .filter_map(|e| e.ok())
                .all(|e| !e.file_name().to_string_lossy().ends_with(".tmp")),
            "no .tmp or rollback files may remain after EISDIR rollback"
        );

        // Case 3: `thread_map.json` was absent before commit -> ENOENT on second
        // rename must remove the newly created `thread_map.json` back to absent.
        std::fs::remove_dir(&sidecar_path).unwrap();
        std::fs::write(&sidecar_path, &prev_sidecar_bytes).unwrap();
        std::fs::remove_file(&mapping_path).unwrap();
        super::arm_commit_after_map_rename_hook(
            mapping_path.clone(),
            Box::new(|sidecar_src, _sidecar_dst| {
                let _ = std::fs::remove_file(sidecar_src);
            }),
        );
        let err_absent = pool
            .restore_for_config(key_a, &[], None)
            .await
            .expect_err("ENOENT on second rename must abort when map was absent");
        assert!(err_absent
            .to_string()
            .contains("Failed to commit updated session resumability state"));
        assert!(
            !mapping_path.exists(),
            "thread_map.json must be removed back to absent on rollback"
        );
        assert!(
            !super::rollback_record_path_for(&mapping_path).exists(),
            "rollback recovery record must be cleaned up when rollback succeeds"
        );
        assert_eq!(*pool.mapping_order.written.lock().unwrap(), 0);

        pool.shutdown().await;
    }

    /// Reproduces Important #1 (R17): when `PermissionDenied` (`chmod 0500` on
    /// dir + `chmod 0444` on `thread_map.json`) strikes immediately after the
    /// first `rename(map_src, map_dst)` and causes BOTH the second rename AND
    /// `rollback_map_dst()` to fail:
    /// 1. `commit()` fails cleanly without mutating `PoolState` or `*written`
    ///    and preserves the durable `thread_map.rollback.json` + backup file.
    /// 2. `SessionPool::load_persisted_state()` NEVER reads the unconfirmed
    ///    partial `"new"` SID even while permissions are still `0500/0444`,
    ///    preserving the old SID and its sidecar flag.
    /// 3. Subsequent writes (`try_save_mapping` / `restore_for_config`) fail
    ///    closed while pending rollback remains unresolved.
    /// 4. Once permissions are restored (`chmod 0755/0644`), both
    ///    `load_persisted_state()` and a subsequent write reconcile disk back
    ///    to `"old"` and remove the recovery record cleanly.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn failed_rollback_on_permission_denied_preserves_recovery_record_and_reconciles_safely()
    {
        use std::os::unix::fs::PermissionsExt;

        struct RestorePermsOnDrop {
            dir: std::path::PathBuf,
            map: std::path::PathBuf,
        }
        impl Drop for RestorePermsOnDrop {
            fn drop(&mut self) {
                let _ = std::fs::set_permissions(&self.dir, std::fs::Permissions::from_mode(0o755));
                let _ = std::fs::set_permissions(&self.map, std::fs::Permissions::from_mode(0o644));
            }
        }

        const LOAD_OK_MOCK: &str = r#"#!/usr/bin/env python3
import json, sys

for raw in sys.stdin:
    req = json.loads(raw)
    mid = req.get("id")
    method = req.get("method")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
                "agentInfo": {"name": "perm-rollback-mock", "version": "1.0"},
            },
        }
    elif method == "session/load":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    else:
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#;

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let rollback_record_path = super::rollback_record_path_for(&mapping_path);
        let _restore_guard = RestorePermsOnDrop {
            dir: dir.path().to_path_buf(),
            map: mapping_path.clone(),
        };

        let key_a = "acp:perm_rb_a";
        let key_b = "acp:perm_rb_b";
        let old_sid_a = "sess_old_a".to_string();
        let new_sid_a = "sess_new_a".to_string();
        let sid_b = "sess_keep_b".to_string();

        // Disk holds the confirmed `"old"` SID + sidecar (`resumable: false`);
        // in-memory wants to stage `"new"` SID transitioning `false -> true`.
        let prev_map_bytes =
            serde_json::to_string_pretty(&HashMap::from([(key_a, &old_sid_a), (key_b, &sid_b)]))
                .unwrap();
        let prev_sidecar_bytes = serde_json::to_string_pretty(&HashMap::from([
            (
                key_a,
                super::PersistedResumabilityEntry {
                    session_id: old_sid_a.clone(),
                    resumable: false,
                },
            ),
            (
                key_b,
                super::PersistedResumabilityEntry {
                    session_id: sid_b.clone(),
                    resumable: true,
                },
            ),
        ]))
        .unwrap();
        std::fs::write(&mapping_path, &prev_map_bytes).unwrap();
        std::fs::write(&sidecar_path, &prev_sidecar_bytes).unwrap();

        let pool = test_pool_with_custom_agent(&dir, LOAD_OK_MOCK, 2, 60, None);
        {
            let mut state = pool.state.write().await;
            state.persisted.insert(key_a.to_string(), new_sid_a.clone());
            state.persisted.insert(key_b.to_string(), sid_b.clone());
            state.persisted_resumable.insert(key_a.to_string(), false);
            state.persisted_resumable.insert(key_b.to_string(), true);
            state.suspended.insert(key_a.to_string(), new_sid_a.clone());
            state.suspended.insert(key_b.to_string(), sid_b.clone());
        }

        // Drop write permissions right after `rename(map_src, map_dst)` so BOTH
        // the second rename AND `rollback_map_dst()` fail with `PermissionDenied`.
        let hook_dir = dir.path().to_path_buf();
        let hook_map = mapping_path.clone();
        super::arm_commit_after_map_rename_hook(
            mapping_path.clone(),
            Box::new(move |_sidecar_src, _sidecar_dst| {
                std::fs::set_permissions(&hook_map, std::fs::Permissions::from_mode(0o444))
                    .unwrap();
                std::fs::set_permissions(&hook_dir, std::fs::Permissions::from_mode(0o500))
                    .unwrap();
            }),
        );

        let err = pool
            .restore_for_config(key_a, &[], None)
            .await
            .expect_err("PermissionDenied on second rename must abort commit");
        assert!(err
            .to_string()
            .contains("Failed to commit updated session resumability state"));

        // Verify raw disk has unconfirmed `"new"` SID, durable recovery record
        // & pending_rollback are preserved, `*written == 0`, and `PoolState` is untouched.
        assert_eq!(
            super::SessionPool::load_mapping(&mapping_path).get(key_a),
            Some(&new_sid_a),
            "test setup check: raw thread_map.json holds partial new SID while read-only"
        );
        assert!(
            rollback_record_path.exists(),
            "durable thread_map.rollback.json must be preserved when rollback fails"
        );
        assert!(
            pool.mapping_order
                .pending_rollback
                .lock()
                .unwrap()
                .is_some(),
            "in-memory pending_rollback must be recorded when rollback fails"
        );
        assert_eq!(*pool.mapping_order.written.lock().unwrap(), 0);
        {
            let guard = tokio::time::timeout(
                std::time::Duration::from_secs(2),
                pool.mapping_persist_mu.lock(),
            )
            .await
            .expect("mapping_persist_mu must be released after failed rollback");
            drop(guard);
            let state = pool.state.read().await;
            assert!(!state.active.contains_key(key_a));
            assert_eq!(state.persisted_resumable.get(key_a), Some(&false));
        }

        // Restart (`load_persisted_state`) while STILL read-only (`0500/0444`)
        // must NEVER return `"new"` SID and must keep `"old"` SID's sidecar entry!
        let (p_ro, r_ro) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(
            p_ro.get(key_a),
            Some(&old_sid_a),
            "load_persisted_state must recover pre-commit old SID while dir is still read-only"
        );
        assert_eq!(
            r_ro.get(key_a),
            Some(&false),
            "old SID resumability entry must survive partial commit on read-only restart"
        );
        assert_eq!(p_ro.get(key_b), Some(&sid_b));
        assert_eq!(r_ro.get(key_b), Some(&true));
        assert!(
            rollback_record_path.exists(),
            "rollback record must remain on disk while dir is still read-only"
        );

        // Subsequent writes while STILL read-only must fail closed before writing.
        let snapshot = pool.snapshot_mapping(&HashMap::from([(key_b.to_string(), sid_b.clone())]));
        let write_err = pool
            .try_save_mapping(snapshot)
            .await
            .expect_err("subsequent mapping write must fail closed while rollback is unresolved");
        assert_eq!(write_err.kind(), std::io::ErrorKind::PermissionDenied);
        assert_eq!(*pool.mapping_order.written.lock().unwrap(), 0);

        // Restore permissions (`chmod 0755/0644`): `load_persisted_state`
        // reconciles disk cleanly back to `"old"` and removes the recovery record.
        std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o755)).unwrap();
        std::fs::set_permissions(&mapping_path, std::fs::Permissions::from_mode(0o644)).unwrap();

        let (p_reconciled, r_reconciled) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(p_reconciled.get(key_a), Some(&old_sid_a));
        assert_eq!(r_reconciled.get(key_a), Some(&false));
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            prev_map_bytes,
            "load_persisted_state must restore thread_map.json to exact pre-commit contents once writable"
        );
        assert!(
            !rollback_record_path.exists(),
            "thread_map.rollback.json must be removed after reconciliation"
        );
        // Clean up any leftover sidecar `.tmp` that could not be unlinked while dir was 0500.
        let _ = std::fs::remove_file(sidecar_path.with_extension("json.tmp"));

        // Path B: verify a subsequent write reconciles `pending_rollback` without
        // needing `load_persisted_state` first.
        let hook_dir2 = dir.path().to_path_buf();
        let hook_map2 = mapping_path.clone();
        super::arm_commit_after_map_rename_hook(
            mapping_path.clone(),
            Box::new(move |_sidecar_src, _sidecar_dst| {
                std::fs::set_permissions(&hook_map2, std::fs::Permissions::from_mode(0o444))
                    .unwrap();
                std::fs::set_permissions(&hook_dir2, std::fs::Permissions::from_mode(0o500))
                    .unwrap();
            }),
        );
        let _ = pool
            .restore_for_config(key_a, &[], None)
            .await
            .expect_err("second PermissionDenied run must fail cleanly");
        assert!(rollback_record_path.exists());
        assert!(pool
            .mapping_order
            .pending_rollback
            .lock()
            .unwrap()
            .is_some());

        std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o755)).unwrap();
        std::fs::set_permissions(&mapping_path, std::fs::Permissions::from_mode(0o644)).unwrap();
        let next_snapshot =
            pool.snapshot_mapping(&HashMap::from([(key_b.to_string(), sid_b.clone())]));
        assert_eq!(
            pool.try_save_mapping(next_snapshot).await.unwrap(),
            super::MappingWriteStatus::Persisted
        );
        assert!(
            pool.mapping_order
                .pending_rollback
                .lock()
                .unwrap()
                .is_none(),
            "subsequent write must clear pending_rollback once reconciled"
        );
        assert!(
            !rollback_record_path.exists(),
            "subsequent write must clean up thread_map.rollback.json"
        );
        assert_eq!(
            super::SessionPool::load_mapping(&mapping_path).get(key_a),
            None
        );
        assert_eq!(
            super::SessionPool::load_mapping(&mapping_path).get(key_b),
            Some(&sid_b)
        );

        pool.shutdown().await;
    }

    /// Reproduces Important #1 (R18): if `thread_map.json` is truncated or
    /// diverges from both `expected_map_json` and `prev_map_bytes` while
    /// `thread_map.rollback.json` is present (`sidecar != expected_sidecar_json`),
    /// load and write reconciliation must NEVER delete the rollback record while
    /// restoration fails, must recover the confirmed pre-commit state
    /// (`recovered_key`), and must atomically repair `thread_map.json` once
    /// writable.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn truncated_map_with_rollback_record_preserves_record_recovers_state_and_repairs_disk() {
        use std::os::unix::fs::PermissionsExt;

        struct RestorePermsOnDrop {
            dir: std::path::PathBuf,
            map: std::path::PathBuf,
        }
        impl Drop for RestorePermsOnDrop {
            fn drop(&mut self) {
                let _ = std::fs::set_permissions(&self.dir, std::fs::Permissions::from_mode(0o755));
                let _ = std::fs::set_permissions(&self.map, std::fs::Permissions::from_mode(0o644));
            }
        }

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let rollback_record_path = super::rollback_record_path_for(&mapping_path);
        let _restore_guard = RestorePermsOnDrop {
            dir: dir.path().to_path_buf(),
            map: mapping_path.clone(),
        };

        let key = "recovered_key";
        let old_sid = "sess_recovered_old".to_string();
        let new_sid = "sess_unconfirmed_new".to_string();
        let confirmed_map_bytes =
            serde_json::to_string_pretty(&HashMap::from([(key, &old_sid)])).unwrap();
        let expected_map_json =
            serde_json::to_string_pretty(&HashMap::from([(key, &new_sid)])).unwrap();
        let old_sidecar_json = serde_json::to_string_pretty(&HashMap::from([(
            key,
            super::PersistedResumabilityEntry {
                session_id: old_sid.clone(),
                resumable: false,
            },
        )]))
        .unwrap();
        let expected_sidecar_json = serde_json::to_string_pretty(&HashMap::from([(
            key,
            super::PersistedResumabilityEntry {
                session_id: new_sid.clone(),
                resumable: true,
            },
        )]))
        .unwrap();

        let pool = test_pool_with_mock_agent(&dir, 2, None, None, true);

        let record = super::PendingMapRollbackRecord {
            expected_map_json,
            expected_sidecar_json: Some(expected_sidecar_json),
            prev_map_exists: true,
            prev_map_bytes: Some(confirmed_map_bytes.as_bytes().to_vec()),
            prev_map_backup: None,
            ..Default::default()
        };
        // Simulate a truncated/corrupted `thread_map.json` alongside a valid rollback record.
        std::fs::write(&mapping_path, "{\"recovered_key\":").unwrap();
        std::fs::write(&sidecar_path, &old_sidecar_json).unwrap();
        std::fs::write(
            &rollback_record_path,
            serde_json::to_string_pretty(&record).unwrap(),
        )
        .unwrap();

        // Part A: while read-only (`0500/0444`), load must preserve the rollback
        // record and recover `recovered_key`; subsequent writes must fail closed.
        std::fs::set_permissions(&mapping_path, std::fs::Permissions::from_mode(0o444)).unwrap();
        std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o500)).unwrap();

        let (p_ro, r_ro) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(
            p_ro.get(key),
            Some(&old_sid),
            "read-only load must recover confirmed pre-commit state despite truncated thread_map.json"
        );
        assert_eq!(r_ro.get(key), Some(&false));
        assert!(
            rollback_record_path.exists(),
            "thread_map.rollback.json must NOT be deleted when truncated map cannot yet be restored"
        );

        let snap = pool.snapshot_mapping(&HashMap::from([(key.to_string(), old_sid.clone())]));
        let write_err = pool.try_save_mapping(snap).await.expect_err(
            "subsequent write must fail closed while truncated map rollback is unresolved",
        );
        assert_eq!(write_err.kind(), std::io::ErrorKind::PermissionDenied);
        assert!(rollback_record_path.exists());

        // Part B: once writable (`0755/0644`), load repairs `thread_map.json`
        // atomically (temp + sync + rename) and removes `thread_map.rollback.json`.
        std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o755)).unwrap();
        std::fs::set_permissions(&mapping_path, std::fs::Permissions::from_mode(0o644)).unwrap();

        let (p_fixed, r_fixed) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(p_fixed.get(key), Some(&old_sid));
        assert_eq!(r_fixed.get(key), Some(&false));
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            confirmed_map_bytes,
            "thread_map.json must be atomically restored to exact confirmed bytes"
        );
        assert!(!rollback_record_path.exists());
        assert!(
            std::fs::read_dir(dir.path())
                .unwrap()
                .filter_map(|e| e.ok())
                .all(|e| !e.file_name().to_string_lossy().ends_with(".tmp")),
            "no leftover restore .tmp files may remain"
        );

        // Second load without rollback record reads repaired `thread_map.json` directly.
        let (p_second, r_second) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(p_second.get(key), Some(&old_sid));
        assert_eq!(r_second.get(key), Some(&false));

        // Part C: `!prev_map_exists` with truncated `thread_map.json` must also
        // preserve the record while read-only and delete the truncated file once writable.
        let absent_record = super::PendingMapRollbackRecord {
            expected_map_json: serde_json::to_string_pretty(&HashMap::from([(key, &new_sid)]))
                .unwrap(),
            expected_sidecar_json: Some(
                serde_json::to_string_pretty(&HashMap::from([(
                    key,
                    super::PersistedResumabilityEntry {
                        session_id: new_sid,
                        resumable: true,
                    },
                )]))
                .unwrap(),
            ),
            prev_map_exists: false,
            prev_map_bytes: None,
            prev_map_backup: None,
            ..Default::default()
        };
        std::fs::write(&mapping_path, "{trunc").unwrap();
        std::fs::write(
            &rollback_record_path,
            serde_json::to_string_pretty(&absent_record).unwrap(),
        )
        .unwrap();
        std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o500)).unwrap();

        let (p_abs_ro, r_abs_ro) = super::SessionPool::load_persisted_state(&mapping_path);
        assert!(p_abs_ro.is_empty());
        assert!(r_abs_ro.is_empty());
        assert!(rollback_record_path.exists());

        std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o755)).unwrap();
        let (p_abs_fixed, r_abs_fixed) = super::SessionPool::load_persisted_state(&mapping_path);
        assert!(p_abs_fixed.is_empty());
        assert!(r_abs_fixed.is_empty());
        assert!(!mapping_path.exists());
        assert!(!rollback_record_path.exists());

        pool.shutdown().await;
    }

    /// Reproduces Important #2 (R18): if `prev_map_backup` on disk has bytes
    /// diverging from `prev_map_bytes` in `PendingMapRollbackRecord`, rollback
    /// must ignore the tampered/stale backup and atomically restore
    /// `prev_map_bytes` so both the first and second `load_persisted_state`
    /// return `confirmed`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn divergent_prev_map_backup_is_ignored_and_confirmed_prev_map_bytes_restored_atomically()
    {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let rollback_record_path = super::rollback_record_path_for(&mapping_path);
        let backup_path = dir.path().join("thread_map.rollback.divergent.tmp");

        let confirmed_key = "confirmed";
        let confirmed_sid = "sess_confirmed_1".to_string();
        let partial_sid = "sess_partial_new_2".to_string();
        let confirmed_map_bytes =
            serde_json::to_string_pretty(&HashMap::from([(confirmed_key, &confirmed_sid)]))
                .unwrap();
        let expected_map_json =
            serde_json::to_string_pretty(&HashMap::from([(confirmed_key, &partial_sid)])).unwrap();
        let confirmed_sidecar_json = serde_json::to_string_pretty(&HashMap::from([(
            confirmed_key,
            super::PersistedResumabilityEntry {
                session_id: confirmed_sid.clone(),
                resumable: true,
            },
        )]))
        .unwrap();
        let expected_sidecar_json = serde_json::to_string_pretty(&HashMap::from([(
            confirmed_key,
            super::PersistedResumabilityEntry {
                session_id: partial_sid,
                resumable: false,
            },
        )]))
        .unwrap();

        // Write partial new map on disk, old confirmed sidecar, AND a divergent
        // `prev_map_backup` whose contents do NOT match `prev_map_bytes`.
        std::fs::write(&mapping_path, &expected_map_json).unwrap();
        std::fs::write(&sidecar_path, &confirmed_sidecar_json).unwrap();
        std::fs::write(
            &backup_path,
            serde_json::to_string_pretty(&HashMap::from([("tampered", "sess_wrong")])).unwrap(),
        )
        .unwrap();

        let record = super::PendingMapRollbackRecord {
            expected_map_json,
            expected_sidecar_json: Some(expected_sidecar_json),
            prev_map_exists: true,
            prev_map_bytes: Some(confirmed_map_bytes.as_bytes().to_vec()),
            prev_map_backup: Some(backup_path.clone()),
            ..Default::default()
        };
        std::fs::write(
            &rollback_record_path,
            serde_json::to_string_pretty(&record).unwrap(),
        )
        .unwrap();

        // 1st load: must ignore divergent backup, restore `prev_map_bytes`
        // atomically, clean up backup + rollback record, and return `confirmed`.
        let (p1, r1) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(p1.get(confirmed_key), Some(&confirmed_sid));
        assert_eq!(p1.get("tampered"), None);
        assert_eq!(r1.get(confirmed_key), Some(&true));
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            confirmed_map_bytes,
            "thread_map.json must contain exact confirmed prev_map_bytes, never divergent backup"
        );
        assert!(!rollback_record_path.exists());
        assert!(!backup_path.exists());
        assert!(
            std::fs::read_dir(dir.path())
                .unwrap()
                .filter_map(|e| e.ok())
                .all(|e| !e.file_name().to_string_lossy().ends_with(".tmp")),
            "no leftover .tmp files may remain after atomic fallback restoration"
        );

        // 2nd load (directly from restored disk without rollback record):
        // must STILL return `confirmed`.
        let (p2, r2) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(p2.get(confirmed_key), Some(&confirmed_sid));
        assert_eq!(p2.get("tampered"), None);
        assert_eq!(r2.get(confirmed_key), Some(&true));
    }

    /// Reproduces Important #1 (R19): a corrupt/truncated or unreadable
    /// `thread_map.rollback.json` must NEVER be treated as absent (`NotFound`).
    /// `load_persisted_state` must block loading the active `thread_map.json`
    /// (`unconfirmed`), preserve `thread_map.rollback.json`, and all subsequent
    /// writes (including `shutdown()`) must fail closed without overwriting
    /// `thread_map.json` with `next`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn corrupt_or_unreadable_rollback_record_blocks_active_map_load_and_fails_writes_closed()
    {
        use std::os::unix::fs::PermissionsExt;

        struct RestoreFilePermOnDrop(std::path::PathBuf);
        impl Drop for RestoreFilePermOnDrop {
            fn drop(&mut self) {
                let _ = std::fs::set_permissions(&self.0, std::fs::Permissions::from_mode(0o644));
            }
        }

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let rollback_record_path = super::rollback_record_path_for(&mapping_path);
        let _restore_guard = RestoreFilePermOnDrop(rollback_record_path.clone());

        let unconfirmed_map =
            serde_json::to_string_pretty(&HashMap::from([("unconfirmed", "sess_unconfirmed")]))
                .unwrap();
        let unconfirmed_sidecar = serde_json::to_string_pretty(&HashMap::from([(
            "unconfirmed",
            super::PersistedResumabilityEntry {
                session_id: "sess_unconfirmed".to_string(),
                resumable: true,
            },
        )]))
        .unwrap();
        let truncated_record = "{\"expected_map_json\":";
        std::fs::write(&mapping_path, &unconfirmed_map).unwrap();
        std::fs::write(&sidecar_path, &unconfirmed_sidecar).unwrap();
        std::fs::write(&rollback_record_path, truncated_record).unwrap();

        // 1. Truncated/invalid JSON rollback record: must NOT load `unconfirmed`,
        // must preserve the record on disk, and must mark persistence blocked.
        let (p, r, pending) = super::SessionPool::load_persisted_state_with_status(&mapping_path);
        assert!(
            p.is_empty(),
            "corrupt rollback record must block loading unconfirmed thread_map.json"
        );
        assert!(r.is_empty());
        assert!(matches!(
            pending,
            Some(super::PendingRollbackState::CorruptOrUnreadable)
        ));
        assert_eq!(
            std::fs::read_to_string(&rollback_record_path).unwrap(),
            truncated_record,
            "corrupt rollback record must be preserved on disk"
        );

        let pool = test_pool_with_mock_agent(&dir, 2, None, None, true);
        *pool.mapping_order.pending_rollback.lock().unwrap() = pending;

        let next_snap = pool.snapshot_mapping(&HashMap::from([(
            "next".to_string(),
            "sess_next".to_string(),
        )]));
        let err = pool
            .try_save_mapping(next_snap)
            .await
            .expect_err("write must fail closed while thread_map.rollback.json is corrupt");
        assert_eq!(err.kind(), std::io::ErrorKind::InvalidData);
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            unconfirmed_map,
            "thread_map.json must NOT be overwritten with next while rollback record is corrupt"
        );
        assert!(rollback_record_path.exists());

        // `shutdown()` must also refuse to overwrite `thread_map.json`.
        {
            let mut state = pool.state.write().await;
            state
                .persisted
                .insert("next".to_string(), "sess_next".to_string());
        }
        pool.shutdown().await;
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            unconfirmed_map,
            "shutdown must not overwrite thread_map.json while rollback record is corrupt"
        );
        assert!(rollback_record_path.exists());

        // 2. Unreadable (`chmod 0000`) rollback record: error != NotFound must
        // likewise block loading `unconfirmed` and fail writes closed.
        std::fs::set_permissions(
            &rollback_record_path,
            std::fs::Permissions::from_mode(0o000),
        )
        .unwrap();
        let (p_unreadable, r_unreadable, pending_unreadable) =
            super::SessionPool::load_persisted_state_with_status(&mapping_path);
        assert!(p_unreadable.is_empty());
        assert!(r_unreadable.is_empty());
        assert!(matches!(
            pending_unreadable,
            Some(super::PendingRollbackState::CorruptOrUnreadable)
        ));
        let pool2 = test_pool_with_mock_agent(&dir, 2, None, None, true);
        let next_snap2 = pool2.snapshot_mapping(&HashMap::from([(
            "next".to_string(),
            "sess_next".to_string(),
        )]));
        let err2 = pool2
            .try_save_mapping(next_snap2)
            .await
            .expect_err("write must fail closed while thread_map.rollback.json is unreadable");
        assert_eq!(err2.kind(), std::io::ErrorKind::PermissionDenied);
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            unconfirmed_map
        );
        std::fs::set_permissions(
            &rollback_record_path,
            std::fs::Permissions::from_mode(0o644),
        )
        .unwrap();
    }

    /// Reproduces Important #2 (R19): when a dual-file commit already completed
    /// on disk (`thread_map.json == expected_map_json` and
    /// `thread_resumable.json == expected_sidecar_json`), `thread_map.rollback.json`
    /// still exists, and `thread_resumable.json` is temporarily unreadable at
    /// startup so the pool falls back to `old`: once `thread_resumable.json`
    /// becomes readable again and `shutdown()` runs, reconciliation must sync
    /// the confirmed `committed` entry into `PoolState` *before* snapshotting,
    /// so the subsequent `load_persisted_state` returns `committed` (never `old`).
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn completed_dual_commit_with_initially_unreadable_sidecar_reconciles_state_before_shutdown_write(
    ) {
        use std::os::unix::fs::PermissionsExt;

        struct RestoreSidecarPermOnDrop(std::path::PathBuf);
        impl Drop for RestoreSidecarPermOnDrop {
            fn drop(&mut self) {
                let _ = std::fs::set_permissions(&self.0, std::fs::Permissions::from_mode(0o644));
            }
        }

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let rollback_record_path = super::rollback_record_path_for(&mapping_path);
        let _restore_guard = RestoreSidecarPermOnDrop(sidecar_path.clone());

        let key = "acp:r19_completed_dual";
        let old_sid = "old".to_string();
        let committed_sid = "committed".to_string();

        let prev_map_json =
            serde_json::to_string_pretty(&HashMap::from([(key, &old_sid)])).unwrap();
        let committed_map_json =
            serde_json::to_string_pretty(&HashMap::from([(key, &committed_sid)])).unwrap();
        let committed_sidecar_json = serde_json::to_string_pretty(&HashMap::from([(
            key,
            super::PersistedResumabilityEntry {
                session_id: committed_sid.clone(),
                resumable: true,
            },
        )]))
        .unwrap();

        let record = super::PendingMapRollbackRecord {
            expected_map_json: committed_map_json.clone(),
            expected_sidecar_json: Some(committed_sidecar_json.clone()),
            prev_map_exists: true,
            prev_map_bytes: Some(prev_map_json.as_bytes().to_vec()),
            prev_map_backup: None,
            ..Default::default()
        };
        std::fs::write(&mapping_path, &committed_map_json).unwrap();
        std::fs::write(&sidecar_path, &committed_sidecar_json).unwrap();
        std::fs::write(
            &rollback_record_path,
            serde_json::to_string_pretty(&record).unwrap(),
        )
        .unwrap();

        // Make `thread_resumable.json` unreadable during startup inspection.
        std::fs::set_permissions(&sidecar_path, std::fs::Permissions::from_mode(0o000)).unwrap();

        let (suspended, persisted_resumable, pending_rollback) =
            super::SessionPool::load_persisted_state_with_status(&mapping_path);
        assert_eq!(
            suspended.get(key),
            Some(&old_sid),
            "startup must fall back to pre-commit old SID while sidecar is unreadable"
        );
        assert!(
            rollback_record_path.exists(),
            "rollback record must stay preserved while sidecar is unreadable"
        );
        assert!(pending_rollback.is_some());

        let pool = test_pool_with_mock_agent(&dir, 2, None, None, true);
        {
            let mut state = pool.state.write().await;
            state.persisted = suspended.clone();
            state.persisted_resumable = persisted_resumable;
            state.suspended = suspended;
        }
        *pool.mapping_order.pending_rollback.lock().unwrap() = pending_rollback;

        // Restore read permission on `thread_resumable.json`, then run `shutdown()`.
        std::fs::set_permissions(&sidecar_path, std::fs::Permissions::from_mode(0o644)).unwrap();
        pool.shutdown().await;

        assert!(
            !rollback_record_path.exists(),
            "shutdown reconciliation must remove stale rollback record once commit is confirmed"
        );
        assert!(pool
            .mapping_order
            .pending_rollback
            .lock()
            .unwrap()
            .is_none());

        // Subsequent restart must observe `committed` (and `resumable: true`), NEVER `old`!
        let (p_after, r_after) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(
            p_after.get(key),
            Some(&committed_sid),
            "shutdown must reconcile confirmed dual-file commit into PoolState before writing, never reverting to old"
        );
        assert_eq!(r_after.get(key), Some(&true));
    }

    /// Reproduces Important #1 (R20): `restore_for_config` / `get_or_restore`
    /// must reconcile pending rollback *before* choosing a saved SID (failing
    /// closed if blocked) AND revalidate `(saved_session_id, persisted_resumable)`
    /// against reconciled `PoolState` on install so an in-flight restore of
    /// `"old"` is discarded and retried to converge on `"committed"`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn restore_for_config_reconciles_before_sid_selection_and_revalidates_during_load() {
        use std::os::unix::fs::PermissionsExt;

        struct RestoreFilePermOnDrop(std::path::PathBuf);
        impl Drop for RestoreFilePermOnDrop {
            fn drop(&mut self) {
                let _ = std::fs::set_permissions(&self.0, std::fs::Permissions::from_mode(0o644));
            }
        }

        const GATED_LOAD_MOCK: &str = r#"#!/usr/bin/env python3
import json, os, sys, time

log_path = os.environ.get("RPC_LOG_PATH")
pause_sid = os.environ.get("PAUSE_SID")
started_path = os.environ.get("STARTED_PATH")
release_path = os.environ.get("RELEASE_PATH")

for raw in sys.stdin:
    req = json.loads(raw)
    mid = req.get("id")
    method = req.get("method")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
                "agentInfo": {"name": "r20-reconcile-mock", "version": "1.0"},
            },
        }
    elif method == "session/load":
        sid = (req.get("params") or {}).get("sessionId", "")
        if log_path:
            with open(log_path, "a") as f:
                f.write(sid + "\n")
        if pause_sid and sid == pause_sid and started_path and release_path:
            with open(started_path, "w") as f:
                f.write(sid)
            while not os.path.exists(release_path):
                time.sleep(0.01)
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    else:
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#;

        // Part A: sidecar unreadable at startup, becomes readable *before* restore_for_config.
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let rollback_record_path = super::rollback_record_path_for(&mapping_path);
        let rpc_log = dir.path().join("rpc_a.log");
        let _restore_guard = RestoreFilePermOnDrop(sidecar_path.clone());

        let key = "acp:r20_before_restore";
        let old_sid = "old_before".to_string();
        let committed_sid = "committed_before".to_string();
        let prev_map_json =
            serde_json::to_string_pretty(&HashMap::from([(key, &old_sid)])).unwrap();
        let committed_map_json =
            serde_json::to_string_pretty(&HashMap::from([(key, &committed_sid)])).unwrap();
        let committed_sidecar_json = serde_json::to_string_pretty(&HashMap::from([(
            key,
            super::PersistedResumabilityEntry {
                session_id: committed_sid.clone(),
                resumable: true,
            },
        )]))
        .unwrap();
        let record = super::PendingMapRollbackRecord {
            expected_map_json: committed_map_json.clone(),
            expected_sidecar_json: Some(committed_sidecar_json.clone()),
            prev_map_exists: true,
            prev_map_bytes: Some(prev_map_json.as_bytes().to_vec()),
            prev_map_backup: None,
            ..Default::default()
        };
        std::fs::write(&mapping_path, &committed_map_json).unwrap();
        std::fs::write(&sidecar_path, &committed_sidecar_json).unwrap();
        std::fs::write(
            &rollback_record_path,
            serde_json::to_string_pretty(&record).unwrap(),
        )
        .unwrap();
        std::fs::set_permissions(&sidecar_path, std::fs::Permissions::from_mode(0o000)).unwrap();

        let (suspended, persisted_resumable, pending_rollback) =
            super::SessionPool::load_persisted_state_with_status(&mapping_path);
        assert_eq!(suspended.get(key), Some(&old_sid));

        let mut pool = test_pool_with_custom_agent(&dir, GATED_LOAD_MOCK, 2, 60, None);
        Arc::get_mut(&mut pool).unwrap().config.env.insert(
            "RPC_LOG_PATH".into(),
            rpc_log.to_string_lossy().into_owned(),
        );
        {
            let mut state = pool.state.write().await;
            state.persisted = suspended.clone();
            state.persisted_resumable = persisted_resumable;
            state.suspended = suspended;
        }
        *pool.mapping_order.pending_rollback.lock().unwrap() = pending_rollback;

        // While sidecar is still unreadable, `restore_for_config` must fail closed
        // without running `session/load("old_before")` or persisting `"old_before"`.
        let blocked_err = pool
            .restore_for_config(key, &[], None)
            .await
            .expect_err("restore_for_config must fail closed while rollback cannot be reconciled");
        assert!(blocked_err
            .to_string()
            .contains("Failed to reconcile pending session state rollback"));
        assert!(
            !rpc_log.exists(),
            "must not spawn session/load for old SID while blocked"
        );

        // Once sidecar is readable, `restore_for_config` reconciles BEFORE picking
        // SID and directly restores `"committed_before"`.
        std::fs::set_permissions(&sidecar_path, std::fs::Permissions::from_mode(0o644)).unwrap();
        pool.restore_for_config(key, &[], None).await.unwrap();

        let loaded_sids: Vec<String> = std::fs::read_to_string(&rpc_log)
            .unwrap()
            .lines()
            .map(str::to_string)
            .collect();
        assert_eq!(loaded_sids, vec![committed_sid.clone()]);
        assert_eq!(
            pool.state.read().await.persisted.get(key),
            Some(&committed_sid)
        );
        let (p_disk, r_disk) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(p_disk.get(key), Some(&committed_sid));
        assert_eq!(r_disk.get(key), Some(&true));
        pool.shutdown().await;

        // Part B: rollback reconciliation completes *during* an in-flight `session/load("old")`
        // -> install revalidates against reconciled `PoolState`, discards stale `"old"`
        // connection, retries, and converges on `"committed"`.
        let dir2 = tempfile::tempdir().unwrap();
        let mapping_path2 = dir2.path().join("thread_map.json");
        let sidecar_path2 = super::resumable_path_for(&mapping_path2);
        let rollback_record_path2 = super::rollback_record_path_for(&mapping_path2);
        let rpc_log2 = dir2.path().join("rpc_b.log");
        let started_path = dir2.path().join("started");
        let release_path = dir2.path().join("release");

        let key2 = "acp:r20_during_restore";
        let old_sid2 = "old_during".to_string();
        let committed_sid2 = "committed_during".to_string();
        let prev_map_json2 =
            serde_json::to_string_pretty(&HashMap::from([(key2, &old_sid2)])).unwrap();
        let committed_map_json2 =
            serde_json::to_string_pretty(&HashMap::from([(key2, &committed_sid2)])).unwrap();
        let committed_sidecar_json2 = serde_json::to_string_pretty(&HashMap::from([(
            key2,
            super::PersistedResumabilityEntry {
                session_id: committed_sid2.clone(),
                resumable: true,
            },
        )]))
        .unwrap();
        std::fs::write(&mapping_path2, &prev_map_json2).unwrap();

        let mut pool2 = test_pool_with_custom_agent(&dir2, GATED_LOAD_MOCK, 2, 60, None);
        {
            let env = &mut Arc::get_mut(&mut pool2).unwrap().config.env;
            env.insert(
                "RPC_LOG_PATH".into(),
                rpc_log2.to_string_lossy().into_owned(),
            );
            env.insert("PAUSE_SID".into(), old_sid2.clone());
            env.insert(
                "STARTED_PATH".into(),
                started_path.to_string_lossy().into_owned(),
            );
            env.insert(
                "RELEASE_PATH".into(),
                release_path.to_string_lossy().into_owned(),
            );
        }
        {
            let mut state = pool2.state.write().await;
            state.persisted.insert(key2.to_string(), old_sid2.clone());
            state.suspended.insert(key2.to_string(), old_sid2.clone());
        }

        let pool2_task = Arc::clone(&pool2);
        let restore_task =
            tokio::spawn(async move { pool2_task.restore_for_config(key2, &[], None).await });

        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while !started_path.exists() {
            assert!(
                std::time::Instant::now() < deadline,
                "in-flight session/load did not start in time"
            );
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }

        // While `session/load("old_during")` is in flight, disk holds the completed
        // dual-file commit + `thread_map.rollback.json` for `old_during -> committed_during`.
        let record2 = super::PendingMapRollbackRecord {
            expected_map_json: committed_map_json2.clone(),
            expected_sidecar_json: Some(committed_sidecar_json2.clone()),
            prev_map_exists: true,
            prev_map_bytes: Some(prev_map_json2.as_bytes().to_vec()),
            prev_map_backup: None,
            ..Default::default()
        };
        std::fs::write(&mapping_path2, &committed_map_json2).unwrap();
        std::fs::write(&sidecar_path2, &committed_sidecar_json2).unwrap();
        std::fs::write(
            &rollback_record_path2,
            serde_json::to_string_pretty(&record2).unwrap(),
        )
        .unwrap();

        std::fs::write(&release_path, "go").unwrap();
        restore_task.await.unwrap().unwrap();

        let loaded_sids2: Vec<String> = std::fs::read_to_string(&rpc_log2)
            .unwrap()
            .lines()
            .map(str::to_string)
            .collect();
        assert_eq!(
            loaded_sids2,
            vec![old_sid2.clone(), committed_sid2.clone()],
            "install must discard stale old_during connection and retry with reconciled committed_during"
        );
        let active_sid = pool2
            .with_connection(key2, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        assert_eq!(active_sid, committed_sid2);
        let (p_disk2, r_disk2) = super::SessionPool::load_persisted_state(&mapping_path2);
        assert_eq!(p_disk2.get(key2), Some(&committed_sid2));
        assert_eq!(r_disk2.get(key2), Some(&true));

        pool2.shutdown().await;
    }

    /// Reproduces Important #2 (R20): a pre-built stale snapshot (containing
    /// `"old"` for key A alongside another key B's update) must NEVER overwrite
    /// `"committed"` on disk once rollback becomes readable; low-level writes
    /// reject the stale snapshot (`Err(Interrupted)`) while parking
    /// `PendingStateSync`, and `save_mapping_owned` reconciles `PoolState` and
    /// re-snapshots before writing.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn pre_built_stale_snapshot_rejects_write_and_re_snapshots_after_rollback_reconciles() {
        use std::os::unix::fs::PermissionsExt;

        struct RestoreFilePermOnDrop(std::path::PathBuf);
        impl Drop for RestoreFilePermOnDrop {
            fn drop(&mut self) {
                let _ = std::fs::set_permissions(&self.0, std::fs::Permissions::from_mode(0o644));
            }
        }

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let rollback_record_path = super::rollback_record_path_for(&mapping_path);
        let _restore_guard = RestoreFilePermOnDrop(sidecar_path.clone());

        let key_a = "acp:r20_stale_snap_a";
        let key_b = "acp:r20_stale_snap_b";
        let old_a = "old_a".to_string();
        let committed_a = "committed_a".to_string();
        let sid_b = "sid_b".to_string();

        let prev_map_json =
            serde_json::to_string_pretty(&HashMap::from([(key_a, &old_a)])).unwrap();
        let committed_map_json =
            serde_json::to_string_pretty(&HashMap::from([(key_a, &committed_a)])).unwrap();
        let committed_sidecar_json = serde_json::to_string_pretty(&HashMap::from([(
            key_a,
            super::PersistedResumabilityEntry {
                session_id: committed_a.clone(),
                resumable: true,
            },
        )]))
        .unwrap();
        let record = super::PendingMapRollbackRecord {
            expected_map_json: committed_map_json.clone(),
            expected_sidecar_json: Some(committed_sidecar_json.clone()),
            prev_map_exists: true,
            prev_map_bytes: Some(prev_map_json.as_bytes().to_vec()),
            prev_map_backup: None,
            ..Default::default()
        };
        std::fs::write(&mapping_path, &committed_map_json).unwrap();
        std::fs::write(&sidecar_path, &committed_sidecar_json).unwrap();
        std::fs::write(
            &rollback_record_path,
            serde_json::to_string_pretty(&record).unwrap(),
        )
        .unwrap();
        std::fs::set_permissions(&sidecar_path, std::fs::Permissions::from_mode(0o000)).unwrap();

        let (suspended, persisted_resumable, pending_rollback) =
            super::SessionPool::load_persisted_state_with_status(&mapping_path);
        assert_eq!(suspended.get(key_a), Some(&old_a));

        let pool = test_pool_with_mock_agent(&dir, 2, None, None, true);
        {
            let mut state = pool.state.write().await;
            state.persisted = suspended.clone();
            state.persisted_resumable = persisted_resumable;
            state.suspended = suspended;
            // Simulate key B updating in memory while key A is still at stale `old_a`.
            state.persisted.insert(key_b.to_string(), sid_b.clone());
            state.persisted_resumable.insert(key_b.to_string(), true);
        }
        *pool.mapping_order.pending_rollback.lock().unwrap() = pending_rollback;

        // Pre-build a stale snapshot containing `key_a -> old_a` + `key_b -> sid_b`.
        let stale_snapshot = {
            let state = pool.state.read().await;
            pool.snapshot_mapping_state(&state)
        };
        assert_eq!(stale_snapshot.1.get(key_a), Some(&old_a));

        // Sidecar becomes readable right before the pre-built snapshot runs.
        std::fs::set_permissions(&sidecar_path, std::fs::Permissions::from_mode(0o644)).unwrap();

        // 1. Low-level `try_save_mapping` must REJECT the stale pre-built snapshot
        // (`Err(Interrupted)`) without overwriting `committed_a` on disk.
        let err = pool
            .try_save_mapping(stale_snapshot.clone())
            .await
            .expect_err("stale pre-built snapshot must be rejected after rollback reconciliation");
        assert_eq!(err.kind(), std::io::ErrorKind::Interrupted);
        assert!(matches!(
            *pool.mapping_order.pending_rollback.lock().unwrap(),
            Some(super::PendingRollbackState::PendingStateSync(_))
        ));
        let (p_mid, r_mid) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(
            p_mid.get(key_a),
            Some(&committed_a),
            "rejected stale snapshot must leave committed_a intact on disk"
        );
        assert_eq!(r_mid.get(key_a), Some(&true));

        // 2. `save_mapping_owned` seeing `PendingStateSync` reconciles `PoolState`
        // under `persist_guard -> state.write()` and writes a fresh snapshot with
        // BOTH `key_a -> committed_a` and `key_b -> sid_b`.
        let persist_guard = Arc::clone(&pool.mapping_persist_mu).lock_owned().await;
        pool.save_mapping_owned(persist_guard, stale_snapshot)
            .await
            .expect("re-snapshotted write must succeed after reconciling PendingStateSync");

        let (p_final, r_final) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(p_final.get(key_a), Some(&committed_a));
        assert_eq!(r_final.get(key_a), Some(&true));
        assert_eq!(p_final.get(key_b), Some(&sid_b));
        assert_eq!(r_final.get(key_b), Some(&true));

        pool.shutdown().await;
    }

    /// Reproduces Important #3 (R20): when `thread_map.rollback.json` is
    /// unreadable at startup (`chmod 0000`), the pool starts with empty maps
    /// `{}` and `CorruptOrUnreadable`. Once read permissions return and
    /// `shutdown()` runs, `RestoredPreCommit` must synchronize `"old"` + its
    /// resumability flag into `PoolState` *before* snapshotting so `shutdown()`
    /// preserves `"old"` on disk (never wiping it with `{}`).
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn unreadable_rollback_record_at_startup_reconciles_restored_pre_commit_before_shutdown()
    {
        use std::os::unix::fs::PermissionsExt;

        struct RestoreFilePermOnDrop(std::path::PathBuf);
        impl Drop for RestoreFilePermOnDrop {
            fn drop(&mut self) {
                let _ = std::fs::set_permissions(&self.0, std::fs::Permissions::from_mode(0o644));
            }
        }

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let rollback_record_path = super::rollback_record_path_for(&mapping_path);
        let _restore_guard = RestoreFilePermOnDrop(rollback_record_path.clone());

        let key = "acp:r20_restored_pre_commit";
        let old_sid = "old".to_string();
        let partial_new_sid = "partial_new".to_string();

        let prev_map_json =
            serde_json::to_string_pretty(&HashMap::from([(key, &old_sid)])).unwrap();
        let partial_map_json =
            serde_json::to_string_pretty(&HashMap::from([(key, &partial_new_sid)])).unwrap();
        let old_sidecar_json = serde_json::to_string_pretty(&HashMap::from([(
            key,
            super::PersistedResumabilityEntry {
                session_id: old_sid.clone(),
                resumable: true,
            },
        )]))
        .unwrap();
        let expected_sidecar_json = serde_json::to_string_pretty(&HashMap::from([(
            key,
            super::PersistedResumabilityEntry {
                session_id: partial_new_sid,
                resumable: false,
            },
        )]))
        .unwrap();

        let record = super::PendingMapRollbackRecord {
            expected_map_json: partial_map_json.clone(),
            expected_sidecar_json: Some(expected_sidecar_json),
            prev_map_exists: true,
            prev_map_bytes: Some(prev_map_json.as_bytes().to_vec()),
            prev_map_backup: None,
            ..Default::default()
        };
        std::fs::write(&mapping_path, &partial_map_json).unwrap();
        std::fs::write(&sidecar_path, &old_sidecar_json).unwrap();
        std::fs::write(
            &rollback_record_path,
            serde_json::to_string_pretty(&record).unwrap(),
        )
        .unwrap();

        // Make `thread_map.rollback.json` unreadable at startup.
        std::fs::set_permissions(
            &rollback_record_path,
            std::fs::Permissions::from_mode(0o000),
        )
        .unwrap();

        let (suspended, persisted_resumable, pending_rollback) =
            super::SessionPool::load_persisted_state_with_status(&mapping_path);
        assert!(suspended.is_empty());
        assert!(persisted_resumable.is_empty());
        assert!(matches!(
            pending_rollback,
            Some(super::PendingRollbackState::CorruptOrUnreadable)
        ));

        let pool = test_pool_with_mock_agent(&dir, 2, None, None, true);
        *pool.mapping_order.pending_rollback.lock().unwrap() = pending_rollback;

        // Restore read permission on `thread_map.rollback.json`, then call `shutdown()`.
        std::fs::set_permissions(
            &rollback_record_path,
            std::fs::Permissions::from_mode(0o644),
        )
        .unwrap();
        pool.shutdown().await;

        assert!(
            !rollback_record_path.exists(),
            "shutdown must reconcile and clean up thread_map.rollback.json once readable"
        );
        assert!(pool
            .mapping_order
            .pending_rollback
            .lock()
            .unwrap()
            .is_none());

        let (p_after, r_after) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(
            p_after.get(key),
            Some(&old_sid),
            "shutdown must preserve restored pre-commit old SID instead of wiping disk with {{}}"
        );
        assert_eq!(r_after.get(key), Some(&true));
    }

    /// Reproduces Important #1 (R21): when `thread_map.rollback.json` was
    /// corrupt/blocked at startup and is later removed externally while
    /// `thread_map.json` is unreadable (`chmod 0000`) inside a writable
    /// directory (`0755`), `reconciled_state_from_active_disk` must propagate
    /// `PermissionDenied` (never turning it into `{}`), keep
    /// `CorruptOrUnreadable` pending, and prevent `shutdown()` from overwriting
    /// `thread_map.json` with `{}`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn removed_corrupt_rollback_record_with_unreadable_active_map_fails_closed_on_shutdown() {
        use std::os::unix::fs::PermissionsExt;

        struct RestoreFilePermOnDrop(std::path::PathBuf);
        impl Drop for RestoreFilePermOnDrop {
            fn drop(&mut self) {
                let _ = std::fs::set_permissions(&self.0, std::fs::Permissions::from_mode(0o644));
            }
        }

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let rollback_record_path = super::rollback_record_path_for(&mapping_path);
        let _restore_guard = RestoreFilePermOnDrop(mapping_path.clone());

        let key = "acp:r21_kept_active";
        let kept_sid = "sess_kept_r21".to_string();
        let kept_map_json =
            serde_json::to_string_pretty(&HashMap::from([(key, &kept_sid)])).unwrap();
        let kept_sidecar_json = serde_json::to_string_pretty(&HashMap::from([(
            key,
            super::PersistedResumabilityEntry {
                session_id: kept_sid.clone(),
                resumable: true,
            },
        )]))
        .unwrap();
        std::fs::write(&mapping_path, &kept_map_json).unwrap();
        std::fs::write(&sidecar_path, &kept_sidecar_json).unwrap();
        std::fs::write(&rollback_record_path, "{corrupt").unwrap();

        let (suspended, persisted_resumable, pending_rollback) =
            super::SessionPool::load_persisted_state_with_status(&mapping_path);
        assert!(suspended.is_empty());
        assert!(persisted_resumable.is_empty());
        assert!(matches!(
            pending_rollback,
            Some(super::PendingRollbackState::CorruptOrUnreadable)
        ));

        let pool = test_pool_with_mock_agent(&dir, 2, None, None, true);
        *pool.mapping_order.pending_rollback.lock().unwrap() = pending_rollback;

        // Externally remove `thread_map.rollback.json`, while `thread_map.json`
        // itself is unreadable (`0000`) inside a writable directory (`0755`).
        std::fs::remove_file(&rollback_record_path).unwrap();
        std::fs::set_permissions(&mapping_path, std::fs::Permissions::from_mode(0o000)).unwrap();

        pool.shutdown().await;
        assert!(
            matches!(
                *pool.mapping_order.pending_rollback.lock().unwrap(),
                Some(super::PendingRollbackState::CorruptOrUnreadable)
            ),
            "unreadable active thread_map.json must keep rollback reconciliation blocked"
        );

        // Restore read permission: `thread_map.json` must NOT have been wiped to `{}`!
        std::fs::set_permissions(&mapping_path, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            kept_map_json,
            "shutdown must never overwrite unreadable thread_map.json with {{}}"
        );
        let (p_after, r_after) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(p_after.get(key), Some(&kept_sid));
        assert_eq!(r_after.get(key), Some(&true));
    }

    /// Reproduces Important #2 (R21): `reset_session()` with a corrupt
    /// `thread_map.rollback.json` must fail closed returning `Err(...)` (never
    /// confirming `Ok(())` or silently purging in-memory state), keeping the
    /// session's SID preserved after reload once the corrupt record is removed.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn reset_session_fails_closed_when_rollback_record_is_corrupt_preserving_sid() {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let rollback_record_path = super::rollback_record_path_for(&mapping_path);
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key = "acp:r21_reset_corrupt";

        let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        let sid = pool
            .with_leased_connection(&guard, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(guard);

        // Plant a corrupt rollback record on disk.
        std::fs::write(&rollback_record_path, "{\"expected_map_json\":").unwrap();

        let err = pool
            .reset_session(key)
            .await
            .expect_err("reset_session must fail closed when thread_map.rollback.json is corrupt");
        assert!(
            err.to_string()
                .contains("Failed to reconcile pending session state rollback"),
            "unexpected reset_session error: {err}"
        );
        {
            let state = pool.state.read().await;
            assert!(
                state.active.contains_key(key),
                "failed reset_session must not silently purge active session before reconciliation"
            );
            assert_eq!(state.persisted.get(key), Some(&sid));
        }
        assert!(rollback_record_path.exists());

        // Remove the corrupt record: reload still sees the preserved SID intact.
        std::fs::remove_file(&rollback_record_path).unwrap();
        let (p_reload, r_reload) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(p_reload.get(key), Some(&sid));
        assert_eq!(r_reload.get(key), Some(&true));

        pool.shutdown().await;
    }

    /// Reproduces Important #3 (R21): cancelling/timing out a caller while
    /// rollback reconciliation is paused in slow disk I/O must:
    /// 1. NEVER hold `order.pending_rollback`'s synchronous mutex across I/O
    ///    (`has_pending_rollback()` responds immediately without blocking Tokio).
    /// 2. Keep `mapping_persist_mu`'s `OwnedMutexGuard` held inside the shielded
    ///    worker until disk I/O and `PoolState` synchronization complete.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cancelled_slow_rollback_reconcile_does_not_block_probe_and_holds_persist_guard() {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let rollback_record_path = super::rollback_record_path_for(&mapping_path);

        let key = "acp:r21_slow_reconcile";
        let old_sid = "old_slow".to_string();
        let committed_sid = "committed_slow".to_string();
        let prev_map_json =
            serde_json::to_string_pretty(&HashMap::from([(key, &old_sid)])).unwrap();
        let committed_map_json =
            serde_json::to_string_pretty(&HashMap::from([(key, &committed_sid)])).unwrap();
        let committed_sidecar_json = serde_json::to_string_pretty(&HashMap::from([(
            key,
            super::PersistedResumabilityEntry {
                session_id: committed_sid.clone(),
                resumable: true,
            },
        )]))
        .unwrap();
        let record = super::PendingMapRollbackRecord {
            expected_map_json: committed_map_json.clone(),
            expected_sidecar_json: Some(committed_sidecar_json.clone()),
            prev_map_exists: true,
            prev_map_bytes: Some(prev_map_json.as_bytes().to_vec()),
            prev_map_backup: None,
            ..Default::default()
        };
        std::fs::write(&mapping_path, &committed_map_json).unwrap();
        std::fs::write(&sidecar_path, &committed_sidecar_json).unwrap();
        std::fs::write(
            &rollback_record_path,
            serde_json::to_string_pretty(&record).unwrap(),
        )
        .unwrap();

        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        {
            let mut state = pool.state.write().await;
            state.persisted.insert(key.to_string(), old_sid.clone());
            state.suspended.insert(key.to_string(), old_sid);
        }
        *pool.mapping_order.pending_rollback.lock().unwrap() =
            Some(super::PendingRollbackState::Record {
                record,
                needs_state_sync: true,
            });

        let reached = Arc::new(tokio::sync::Notify::new());
        let (resume_tx, resume_rx) = std::sync::mpsc::channel();
        super::arm_rollback_reconcile_pause(mapping_path.clone(), Arc::clone(&reached), resume_rx);

        // Caller enters `lock_mapping_persist_and_reconcile` and times out / cancels mid-I/O.
        let pool_c = Arc::clone(&pool);
        let caller = tokio::spawn(async move {
            let _ = pool_c.lock_mapping_persist_and_reconcile().await;
        });
        wait_notified(&reached, "reached").await;
        caller.abort();
        assert!(caller.await.unwrap_err().is_cancelled());

        // 1. `has_pending_rollback()` must respond immediately without blocking
        // on any synchronous mutex held across disk I/O.
        let pool_probe = Arc::clone(&pool);
        let has_pending = tokio::time::timeout(
            std::time::Duration::from_millis(200),
            tokio::spawn(async move { pool_probe.has_pending_rollback() }),
        )
        .await
        .expect("has_pending_rollback must not block Tokio workers during slow reconciliation I/O")
        .unwrap();
        assert!(has_pending);

        // 2. `mapping_persist_mu` MUST remain held inside the shielded worker
        // until slow disk reconciliation completes.
        assert!(
            pool.mapping_persist_mu.try_lock().is_err(),
            "mapping_persist_mu must stay held by shielded worker after caller cancellation"
        );

        // Unblock I/O -> shielded worker finishes reconciliation, syncs PoolState,
        // cleans up rollback record, and releases `mapping_persist_mu`.
        resume_tx.send(()).unwrap();
        let guard = tokio::time::timeout(
            std::time::Duration::from_secs(2),
            pool.mapping_persist_mu.lock(),
        )
        .await
        .expect("mapping_persist_mu must be released once shielded reconciliation finishes");
        drop(guard);

        assert!(!rollback_record_path.exists());
        assert!(pool
            .mapping_order
            .pending_rollback
            .lock()
            .unwrap()
            .is_none());
        assert_eq!(
            pool.state.read().await.persisted.get(key),
            Some(&committed_sid),
            "shielded worker must complete PoolState sync even after caller cancellation"
        );

        pool.shutdown().await;
    }

    /// Reproduces Important #1 (R22): a `PendingMapRollbackRecord` whose JSON
    /// envelope is valid but whose `prev_map_bytes` contains invalid JSON must
    /// fail validation *before* restoring files or removing the rollback
    /// record/backup. Both startup load and subsequent writes (including
    /// `shutdown()`) must stay blocked (`CorruptOrUnreadable`) and preserve
    /// existing on-disk map/sidecar data without zeroing them to `{}`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn invalid_prev_map_bytes_in_rollback_record_blocks_shutdown_and_preserves_disk() {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let rollback_record_path = super::rollback_record_path_for(&mapping_path);
        let backup_path = dir.path().join("thread_map.rollback.r22.tmp");

        let key = "acp:r22_invalid_prev_bytes";
        let kept_sid = "sess_kept_r22".to_string();
        let kept_map_json =
            serde_json::to_string_pretty(&HashMap::from([(key, &kept_sid)])).unwrap();
        let kept_sidecar_json = serde_json::to_string_pretty(&HashMap::from([(
            key,
            super::PersistedResumabilityEntry {
                session_id: kept_sid.clone(),
                resumable: true,
            },
        )]))
        .unwrap();
        std::fs::write(&mapping_path, &kept_map_json).unwrap();
        std::fs::write(&sidecar_path, &kept_sidecar_json).unwrap();
        std::fs::write(&backup_path, b"{invalid_prev_json").unwrap();

        let bad_record = super::PendingMapRollbackRecord {
            expected_map_json: "{}".to_string(),
            expected_sidecar_json: Some("{}".to_string()),
            prev_map_exists: true,
            prev_map_bytes: Some(b"{invalid_prev_json".to_vec()),
            prev_map_backup: Some(backup_path.clone()),
            ..Default::default()
        };
        std::fs::write(
            &rollback_record_path,
            serde_json::to_string_pretty(&bad_record).unwrap(),
        )
        .unwrap();

        // 1. Startup load must reject invalid `prev_map_bytes`, keep the record
        // and backup intact, and NEVER overwrite `thread_map.json` with invalid JSON.
        let (suspended, persisted_resumable, pending_rollback) =
            super::SessionPool::load_persisted_state_with_status(&mapping_path);
        assert!(suspended.is_empty());
        assert!(persisted_resumable.is_empty());
        assert!(matches!(
            pending_rollback,
            Some(super::PendingRollbackState::CorruptOrUnreadable)
        ));
        assert!(rollback_record_path.exists());
        assert!(backup_path.exists());
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            kept_map_json
        );
        assert_eq!(
            std::fs::read_to_string(&sidecar_path).unwrap(),
            kept_sidecar_json
        );

        // 2. Subsequent `shutdown()` must stay blocked (`CorruptOrUnreadable`),
        // keeping `thread_map.rollback.json`, backup, and existing disk files intact.
        let pool = test_pool_with_mock_agent(&dir, 2, None, None, true);
        *pool.mapping_order.pending_rollback.lock().unwrap() = pending_rollback;
        pool.shutdown().await;
        assert!(matches!(
            *pool.mapping_order.pending_rollback.lock().unwrap(),
            Some(super::PendingRollbackState::CorruptOrUnreadable)
        ));
        assert!(rollback_record_path.exists());
        assert!(backup_path.exists());
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            kept_map_json,
            "shutdown must not wipe thread_map.json when prev_map_bytes is invalid JSON"
        );
        assert_eq!(
            std::fs::read_to_string(&sidecar_path).unwrap(),
            kept_sidecar_json,
            "shutdown must not wipe thread_resumable.json when prev_map_bytes is invalid JSON"
        );

        // 3. Even a fresh live write path (no pre-populated in-memory state)
        // encountering the bad rollback record on disk must fail closed with
        // `InvalidData`, mark `CorruptOrUnreadable`, and leave disk untouched.
        let live_pool = test_pool_with_mock_agent(&dir, 2, None, None, true);
        let snap = live_pool.snapshot_mapping(&HashMap::new());
        let err = live_pool
            .try_save_mapping(snap)
            .await
            .expect_err("write must fail closed when rollback record has invalid prev_map_bytes");
        assert_eq!(err.kind(), std::io::ErrorKind::InvalidData);
        assert!(matches!(
            *live_pool.mapping_order.pending_rollback.lock().unwrap(),
            Some(super::PendingRollbackState::CorruptOrUnreadable)
        ));
        assert!(rollback_record_path.exists());
        assert!(backup_path.exists());
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            kept_map_json
        );
    }

    /// Reproduces Important #2 (R22): if `save_mapping_owned` fails after
    /// installing a connection in `get_or_restore`, the acquisition must
    /// propagate `Err(...)` (reverting `state.persisted` and marking the active
    /// session unpersisted). Once disk is unblocked, a subsequent
    /// acquisition/reuse of that installed session must persist `(key -> sid, resumable)`
    /// to disk *before* returning `Ok`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn get_or_restore_propagates_save_mapping_error_and_persists_on_subsequent_reuse() {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let rollback_record_path = super::rollback_record_path_for(&mapping_path);
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key = "acp:r22_save_fail_reuse";

        // Pause the initial `save_mapping_owned` write (seq = 1) right after
        // `get_or_restore` installs the new connection, then plant a corrupt
        // rollback record on disk so `save_mapping_owned` fails.
        let reached = Arc::new(tokio::sync::Notify::new());
        let (resume_tx, resume_rx) = std::sync::mpsc::channel();
        super::arm_mapping_write_pause(mapping_path.clone(), 1, Arc::clone(&reached), resume_rx);

        let pool_c = Arc::clone(&pool);
        let acquire_task =
            tokio::spawn(async move { pool_c.acquire_session(key, None, &[], None).await });

        wait_notified(&reached, "reached").await;
        std::fs::write(&rollback_record_path, "{corrupt_r22").unwrap();
        resume_tx.send(()).unwrap();

        let err = acquire_task
            .await
            .unwrap()
            .err()
            .expect("get_or_restore must propagate save_mapping_owned failure");
        assert!(
            err.to_string().contains("Failed to persist session state"),
            "unexpected acquire_session error: {err}"
        );

        // Disk does not have the SID, `state.persisted` was reverted, and the
        // installed connection is tracked as unpersisted for retry on reuse.
        assert!(!mapping_path.exists());
        {
            let state = pool.state.read().await;
            assert!(state.active.contains_key(key));
            assert!(state.persisted.get(key).is_none());
            assert!(state.unpersisted_active.contains_key(key));
        }

        // While the corrupt rollback record remains on disk, reuse must still fail closed.
        assert!(
            pool.acquire_session(key, None, &[], None).await.is_err(),
            "subsequent acquisition must remain blocked while disk rollback is corrupt"
        );

        // Clear the corrupt rollback record: the next acquisition/reuse must
        // persist `(key -> sid, resumable)` to disk *before* returning `Ok`.
        std::fs::remove_file(&rollback_record_path).unwrap();
        let guard = pool
            .acquire_session(key, None, &[], None)
            .await
            .expect("reuse after unblocking disk must succeed and persist SID");
        let sid = pool
            .with_leased_connection(&guard, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();

        let (persisted_disk, resumable_disk) =
            super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(
            persisted_disk.get(key),
            Some(&sid),
            "reuse path must persist active SID to thread_map.json before returning Ok"
        );
        assert_eq!(resumable_disk.get(key), Some(&true));
        assert!(!pool.state.read().await.unpersisted_active.contains_key(key));

        drop(guard);
        pool.shutdown().await;
    }

    /// Reproduces Important #3 (R22): slow rollback I/O triggered by a failed
    /// second `rename` during staged capability transition commit must run in
    /// `spawn_blocking` without holding `state.write()` or `order.written`,
    /// never stalling timers on a single-threaded Tokio runtime, while keeping
    /// `mapping_persist_mu` held until the shielded rollback worker finishes
    /// even if the caller is cancelled mid-rollback.
    #[cfg(unix)]
    #[tokio::test(flavor = "current_thread")]
    async fn slow_commit_rollback_does_not_hold_state_or_block_tokio_timers_and_holds_persist_guard(
    ) {
        const LOAD_OK_MOCK: &str = r#"#!/usr/bin/env python3
import json, sys

for raw in sys.stdin:
    req = json.loads(raw)
    mid = req.get("id")
    method = req.get("method")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
            },
        }
    elif method == "session/load":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    else:
        continue
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#;

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let key_a = "acp:r22_slow_rb_a";
        let key_b = "acp:r22_slow_rb_b";
        let sid_a = "sess_r22_slow_rb_a".to_string();
        let sid_b = "sess_r22_slow_rb_b".to_string();

        // Disk differs from in-memory persisted map so both files are staged.
        let prev_map_bytes =
            serde_json::to_string_pretty(&HashMap::from([(key_b, &sid_b)])).unwrap();
        let prev_sidecar_bytes = serde_json::to_string_pretty(&HashMap::from([
            (
                key_a,
                super::PersistedResumabilityEntry {
                    session_id: sid_a.clone(),
                    resumable: false,
                },
            ),
            (
                key_b,
                super::PersistedResumabilityEntry {
                    session_id: sid_b.clone(),
                    resumable: true,
                },
            ),
        ]))
        .unwrap();
        std::fs::write(&mapping_path, &prev_map_bytes).unwrap();
        std::fs::write(&sidecar_path, &prev_sidecar_bytes).unwrap();

        let pool = test_pool_with_custom_agent(&dir, LOAD_OK_MOCK, 2, 60, None);
        {
            let mut state = pool.state.write().await;
            state.persisted.insert(key_a.to_string(), sid_a.clone());
            state.persisted.insert(key_b.to_string(), sid_b.clone());
            state.persisted_resumable.insert(key_a.to_string(), false);
            state.persisted_resumable.insert(key_b.to_string(), true);
            state.suspended.insert(key_a.to_string(), sid_a.clone());
            state.suspended.insert(key_b.to_string(), sid_b.clone());
        }

        // Force second rename (`sidecar_src -> sidecar_dst`) to fail with ENOENT
        // and pause inside `restore_map_from_record` (backup read/restore I/O).
        super::arm_commit_after_map_rename_hook(
            mapping_path.clone(),
            Box::new(|sidecar_src, _sidecar_dst| {
                let _ = std::fs::remove_file(sidecar_src);
            }),
        );
        let reached = Arc::new(tokio::sync::Notify::new());
        let (resume_tx, resume_rx) = std::sync::mpsc::channel();
        super::arm_rollback_backup_read_pause(
            mapping_path.clone(),
            Arc::clone(&reached),
            resume_rx,
        );

        let pool_c = Arc::clone(&pool);
        let restore_task =
            tokio::spawn(async move { pool_c.restore_for_config(key_a, &[], None).await });

        wait_notified(&reached, "reached").await;

        // 1. A short timer on the single-threaded Tokio runtime must complete promptly.
        tokio::time::timeout(
            std::time::Duration::from_millis(250),
            tokio::time::sleep(std::time::Duration::from_millis(20)),
        )
        .await
        .expect("Tokio timer must not stall while commit rollback I/O is blocked");

        // 2. Neither `state.write()` nor `order.written` may be held across rollback I/O.
        assert!(
            pool.state.try_write().is_ok(),
            "PoolState write lock must NOT be held during staged commit/rollback I/O"
        );
        assert!(
            pool.mapping_order.written.try_lock().is_ok(),
            "order.written mutex must NOT be held during staged commit/rollback I/O"
        );

        // 3. `mapping_persist_mu` MUST remain held even if caller cancels mid-rollback.
        assert!(
            pool.mapping_persist_mu.try_lock().is_err(),
            "mapping_persist_mu must remain held while rollback worker is running"
        );
        restore_task.abort();
        assert!(restore_task.await.unwrap_err().is_cancelled());
        assert!(
            pool.mapping_persist_mu.try_lock().is_err(),
            "mapping_persist_mu must stay held after caller cancellation until rollback finishes"
        );

        // Release rollback I/O -> worker finishes restoring `thread_map.json` and
        // releases `mapping_persist_mu`.
        resume_tx.send(()).unwrap();
        let guard = tokio::time::timeout(
            std::time::Duration::from_secs(2),
            pool.mapping_persist_mu.lock(),
        )
        .await
        .expect("mapping_persist_mu must be released once rollback worker finishes");
        drop(guard);

        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            prev_map_bytes,
            "shielded rollback worker must restore thread_map.json to pre-commit bytes"
        );
        assert_eq!(
            std::fs::read_to_string(&sidecar_path).unwrap(),
            prev_sidecar_bytes
        );
        assert!(!super::rollback_record_path_for(&mapping_path).exists());
        assert_eq!(*pool.mapping_order.written.lock().unwrap(), 0);

        pool.shutdown().await;
    }

    /// Reproduces Important #1 (R23): cancelling `restore_for_config` inside
    /// `StagedTransitionGuard::commit_async` *between* the two `rename`s must
    /// keep `mapping_persist_mu` held until the shielded worker finishes the
    /// second `rename` AND synchronizes `PoolState` (`persisted` and
    /// `persisted_resumable`) so disk is never ahead of `PoolState`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cancelling_restore_between_commit_renames_keeps_disk_and_pool_state_consistent() {
        const LOAD_OK_MOCK: &str = r#"#!/usr/bin/env python3
import json, sys

for raw in sys.stdin:
    req = json.loads(raw)
    mid = req.get("id")
    method = req.get("method")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
            },
        }
    elif method == "session/load":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    else:
        continue
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#;

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let key_a = "acp:r23_cancel_commit_a";
        let key_b = "acp:r23_cancel_commit_b";
        let sid_a = "sess_r23_cancel_a".to_string();
        let sid_b = "sess_r23_cancel_b".to_string();

        // Disk map differs from in-memory map so both files are staged and
        // promoted with two renames.
        let prev_map_bytes =
            serde_json::to_string_pretty(&HashMap::from([(key_b, &sid_b)])).unwrap();
        let prev_sidecar_bytes = serde_json::to_string_pretty(&HashMap::from([
            (
                key_a,
                super::PersistedResumabilityEntry {
                    session_id: sid_a.clone(),
                    resumable: false,
                },
            ),
            (
                key_b,
                super::PersistedResumabilityEntry {
                    session_id: sid_b.clone(),
                    resumable: true,
                },
            ),
        ]))
        .unwrap();
        std::fs::write(&mapping_path, &prev_map_bytes).unwrap();
        std::fs::write(&sidecar_path, &prev_sidecar_bytes).unwrap();

        let pool = test_pool_with_custom_agent(&dir, LOAD_OK_MOCK, 2, 60, None);
        {
            let mut state = pool.state.write().await;
            state.persisted.insert(key_a.to_string(), sid_a.clone());
            state.persisted.insert(key_b.to_string(), sid_b.clone());
            state.persisted_resumable.insert(key_a.to_string(), false);
            state.persisted_resumable.insert(key_b.to_string(), true);
            state.suspended.insert(key_a.to_string(), sid_a.clone());
            state.suspended.insert(key_b.to_string(), sid_b.clone());
        }

        // Pause inside `commit_async` right after the first rename
        // (`map_src -> map_dst`) and before the second rename (`sidecar_src -> sidecar_dst`).
        let reached = Arc::new(tokio::sync::Notify::new());
        let reached_c = Arc::clone(&reached);
        let (resume_tx, resume_rx) = std::sync::mpsc::channel();
        super::arm_commit_after_map_rename_hook(
            mapping_path.clone(),
            Box::new(move |_sidecar_src, _sidecar_dst| {
                reached_c.notify_one();
                let _ = resume_rx.recv();
            }),
        );

        let pool_c = Arc::clone(&pool);
        let restore_task =
            tokio::spawn(async move { pool_c.restore_for_config(key_a, &[], None).await });

        wait_notified(&reached, "reached").await;

        // Cancel caller between the two renames: `mapping_persist_mu` MUST stay
        // held until the shielded worker completes promotion AND syncs PoolState.
        restore_task.abort();
        assert!(restore_task.await.unwrap_err().is_cancelled());
        assert!(
            pool.mapping_persist_mu.try_lock().is_err(),
            "mapping_persist_mu must remain held after caller cancellation mid-commit"
        );

        resume_tx.send(()).unwrap();
        let guard = tokio::time::timeout(
            std::time::Duration::from_secs(2),
            pool.mapping_persist_mu.lock(),
        )
        .await
        .expect("mapping_persist_mu must be released once shielded commit finishes");
        drop(guard);

        // Disk AND in-memory PoolState must BOTH agree (`key_a -> (sid_a, true)`).
        assert!(!super::rollback_record_path_for(&mapping_path).exists());
        let (disk_map, disk_resumable) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(disk_map.get(key_a), Some(&sid_a));
        assert_eq!(disk_resumable.get(key_a), Some(&true));
        {
            let state = pool.state.read().await;
            assert_eq!(state.persisted.get(key_a), Some(&sid_a));
            assert_eq!(
                state.persisted_resumable.get(key_a),
                Some(&true),
                "PoolState must be synced to resumable=true before persist_guard is released"
            );
        }

        // Subsequent `shutdown()` must preserve `resumable=true` (never regress to `false`).
        pool.shutdown().await;
        let (disk_after, resumable_after) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(disk_after.get(key_a), Some(&sid_a));
        assert_eq!(resumable_after.get(key_a), Some(&true));
    }

    /// Reproduces Important #2 (R23): `unpersisted_active` must be marked in
    /// the SAME `state.write()` lock as inserting into `state.active`, and the
    /// shielded writer must keep `mapping_persist_mu` held until disk
    /// confirms/fails. Cancelling the initial acquisition during a paused
    /// write that fails with `EISDIR` must prevent a concurrent/second
    /// acquisition from returning `Ok` while the SID is absent from disk.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cancelled_initial_acquire_during_eisdir_write_blocks_second_acquire_until_persisted() {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let map_tmp_dir = mapping_path.with_extension("json.tmp");
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key = "acp:r23_cancel_eisdir";

        let reached = Arc::new(tokio::sync::Notify::new());
        let (resume_tx, resume_rx) = std::sync::mpsc::channel();
        super::arm_mapping_write_pause(mapping_path.clone(), 1, Arc::clone(&reached), resume_rx);

        let pool_1 = Arc::clone(&pool);
        let acquire_1 =
            tokio::spawn(async move { pool_1.acquire_session(key, None, &[], None).await });

        wait_notified(&reached, "reached").await;

        // Immediately upon entering active, `unpersisted_active` MUST already
        // be set and `state.persisted` MUST NOT prematurely claim disk state.
        {
            let state = pool.state.read().await;
            assert!(state.active.contains_key(key));
            assert!(
                state.unpersisted_active.contains_key(key),
                "unpersisted_active must be set atomically when inserting into state.active"
            );
            assert!(
                !state.persisted.contains_key(key),
                "state.persisted must not be populated before disk write confirms Ok"
            );
        }
        assert!(pool.mapping_persist_mu.try_lock().is_err());

        // Cancel the initial acquisition and make `thread_map.json.tmp` a
        // directory so the shielded writer fails with `EISDIR`.
        acquire_1.abort();
        assert!(acquire_1.await.err().unwrap().is_cancelled());
        std::fs::create_dir(&map_tmp_dir).unwrap();

        // Start a second acquisition while the first shielded write is still paused:
        // it must serialize behind `mapping_persist_mu` and NOT return `Ok` early.
        let pool_2 = Arc::clone(&pool);
        let mut acquire_2 =
            tokio::spawn(async move { pool_2.acquire_session(key, None, &[], None).await });
        assert!(
            tokio::time::timeout(std::time::Duration::from_millis(80), &mut acquire_2)
                .await
                .is_err(),
            "second acquisition must wait behind mapping_persist_mu while first write is in flight"
        );

        // Unpause the first write -> both the first write and the second
        // acquisition's retry hit `EISDIR` and fail closed (`Err`), keeping
        // `unpersisted_active` set and disk without the SID.
        resume_tx.send(()).unwrap();
        let err_2 = acquire_2
            .await
            .unwrap()
            .err()
            .expect("second acquisition must fail closed when disk write fails with EISDIR");
        assert!(
            err_2
                .to_string()
                .contains("Failed to persist session state"),
            "unexpected second acquisition error: {err_2}"
        );
        assert!(!mapping_path.exists());
        assert!(pool.state.read().await.unpersisted_active.contains_key(key));

        // Remove the EISDIR obstruction -> next acquisition persists the SID
        // before returning `Ok`.
        std::fs::remove_dir(&map_tmp_dir).unwrap();
        let guard_3 = pool
            .acquire_session(key, None, &[], None)
            .await
            .expect("acquisition after clearing EISDIR must persist SID and succeed");
        let sid = pool
            .with_leased_connection(&guard_3, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        let (disk_map, disk_resumable) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(disk_map.get(key), Some(&sid));
        assert_eq!(disk_resumable.get(key), Some(&true));
        assert!(!pool.state.read().await.unpersisted_active.contains_key(key));

        drop(guard_3);
        pool.shutdown().await;
    }

    /// Reproduces Important #3 (R23): when an active connection is busy
    /// (`conn_handle.try_lock()` fails) and `unpersisted_active` is still
    /// marked, reusing that session must NOT silently return `Ok` without
    /// persisting the SID (or returning a retriable error keeping the pending
    /// mark if disk still fails) — and must never block on the busy connection's
    /// mutex.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn busy_active_connection_reuse_honors_unpersisted_active_without_locking_conn() {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let map_tmp_dir = mapping_path.with_extension("json.tmp");
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key = "acp:r23_busy_unpersisted";

        // Install an active connection whose initial disk write fails with EISDIR.
        let reached = Arc::new(tokio::sync::Notify::new());
        let (resume_tx, resume_rx) = std::sync::mpsc::channel();
        super::arm_mapping_write_pause(mapping_path.clone(), 1, Arc::clone(&reached), resume_rx);

        let pool_c = Arc::clone(&pool);
        let acquire_1 =
            tokio::spawn(async move { pool_c.acquire_session(key, None, &[], None).await });
        wait_notified(&reached, "reached").await;
        std::fs::create_dir(&map_tmp_dir).unwrap();
        resume_tx.send(()).unwrap();
        let err_1 = acquire_1
            .await
            .unwrap()
            .err()
            .expect("initial acquire must fail when thread_map.json.tmp is a directory");
        assert!(err_1
            .to_string()
            .contains("Failed to persist session state"));

        let expected_sid = pool
            .state
            .read()
            .await
            .unpersisted_active
            .get(key)
            .and_then(|entry| entry.session_id.clone())
            .expect("unpersisted_active must record target SID");

        // Hold the active connection's mutex to force `conn_handle.try_lock()`
        // to fail on reuse (simulating a busy/streaming turn).
        let active_conn = pool.state.read().await.active.get(key).cloned().unwrap();
        let busy_lock = active_conn.lock().await;

        // 1. While disk is still obstructed (`EISDIR`), busy reuse must return
        // a retriable error promptly (without deadlocking on `busy_lock`) and
        // preserve `unpersisted_active`.
        let err_busy = tokio::time::timeout(
            std::time::Duration::from_secs(2),
            pool.acquire_session(key, None, &[], None),
        )
        .await
        .expect("busy reuse must not block on busy connection mutex")
        .err()
        .expect("busy reuse must fail closed while unpersisted_active write fails");
        assert!(err_busy
            .to_string()
            .contains("Failed to persist session state"));
        assert!(!mapping_path.exists());
        assert!(pool.state.read().await.unpersisted_active.contains_key(key));

        // 2. Unblock disk while the connection is STILL busy: reuse must
        // persist `(key -> expected_sid, true)` from PoolState metadata without
        // locking `active_conn`, clear `unpersisted_active`, and return `Ok`.
        std::fs::remove_dir(&map_tmp_dir).unwrap();
        let guard_busy = tokio::time::timeout(
            std::time::Duration::from_secs(2),
            pool.acquire_session(key, None, &[], None),
        )
        .await
        .expect("busy reuse persistence must not deadlock on busy connection mutex")
        .expect("busy reuse must succeed once disk write succeeds");

        let (disk_map, disk_resumable) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(disk_map.get(key), Some(&expected_sid));
        assert_eq!(disk_resumable.get(key), Some(&true));
        assert!(!pool.state.read().await.unpersisted_active.contains_key(key));

        drop(busy_lock);
        drop(guard_busy);
        pool.shutdown().await;
    }

    /// Reproduces Important #1 (R24): active-session persistence must use the
    /// two-file staged rollback protocol so an `EISDIR` failure on
    /// `thread_resumable.json` during initial acquisition rolls `thread_map.json`
    /// back to the previous SID (both on preflight and mid-commit right after
    /// the first rename), preventing restart from ever observing a partial new SID.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn active_session_sidecar_eisdir_rolls_back_thread_map_preserving_previous_sid_on_restart(
    ) {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let key_existing = "acp:r24_existing";
        let key_new = "acp:r24_new_eisdir";
        let old_sid = "sess_r24_old".to_string();

        let prev_map_json =
            serde_json::to_string_pretty(&HashMap::from([(key_existing, &old_sid)])).unwrap();
        let prev_sidecar_json = serde_json::to_string_pretty(&HashMap::from([(
            key_existing,
            super::PersistedResumabilityEntry {
                session_id: old_sid.clone(),
                resumable: true,
            },
        )]))
        .unwrap();
        std::fs::write(&mapping_path, &prev_map_json).unwrap();
        std::fs::write(&sidecar_path, &prev_sidecar_json).unwrap();

        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        {
            let mut state = pool.state.write().await;
            state
                .persisted
                .insert(key_existing.to_string(), old_sid.clone());
            state
                .persisted_resumable
                .insert(key_existing.to_string(), true);
            state
                .suspended
                .insert(key_existing.to_string(), old_sid.clone());
        }

        // Case 1: `thread_resumable.json` is already a directory (`EISDIR` preflight).
        std::fs::remove_file(&sidecar_path).unwrap();
        std::fs::create_dir(&sidecar_path).unwrap();
        let err_preflight = pool
            .acquire_session(key_new, None, &[], None)
            .await
            .err()
            .expect("active session persist must fail when thread_resumable.json is a directory");
        assert!(err_preflight
            .to_string()
            .contains("Failed to persist session state"));
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            prev_map_json,
            "preflight EISDIR on sidecar must leave thread_map.json untouched"
        );
        assert!(!super::rollback_record_path_for(&mapping_path).exists());

        // Case 2: `thread_resumable.json` becomes a directory right AFTER the
        // first rename (`map_src -> map_dst`) during active-session commit.
        std::fs::remove_dir(&sidecar_path).unwrap();
        std::fs::write(&sidecar_path, &prev_sidecar_json).unwrap();
        super::arm_commit_after_map_rename_hook(
            mapping_path.clone(),
            Box::new(|_sidecar_src, sidecar_dst| {
                let _ = std::fs::remove_file(sidecar_dst);
                let _ = std::fs::create_dir(sidecar_dst);
            }),
        );

        let err_mid = pool
            .acquire_session(key_new, None, &[], None)
            .await
            .err()
            .expect("mid-commit EISDIR on sidecar must fail active session acquisition");
        assert!(err_mid
            .to_string()
            .contains("Failed to persist session state"));
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            prev_map_json,
            "mid-commit EISDIR on sidecar must roll thread_map.json back to previous SID"
        );
        assert!(!super::rollback_record_path_for(&mapping_path).exists());
        assert!(pool.state.read().await.persisted.get(key_new).is_none());

        // Simulate restart after removing the bogus sidecar directory: only the
        // previous SID is present on disk; the failed new SID is never exposed.
        std::fs::remove_dir(&sidecar_path).unwrap();
        std::fs::write(&sidecar_path, &prev_sidecar_json).unwrap();
        let (restarted_map, restarted_resumable) =
            super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(restarted_map.get(key_existing), Some(&old_sid));
        assert_eq!(restarted_resumable.get(key_existing), Some(&true));
        assert_eq!(
            restarted_map.get(key_new),
            None,
            "restart must never observe unconfirmed new SID after sidecar EISDIR rollback"
        );

        pool.shutdown().await;
    }

    /// Reproduces Important #2 (R24): when an initial acquisition with an
    /// explicit workspace directory (`cwd`) fails before `save_meta`, the pending
    /// `cwd` metadata must stay recorded in `unpersisted_active`. A subsequent
    /// reuse after disk recovers must persist BOTH the SID and `cwd` metadata
    /// (`session_meta.json`) *before* returning `Ok`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn initial_acquire_with_explicit_workdir_failure_persists_sid_and_meta_on_reuse() {
        let dir = tempfile::tempdir().unwrap();
        let explicit_workdir = dir.path().join("explicit_ws");
        std::fs::create_dir_all(&explicit_workdir).unwrap();
        let expected_workdir = explicit_workdir.to_string_lossy().into_owned();
        let mapping_path = dir.path().join("thread_map.json");
        let meta_path = dir.path().join("session_meta.json");
        let map_tmp_dir = mapping_path.with_extension("json.tmp");
        let meta_tmp_dir = meta_path.with_extension("json.tmp");
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key = "acp:r24_explicit_workdir_meta";

        // 1. Obstruct `session_meta.json.tmp` (`EISDIR`) on initial acquisition:
        // must fail BEFORE promoting `thread_map.json`, leaving both pending.
        std::fs::create_dir(&meta_tmp_dir).unwrap();
        let err_1 = pool
            .acquire_session(key, Some(expected_workdir.as_str()), &[], None)
            .await
            .err()
            .expect("initial acquire must fail when save_meta fails");
        assert!(err_1
            .to_string()
            .contains("Failed to persist session state"));
        assert!(!mapping_path.exists());
        assert!(!meta_path.exists());
        {
            let state = pool.state.read().await;
            let entry = state
                .unpersisted_active
                .get(key)
                .expect("unpersisted_active must stay marked after failed persist");
            assert!(entry.needs_mapping);
            assert!(entry.needs_meta);
        }

        // 2. Unblock `session_meta.json.tmp`, but obstruct `thread_map.json.tmp` (`EISDIR`):
        // reuse writes `session_meta.json`, then fails on mapping and rolls
        // `session_meta.json` back so no orphaned `cwd` survives without a SID
        // (`needs_mapping == true`, `needs_meta == true`, `!mapping_path.exists()`).
        std::fs::remove_dir(&meta_tmp_dir).unwrap();
        std::fs::create_dir(&map_tmp_dir).unwrap();
        let err_map = pool
            .acquire_session(key, None, &[], None)
            .await
            .err()
            .expect("reuse must fail closed when mapping persist fails");
        assert!(err_map
            .to_string()
            .contains("Failed to persist session state"));
        assert!(!mapping_path.exists());
        assert_eq!(
            super::load_raw_workdirs(&meta_path).get(key),
            None,
            "failed mapping promotion must roll back session_meta.json so no orphan cwd remains"
        );
        {
            let state = pool.state.read().await;
            let entry = state
                .unpersisted_active
                .get(key)
                .expect("needs_mapping and needs_meta must remain pending after rollback");
            assert!(entry.needs_mapping);
            assert!(entry.needs_meta);
        }

        // 3. Unblock `thread_map.json.tmp`: reuse persists SID + sidecar and
        // clears `unpersisted_active` *before* returning `Ok`.
        std::fs::remove_dir(&map_tmp_dir).unwrap();
        let guard = pool
            .acquire_session(key, None, &[], None)
            .await
            .expect("reuse after unblocking meta must succeed");
        let sid = pool
            .with_leased_connection(&guard, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();

        let (disk_map, disk_resumable) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(disk_map.get(key), Some(&sid));
        assert_eq!(disk_resumable.get(key), Some(&true));
        let disk_meta = super::load_raw_workdirs(&meta_path);
        assert_eq!(
            disk_meta.get(key),
            Some(&expected_workdir),
            "reuse must persist explicit cwd into session_meta.json before returning Ok"
        );
        assert!(!pool.state.read().await.unpersisted_active.contains_key(key));

        drop(guard);
        pool.shutdown().await;
    }

    /// Reproduces Important #3 (R24): a newly created session (`session/new`)
    /// whose initial acquisition fails persistence must preserve
    /// `is_fresh == true` in `unclaimed_fresh_keys` until the FIRST successful
    /// delivery of a `SessionGuard`, returning `is_fresh == true` on that first
    /// delivery and `is_fresh == false` on the second.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn fresh_session_preserves_is_fresh_across_failed_persist_until_first_successful_guard() {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let map_tmp_dir = mapping_path.with_extension("json.tmp");
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key = "acp:r24_preserve_is_fresh";

        // 1. Initial acquisition creates a fresh session (`session/new`) but fails persist.
        let reached = Arc::new(tokio::sync::Notify::new());
        let (resume_tx, resume_rx) = std::sync::mpsc::channel();
        super::arm_mapping_write_pause(mapping_path.clone(), 1, Arc::clone(&reached), resume_rx);

        let pool_c = Arc::clone(&pool);
        let acquire_1 =
            tokio::spawn(async move { pool_c.acquire_session(key, None, &[], None).await });
        wait_notified(&reached, "reached").await;
        std::fs::create_dir(&map_tmp_dir).unwrap();
        resume_tx.send(()).unwrap();

        let err_1 = acquire_1
            .await
            .unwrap()
            .err()
            .expect("initial fresh acquire must fail on EISDIR");
        assert!(err_1
            .to_string()
            .contains("Failed to persist session state"));
        assert!(
            pool.state
                .read()
                .await
                .unclaimed_fresh_sids
                .contains_key(key),
            "unclaimed_fresh_sids must preserve is_fresh while no guard has been delivered"
        );

        // A second failed attempt must STILL preserve `unclaimed_fresh_sids`.
        assert!(pool.acquire_session(key, None, &[], None).await.is_err());
        assert!(pool
            .state
            .read()
            .await
            .unclaimed_fresh_sids
            .contains_key(key));

        // 2. Unblock disk: first successful guard delivery must report `is_fresh == true`.
        std::fs::remove_dir(&map_tmp_dir).unwrap();
        let guard_first = pool
            .acquire_session(key, None, &[], None)
            .await
            .expect("first successful reuse must persist and deliver guard");
        assert!(
            guard_first.is_fresh(),
            "first successfully delivered guard for a new session must report is_fresh == true"
        );
        assert!(!pool
            .state
            .read()
            .await
            .unclaimed_fresh_sids
            .contains_key(key));
        drop(guard_first);

        // 3. Second successful delivery must report `is_fresh == false`.
        let guard_second = pool
            .acquire_session(key, None, &[], None)
            .await
            .expect("second reuse must succeed");
        assert!(
            !guard_second.is_fresh(),
            "second delivered guard must report is_fresh == false"
        );
        drop(guard_second);

        pool.shutdown().await;
    }

    /// Reproduces Important #1 (R25): `reset_session()` via `save_mapping_owned`
    /// must use the staged two-file rollback protocol so when `thread_resumable.json`
    /// fails with `EISDIR` (both preflight and mid-commit right after the first
    /// rename), `reset_session()` returns `Err` and rolls `thread_map.json` back
    /// cleanly, preserving the previous SID intact across restart.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn reset_session_sidecar_eisdir_rolls_back_thread_map_preserving_previous_sid() {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key = "acp:r25_reset_eisdir";

        let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        let prev_sid = pool
            .with_leased_connection(&guard, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(guard);

        let prev_map_json = std::fs::read_to_string(&mapping_path).unwrap();
        let prev_sidecar_json = std::fs::read_to_string(&sidecar_path).unwrap();

        // Case 1: `thread_resumable.json` is already a directory (`EISDIR` preflight).
        std::fs::remove_file(&sidecar_path).unwrap();
        std::fs::create_dir(&sidecar_path).unwrap();
        let err_preflight = pool
            .reset_session(key)
            .await
            .expect_err("reset_session must fail when thread_resumable.json is a directory");
        assert!(err_preflight
            .to_string()
            .contains("Failed to persist reset session state"));
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            prev_map_json,
            "preflight EISDIR on sidecar must preserve previous SID in thread_map.json"
        );
        assert!(!super::rollback_record_path_for(&mapping_path).exists());

        // Case 2: `thread_resumable.json` becomes a directory right AFTER the
        // first rename (`map_src -> map_dst`) during `reset_session()`.
        std::fs::remove_dir(&sidecar_path).unwrap();
        std::fs::write(&sidecar_path, &prev_sidecar_json).unwrap();
        // Restore active state so we exercise a live reset hitting mid-commit EISDIR.
        let guard2 = pool.acquire_session(key, None, &[], None).await.unwrap();
        let prev_sid_2 = pool
            .with_leased_connection(&guard2, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(guard2);
        let prev_map_json_2 = std::fs::read_to_string(&mapping_path).unwrap();
        let prev_sidecar_json_2 = std::fs::read_to_string(&sidecar_path).unwrap();

        super::arm_commit_after_map_rename_hook(
            mapping_path.clone(),
            Box::new(|_sidecar_src, sidecar_dst| {
                let _ = std::fs::remove_file(sidecar_dst);
                let _ = std::fs::create_dir(sidecar_dst);
            }),
        );

        let err_mid = pool
            .reset_session(key)
            .await
            .expect_err("mid-commit EISDIR on sidecar must fail reset_session");
        assert!(err_mid
            .to_string()
            .contains("Failed to persist reset session state"));
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            prev_map_json_2,
            "mid-commit EISDIR must roll thread_map.json back to previous SID"
        );
        assert!(!super::rollback_record_path_for(&mapping_path).exists());

        // Simulate restart after removing the bogus sidecar directory: previous
        // SID is intact on disk (never overwritten with `{}`).
        std::fs::remove_dir(&sidecar_path).unwrap();
        std::fs::write(&sidecar_path, &prev_sidecar_json_2).unwrap();
        let (restarted_map, restarted_resumable) =
            super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(restarted_map.get(key), Some(&prev_sid_2));
        assert_eq!(restarted_resumable.get(key), Some(&true));
        let _ = prev_sid;

        pool.shutdown().await;
    }

    /// Reproduces Important #2 (R25): when `session_meta.json` (`cwd`) fails
    /// with `EISDIR` during initial acquisition, the acquisition must return
    /// `Err` **without** publishing the new SID to `thread_map.json`, so a
    /// restart never sees an orphaned SID lacking its explicit `cwd`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn session_meta_eisdir_fails_before_publishing_new_sid_to_thread_map() {
        let dir = tempfile::tempdir().unwrap();
        let explicit_workdir = dir.path().join("explicit_r25_ws");
        std::fs::create_dir_all(&explicit_workdir).unwrap();
        let workdir_str = explicit_workdir.to_string_lossy().into_owned();
        let mapping_path = dir.path().join("thread_map.json");
        let meta_path = dir.path().join("session_meta.json");

        // Replace `session_meta.json` itself with a directory so `rename` fails with `EISDIR`.
        std::fs::create_dir(&meta_path).unwrap();
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key = "acp:r25_meta_eisdir";

        let err = pool
            .acquire_session(key, Some(workdir_str.as_str()), &[], None)
            .await
            .err()
            .expect("acquire_session must fail closed when session_meta.json is a directory");
        assert!(err.to_string().contains("Failed to persist session state"));

        // `thread_map.json` must NOT have been published with an orphaned SID!
        assert!(
            !mapping_path.exists(),
            "thread_map.json must not publish new SID when session_meta.json fails"
        );
        let (restarted_map, _) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(restarted_map.get(key), None);
        assert!(pool.state.read().await.persisted.get(key).is_none());
        assert!(pool
            .state
            .read()
            .await
            .unpersisted_meta_sids
            .contains_key(key));

        std::fs::remove_dir(&meta_path).unwrap();
        pool.shutdown().await;
    }

    /// Reproduces Important #3 (R25): after `session_meta.json` fails on
    /// initial acquisition of a newly created session, suspending that
    /// connection, removing the `session_meta.json` obstruction, and resuming
    /// the SAME SID must persist `session_meta.json` (`cwd`) before returning
    /// `Ok` and deliver `is_fresh == true` on the first eligible (`!restore_only`)
    /// `SessionGuard` (and `false` on the second).
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn suspend_and_resume_same_sid_after_meta_failure_persists_cwd_and_preserves_is_fresh() {
        let dir = tempfile::tempdir().unwrap();
        let explicit_workdir = dir.path().join("explicit_r25_suspend_ws");
        std::fs::create_dir_all(&explicit_workdir).unwrap();
        let expected_workdir = explicit_workdir.to_string_lossy().into_owned();
        let mapping_path = dir.path().join("thread_map.json");
        let meta_path = dir.path().join("session_meta.json");

        std::fs::create_dir(&meta_path).unwrap();
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key = "acp:r25_suspend_resume_fresh";

        // 1. Initial acquisition creates a fresh session (`session/new`) with
        // explicit `cwd`, but fails because `session_meta.json` is a directory.
        let err = pool
            .acquire_session(key, Some(expected_workdir.as_str()), &[], None)
            .await
            .err()
            .expect("initial acquire must fail when session_meta.json is obstructed");
        assert!(err.to_string().contains("Failed to persist session state"));
        assert!(!mapping_path.exists());
        let original_sid = pool
            .state
            .read()
            .await
            .unpersisted_meta_sids
            .get(key)
            .cloned()
            .flatten()
            .expect("unpersisted_meta_sids must record pending SID");
        assert_eq!(
            pool.state.read().await.unclaimed_fresh_sids.get(key),
            Some(&Some(original_sid.clone()))
        );

        // 2. While `session_meta.json` is still obstructed, `suspend_session`
        // must fail closed without publishing the SID to `thread_map.json`.
        let err_suspend = pool
            .suspend_session(key)
            .await
            .expect_err("suspend_session must fail closed while session_meta.json is obstructed");
        assert!(err_suspend
            .to_string()
            .contains("Failed to persist session metadata before suspend"));
        assert!(!mapping_path.exists());

        // 3. Remove the `session_meta.json` obstruction and suspend the active
        // connection BEFORE any guard was ever delivered: `cwd` is persisted
        // before suspending and `unclaimed_fresh_sids` survives for the same SID.
        std::fs::remove_dir(&meta_path).unwrap();
        pool.suspend_session(key).await.unwrap();
        assert_eq!(
            super::load_raw_workdirs(&meta_path).get(key),
            Some(&expected_workdir),
            "suspend_session must persist pending cwd into session_meta.json"
        );
        {
            let state = pool.state.read().await;
            assert_eq!(state.suspended.get(key), Some(&original_sid));
            assert!(!state.unpersisted_meta_sids.contains_key(key));
            assert_eq!(
                state.unclaimed_fresh_sids.get(key),
                Some(&Some(original_sid.clone())),
                "suspend of same SID must preserve unclaimed is_fresh"
            );
        }

        // 4. Resuming the same SID via `acquire_session` must deliver
        // `is_fresh == true` on the first eligible (`!restore_only`) guard.
        let guard_first = pool
            .acquire_session(key, None, &[], None)
            .await
            .expect("resuming same SID after clearing obstruction must succeed");
        assert!(
            guard_first.is_fresh(),
            "first eligible SessionGuard after resuming same unclaimed SID must report is_fresh == true"
        );
        let resumed_sid = pool
            .with_leased_connection(&guard_first, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        assert_eq!(resumed_sid, original_sid);

        // `session_meta.json` (`cwd`) and `thread_map.json` must BOTH be persisted
        // on disk *before* returning `Ok`, and pending flags cleared.
        let disk_meta = super::load_raw_workdirs(&meta_path);
        assert_eq!(
            disk_meta.get(key),
            Some(&expected_workdir),
            "resuming same SID must persist pending cwd into session_meta.json before returning Ok"
        );
        let (disk_map, disk_resumable) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(disk_map.get(key), Some(&original_sid));
        assert_eq!(disk_resumable.get(key), Some(&true));
        {
            let state = pool.state.read().await;
            assert!(!state.unpersisted_meta_sids.contains_key(key));
            assert!(!state.unclaimed_fresh_sids.contains_key(key));
            assert!(!state.unpersisted_active.contains_key(key));
        }
        drop(guard_first);

        // 4. Subsequent acquisition must report `is_fresh == false`.
        let guard_second = pool.acquire_session(key, None, &[], None).await.unwrap();
        assert!(!guard_second.is_fresh());
        drop(guard_second);

        pool.shutdown().await;
    }

    /// Reproduces Important #1 (R26): when `session_meta.json` fails with
    /// `EISDIR` on initial acquisition, neither `suspend_session()`,
    /// `reclaim_idle_session()`, nor `shutdown()` may publish the unconfirmed
    /// SID into `thread_map.json` while `cwd` metadata remains unpersisted.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn meta_eisdir_followed_by_suspend_and_shutdown_never_publishes_sid_without_cwd() {
        let dir = tempfile::tempdir().unwrap();
        let explicit_workdir = dir.path().join("explicit_r26_ws");
        std::fs::create_dir_all(&explicit_workdir).unwrap();
        let expected_workdir = explicit_workdir.to_string_lossy().into_owned();
        let mapping_path = dir.path().join("thread_map.json");
        let meta_path = dir.path().join("session_meta.json");

        std::fs::create_dir(&meta_path).unwrap();
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key = "acp:r26_meta_eisdir_suspend_shutdown";

        // 1. Initial acquisition with explicit `cwd` fails closed on `session_meta.json` EISDIR.
        let err_acquire = pool
            .acquire_session(key, Some(expected_workdir.as_str()), &[], None)
            .await
            .err()
            .expect("initial acquire must fail when session_meta.json is obstructed");
        assert!(err_acquire
            .to_string()
            .contains("Failed to persist session state"));
        assert!(!mapping_path.exists());
        assert!(pool
            .state
            .read()
            .await
            .unpersisted_meta_sids
            .contains_key(key));

        // 2. `suspend_session` while `session_meta.json` is STILL obstructed must
        // fail closed without mutating `PoolState` or publishing `thread_map.json`.
        let err_suspend = pool
            .suspend_session(key)
            .await
            .expect_err("suspend_session must fail closed when pending cwd fails to persist");
        assert!(err_suspend
            .to_string()
            .contains("Failed to persist session metadata before suspend"));
        assert!(!mapping_path.exists());
        {
            let state = pool.state.read().await;
            assert!(state.active.contains_key(key));
            assert!(state.persisted.get(key).is_none());
            assert!(state.suspended.get(key).is_none());
            assert!(state.unpersisted_meta_sids.contains_key(key));
        }

        // 3. Background idle reclaim must skip sessions with unpersisted `cwd` metadata.
        assert!(
            !pool.reclaim_idle_session(0).await,
            "reclaim_idle_session must skip active session with unpersisted cwd metadata"
        );
        assert!(!mapping_path.exists());

        // 4. `shutdown()` while `session_meta.json` is STILL obstructed must omit
        // the unconfirmed SID from `thread_map.json` so restart never sees an
        // orphaned SID without its explicit `cwd`.
        pool.shutdown().await;
        let (disk_map, _) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(
            disk_map.get(key),
            None,
            "shutdown() must omit SID whose cwd failed to persist from thread_map.json"
        );

        std::fs::remove_dir(&meta_path).unwrap();
    }

    /// Reproduces Important #2 (R26): when `session_meta.json` succeeds during
    /// initial acquisition with `ws_a` and `thread_map.json` promotion fails,
    /// `session_meta.json` must be rolled back (and startup must also ignore
    /// any orphaned `cwd` lacking a confirmed SID) so a later acquisition with
    /// `ws_b` runs in `ws_b` instead of orphaned `ws_a`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn mapping_promotion_failure_after_meta_write_rolls_back_meta_preventing_orphan_cwd() {
        let dir = tempfile::tempdir().unwrap();
        let ws_a = dir.path().join("ws_a");
        let ws_b = dir.path().join("ws_b");
        std::fs::create_dir_all(&ws_a).unwrap();
        std::fs::create_dir_all(&ws_b).unwrap();
        let ws_a_str = ws_a.to_string_lossy().into_owned();
        let ws_b_str = ws_b.to_string_lossy().into_owned();
        let mapping_path = dir.path().join("thread_map.json");
        let meta_path = dir.path().join("session_meta.json");
        let map_tmp_dir = mapping_path.with_extension("json.tmp");
        let key = "acp:r26_orphan_cwd_rollback";

        // 1. Obstruct `thread_map.json.tmp` (`EISDIR`) while `session_meta.json` is writable:
        // initial acquisition writes `ws_a` to `session_meta.json`, fails mapping
        // promotion, and must roll `session_meta.json` back immediately.
        std::fs::create_dir(&map_tmp_dir).unwrap();
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let err = pool
            .acquire_session(key, Some(ws_a_str.as_str()), &[], None)
            .await
            .err()
            .expect("acquire must fail when mapping promotion hits EISDIR");
        assert!(err.to_string().contains("Failed to persist session state"));
        assert!(!mapping_path.exists());
        assert_eq!(
            super::load_raw_workdirs(&meta_path).get(key),
            None,
            "failed mapping promotion must roll back ws_a from session_meta.json"
        );
        {
            let state = pool.state.read().await;
            let entry = state.unpersisted_active.get(key).unwrap();
            assert!(entry.needs_mapping);
            assert!(entry.needs_meta);
        }

        // Shutdown while `thread_map.json.tmp` is still obstructed (no SID published).
        pool.shutdown().await;
        std::fs::remove_dir(&map_tmp_dir).unwrap();
        assert_eq!(
            super::SessionPool::load_persisted_state(&mapping_path)
                .0
                .get(key),
            None
        );

        // 2. Also verify startup defense-in-depth: even if a crash left an
        // orphaned `ws_a` in `session_meta.json` with no SID in `thread_map.json`,
        // restart filters it out and a new acquisition with `ws_b` uses `ws_b`.
        std::fs::write(
            &meta_path,
            serde_json::to_string_pretty(&HashMap::from([(key, ws_a_str.as_str())])).unwrap(),
        )
        .unwrap();
        let restarted = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        assert_eq!(
            restarted.state.read().await.session_workdirs.get(key),
            None,
            "startup must discard orphaned session_workdirs without a confirmed SID"
        );
        let guard = restarted
            .acquire_session(key, Some(ws_b_str.as_str()), &[], None)
            .await
            .expect("fresh acquire with ws_b after restart must succeed");
        assert_eq!(
            restarted.state.read().await.session_workdirs.get(key),
            Some(&ws_b_str),
            "new acquisition must use explicit ws_b rather than orphaned ws_a"
        );
        assert_eq!(
            super::load_raw_workdirs(&meta_path).get(key),
            Some(&ws_b_str)
        );
        drop(guard);
        restarted.shutdown().await;
    }

    /// Reproduces Important #3 (R26): when `reset_session()` fails because
    /// `thread_resumable.json` hits `EISDIR` (both preflight and mid-commit),
    /// BOTH the SID in `thread_map.json` AND the explicit `cwd` in memory and
    /// `session_meta.json` must remain intact.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn reset_session_sidecar_eisdir_preserves_both_sid_and_cwd_in_session_meta() {
        let dir = tempfile::tempdir().unwrap();
        let explicit_workdir = dir.path().join("explicit_r26_reset_ws");
        std::fs::create_dir_all(&explicit_workdir).unwrap();
        let expected_workdir = explicit_workdir.to_string_lossy().into_owned();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let meta_path = dir.path().join("session_meta.json");
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key = "acp:r26_reset_preserve_cwd";

        let guard = pool
            .acquire_session(key, Some(expected_workdir.as_str()), &[], None)
            .await
            .unwrap();
        let sid = pool
            .with_leased_connection(&guard, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(guard);
        assert_eq!(
            super::load_raw_workdirs(&meta_path).get(key),
            Some(&expected_workdir)
        );
        let prev_sidecar_json = std::fs::read_to_string(&sidecar_path).unwrap();

        // Case 1: preflight EISDIR on `thread_resumable.json`.
        std::fs::remove_file(&sidecar_path).unwrap();
        std::fs::create_dir(&sidecar_path).unwrap();
        let err_preflight = pool
            .reset_session(key)
            .await
            .expect_err("reset_session must fail on preflight sidecar EISDIR");
        assert!(err_preflight
            .to_string()
            .contains("Failed to persist reset session state"));
        {
            let state = pool.state.read().await;
            assert!(state.active.contains_key(key));
            assert_eq!(state.persisted.get(key), Some(&sid));
            assert_eq!(state.session_workdirs.get(key), Some(&expected_workdir));
        }
        assert_eq!(
            super::load_raw_workdirs(&meta_path).get(key),
            Some(&expected_workdir),
            "preflight reset failure must preserve explicit cwd in session_meta.json"
        );
        assert_eq!(
            super::SessionPool::load_persisted_state(&mapping_path)
                .0
                .get(key),
            Some(&sid)
        );

        // Case 2: mid-commit EISDIR on `thread_resumable.json` right after first rename.
        std::fs::remove_dir(&sidecar_path).unwrap();
        std::fs::write(&sidecar_path, &prev_sidecar_json).unwrap();
        super::arm_commit_after_map_rename_hook(
            mapping_path.clone(),
            Box::new(|_sidecar_src, sidecar_dst| {
                let _ = std::fs::remove_file(sidecar_dst);
                let _ = std::fs::create_dir(sidecar_dst);
            }),
        );
        let err_mid = pool
            .reset_session(key)
            .await
            .expect_err("reset_session must fail on mid-commit sidecar EISDIR");
        assert!(err_mid
            .to_string()
            .contains("Failed to persist reset session state"));
        {
            let state = pool.state.read().await;
            assert!(state.active.contains_key(key));
            assert_eq!(state.persisted.get(key), Some(&sid));
            assert_eq!(state.session_workdirs.get(key), Some(&expected_workdir));
        }
        assert_eq!(
            super::load_raw_workdirs(&meta_path).get(key),
            Some(&expected_workdir),
            "mid-commit reset failure must preserve explicit cwd in session_meta.json"
        );
        assert_eq!(
            super::SessionPool::load_persisted_state(&mapping_path)
                .0
                .get(key),
            Some(&sid)
        );

        // Case 3: once obstruction is cleared, restart observes both SID and `cwd`,
        // and a subsequent successful `reset_session()` clears both cleanly.
        std::fs::remove_dir(&sidecar_path).unwrap();
        std::fs::write(&sidecar_path, &prev_sidecar_json).unwrap();
        pool.shutdown().await;

        let restarted = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        {
            let state = restarted.state.read().await;
            assert_eq!(state.suspended.get(key), Some(&sid));
            assert_eq!(state.session_workdirs.get(key), Some(&expected_workdir));
        }
        let guard_resumed = restarted
            .acquire_session(key, None, &[], None)
            .await
            .unwrap();
        drop(guard_resumed);
        restarted.reset_session(key).await.unwrap();
        assert_eq!(
            super::SessionPool::load_persisted_state(&mapping_path)
                .0
                .get(key),
            None
        );
        assert_eq!(
            super::load_raw_workdirs(&meta_path).get(key),
            None,
            "successful reset_session must remove cwd from session_meta.json"
        );
        restarted.shutdown().await;
    }

    /// Reproduces Important #4 (R26): when an initial acquisition is cancelled
    /// after `session/new` while mapping persistence finishes in the shielded
    /// worker, `thread_fresh.json` must persist `(key -> sid)` across
    /// `shutdown()` and restart, survive `restore_for_config` (`restore_only`),
    /// and deliver `is_fresh == true` on the FIRST eligible `SessionGuard`
    /// after restart (clearing `thread_fresh.json`) and `false` on the second.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cancelled_initial_acquire_persists_fresh_marker_across_shutdown_and_restart() {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let fresh_path = super::fresh_path_for(&mapping_path);
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key = "acp:r26_fresh_marker_restart";

        // 1. Pause the shielded mapping writer of initial `acquire_session`,
        // cancel the caller BEFORE `claim_fresh_for_guard` runs, then let the
        // shielded writer finish persisting `thread_map.json` + `thread_fresh.json`.
        let reached = Arc::new(tokio::sync::Notify::new());
        let (resume_tx, resume_rx) = std::sync::mpsc::channel();
        super::arm_mapping_write_pause(mapping_path.clone(), 1, Arc::clone(&reached), resume_rx);

        let pool_c = Arc::clone(&pool);
        let acquire_task =
            tokio::spawn(async move { pool_c.acquire_session(key, None, &[], None).await });
        wait_notified(&reached, "reached").await;
        acquire_task.abort();
        let _ = acquire_task.await;
        resume_tx.send(()).unwrap();

        // Wait for the shielded writer to finish persisting both files.
        let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(5);
        while !fresh_path.exists()
            || !mapping_path.exists()
            || super::rollback_record_path_for(&mapping_path).exists()
        {
            assert!(
                tokio::time::Instant::now() < deadline,
                "timed out waiting for shielded writer to persist thread_fresh.json"
            );
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        let original_sid = super::SessionPool::load_persisted_state(&mapping_path)
            .0
            .get(key)
            .cloned()
            .expect("shielded writer must persist SID into thread_map.json");
        assert_eq!(
            super::SessionPool::load_mapping(&fresh_path).get(key),
            Some(&original_sid),
            "unclaimed fresh marker must be persisted in thread_fresh.json"
        );

        // 2. Shut down the pool and verify `thread_fresh.json` survives shutdown.
        pool.shutdown().await;
        assert_eq!(
            super::SessionPool::load_mapping(&fresh_path).get(key),
            Some(&original_sid),
            "shutdown() must preserve unclaimed fresh marker on disk for restart"
        );

        // 3. Restart the pool from disk via the exact production startup loader.
        let restarted = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        assert_eq!(
            restarted.state.read().await.unclaimed_fresh_sids.get(key),
            Some(&Some(original_sid.clone())),
            "restarted pool must recover unclaimed_fresh_sids from thread_fresh.json"
        );

        // 4. `restore_for_config` (`restore_only == true`) must NOT steal `is_fresh`.
        restarted.restore_for_config(key, &[], None).await.unwrap();
        assert_eq!(
            restarted.state.read().await.unclaimed_fresh_sids.get(key),
            Some(&Some(original_sid.clone()))
        );
        assert!(fresh_path.exists());

        // 5. First eligible (`!restore_only`) `acquire_session` after restart
        // must resume the SAME SID, report `is_fresh == true`, and clear `thread_fresh.json`.
        let guard_first = restarted
            .acquire_session(key, None, &[], None)
            .await
            .expect("first eligible acquire after restart must succeed");
        assert!(
            guard_first.is_fresh(),
            "first eligible SessionGuard after restart of unclaimed session must report is_fresh == true"
        );
        let resumed_sid = restarted
            .with_leased_connection(&guard_first, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        assert_eq!(resumed_sid, original_sid);
        assert!(
            !fresh_path.exists(),
            "claiming is_fresh must clear thread_fresh.json on disk"
        );
        assert!(!restarted
            .state
            .read()
            .await
            .unclaimed_fresh_sids
            .contains_key(key));
        drop(guard_first);

        // 6. Second eligible acquisition must report `is_fresh == false`.
        let guard_second = restarted
            .acquire_session(key, None, &[], None)
            .await
            .unwrap();
        assert!(!guard_second.is_fresh());
        drop(guard_second);

        restarted.shutdown().await;
    }

    /// Reproduces Important #1 (R27): resuming an already-confirmed `(SID, cwd)`
    /// pair with the same `cwd` while `session_meta.json.tmp` is obstructed
    /// (`EISDIR`), followed by `shutdown()`, must NEVER erase the confirmed
    /// `(SID, cwd)` from `thread_map.json` or `session_meta.json`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn confirmed_cwd_rewrite_eisdir_on_resume_and_shutdown_preserves_sid_and_cwd() {
        let dir = tempfile::tempdir().unwrap();
        let explicit_workdir = dir.path().join("confirmed_r27_ws");
        std::fs::create_dir_all(&explicit_workdir).unwrap();
        let expected_workdir = explicit_workdir.to_string_lossy().into_owned();
        let mapping_path = dir.path().join("thread_map.json");
        let meta_path = dir.path().join("session_meta.json");
        let meta_tmp_dir = meta_path.with_extension("json.tmp");
        let key = "acp:r27_confirmed_cwd_eisdir";

        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let guard_1 = pool
            .acquire_session(key, Some(expected_workdir.as_str()), &[], None)
            .await
            .unwrap();
        let sid = pool
            .with_leased_connection(&guard_1, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(guard_1);
        pool.suspend_session(key).await.unwrap();
        assert_eq!(
            super::SessionPool::load_persisted_state(&mapping_path)
                .0
                .get(key),
            Some(&sid)
        );
        assert_eq!(
            super::load_raw_workdirs(&meta_path).get(key),
            Some(&expected_workdir)
        );

        // Obstruct `session_meta.json.tmp` (`EISDIR`) before resuming with the SAME `cwd`.
        std::fs::create_dir(&meta_tmp_dir).unwrap();
        let guard_2 = pool
            .acquire_session(key, Some(expected_workdir.as_str()), &[], None)
            .await
            .expect("resuming already-confirmed (SID, cwd) must succeed without rewriting session_meta.json");
        let resumed_sid = pool
            .with_leased_connection(&guard_2, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        assert_eq!(resumed_sid, sid);
        assert!(!pool
            .state
            .read()
            .await
            .unpersisted_meta_sids
            .contains_key(key));
        drop(guard_2);

        // Even if a rewrite mark were pending while `persisted_workdirs` already
        // confirmed `(sid, expected_workdir)`, `shutdown()` must STILL preserve
        // `(SID, cwd)` on disk instead of deleting it from `thread_map.json`.
        pool.state
            .write()
            .await
            .unpersisted_meta_sids
            .insert(key.to_string(), Some(sid.clone()));
        pool.shutdown().await;
        std::fs::remove_dir(&meta_tmp_dir).unwrap();

        let (disk_map, disk_resumable) = super::SessionPool::load_persisted_state(&mapping_path);
        assert_eq!(
            disk_map.get(key),
            Some(&sid),
            "shutdown() must preserve already-confirmed SID in thread_map.json"
        );
        assert_eq!(disk_resumable.get(key), Some(&true));
        assert_eq!(
            super::load_raw_workdirs(&meta_path).get(key),
            Some(&expected_workdir),
            "shutdown() must preserve already-confirmed cwd in session_meta.json"
        );
    }

    /// Reproduces Important #2 (R27): when `thread_resumable.json` is unreadable
    /// (`chmod 000`) alongside a completed `thread_map.rollback.json` at startup,
    /// unlocking the sidecar and triggering late reconciliation must recover
    /// the confirmed SID, `cwd` (`session_meta.json`), AND `is_fresh`
    /// (`thread_fresh.json`).
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn unreadable_sidecar_at_startup_late_reconciliation_recovers_sid_cwd_and_is_fresh() {
        use std::os::unix::fs::PermissionsExt;

        let dir = tempfile::tempdir().unwrap();
        let explicit_workdir = dir.path().join("reconcile_r27_ws");
        std::fs::create_dir_all(&explicit_workdir).unwrap();
        let expected_workdir = explicit_workdir.to_string_lossy().into_owned();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let rollback_record_path = super::rollback_record_path_for(&mapping_path);
        let meta_path = dir.path().join("session_meta.json");
        let fresh_path = super::fresh_path_for(&mapping_path);
        let key = "acp:r27_late_reconcile_all";

        // 1. Create a real mock session with explicit `cwd` and persist its
        // unclaimed fresh marker in `thread_fresh.json`.
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let guard_seed = pool
            .acquire_session(key, Some(expected_workdir.as_str()), &[], None)
            .await
            .unwrap();
        let committed_sid = pool
            .with_leased_connection(&guard_seed, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(guard_seed);
        pool.shutdown().await;

        std::fs::write(
            &fresh_path,
            serde_json::to_string_pretty(&HashMap::from([(key, committed_sid.as_str())])).unwrap(),
        )
        .unwrap();
        let committed_map_json = std::fs::read_to_string(&mapping_path).unwrap();
        let committed_sidecar_json = std::fs::read_to_string(&sidecar_path).unwrap();
        assert_eq!(
            super::load_raw_workdirs(&meta_path).get(key),
            Some(&expected_workdir)
        );
        assert_eq!(
            super::SessionPool::load_mapping(&fresh_path).get(key),
            Some(&committed_sid)
        );

        // 2. Place a completed `thread_map.rollback.json` (`prev_map_exists = false`)
        // and make `thread_resumable.json` unreadable (`chmod 000`) before restart.
        let record = super::PendingMapRollbackRecord {
            expected_map_json: committed_map_json,
            expected_sidecar_json: Some(committed_sidecar_json),
            prev_map_exists: false,
            prev_map_bytes: None,
            prev_map_backup: None,
            ..Default::default()
        };
        std::fs::write(
            &rollback_record_path,
            serde_json::to_string_pretty(&record).unwrap(),
        )
        .unwrap();
        std::fs::set_permissions(&sidecar_path, std::fs::Permissions::from_mode(0o000)).unwrap();

        let restarted = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        assert!(restarted.has_pending_rollback());
        {
            let state = restarted.state.read().await;
            assert!(state.suspended.get(key).is_none());
            assert!(state.session_workdirs.get(key).is_none());
            assert!(state.unclaimed_fresh_sids.get(key).is_none());
        }

        // 3. Unblock `thread_resumable.json` and acquire the session: late
        // reconciliation must recover SID, `cwd`, AND `is_fresh = true`.
        std::fs::set_permissions(&sidecar_path, std::fs::Permissions::from_mode(0o644)).unwrap();
        let guard_first = restarted
            .acquire_session(key, None, &[], None)
            .await
            .expect("late reconciliation after unlocking sidecar must succeed");
        assert!(
            guard_first.is_fresh(),
            "late reconciliation must recover unclaimed is_fresh = true from thread_fresh.json"
        );
        let resumed_sid = restarted
            .with_leased_connection(&guard_first, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        assert_eq!(
            resumed_sid, committed_sid,
            "late reconciliation must resume the confirmed SID"
        );
        assert_eq!(
            restarted.state.read().await.session_workdirs.get(key),
            Some(&expected_workdir),
            "late reconciliation must recover cwd from session_meta.json"
        );
        assert!(!fresh_path.exists());
        drop(guard_first);

        let guard_second = restarted
            .acquire_session(key, None, &[], None)
            .await
            .unwrap();
        assert!(!guard_second.is_fresh());
        drop(guard_second);

        restarted.shutdown().await;
    }

    /// Reproduces Important #3 (R27): when a capability transition writes
    /// `session_meta.json` ahead of `rollback_guard.commit_async` (and also in
    /// `save_active_session_mapping_owned`) and the second `rename` fails with
    /// `ENOENT`, rollback must restore BOTH `thread_map.json` AND
    /// `session_meta.json` (and startup must never associate a `cwd` bound to
    /// an aborted new SID with the preserved old SID).
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn capability_promotion_enoent_after_pre_commit_meta_rolls_back_cwd_preserving_old_sid() {
        let dir = tempfile::tempdir().unwrap();
        let aborted_workdir = dir.path().join("aborted_r27_ws");
        std::fs::create_dir_all(&aborted_workdir).unwrap();
        let aborted_workdir_str = aborted_workdir.to_string_lossy().into_owned();
        let mapping_path = dir.path().join("thread_map.json");
        let meta_path = dir.path().join("session_meta.json");
        let key = "acp:r27_cap_promo_enoent";

        // 1. Create a NonResumable session in the default directory (no `session_meta.json` entry).
        let pool_old = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, false));
        let guard_old = pool_old
            .acquire_session(key, None, &[], None)
            .await
            .unwrap();
        let old_sid = pool_old
            .with_leased_connection(&guard_old, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(guard_old);
        pool_old.shutdown().await;
        assert_eq!(
            super::SessionPool::load_persisted_state(&mapping_path)
                .0
                .get(key),
            Some(&old_sid)
        );
        assert!(!meta_path.exists());

        // 2. Part A (exact `pre_commit_persisted` -> `save_meta` -> `rollback_guard.commit_async`
        // path): configure a mock agent returning `old_sid` with `loadSession=true`,
        // seed `thread_map.json` with a differing map so both `map_src` and
        // `sidecar_src` are staged (dual-file rollback), and delete `sidecar_src`
        // right after the first rename to force `ENOENT` on the second rename.
        let fixed_script = dir.path().join("fixed_sid_mock.py");
        std::fs::write(
            &fixed_script,
            r#"#!/usr/bin/env python3
import json, os, sys
fixed_sid = os.environ["FIXED_SID"]
def send(**fields):
    print(json.dumps({"jsonrpc": "2.0", **fields}), flush=True)
for line in sys.stdin:
    req = json.loads(line)
    m = req.get("method")
    if m == "initialize":
        send(id=req["id"], result={"agentCapabilities": {"loadSession": True}})
    elif m == "session/new":
        send(id=req["id"], result={"sessionId": fixed_sid})
"#,
        )
        .unwrap();
        let mut pool_cap = test_pool_with_mock_agent_restarted(&dir, 2, None, None, true);
        pool_cap.config.args = vec![fixed_script.to_string_lossy().into_owned()];
        pool_cap
            .config
            .env
            .insert("FIXED_SID".into(), old_sid.clone());
        let prev_map_json =
            serde_json::to_string_pretty(&HashMap::from([("other_key", "other_sid")])).unwrap();
        std::fs::write(&mapping_path, &prev_map_json).unwrap();
        super::arm_commit_after_map_rename_hook(
            mapping_path.clone(),
            Box::new(|sidecar_src, _sidecar_dst| {
                let _ = std::fs::remove_file(sidecar_src);
            }),
        );

        let err_cap = pool_cap
            .acquire_session(key, Some(aborted_workdir_str.as_str()), &[], None)
            .await
            .err()
            .expect("second rename ENOENT must abort staged capability promotion");
        assert!(err_cap
            .to_string()
            .contains("Failed to commit updated session resumability state"));
        assert_eq!(
            std::fs::read_to_string(&mapping_path).unwrap(),
            prev_map_json,
            "staged capability promotion ENOENT must roll back thread_map.json"
        );
        assert!(
            !meta_path.exists(),
            "staged capability promotion ENOENT must roll back pre-commit session_meta.json"
        );
        assert_eq!(pool_cap.state.read().await.session_workdirs.get(key), None);
        // Restore original `thread_map.json` (`key -> old_sid`) for Part B.
        let old_map_json = serde_json::to_string_pretty(&HashMap::from([(key, &old_sid)])).unwrap();
        std::fs::write(&mapping_path, &old_map_json).unwrap();
        pool_cap.shutdown().await;

        // 3. Part B (`old_sid -> new_sid` via `save_active_session_mapping_owned`
        // with `ENOENT` on the second rename): both `thread_map.json` (`old_sid`)
        // and `session_meta.json` (no `aborted_workdir`) must roll back cleanly.
        let pool_upgrade = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        super::arm_commit_after_map_rename_hook(
            mapping_path.clone(),
            Box::new(|sidecar_src, _sidecar_dst| {
                let _ = std::fs::remove_file(sidecar_src);
            }),
        );

        let err = pool_upgrade
            .acquire_session(key, Some(aborted_workdir_str.as_str()), &[], None)
            .await
            .err()
            .expect("second rename ENOENT must abort active session persistence");
        assert!(err.to_string().contains("Failed to persist session state"));
        assert_eq!(
            super::SessionPool::load_persisted_state(&mapping_path)
                .0
                .get(key),
            Some(&old_sid),
            "thread_map.json must roll back to old_sid"
        );
        assert_eq!(
            super::load_raw_workdirs(&meta_path).get(key),
            None,
            "session_meta.json must roll back so aborted cwd does not remain on disk"
        );
        // 4. Simulate a crash/restart right after the failed commit (before any
        // subsequent graceful `shutdown()`): restart must observe `old_sid` with
        // NO aborted `cwd` (and even if a SID-bound entry for `aborted_sid`
        // remained in `session_meta.json`, startup must still discard it because
        // `aborted_sid != old_sid`).
        let restarted_clean = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        {
            let state = restarted_clean.state.read().await;
            assert_eq!(state.suspended.get(key), Some(&old_sid));
            assert_eq!(state.session_workdirs.get(key), None);
        }
        restarted_clean.shutdown().await;

        std::fs::write(
            &meta_path,
            serde_json::to_string_pretty(&HashMap::from([(
                key,
                super::PersistedWorkdirValue::Bound {
                    session_id: "sess_aborted_other".to_string(),
                    cwd: aborted_workdir_str,
                },
            )]))
            .unwrap(),
        )
        .unwrap();
        let restarted = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        {
            let state = restarted.state.read().await;
            assert_eq!(state.suspended.get(key), Some(&old_sid));
            assert_eq!(
                state.session_workdirs.get(key),
                None,
                "startup must never attach a cwd bound to an aborted SID onto old_sid"
            );
        }
        restarted.shutdown().await;
        pool_upgrade.shutdown().await;
    }

    /// Reproduces Important #4 (R27): when cleaning `session_meta.json` fails
    /// (`EISDIR`) during `reset_session()`, `reset_session()` must return `Err`
    /// (preserving coherent state for retry), and a successor SID created after
    /// reset must never inherit the previous SID's `cwd`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn reset_session_meta_eisdir_propagates_error_and_successor_sid_never_inherits_old_cwd() {
        let dir = tempfile::tempdir().unwrap();
        let old_workdir = dir.path().join("old_r27_reset_ws");
        std::fs::create_dir_all(&old_workdir).unwrap();
        let old_workdir_str = old_workdir.to_string_lossy().into_owned();
        let mapping_path = dir.path().join("thread_map.json");
        let meta_path = dir.path().join("session_meta.json");
        let meta_tmp_dir = meta_path.with_extension("json.tmp");
        let key = "acp:r27_reset_meta_eisdir";

        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let guard_1 = pool
            .acquire_session(key, Some(old_workdir_str.as_str()), &[], None)
            .await
            .unwrap();
        let old_sid = pool
            .with_leased_connection(&guard_1, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(guard_1);
        assert_eq!(
            super::load_raw_workdirs(&meta_path).get(key),
            Some(&old_workdir_str)
        );

        // 1. Obstruct `session_meta.json.tmp` (`EISDIR`): `reset_session` must
        // propagate `Err` instead of swallowing the failure, keeping SID and `cwd`
        // intact for retry.
        std::fs::create_dir(&meta_tmp_dir).unwrap();
        let err = pool
            .reset_session(key)
            .await
            .expect_err("reset_session must propagate error when session_meta.json cleanup fails");
        assert!(err
            .to_string()
            .contains("Failed to persist reset session metadata"));
        {
            let state = pool.state.read().await;
            assert!(state.active.contains_key(key));
            assert_eq!(state.persisted.get(key), Some(&old_sid));
            assert_eq!(state.session_workdirs.get(key), Some(&old_workdir_str));
        }
        assert_eq!(
            super::SessionPool::load_persisted_state(&mapping_path)
                .0
                .get(key),
            Some(&old_sid)
        );

        // 2. Unblock `session_meta.json.tmp`: retry succeeds and clears both files.
        std::fs::remove_dir(&meta_tmp_dir).unwrap();
        pool.reset_session(key)
            .await
            .expect("retry reset_session after unblocking meta must succeed");
        assert_eq!(super::load_raw_workdirs(&meta_path).get(key), None);
        assert_eq!(
            super::SessionPool::load_persisted_state(&mapping_path)
                .0
                .get(key),
            None
        );

        // 3. Create a successor session in the default directory, then verify
        // that even if a stale `session_meta.json` entry for `old_sid` existed on
        // disk, restart never lets `new_sid` inherit `old_sid`'s `cwd`.
        let guard_2 = pool.acquire_session(key, None, &[], None).await.unwrap();
        let new_sid = pool
            .with_leased_connection(&guard_2, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        assert_ne!(new_sid, old_sid);
        drop(guard_2);
        pool.shutdown().await;

        std::fs::write(
            &meta_path,
            serde_json::to_string_pretty(&HashMap::from([(
                key,
                super::PersistedWorkdirValue::Bound {
                    session_id: old_sid,
                    cwd: old_workdir_str,
                },
            )]))
            .unwrap(),
        )
        .unwrap();
        let restarted = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        {
            let state = restarted.state.read().await;
            assert_eq!(state.suspended.get(key), Some(&new_sid));
            assert_eq!(
                state.session_workdirs.get(key),
                None,
                "successor SID must never inherit a cwd bound to a reset predecessor SID"
            );
        }
        restarted.shutdown().await;
    }

    /// Reproduces Important #5 (R27):
    /// - If removing `thread_fresh.json` fails (`EISDIR`), `acquire_session`
    ///   must return `Err` without delivering `is_fresh == true` (preventing
    ///   duplicate fresh delivery after restart).
    /// - If the caller cancels while the shielded worker is clearing
    ///   `thread_fresh.json` (even AFTER `thread_fresh.json` was deleted on
    ///   disk), the worker must restore `unclaimed_fresh_sids` and
    ///   `thread_fresh.json` before releasing `mapping_persist_mu`, so the
    ///   first effective delivery (even after shutdown + restart) still reports
    ///   `is_fresh == true` once and `false` thereafter.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn fresh_marker_clear_failure_fails_closed_and_cancel_during_clear_restores_fresh_marker()
    {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let fresh_path = super::fresh_path_for(&mapping_path);
        let key = "acp:r27_fresh_clear_safety";

        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));

        // 1. Install an unclaimed fresh session (`thread_map.json` + `thread_fresh.json`)
        // by cancelling initial acquire right before `claim_fresh_for_guard`.
        let reached_stage = Arc::new(tokio::sync::Notify::new());
        let (resume_stage_tx, resume_stage_rx) = std::sync::mpsc::channel();
        super::arm_mapping_write_pause(
            mapping_path.clone(),
            1,
            Arc::clone(&reached_stage),
            resume_stage_rx,
        );
        let pool_c = Arc::clone(&pool);
        let initial_task =
            tokio::spawn(async move { pool_c.acquire_session(key, None, &[], None).await });
        wait_notified(&reached_stage, "reached_stage").await;
        initial_task.abort();
        let _ = initial_task.await;
        resume_stage_tx.send(()).unwrap();

        let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(5);
        while !fresh_path.exists()
            || !mapping_path.exists()
            || super::rollback_record_path_for(&mapping_path).exists()
        {
            assert!(tokio::time::Instant::now() < deadline);
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        let original_sid = super::SessionPool::load_persisted_state(&mapping_path)
            .0
            .get(key)
            .cloned()
            .unwrap();
        let saved_fresh_json = std::fs::read_to_string(&fresh_path).unwrap();

        // 2. Replace `thread_fresh.json` with a directory (`EISDIR`): attempting
        // to claim `is_fresh` must fail closed (`Err`) without delivering `is_fresh = true`.
        std::fs::remove_file(&fresh_path).unwrap();
        std::fs::create_dir(&fresh_path).unwrap();
        let err_clear = pool
            .acquire_session(key, None, &[], None)
            .await
            .err()
            .expect("acquire_session must fail closed when clearing thread_fresh.json fails");
        assert!(err_clear
            .to_string()
            .contains("Failed to clear fresh session marker"));
        assert_eq!(
            pool.state.read().await.unclaimed_fresh_sids.get(key),
            Some(&Some(original_sid.clone())),
            "failed clear must keep unclaimed_fresh_sids intact"
        );

        // Restore `thread_fresh.json` as a regular file.
        std::fs::remove_dir(&fresh_path).unwrap();
        std::fs::write(&fresh_path, &saved_fresh_json).unwrap();

        // 3. Cancel caller right AFTER `thread_fresh.json` has been deleted on
        // disk and BEFORE `guard` is delivered: the shielded worker must restore
        // `unclaimed_fresh_sids` and `thread_fresh.json` before releasing `persist_guard`.
        let reached_clear = Arc::new(tokio::sync::Notify::new());
        let (resume_clear_tx, resume_clear_rx) = std::sync::mpsc::channel();
        super::arm_after_fresh_clear_pause(
            mapping_path.clone(),
            Arc::clone(&reached_clear),
            resume_clear_rx,
        );

        let pool_c2 = Arc::clone(&pool);
        let cancel_task =
            tokio::spawn(async move { pool_c2.acquire_session(key, None, &[], None).await });
        wait_notified(&reached_clear, "reached_clear").await;
        assert!(
            !fresh_path.exists(),
            "thread_fresh.json was already deleted when caller cancelled"
        );
        cancel_task.abort();
        let _ = cancel_task.await;
        resume_clear_tx.send(()).unwrap();

        // `shutdown()` acquires `mapping_persist_mu`, guaranteeing the shielded
        // worker finished restoring `thread_fresh.json` before shutdown inspects it.
        pool.shutdown().await;
        assert_eq!(
            super::SessionPool::load_mapping(&fresh_path).get(key),
            Some(&original_sid),
            "cancelled fresh claim must restore thread_fresh.json on disk before releasing persist_guard"
        );

        // 4. Restart and confirm first effective delivery gets `is_fresh == true`
        // once, clears `thread_fresh.json`, and second delivery gets `false`.
        let restarted = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        let guard_first = restarted
            .acquire_session(key, None, &[], None)
            .await
            .expect("first effective delivery after cancelled claim + restart must succeed");
        assert!(
            guard_first.is_fresh(),
            "first effective delivery must receive is_fresh == true"
        );
        assert!(!fresh_path.exists());
        drop(guard_first);

        let guard_second = restarted
            .acquire_session(key, None, &[], None)
            .await
            .unwrap();
        assert!(
            !guard_second.is_fresh(),
            "second delivery must receive is_fresh == false"
        );
        drop(guard_second);

        restarted.shutdown().await;
    }

    /// Reproduces Important #1 (R28): when a replacement SID starts in the
    /// thread's previously stored workspace WITHOUT an explicit `workdir`
    /// override on the acquisition, `session_meta.json` must re-bind
    /// `(new_sid, inherited_cwd)` before publishing `new_sid` so `session/load`
    /// after restart loads in the inherited workspace.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn replacement_sid_inheriting_cwd_without_override_rebinds_session_meta_for_restart() {
        let dir = tempfile::tempdir().unwrap();
        let explicit_workdir = dir.path().join("inherited_r28_ws");
        std::fs::create_dir_all(&explicit_workdir).unwrap();
        let expected_workdir = explicit_workdir.to_string_lossy().into_owned();
        let mapping_path = dir.path().join("thread_map.json");
        let meta_path = dir.path().join("session_meta.json");
        let key = "acp:r28_rebind_inherited_cwd";

        // 1. Create a NonResumable session (`load_session = false`) with explicit `cwd`.
        let pool_old = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, false));
        let guard_old = pool_old
            .acquire_session(key, Some(expected_workdir.as_str()), &[], None)
            .await
            .unwrap();
        let old_sid = pool_old
            .with_leased_connection(&guard_old, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(guard_old);
        pool_old.shutdown().await;

        // 2. Restart with `load_session = true` and acquire WITHOUT an explicit
        // `working_dir_override`: because `old_sid` was NonResumable, a new
        // replacement SID is created in the inherited `expected_workdir`, and
        // `session_meta.json` MUST be rebound to `(new_sid, expected_workdir)`.
        let pool_next = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        let guard_new = pool_next
            .acquire_session(key, None, &[], None)
            .await
            .unwrap();
        let new_sid = pool_next
            .with_leased_connection(&guard_new, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        assert_ne!(new_sid, old_sid);
        drop(guard_new);

        let disk_map = super::SessionPool::load_persisted_state(&mapping_path).0;
        assert_eq!(disk_map.get(key), Some(&new_sid));
        let (bound_workdirs, _) =
            super::load_session_workdirs_strict(&meta_path, &disk_map).unwrap();
        assert_eq!(
            bound_workdirs.get(key),
            Some(&expected_workdir),
            "replacement SID must re-bind inherited cwd in session_meta.json"
        );
        pool_next.shutdown().await;

        // 3. Restart again and verify `new_sid` loads cleanly with `expected_workdir`.
        let restarted = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        {
            let state = restarted.state.read().await;
            assert_eq!(state.suspended.get(key), Some(&new_sid));
            assert_eq!(state.session_workdirs.get(key), Some(&expected_workdir));
        }
        let guard_resumed = restarted
            .acquire_session(key, None, &[], None)
            .await
            .expect("session/load after restart must succeed in rebound inherited cwd");
        let resumed_sid = restarted
            .with_leased_connection(&guard_resumed, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        assert_eq!(resumed_sid, new_sid);
        drop(guard_resumed);
        restarted.shutdown().await;
    }

    /// Reproduces Important #2 (R28): when `thread_resumable.json` is unlocked
    /// after startup while `session_meta.json` or `thread_fresh.json` is still
    /// unreadable (`chmod 000`), late reconciliation must fail closed and
    /// preserve `thread_map.rollback.json` without discarding it, recovering
    /// SID + `cwd` + `is_fresh` once all permissions are restored.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn unreadable_meta_or_fresh_preserves_rollback_record_and_recovers_once_readable() {
        use std::os::unix::fs::PermissionsExt;

        let dir = tempfile::tempdir().unwrap();
        let explicit_workdir = dir.path().join("meta_fresh_perm_r28_ws");
        std::fs::create_dir_all(&explicit_workdir).unwrap();
        let expected_workdir = explicit_workdir.to_string_lossy().into_owned();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let rollback_record_path = super::rollback_record_path_for(&mapping_path);
        let meta_path = dir.path().join("session_meta.json");
        let fresh_path = super::fresh_path_for(&mapping_path);
        let key = "acp:r28_unreadable_meta_fresh";

        // 1. Create a real session with explicit `cwd` and persist its
        // unclaimed fresh marker in `thread_fresh.json`.
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let guard_seed = pool
            .acquire_session(key, Some(expected_workdir.as_str()), &[], None)
            .await
            .unwrap();
        let committed_sid = pool
            .with_leased_connection(&guard_seed, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(guard_seed);
        pool.shutdown().await;

        std::fs::write(
            &fresh_path,
            serde_json::to_string_pretty(&HashMap::from([(key, committed_sid.as_str())])).unwrap(),
        )
        .unwrap();
        let committed_map_json = std::fs::read_to_string(&mapping_path).unwrap();
        let committed_sidecar_json = std::fs::read_to_string(&sidecar_path).unwrap();

        // 2. Write completed rollback record and chmod 000 on sidecar, meta, AND fresh.
        let record = super::PendingMapRollbackRecord {
            expected_map_json: committed_map_json,
            expected_sidecar_json: Some(committed_sidecar_json),
            prev_map_exists: false,
            prev_map_bytes: None,
            prev_map_backup: None,
            ..Default::default()
        };
        std::fs::write(
            &rollback_record_path,
            serde_json::to_string_pretty(&record).unwrap(),
        )
        .unwrap();
        std::fs::set_permissions(&sidecar_path, std::fs::Permissions::from_mode(0o000)).unwrap();
        std::fs::set_permissions(&meta_path, std::fs::Permissions::from_mode(0o000)).unwrap();
        std::fs::set_permissions(&fresh_path, std::fs::Permissions::from_mode(0o000)).unwrap();

        let restarted = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        assert!(restarted.has_pending_rollback());
        assert!(rollback_record_path.exists());

        // 3. Unlock sidecar ONLY while `session_meta.json` and `thread_fresh.json`
        // remain unreadable: reconciliation must fail closed and KEEP the rollback record.
        std::fs::set_permissions(&sidecar_path, std::fs::Permissions::from_mode(0o644)).unwrap();
        let err_meta = restarted
            .acquire_session(key, None, &[], None)
            .await
            .err()
            .expect("reconciliation must fail closed while session_meta.json is unreadable");
        assert!(err_meta
            .to_string()
            .contains("Failed to reconcile pending session state rollback"));
        assert!(
            rollback_record_path.exists(),
            "rollback record must be preserved while session_meta.json is unreadable"
        );

        // 4. Unlock `session_meta.json` ONLY while `thread_fresh.json` remains
        // unreadable: reconciliation must STILL fail closed and KEEP the rollback record.
        std::fs::set_permissions(&meta_path, std::fs::Permissions::from_mode(0o644)).unwrap();
        let err_fresh = restarted
            .acquire_session(key, None, &[], None)
            .await
            .err()
            .expect("reconciliation must fail closed while thread_fresh.json is unreadable");
        assert!(err_fresh
            .to_string()
            .contains("Failed to reconcile pending session state rollback"));
        assert!(
            rollback_record_path.exists(),
            "rollback record must be preserved while thread_fresh.json is unreadable"
        );

        // 5. Unlock `thread_fresh.json`: late reconciliation succeeds, removes the
        // rollback record, and recovers SID + `cwd` + `is_fresh == true`.
        std::fs::set_permissions(&fresh_path, std::fs::Permissions::from_mode(0o644)).unwrap();
        let guard_first = restarted
            .acquire_session(key, None, &[], None)
            .await
            .expect("late reconciliation must succeed once all metadata files are readable");
        assert!(!rollback_record_path.exists());
        assert!(
            guard_first.is_fresh(),
            "recovered session must deliver is_fresh == true"
        );
        let resumed_sid = restarted
            .with_leased_connection(&guard_first, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        assert_eq!(resumed_sid, committed_sid);
        assert_eq!(
            restarted.state.read().await.session_workdirs.get(key),
            Some(&expected_workdir)
        );
        drop(guard_first);

        let guard_second = restarted
            .acquire_session(key, None, &[], None)
            .await
            .unwrap();
        assert!(!guard_second.is_fresh());
        drop(guard_second);
        restarted.shutdown().await;
    }

    /// Reproduces Important #3 (R28): if the staged sidecar disappears (preflight
    /// failure) AFTER pre-commit `save_meta` ran, `promote_staged_mapping_blocking`
    /// must restore `session_meta.json` — and if restoring `session_meta.json`
    /// also fails, it must preserve `thread_map.rollback.json` so restart cleans
    /// up the aborted `cwd` without associating it with the previous SID.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn capability_promotion_preflight_failure_restores_meta_or_retains_rollback_record() {
        let dir = tempfile::tempdir().unwrap();
        let aborted_workdir = dir.path().join("aborted_preflight_r28_ws");
        std::fs::create_dir_all(&aborted_workdir).unwrap();
        let aborted_workdir_str = aborted_workdir.to_string_lossy().into_owned();
        let mapping_path = dir.path().join("thread_map.json");
        let meta_path = dir.path().join("session_meta.json");
        let rollback_record_path = super::rollback_record_path_for(&mapping_path);
        let key = "acp:r28_preflight_meta_rollback";

        // 1. Create a NonResumable session in default dir (`!meta_path.exists()`).
        let pool_old = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, false));
        let guard_old = pool_old
            .acquire_session(key, None, &[], None)
            .await
            .unwrap();
        let old_sid = pool_old
            .with_leased_connection(&guard_old, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(guard_old);
        pool_old.shutdown().await;
        assert!(!meta_path.exists());

        let fixed_script = dir.path().join("fixed_preflight_mock.py");
        std::fs::write(
            &fixed_script,
            r#"#!/usr/bin/env python3
import json, os, sys
fixed_sid = os.environ["FIXED_SID"]
def send(**fields):
    print(json.dumps({"jsonrpc": "2.0", **fields}), flush=True)
for line in sys.stdin:
    req = json.loads(line)
    m = req.get("method")
    if m == "initialize":
        send(id=req["id"], result={"agentCapabilities": {"loadSession": True}})
    elif m == "session/new":
        send(id=req["id"], result={"sessionId": fixed_sid})
"#,
        )
        .unwrap();

        // 2. Part A: preflight fails (`sidecar_src` removed before rename) while
        // `session_meta.json` is writable -> `session_meta.json` is rolled back.
        let mut pool_a = test_pool_with_mock_agent_restarted(&dir, 2, None, None, true);
        pool_a.config.args = vec![fixed_script.to_string_lossy().into_owned()];
        pool_a
            .config
            .env
            .insert("FIXED_SID".into(), old_sid.clone());
        super::arm_before_cap_commit_preflight_hook(
            mapping_path.clone(),
            Box::new(|sidecar_src, _sidecar_dst| {
                let _ = std::fs::remove_file(sidecar_src);
            }),
        );
        let err_a = pool_a
            .acquire_session(key, Some(aborted_workdir_str.as_str()), &[], None)
            .await
            .err()
            .expect("missing sidecar_src at preflight must fail capability commit");
        assert!(err_a
            .to_string()
            .contains("Failed to commit updated session resumability state"));
        assert!(
            !meta_path.exists(),
            "preflight commit failure must roll back pre-commit session_meta.json"
        );
        assert!(!rollback_record_path.exists());
        assert_eq!(pool_a.state.read().await.session_workdirs.get(key), None);
        pool_a.shutdown().await;

        // 3. Part B: preflight fails AND `session_meta.json` restore also fails
        // (`EISDIR`) -> `thread_map.rollback.json` MUST be preserved on disk and
        // `has_pending_rollback() == true` until cleared and reconciled on restart.
        let mut pool_b = test_pool_with_mock_agent_restarted(&dir, 2, None, None, true);
        pool_b.config.args = vec![fixed_script.to_string_lossy().into_owned()];
        pool_b
            .config
            .env
            .insert("FIXED_SID".into(), old_sid.clone());
        let meta_path_hook = meta_path.clone();
        super::arm_before_cap_commit_preflight_hook(
            mapping_path.clone(),
            Box::new(move |sidecar_src, _sidecar_dst| {
                let _ = std::fs::remove_file(sidecar_src);
                let _ = std::fs::remove_file(&meta_path_hook);
                let _ = std::fs::create_dir(&meta_path_hook);
            }),
        );
        let err_b = pool_b
            .acquire_session(key, Some(aborted_workdir_str.as_str()), &[], None)
            .await
            .err()
            .expect("preflight failure with EISDIR meta restore must fail closed");
        assert!(err_b
            .to_string()
            .contains("Failed to commit updated session resumability state"));
        assert!(
            rollback_record_path.exists(),
            "rollback record must be retained on disk when meta rollback fails"
        );
        assert!(pool_b.has_pending_rollback());
        pool_b.shutdown().await;

        // Remove the bogus `meta_path` dir and restart: rollback reconciles cleanly
        // and `old_sid` never receives `aborted_workdir`.
        std::fs::remove_dir(&meta_path).unwrap();
        let restarted = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        assert!(!rollback_record_path.exists());
        {
            let state = restarted.state.read().await;
            assert_eq!(state.suspended.get(key), Some(&old_sid));
            assert_eq!(state.session_workdirs.get(key), None);
        }
        restarted.shutdown().await;
    }

    /// Reproduces Important #4 (R28): when the final `rename(meta_tmp, meta_path)`
    /// in `reset_session()` fails (e.g. `ENOENT`) for a session whose
    /// `session_meta.json` entry is in the legacy flat format (without `session_id`),
    /// the durable `session_meta.pending_reset.json` marker must prevent a
    /// successor session from ever inheriting that legacy `cwd` across restart.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn reset_final_meta_rename_failure_blocks_legacy_cwd_inheritance_across_restart() {
        let dir = tempfile::tempdir().unwrap();
        let legacy_workdir = dir.path().join("legacy_reset_r28_ws");
        std::fs::create_dir_all(&legacy_workdir).unwrap();
        let legacy_workdir_str = legacy_workdir.to_string_lossy().into_owned();
        let mapping_path = dir.path().join("thread_map.json");
        let meta_path = dir.path().join("session_meta.json");
        let pending_reset_path = super::meta_reset_pending_path_for(&mapping_path);
        let key = "acp:r28_legacy_reset_rename_fail";

        // 1. Create a live session in `legacy_workdir`, then rewrite
        // `session_meta.json` to the LEGACY flat string format and restart.
        let pool_seed = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let guard_seed = pool_seed
            .acquire_session(key, Some(legacy_workdir_str.as_str()), &[], None)
            .await
            .unwrap();
        let old_sid = pool_seed
            .with_leased_connection(&guard_seed, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(guard_seed);
        pool_seed.shutdown().await;

        std::fs::write(
            &meta_path,
            serde_json::to_string_pretty(&HashMap::from([(key, legacy_workdir_str.as_str())]))
                .unwrap(),
        )
        .unwrap();

        let pool = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        let guard_live = pool.acquire_session(key, None, &[], None).await.unwrap();
        drop(guard_live);

        // 2. Force `ENOENT` on the final `rename(meta_tmp, meta_path)` in `reset_session()`.
        super::arm_before_reset_meta_rename_hook(
            mapping_path.clone(),
            Box::new(|meta_tmp, _meta_dst| {
                let _ = std::fs::remove_file(meta_tmp);
            }),
        );
        let err = pool
            .reset_session(key)
            .await
            .expect_err("ENOENT on final meta rename must return Err from reset_session");
        assert!(err
            .to_string()
            .contains("Failed to persist reset session metadata"));
        assert!(
            pending_reset_path.exists(),
            "durable session_meta.pending_reset.json must be left on disk after failed final meta rename"
        );
        assert!(pool.has_pending_rollback());
        assert_eq!(
            super::load_raw_workdirs(&meta_path).get(key),
            Some(&legacy_workdir_str),
            "legacy cwd is still physically present in session_meta.json before reconciliation"
        );
        drop(pool);

        // 3. Restarting reconciles `session_meta.pending_reset.json`, purging
        // the legacy `cwd` so a successor session on the default dir never inherits it.
        let restarted = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        assert!(!pending_reset_path.exists());
        assert_eq!(super::load_raw_workdirs(&meta_path).get(key), None);

        let guard_succ = restarted
            .acquire_session(key, None, &[], None)
            .await
            .unwrap();
        let new_sid = restarted
            .with_leased_connection(&guard_succ, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        assert_ne!(new_sid, old_sid);
        drop(guard_succ);
        restarted.shutdown().await;

        let restarted_2 = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        {
            let state = restarted_2.state.read().await;
            assert_eq!(state.suspended.get(key), Some(&new_sid));
            assert_eq!(
                state.session_workdirs.get(key),
                None,
                "successor SID must never inherit legacy cwd from reset predecessor"
            );
        }
        restarted_2.shutdown().await;
    }

    /// Reproduces Important #5 (R28): when a caller cancels after
    /// `thread_fresh.json` is deleted and restoring `thread_fresh.json` hits
    /// `EISDIR`, the durable `thread_fresh.pending.json` record must survive on
    /// disk and recover `is_fresh == true` after restart (once the obstruction
    /// is removed).
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cancelled_fresh_clear_with_restore_eisdir_recovers_is_fresh_across_restart() {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let fresh_path = super::fresh_path_for(&mapping_path);
        let fresh_pending_path = super::fresh_pending_path_for(&mapping_path);
        let key = "acp:r28_fresh_restore_eisdir";

        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));

        // 1. Create an unclaimed fresh session (`thread_map.json` + `thread_fresh.json`).
        let reached_stage = Arc::new(tokio::sync::Notify::new());
        let (resume_stage_tx, resume_stage_rx) = std::sync::mpsc::channel();
        super::arm_mapping_write_pause(
            mapping_path.clone(),
            1,
            Arc::clone(&reached_stage),
            resume_stage_rx,
        );
        let pool_c = Arc::clone(&pool);
        let initial_task =
            tokio::spawn(async move { pool_c.acquire_session(key, None, &[], None).await });
        wait_notified(&reached_stage, "reached_stage").await;
        initial_task.abort();
        let _ = initial_task.await;
        resume_stage_tx.send(()).unwrap();

        let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(5);
        while !fresh_path.exists()
            || !mapping_path.exists()
            || super::rollback_record_path_for(&mapping_path).exists()
        {
            assert!(tokio::time::Instant::now() < deadline);
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        let original_sid = super::SessionPool::load_persisted_state(&mapping_path)
            .0
            .get(key)
            .cloned()
            .unwrap();

        // 2. Pause right AFTER `thread_fresh.json` is deleted during `claim_fresh_for_guard`,
        // obstruct `thread_fresh.json` with a directory (`EISDIR`) so restore fails,
        // then cancel the caller and resume the worker.
        let reached_clear = Arc::new(tokio::sync::Notify::new());
        let (resume_clear_tx, resume_clear_rx) = std::sync::mpsc::channel();
        super::arm_after_fresh_clear_pause(
            mapping_path.clone(),
            Arc::clone(&reached_clear),
            resume_clear_rx,
        );

        let pool_c2 = Arc::clone(&pool);
        let cancel_task =
            tokio::spawn(async move { pool_c2.acquire_session(key, None, &[], None).await });
        wait_notified(&reached_clear, "reached_clear").await;
        assert!(!fresh_path.exists());
        std::fs::create_dir(&fresh_path).unwrap();
        cancel_task.abort();
        let _ = cancel_task.await;
        resume_clear_tx.send(()).unwrap();

        // Wait for the worker to finish its failed restore and release `persist_guard`.
        pool.shutdown().await;
        assert!(
            fresh_pending_path.exists(),
            "durable thread_fresh.pending.json must remain on disk when restore hits EISDIR"
        );
        assert_eq!(
            super::SessionPool::load_mapping(&fresh_pending_path).get(key),
            Some(&original_sid)
        );

        // 3. Remove the `EISDIR` obstruction at `thread_fresh.json` and restart:
        // startup reconciles `thread_fresh.pending.json` into `thread_fresh.json`
        // and the first eligible guard delivers `is_fresh == true` (then `false`).
        std::fs::remove_dir(&fresh_path).unwrap();
        let restarted = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        assert!(!fresh_pending_path.exists());
        assert_eq!(
            restarted.state.read().await.unclaimed_fresh_sids.get(key),
            Some(&Some(original_sid.clone()))
        );

        let guard_first = restarted
            .acquire_session(key, None, &[], None)
            .await
            .expect("first effective acquire after restart must succeed");
        assert!(
            guard_first.is_fresh(),
            "recovered pending fresh marker must deliver is_fresh == true after restart"
        );
        assert!(!fresh_path.exists());
        assert!(!fresh_pending_path.exists());
        drop(guard_first);

        let guard_second = restarted
            .acquire_session(key, None, &[], None)
            .await
            .unwrap();
        assert!(!guard_second.is_fresh());
        drop(guard_second);

        restarted.shutdown().await;
    }

    /// Reproduces Important #1 (R29): if the process crashes/restarts right
    /// after `save_active_session_mapping_owned` replaces `session_meta.json`
    /// (bound to `new_sid`) and BEFORE promoting `thread_map.json` (still
    /// holding `old_sid`), the pre-staged `thread_map.rollback.json` must
    /// restore `(old_sid, old_cwd)` so `session/load` succeeds with `old_cwd`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn restart_between_meta_write_and_map_promotion_recovers_prev_sid_and_cwd_via_rollback() {
        let dir = tempfile::tempdir().unwrap();
        let crash_dir = tempfile::tempdir().unwrap();
        let workdir = tempfile::tempdir().unwrap();
        let old_cwd = std::fs::canonicalize(workdir.path())
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let mode_path = dir.path().join("load_mode.txt");
        let counter_path = dir.path().join("sid_counter.txt");

        let mock_script = format!(
            r#"#!/usr/bin/env python3
import json, os, sys

mode_path = {mode_path:?}
counter_path = {counter_path:?}
expected_cwd = {old_cwd:?}

def next_sid():
    n = 0
    if os.path.exists(counter_path):
        n = int(open(counter_path).read().strip() or "0")
    n += 1
    with open(counter_path, "w") as f:
        f.write(str(n))
    return f"sess_r29_{{n}}"

for raw in sys.stdin:
    req = json.loads(raw)
    mid = req.get("id")
    method = req.get("method")
    if method == "initialize":
        resp = {{
            "jsonrpc": "2.0",
            "id": mid,
            "result": {{
                "protocolVersion": 1,
                "agentCapabilities": {{"loadSession": True}},
                "agentInfo": {{"name": "r29-meta-gap-mock", "version": "1.0"}},
            }},
        }}
    elif method == "session/new":
        resp = {{"jsonrpc": "2.0", "id": mid, "result": {{"sessionId": next_sid()}}}}
    elif method == "session/load":
        mode = open(mode_path).read().strip() if os.path.exists(mode_path) else "ok"
        params = req.get("params") or {{}}
        if mode == "lost":
            resp = {{
                "jsonrpc": "2.0",
                "id": mid,
                "error": {{"code": -32002, "message": "Resource not found: sess_r29_1"}},
            }}
        elif params.get("sessionId") == "sess_r29_1" and params.get("cwd") == expected_cwd:
            resp = {{"jsonrpc": "2.0", "id": mid, "result": {{}}}}
        else:
            resp = {{
                "jsonrpc": "2.0",
                "id": mid,
                "error": {{
                    "code": -32603,
                    "message": f"unexpected load params: {{params}}",
                }},
            }}
    else:
        resp = {{"jsonrpc": "2.0", "id": mid, "result": {{}}}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#
        );

        let build_restarted_pool = |state_dir: &tempfile::TempDir, script: &str| {
            let base = test_pool_with_custom_agent(state_dir, script, 2, 60, None);
            let mut pool = Arc::try_unwrap(base).ok().unwrap();
            let (initial_state, mapping_order) =
                super::SessionPool::load_initial_pool_state(&pool.mapping_path, &pool.meta_path);
            pool.state = Arc::new(tokio::sync::RwLock::new(initial_state));
            pool.mapping_order = mapping_order;
            Arc::new(pool)
        };

        let key = "acp:r29_meta_write_gap";
        let mapping_path = dir.path().join("thread_map.json");
        let meta_path = super::meta_path_for(&mapping_path);
        let rollback_path = super::rollback_record_path_for(&mapping_path);

        // 1. Seed confirmed `(sess_r29_1, old_cwd)` on disk and shut down cleanly.
        let pool1 = build_restarted_pool(&dir, &mock_script);
        let g1 = pool1
            .acquire_session(key, Some(old_cwd.as_str()), &[], None)
            .await
            .unwrap();
        let old_sid = pool1
            .with_leased_connection(&g1, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        assert_eq!(old_sid, "sess_r29_1");
        drop(g1);
        pool1.shutdown().await;

        // 2. Restart with `load_mode = lost` so `acquire_session` falls back to
        // `session/new` (`sess_r29_2`) and enters `save_active_session_mapping_owned`
        // with BOTH `snapshot` (`sess_r29_2`) and `meta` (`sess_r29_2`, `old_cwd`).
        // Pause right AFTER `session_meta.json` is replaced and BEFORE promoting `thread_map.json`.
        std::fs::write(&mode_path, "lost").unwrap();
        let pool2 = build_restarted_pool(&dir, &mock_script);
        let reached = Arc::new(tokio::sync::Notify::new());
        let (resume_tx, resume_rx) = std::sync::mpsc::channel();
        super::arm_after_active_meta_write_pause(
            mapping_path.clone(),
            Arc::clone(&reached),
            resume_rx,
        );

        let pool2_c = Arc::clone(&pool2);
        let task2 =
            tokio::spawn(async move { pool2_c.acquire_session(key, None, &[], None).await });
        wait_notified(&reached, "reached").await;

        // Verify exact crash window: `session_meta.json` already points to `sess_r29_2`,
        // `thread_map.json` still points to `sess_r29_1`, and `thread_map.rollback.json`
        // is already durably synced on disk with `prev_meta_recorded == true`.
        assert_eq!(
            super::SessionPool::load_mapping(&mapping_path).get(key),
            Some(&old_sid)
        );
        let mid_meta: HashMap<String, super::PersistedWorkdirValue> =
            serde_json::from_str(&std::fs::read_to_string(&meta_path).unwrap()).unwrap();
        assert_eq!(
            mid_meta.get(key),
            Some(&super::PersistedWorkdirValue::Bound {
                session_id: "sess_r29_2".to_string(),
                cwd: old_cwd.clone(),
            })
        );
        assert!(
            rollback_path.exists(),
            "thread_map.rollback.json must already exist on disk before session_meta.json is overwritten"
        );
        let rollback_rec: super::PendingMapRollbackRecord =
            serde_json::from_slice(&std::fs::read(&rollback_path).unwrap()).unwrap();
        assert!(rollback_rec.prev_meta_recorded);
        assert!(rollback_rec.prev_meta_exists);

        // Snapshot disk state into `crash_dir` to simulate an immediate process crash.
        for entry in std::fs::read_dir(dir.path()).unwrap() {
            let entry = entry.unwrap();
            if entry.file_type().unwrap().is_file() {
                let name = entry.file_name();
                if name.to_string_lossy().ends_with(".json") {
                    std::fs::copy(entry.path(), crash_dir.path().join(name)).unwrap();
                }
            }
        }

        // Release `pool2` so it finishes and shuts down cleanly.
        resume_tx.send(()).unwrap();
        let g2 = task2.await.unwrap().unwrap();
        drop(g2);
        pool2.shutdown().await;

        // 3. Restart on `crash_dir` with `load_mode = require_old_cwd`: startup must
        // reconcile `thread_map.rollback.json`, restoring `session_meta.json` back to
        // `(sess_r29_1, old_cwd)` so `session/load(sess_r29_1, old_cwd)` succeeds!
        std::fs::write(&mode_path, "require_old_cwd").unwrap();
        let crash_mapping = crash_dir.path().join("thread_map.json");
        let crash_meta = super::meta_path_for(&crash_mapping);
        let crash_rollback = super::rollback_record_path_for(&crash_mapping);

        let recovered = build_restarted_pool(&crash_dir, &mock_script);
        assert!(
            !crash_rollback.exists(),
            "startup rollback reconciliation must clean up thread_map.rollback.json"
        );
        assert_eq!(
            super::SessionPool::load_mapping(&crash_mapping).get(key),
            Some(&old_sid)
        );
        let restored_meta: HashMap<String, super::PersistedWorkdirValue> =
            serde_json::from_str(&std::fs::read_to_string(&crash_meta).unwrap()).unwrap();
        assert_eq!(
            restored_meta.get(key),
            Some(&super::PersistedWorkdirValue::Bound {
                session_id: old_sid.clone(),
                cwd: old_cwd.clone(),
            }),
            "startup rollback must restore session_meta.json back to (old_sid, old_cwd)"
        );
        assert_eq!(
            recovered.state.read().await.session_workdirs.get(key),
            Some(&old_cwd)
        );

        let g_rec = recovered
            .acquire_session(key, None, &[], None)
            .await
            .expect("session/load with recovered (old_sid, old_cwd) must succeed");
        assert!(!g_rec.is_fresh());
        let loaded_sid = recovered
            .with_leased_connection(&g_rec, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        assert_eq!(loaded_sid, old_sid);
        drop(g_rec);
        recovered.shutdown().await;
    }

    /// Reproduces Important #2 (R29):
    /// 1. `EISDIR` on `session_meta.pending_reset.json` during `reset_session()`
    ///    must fail BEFORE removing `old_sid` from `thread_map.json`, leaving
    ///    both `(old_sid, legacy_cwd)` intact for retry (never letting a
    ///    successor inherit legacy `cwd`).
    /// 2. If `session_meta.pending_reset.json` exists on disk while `old_sid`
    ///    is STILL active in `thread_map.json` (e.g. crash right after writing
    ///    the journal and before removing `old_sid`), reconciliation must clear
    ///    only the stale intent and preserve `old_sid`'s valid `cwd`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn reset_pending_journal_eisdir_preserves_sid_and_reconcile_preserves_active_old_sid_cwd()
    {
        // Part 1: `EISDIR` on `session_meta.pending_reset.json` fails BEFORE removing `old_sid`.
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let meta_path = super::meta_path_for(&mapping_path);
        let pending_reset_path = super::meta_reset_pending_path_for(&mapping_path);
        let legacy_workdir = tempfile::tempdir().unwrap();
        let legacy_workdir_str = std::fs::canonicalize(legacy_workdir.path())
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let key = "acp:r29_reset_journal_eisdir";

        let pool_seed = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let guard_seed = pool_seed
            .acquire_session(key, Some(legacy_workdir_str.as_str()), &[], None)
            .await
            .unwrap();
        let old_sid = pool_seed
            .with_leased_connection(&guard_seed, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(guard_seed);
        pool_seed.shutdown().await;

        std::fs::write(
            &meta_path,
            serde_json::to_string_pretty(&HashMap::from([(key, legacy_workdir_str.as_str())]))
                .unwrap(),
        )
        .unwrap();

        let pool = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        let guard_live = pool.acquire_session(key, None, &[], None).await.unwrap();
        drop(guard_live);

        // Obstruct `session_meta.pending_reset.json` with a directory (`EISDIR`).
        std::fs::create_dir(&pending_reset_path).unwrap();
        let err = pool
            .reset_session(key)
            .await
            .expect_err("EISDIR on session_meta.pending_reset.json must fail reset_session");
        assert!(err
            .to_string()
            .contains("Failed to persist reset session metadata"));
        assert_eq!(
            super::SessionPool::load_mapping(&mapping_path).get(key),
            Some(&old_sid),
            "old_sid must NOT be removed from thread_map.json when pending reset journaling fails"
        );
        assert_eq!(
            super::load_raw_workdirs(&meta_path).get(key),
            Some(&legacy_workdir_str)
        );
        assert_eq!(pool.state.read().await.persisted.get(key), Some(&old_sid));
        assert!(!meta_path.with_extension("json.tmp").exists());

        // Clear the obstruction and retry `reset_session`: now both SID and legacy cwd clear cleanly.
        std::fs::remove_dir(&pending_reset_path).unwrap();
        pool.reset_session(key).await.unwrap();
        assert!(!pending_reset_path.exists());
        assert_eq!(
            super::SessionPool::load_mapping(&mapping_path).get(key),
            None
        );
        assert_eq!(super::load_raw_workdirs(&meta_path).get(key), None);
        pool.shutdown().await;

        // Part 2: `session_meta.pending_reset.json` left on disk while `old_sid` is STILL active
        // in `thread_map.json` clears only the stale intent and preserves valid `cwd` (Bound & Legacy).
        let dir2 = tempfile::tempdir().unwrap();
        let mapping2 = dir2.path().join("thread_map.json");
        let sidecar2 = super::resumable_path_for(&mapping2);
        let meta2 = super::meta_path_for(&mapping2);
        let pending2 = super::meta_reset_pending_path_for(&mapping2);
        let key_bound = "acp:r29_keep_bound";
        let key_legacy = "acp:r29_keep_legacy";
        let sid_bound = "sess_keep_bound".to_string();
        let sid_legacy = "sess_keep_legacy".to_string();

        std::fs::write(
            &mapping2,
            serde_json::to_string_pretty(&HashMap::from([
                (key_bound, sid_bound.as_str()),
                (key_legacy, sid_legacy.as_str()),
            ]))
            .unwrap(),
        )
        .unwrap();
        std::fs::write(
            &sidecar2,
            serde_json::to_string_pretty(&HashMap::from([
                (
                    key_bound,
                    super::PersistedResumabilityEntry {
                        session_id: sid_bound.clone(),
                        resumable: true,
                    },
                ),
                (
                    key_legacy,
                    super::PersistedResumabilityEntry {
                        session_id: sid_legacy.clone(),
                        resumable: true,
                    },
                ),
            ]))
            .unwrap(),
        )
        .unwrap();
        std::fs::write(
            &meta2,
            serde_json::to_string_pretty(&HashMap::from([
                (
                    key_bound,
                    super::PersistedWorkdirValue::Bound {
                        session_id: sid_bound.clone(),
                        cwd: legacy_workdir_str.clone(),
                    },
                ),
                (
                    key_legacy,
                    super::PersistedWorkdirValue::Legacy(legacy_workdir_str.clone()),
                ),
            ]))
            .unwrap(),
        )
        .unwrap();
        std::fs::write(
            &pending2,
            serde_json::to_string_pretty(&HashMap::from([
                (key_bound, Some(sid_bound.clone())),
                (key_legacy, Some(sid_legacy.clone())),
            ]))
            .unwrap(),
        )
        .unwrap();

        let reconciled = Arc::new(test_pool_with_mock_agent_restarted(
            &dir2, 2, None, None, true,
        ));
        assert!(
            !pending2.exists(),
            "stale pending reset intent for still-active SIDs must be removed on reconciliation"
        );
        {
            let state = reconciled.state.read().await;
            assert_eq!(state.suspended.get(key_bound), Some(&sid_bound));
            assert_eq!(state.suspended.get(key_legacy), Some(&sid_legacy));
            assert_eq!(
                state.session_workdirs.get(key_bound),
                Some(&legacy_workdir_str),
                "reconciliation must preserve Bound cwd when old_sid is still active in thread_map.json"
            );
            assert_eq!(
                state.session_workdirs.get(key_legacy),
                Some(&legacy_workdir_str),
                "reconciliation must preserve Legacy cwd when old_sid is still active in thread_map.json"
            );
        }
        assert_eq!(
            super::load_raw_workdirs(&meta2).get(key_bound),
            Some(&legacy_workdir_str)
        );
        assert_eq!(
            super::load_raw_workdirs(&meta2).get(key_legacy),
            Some(&legacy_workdir_str)
        );
        reconciled.shutdown().await;
    }

    /// Reproduces Important #3 (R29): if removing `thread_fresh.pending.json`
    /// fails after caller ACK in `claim_fresh_for_guard`, the call must fail
    /// closed with `Err` (never delivering `is_fresh == true` while the pending
    /// file remains on disk), and after clearing the obstruction and restarting,
    /// the first effective delivery receives `is_fresh == true` exactly once.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn fresh_pending_clear_failure_propagates_error_without_duplicating_is_fresh_on_restart()
    {
        use std::os::unix::fs::PermissionsExt;

        struct DirPermGuard(std::path::PathBuf);
        impl Drop for DirPermGuard {
            fn drop(&mut self) {
                let _ = std::fs::set_permissions(&self.0, std::fs::Permissions::from_mode(0o755));
            }
        }

        let dir = tempfile::tempdir().unwrap();
        let _perm_guard = DirPermGuard(dir.path().to_path_buf());
        let mapping_path = dir.path().join("thread_map.json");
        let fresh_path = super::fresh_path_for(&mapping_path);
        let fresh_pending_path = super::fresh_pending_path_for(&mapping_path);
        let key = "acp:r29_fresh_pending_clear_fail";

        // 1. Seed a persisted resumable session and an unclaimed `thread_fresh.json`.
        let pool_seed = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let g_seed = pool_seed
            .acquire_session(key, None, &[], None)
            .await
            .unwrap();
        let sid1 = pool_seed
            .with_leased_connection(&g_seed, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(g_seed);
        pool_seed.shutdown().await;

        std::fs::write(
            &fresh_path,
            serde_json::to_string_pretty(&HashMap::from([(key, sid1.as_str())])).unwrap(),
        )
        .unwrap();

        let pool = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        assert_eq!(
            pool.state.read().await.unclaimed_fresh_sids.get(key),
            Some(&Some(sid1.clone()))
        );

        // 2. Inject a failure right before `clear_pending_fresh_claim_blocking` by making
        // the state directory read-only (`0o500`) so removing `thread_fresh.pending.json`
        // fails with `PermissionDenied` while leaving `thread_fresh.pending.json` on disk.
        let hook_dir = dir.path().to_path_buf();
        super::arm_before_pending_fresh_clear_hook(
            mapping_path.clone(),
            Box::new(move |pending_path| {
                assert!(
                    pending_path.exists(),
                    "thread_fresh.pending.json must exist before cleanup"
                );
                std::fs::set_permissions(&hook_dir, std::fs::Permissions::from_mode(0o500))
                    .unwrap();
            }),
        );

        let err = pool
            .acquire_session(key, None, &[], None)
            .await
            .err()
            .expect(
                "failed thread_fresh.pending.json cleanup must return Err without delivering is_fresh == true",
            );
        assert!(err
            .to_string()
            .contains("Failed to clear fresh session marker"));
        assert!(pool.has_pending_rollback());
        assert!(
            fresh_pending_path.exists(),
            "thread_fresh.pending.json must survive on disk when cleanup fails"
        );
        assert_eq!(
            super::SessionPool::load_mapping(&fresh_pending_path).get(key),
            Some(&sid1)
        );
        assert!(!fresh_path.exists());
        assert_eq!(
            pool.state.read().await.unclaimed_fresh_sids.get(key),
            Some(&Some(sid1.clone()))
        );

        // Shut down live child while directory is still read-only so shutdown does not reconcile.
        pool.shutdown().await;

        // 3. Remove the permission obstruction and restart: startup reconciles
        // `thread_fresh.pending.json` into `thread_fresh.json`, and the first
        // effective delivery receives `is_fresh == true` once (then `false`).
        std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(0o755)).unwrap();
        let restarted = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        assert!(!fresh_pending_path.exists());
        assert_eq!(
            restarted.state.read().await.unclaimed_fresh_sids.get(key),
            Some(&Some(sid1.clone()))
        );

        let g1 = restarted
            .acquire_session(key, None, &[], None)
            .await
            .expect("first effective acquire after restart must succeed");
        assert!(
            g1.is_fresh(),
            "first effective delivery after restart must receive is_fresh == true"
        );
        let delivered_sid = restarted
            .with_leased_connection(&g1, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        assert_eq!(delivered_sid, sid1);
        assert!(!fresh_path.exists());
        assert!(!fresh_pending_path.exists());
        drop(g1);

        let g2 = restarted
            .acquire_session(key, None, &[], None)
            .await
            .unwrap();
        assert!(
            !g2.is_fresh(),
            "second delivery must receive is_fresh == false (no duplicate)"
        );
        drop(g2);

        restarted.shutdown().await;
    }

    /// Reproduces Important #1 (R30): when `session_meta.json` is overwritten
    /// before promotion and a restart occurs while `thread_map.json` and
    /// `thread_resumable.json` are already byte-for-byte identical to the
    /// pre-commit files, recovery must NOT treat the transaction as committed
    /// and must restore `prev_meta` (`old_cwd` bound to `old_sid`).
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn restart_after_meta_write_with_identical_map_and_sidecar_restores_prev_meta() {
        let dir = tempfile::tempdir().unwrap();
        let crash_dir = tempfile::tempdir().unwrap();
        let old_ws = tempfile::tempdir().unwrap();
        let prov_ws = tempfile::tempdir().unwrap();
        let old_cwd = std::fs::canonicalize(old_ws.path())
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let prov_cwd = std::fs::canonicalize(prov_ws.path())
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let meta_path = super::meta_path_for(&mapping_path);
        let rollback_path = super::rollback_record_path_for(&mapping_path);
        let key = "acp:r30_identical_map_sidecar_meta_gap";

        // 1. Seed confirmed `(old_sid, old_cwd)` on disk and shut down cleanly.
        let pool_seed = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let g_seed = pool_seed
            .acquire_session(key, Some(old_cwd.as_str()), &[], None)
            .await
            .unwrap();
        let old_sid = pool_seed
            .with_leased_connection(&g_seed, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(g_seed);
        pool_seed.shutdown().await;

        let orig_map_bytes = std::fs::read(&mapping_path).unwrap();
        let orig_sidecar_bytes = std::fs::read(&sidecar_path).unwrap();

        // 2. Restart, make the session active, and trigger `ensure_active_session_persisted`
        // with `needs_mapping = true` (same `(old_sid, true)` bytes!) and `needs_meta = true`
        // (`prov_cwd`), pausing right AFTER `session_meta.json` is written and BEFORE promotion.
        let pool = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        let g_live = pool.acquire_session(key, None, &[], None).await.unwrap();
        let conn_handle = g_live.conn_handle().cloned().unwrap();
        drop(g_live);

        {
            let mut state = pool.state.write().await;
            state
                .session_workdirs
                .insert(key.to_string(), prov_cwd.clone());
            state.unpersisted_active.insert(
                key.to_string(),
                super::UnpersistedActiveEntry {
                    session_id: Some(old_sid.clone()),
                    resumable: true,
                    needs_mapping: true,
                    needs_meta: true,
                },
            );
            state
                .unpersisted_meta_sids
                .insert(key.to_string(), Some(old_sid.clone()));
        }

        let reached = Arc::new(tokio::sync::Notify::new());
        let (resume_tx, resume_rx) = std::sync::mpsc::channel();
        super::arm_after_active_meta_write_pause(
            mapping_path.clone(),
            Arc::clone(&reached),
            resume_rx,
        );

        let pool_c = Arc::clone(&pool);
        let sid_c = old_sid.clone();
        let persist_task = tokio::spawn(async move {
            pool_c
                .ensure_active_session_persisted(key, &conn_handle, Some(sid_c.as_str()), true)
                .await
        });
        wait_notified(&reached, "reached").await;

        // Verify exact pre-promotion crash state: map & sidecar bytes are identical
        // to pre-commit, `session_meta.json` holds `prov_cwd`, and the rollback record
        // marks `requires_explicit_commit = true, commit_confirmed = false`.
        assert_eq!(std::fs::read(&mapping_path).unwrap(), orig_map_bytes);
        assert_eq!(std::fs::read(&sidecar_path).unwrap(), orig_sidecar_bytes);
        assert_eq!(
            super::load_raw_workdirs(&meta_path).get(key),
            Some(&prov_cwd)
        );
        let rec: super::PendingMapRollbackRecord =
            serde_json::from_slice(&std::fs::read(&rollback_path).unwrap()).unwrap();
        assert!(rec.requires_explicit_commit);
        assert!(!rec.commit_confirmed);
        assert!(rec.prev_meta_recorded);

        for entry in std::fs::read_dir(dir.path()).unwrap() {
            let entry = entry.unwrap();
            if entry.file_type().unwrap().is_file() {
                let name = entry.file_name();
                if name.to_string_lossy().ends_with(".json") {
                    std::fs::copy(entry.path(), crash_dir.path().join(name)).unwrap();
                }
            }
        }

        // Let the live pool complete promotion and shut down cleanly.
        resume_tx.send(()).unwrap();
        persist_task.await.unwrap().unwrap();
        assert!(!rollback_path.exists());
        pool.shutdown().await;

        // 3. Restart on `crash_dir`: must NOT accept `prov_cwd`; must restore `old_cwd`!
        let crash_mapping = crash_dir.path().join("thread_map.json");
        let crash_meta = super::meta_path_for(&crash_mapping);
        let crash_rollback = super::rollback_record_path_for(&crash_mapping);
        let recovered = Arc::new(test_pool_with_mock_agent_restarted(
            &crash_dir, 2, None, None, true,
        ));
        assert!(!crash_rollback.exists());
        assert_eq!(
            super::SessionPool::load_mapping(&crash_mapping).get(key),
            Some(&old_sid)
        );
        let restored_meta: HashMap<String, super::PersistedWorkdirValue> =
            serde_json::from_str(&std::fs::read_to_string(&crash_meta).unwrap()).unwrap();
        assert_eq!(
            restored_meta.get(key),
            Some(&super::PersistedWorkdirValue::Bound {
                session_id: old_sid.clone(),
                cwd: old_cwd.clone(),
            }),
            "restart before promotion must restore prev_meta even when map+sidecar bytes match"
        );
        assert_eq!(
            recovered.state.read().await.session_workdirs.get(key),
            Some(&old_cwd)
        );
        recovered.shutdown().await;
    }

    /// Reproduces Important #2 (R30): when `EISDIR` prevents publishing a
    /// replacement SID for session A, a subsequent successful write for
    /// independent session B must NOT leak A's unconfirmed SID into
    /// `session_meta.json` or invalidate A's confirmed `(old_sid, old_cwd)` on
    /// restart.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn session_b_meta_write_never_leaks_unconfirmed_replacement_sid_of_session_a() {
        let dir = tempfile::tempdir().unwrap();
        let ws_a = tempfile::tempdir().unwrap();
        let ws_b = tempfile::tempdir().unwrap();
        let cwd_a = std::fs::canonicalize(ws_a.path())
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let cwd_b = std::fs::canonicalize(ws_b.path())
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let mode_path = dir.path().join("mode.txt");
        let counter_path = dir.path().join("counter.txt");

        let mock_script = format!(
            r#"#!/usr/bin/env python3
import json, os, sys

mode_path = {mode_path:?}
counter_path = {counter_path:?}

def next_sid():
    n = 0
    if os.path.exists(counter_path):
        n = int(open(counter_path).read().strip() or "0")
    n += 1
    with open(counter_path, "w") as f:
        f.write(str(n))
    return f"sess_r30_iso_{{n}}"

for raw in sys.stdin:
    req = json.loads(raw)
    mid = req.get("id")
    method = req.get("method")
    if method == "initialize":
        resp = {{
            "jsonrpc": "2.0",
            "id": mid,
            "result": {{
                "protocolVersion": 1,
                "agentCapabilities": {{"loadSession": True}},
                "agentInfo": {{"name": "r30-isolation-mock", "version": "1.0"}},
            }},
        }}
    elif method == "session/new":
        resp = {{"jsonrpc": "2.0", "id": mid, "result": {{"sessionId": next_sid()}}}}
    elif method == "session/load":
        mode = open(mode_path).read().strip() if os.path.exists(mode_path) else "ok"
        if mode == "lost":
            resp = {{
                "jsonrpc": "2.0",
                "id": mid,
                "error": {{"code": -32002, "message": "Resource not found"}},
            }}
        else:
            resp = {{"jsonrpc": "2.0", "id": mid, "result": {{}}}}
    else:
        resp = {{"jsonrpc": "2.0", "id": mid, "result": {{}}}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#
        );

        let build_restarted_pool = |state_dir: &tempfile::TempDir, script: &str| {
            let base = test_pool_with_custom_agent(state_dir, script, 4, 60, None);
            let mut pool = Arc::try_unwrap(base).ok().unwrap();
            let (initial_state, mapping_order) =
                super::SessionPool::load_initial_pool_state(&pool.mapping_path, &pool.meta_path);
            pool.state = Arc::new(tokio::sync::RwLock::new(initial_state));
            pool.mapping_order = mapping_order;
            Arc::new(pool)
        };

        let key_a = "acp:r30_iso_session_a";
        let key_b = "acp:r30_iso_session_b";
        let mapping_path = dir.path().join("thread_map.json");
        let sidecar_path = super::resumable_path_for(&mapping_path);
        let meta_path = super::meta_path_for(&mapping_path);

        // 1. Confirm session A with `(old_sid_a, cwd_a)` on disk.
        let pool_seed = build_restarted_pool(&dir, &mock_script);
        let g_a1 = pool_seed
            .acquire_session(key_a, Some(cwd_a.as_str()), &[], None)
            .await
            .unwrap();
        let old_sid_a = pool_seed
            .with_leased_connection(&g_a1, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(g_a1);
        pool_seed.shutdown().await;
        let orig_sidecar_bytes = std::fs::read(&sidecar_path).unwrap();

        // 2. Restart with `load = lost` and obstruct `thread_resumable.json` with `EISDIR`
        // so session A spawns replacement `new_sid_a` in memory but fails to publish it.
        std::fs::write(&mode_path, "lost").unwrap();
        let pool = build_restarted_pool(&dir, &mock_script);
        std::fs::remove_file(&sidecar_path).unwrap();
        std::fs::create_dir(&sidecar_path).unwrap();

        let err_a = pool
            .acquire_session(key_a, None, &[], None)
            .await
            .err()
            .expect("EISDIR on sidecar must fail publishing replacement SID for session A");
        assert!(err_a
            .to_string()
            .contains("Failed to persist session state"));
        assert_eq!(
            super::SessionPool::load_mapping(&mapping_path).get(key_a),
            Some(&old_sid_a)
        );
        {
            let state = pool.state.read().await;
            let pending_a = state
                .unpersisted_meta_sids
                .get(key_a)
                .and_then(|s| s.as_deref())
                .expect("session A must still track unpersisted replacement SID");
            assert_ne!(pending_a, old_sid_a);
            assert_eq!(
                state.persisted_workdirs.get(key_a),
                Some(&(Some(old_sid_a.clone()), cwd_a.clone()))
            );
        }

        // 3. Remove the sidecar obstruction and persist independent session B (`cwd_b`).
        // Writing session B's `session_meta.json` MUST keep A bound to `old_sid_a`!
        std::fs::remove_dir(&sidecar_path).unwrap();
        std::fs::write(&sidecar_path, &orig_sidecar_bytes).unwrap();
        let g_b = pool
            .acquire_session(key_b, Some(cwd_b.as_str()), &[], None)
            .await
            .expect("independent session B must persist cleanly");
        let sid_b = pool
            .with_leased_connection(&g_b, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(g_b);

        let disk_meta: HashMap<String, super::PersistedWorkdirValue> =
            serde_json::from_str(&std::fs::read_to_string(&meta_path).unwrap()).unwrap();
        assert_eq!(
            disk_meta.get(key_a),
            Some(&super::PersistedWorkdirValue::Bound {
                session_id: old_sid_a.clone(),
                cwd: cwd_a.clone(),
            }),
            "session B metadata write must never leak session A's unconfirmed replacement SID"
        );
        assert_eq!(
            disk_meta.get(key_b),
            Some(&super::PersistedWorkdirValue::Bound {
                session_id: sid_b.clone(),
                cwd: cwd_b.clone(),
            })
        );

        // Drop `pool` without shutdown (simulating restart) and verify A's confirmed
        // `(old_sid_a, cwd_a)` survives intact.
        drop(pool);
        std::fs::write(&mode_path, "ok").unwrap();
        let restarted = build_restarted_pool(&dir, &mock_script);
        {
            let state = restarted.state.read().await;
            assert_eq!(state.suspended.get(key_a), Some(&old_sid_a));
            assert_eq!(
                state.session_workdirs.get(key_a),
                Some(&cwd_a),
                "session A's confirmed cwd must survive restart after session B wrote session_meta.json"
            );
            assert_eq!(state.suspended.get(key_b), Some(&sid_b));
            assert_eq!(state.session_workdirs.get(key_b), Some(&cwd_b));
        }
        restarted.shutdown().await;
    }

    /// Reproduces Important #3 (R30): cancelling an initial acquisition during
    /// promotion while `EISDIR` blocks writing `thread_fresh.json` must NEVER
    /// publish the new SID to `thread_map.json` without a durable fresh marker;
    /// once the obstruction is cleared and state is flushed/restarted, the
    /// first effective delivery receives `is_fresh == true` (then `false`).
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cancelled_acquire_with_fresh_eisdir_never_publishes_sid_without_durable_fresh_marker()
    {
        let dir = tempfile::tempdir().unwrap();
        let ws = tempfile::tempdir().unwrap();
        let ws_str = std::fs::canonicalize(ws.path())
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let mapping_path = dir.path().join("thread_map.json");
        let meta_path = super::meta_path_for(&mapping_path);
        let fresh_path = super::fresh_path_for(&mapping_path);
        let rollback_path = super::rollback_record_path_for(&mapping_path);
        let key = "acp:r30_fresh_eisdir_during_cancel";

        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));

        // 1. Pause right after `session_meta.json` write (before `thread_fresh.json`
        // write and `thread_map.json` promotion), obstruct `thread_fresh.json` with
        // `EISDIR`, cancel the caller, and resume the shielded worker.
        let reached = Arc::new(tokio::sync::Notify::new());
        let (resume_tx, resume_rx) = std::sync::mpsc::channel();
        super::arm_after_active_meta_write_pause(
            mapping_path.clone(),
            Arc::clone(&reached),
            resume_rx,
        );

        let pool_c = Arc::clone(&pool);
        let ws_c = ws_str.clone();
        let acquire_task = tokio::spawn(async move {
            pool_c
                .acquire_session(key, Some(ws_c.as_str()), &[], None)
                .await
        });
        wait_notified(&reached, "reached").await;

        std::fs::create_dir(&fresh_path).unwrap();
        acquire_task.abort();
        let _ = acquire_task.await;
        resume_tx.send(()).unwrap();

        // Wait for the shielded worker to finish aborting and release `mapping_persist_mu`.
        let guard_wait = pool.mapping_persist_mu.lock().await;
        drop(guard_wait);

        // The new SID must NOT have been published to `thread_map.json`, and
        // `session_meta.json` + `thread_map.rollback.json` must be rolled back.
        assert!(
            !mapping_path.exists(),
            "new SID must never be published to thread_map.json when thread_fresh.json fails with EISDIR"
        );
        assert!(
            !meta_path.exists(),
            "session_meta.json must roll back when thread_fresh.json write aborts promotion"
        );
        assert!(!rollback_path.exists());
        assert!(pool
            .state
            .read()
            .await
            .unclaimed_fresh_sids
            .contains_key(key));

        // 2. Remove the `EISDIR` obstruction on `thread_fresh.json`, flush on
        // shutdown, and restart: the first effective delivery must receive `is_fresh == true`.
        std::fs::remove_dir(&fresh_path).unwrap();
        pool.shutdown().await;

        assert!(mapping_path.exists());
        assert!(fresh_path.exists());
        let restarted = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        let g1 = restarted
            .acquire_session(key, None, &[], None)
            .await
            .expect("first effective delivery after restart must succeed");
        assert!(
            g1.is_fresh(),
            "first effective delivery after restart must receive is_fresh == true"
        );
        drop(g1);

        let g2 = restarted
            .acquire_session(key, None, &[], None)
            .await
            .unwrap();
        assert!(!g2.is_fresh());
        drop(g2);

        restarted.shutdown().await;
    }

    /// Reproduces Important #4 (R30): dropping the `acquire_session` future
    /// AFTER the shielded worker clears `thread_fresh.json` +
    /// `thread_fresh.pending.json` and signals readiness, but BEFORE the final
    /// `poll` that would return `Ok(SessionGuard)`, must restore
    /// `thread_fresh.json` and `unclaimed_fresh_sids` so the next acquisition
    /// (both in-process and after restart) still delivers `is_fresh == true`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn dropping_acquire_future_after_fresh_ready_before_final_poll_restores_fresh_marker() {
        use std::future::Future;
        use std::task::{Context, Poll, Wake, Waker};

        struct NotifyWaker(Arc<tokio::sync::Notify>);
        impl Wake for NotifyWaker {
            fn wake(self: Arc<Self>) {
                self.0.notify_one();
            }
            fn wake_by_ref(self: &Arc<Self>) {
                self.0.notify_one();
            }
        }

        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let fresh_path = super::fresh_path_for(&mapping_path);
        let fresh_pending_path = super::fresh_pending_path_for(&mapping_path);
        let key = "acp:r30_drop_before_final_poll";

        // 1. Seed a persisted resumable session with an unclaimed `thread_fresh.json`.
        let pool_seed = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let g_seed = pool_seed
            .acquire_session(key, None, &[], None)
            .await
            .unwrap();
        let sid1 = pool_seed
            .with_leased_connection(&g_seed, |conn| {
                Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
            })
            .await
            .unwrap();
        drop(g_seed);
        pool_seed.shutdown().await;

        std::fs::write(
            &fresh_path,
            serde_json::to_string_pretty(&HashMap::from([(key, sid1.as_str())])).unwrap(),
        )
        .unwrap();

        let pool = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));

        // 2. Drive `acquire_session` manually until `thread_fresh.json` and
        // `thread_fresh.pending.json` are cleared and the worker has already
        // called `ready_tx.send(Ok(true))`, then DROP the future WITHOUT
        // executing the final `poll` that would return `Ok(SessionGuard)`.
        let ready_sent = Arc::new(tokio::sync::Notify::new());
        super::arm_after_fresh_ready_sent_notify(mapping_path.clone(), Arc::clone(&ready_sent));

        let wake_notify = Arc::new(tokio::sync::Notify::new());
        let waker = Waker::from(Arc::new(NotifyWaker(Arc::clone(&wake_notify))));
        let mut fut = Box::pin(pool.acquire_session(key, None, &[], None));
        loop {
            if !fresh_path.exists() && !fresh_pending_path.exists() {
                // Worker has cleared both disk files; wait for `ready_tx.send(Ok(true))`
                // without polling `fut` again.
                wait_notified(&ready_sent, "ready_sent").await;
                break;
            }
            let mut cx = Context::from_waker(&waker);
            match fut.as_mut().poll(&mut cx) {
                Poll::Pending => {
                    let branch = tokio::time::timeout(std::time::Duration::from_secs(10), async {
                        tokio::select! {
                            _ = ready_sent.notified() => true,
                            _ = wake_notify.notified() => false,
                        }
                    })
                    .await
                    .expect("timed out waiting for ready_sent or wake_notify");
                    if branch {
                        break;
                    }
                }
                Poll::Ready(_) => {
                    panic!("future must not resolve before worker signals ready_sent");
                }
            }
        }
        // Drop `fut` after `ready_tx.send(Ok(true))` and BEFORE the final `poll`!
        drop(fut);

        // Wait for the worker to finish restoring `thread_fresh.json` and release `persist_guard`.
        let wait_guard = pool.mapping_persist_mu.lock().await;
        drop(wait_guard);

        assert!(
            fresh_path.exists(),
            "dropping future after ready_tx.send(Ok(true)) must restore thread_fresh.json"
        );
        assert_eq!(
            super::SessionPool::load_mapping(&fresh_path).get(key),
            Some(&sid1)
        );
        assert_eq!(
            pool.state.read().await.unclaimed_fresh_sids.get(key),
            Some(&Some(sid1.clone()))
        );

        // 3. Next acquisition must receive `is_fresh == true` (and the one after `false`).
        let g1 = pool
            .acquire_session(key, None, &[], None)
            .await
            .expect("next acquisition after pre-poll drop must succeed");
        assert!(
            g1.is_fresh(),
            "next acquisition must receive is_fresh == true after prior future was dropped before final poll"
        );
        assert!(!fresh_path.exists());
        assert!(!fresh_pending_path.exists());
        drop(g1);

        let g2 = pool.acquire_session(key, None, &[], None).await.unwrap();
        assert!(!g2.is_fresh());
        drop(g2);

        pool.shutdown().await;
    }

    /// Reproduces Opus 5.5 Important #1 (case 1): a truncated/corrupt
    /// `session_meta.json` (e.g. `"{"`) at startup must be quarantined to
    /// `session_meta.json.corrupt.*` without clearing `thread_map.json` or
    /// wedging unrelated threads (`get_or_create("B")`).
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn corrupt_session_meta_is_quarantined_and_unrelated_get_or_create_succeeds() {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let meta_path = super::meta_path_for(&mapping_path);
        let key_a = "acp:corrupt_meta_a";
        let key_b = "acp:corrupt_meta_b";

        std::fs::write(
            &mapping_path,
            serde_json::to_string_pretty(&HashMap::from([(key_a, "sid-a")])).unwrap(),
        )
        .unwrap();
        std::fs::write(&meta_path, "{").unwrap();

        let pool = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        assert!(
            !pool.has_pending_rollback(),
            "corrupt session_meta.json must not wedge the pool into pending rollback"
        );
        assert!(
            !meta_path.exists(),
            "corrupt session_meta.json must be moved out of the active path"
        );
        let quarantined: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| {
                e.file_name()
                    .to_string_lossy()
                    .starts_with("session_meta.json.corrupt.")
            })
            .collect();
        assert_eq!(
            quarantined.len(),
            1,
            "corrupt session_meta.json must be quarantined as session_meta.json.corrupt.*"
        );
        assert_eq!(std::fs::read_to_string(quarantined[0].path()).unwrap(), "{");
        assert_eq!(
            pool.state.read().await.suspended.get(key_a),
            Some(&"sid-a".to_string()),
            "valid thread_map.json entries must survive corrupt sidecar quarantine"
        );

        let is_fresh_b1 = pool
            .get_or_create(key_b, None, &[], None)
            .await
            .expect("unrelated get_or_create(\"B\") must succeed after quarantining corrupt session_meta.json");
        assert!(is_fresh_b1);
        let is_fresh_b2 = pool
            .get_or_create(key_b, None, &[], None)
            .await
            .expect("second get_or_create(\"B\") must succeed");
        assert!(!is_fresh_b2);

        pool.shutdown().await;
    }

    /// Reproduces Opus 5.5 Important #1 (case 2): an `EISDIR` obstruction on
    /// `thread_fresh.json` must NOT wedge the pool or block unrelated new
    /// threads (`get_or_create("B")`).
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn fresh_sidecar_eisdir_does_not_block_unrelated_get_or_create() {
        let dir = tempfile::tempdir().unwrap();
        let mapping_path = dir.path().join("thread_map.json");
        let fresh_path = super::fresh_path_for(&mapping_path);
        let key_a = "acp:fresh_eisdir_a";
        let key_b = "acp:fresh_eisdir_b";

        std::fs::write(
            &mapping_path,
            serde_json::to_string_pretty(&HashMap::from([(key_a, "sid-a")])).unwrap(),
        )
        .unwrap();
        std::fs::create_dir(&fresh_path).unwrap();

        let pool = Arc::new(test_pool_with_mock_agent_restarted(
            &dir, 2, None, None, true,
        ));
        assert!(
            !pool.has_pending_rollback(),
            "EISDIR on thread_fresh.json without pending journal must not wedge the pool"
        );
        assert_eq!(
            pool.state.read().await.suspended.get(key_a),
            Some(&"sid-a".to_string())
        );

        let is_fresh_b1 = pool
            .get_or_create(key_b, None, &[], None)
            .await
            .expect("get_or_create(\"B\") must succeed even when thread_fresh.json is a directory");
        assert!(is_fresh_b1);
        assert_eq!(
            super::SessionPool::load_mapping(&mapping_path).get(key_b),
            None,
            "new SID must not be published to thread_map.json before its fresh marker is durable or claimed"
        );

        let is_fresh_b2 = pool
            .get_or_create(key_b, None, &[], None)
            .await
            .expect("second get_or_create(\"B\") must succeed");
        assert!(!is_fresh_b2);

        pool.shutdown().await;
    }

    /// Reproduces Important #2 (R9): if the first acquisition that initiates a
    /// dead-connection rebuild is cancelled while teardown is blocked behind
    /// `state.hibernating`, the next caller must STILL observe the recorded
    /// `suspended_dead_rebuild` disposition and fall back cleanly to `session/new`
    /// on a non-`session_lost` `session/load` error (`session_reset == true`,
    /// `is_fresh == false`).
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cancelled_dead_connection_rebuild_preserves_session_new_fallback_for_next_caller() {
        use crate::acp::connection::ProcessTeardownHandle;

        const FAILING_LOAD_MOCK: &str = r#"#!/usr/bin/env python3
import json, os, sys

counter_path = os.path.join(os.getcwd(), "sid_counter")
def next_sid():
    n = 0
    if os.path.exists(counter_path):
        n = int(open(counter_path).read().strip() or "0")
    n += 1
    with open(counter_path, "w") as f:
        f.write(str(n))
    return f"sess_dead_cancel_{n}"

for raw in sys.stdin:
    msg = json.loads(raw)
    mid = msg.get("id")
    method = msg.get("method")
    if method == "initialize":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": True},
                "agentInfo": {"name": "failing-load-mock", "version": "1.0"},
            },
        }
    elif method == "session/new":
        resp = {"jsonrpc": "2.0", "id": mid, "result": {"sessionId": next_sid()}}
    elif method == "session/load":
        resp = {
            "jsonrpc": "2.0",
            "id": mid,
            "error": {
                "code": -32603,
                "message": "Internal error",
                "data": {"details": "thread already has an active writer"},
            },
        }
    else:
        resp = {"jsonrpc": "2.0", "id": mid, "result": {}}
    sys.stdout.write(json.dumps(resp) + "\n")
    sys.stdout.flush()
"#;

        let dir = tempfile::tempdir().unwrap();
        let pool = Arc::new(test_pool_with_custom_agent(
            &dir,
            FAILING_LOAD_MOCK,
            2,
            60,
            None,
        ));
        let key = "acp:cancelled_dead_rebuild";

        let g1 = pool.acquire_session(key, None, &[], None).await.unwrap();
        let (sid1, pgid1) = pool
            .with_leased_connection(&g1, |conn| {
                Box::pin(async move {
                    conn.retire();
                    Ok((
                        conn.acp_session_id.clone().unwrap(),
                        conn.child_pgid().unwrap(),
                    ))
                })
            })
            .await
            .unwrap();
        drop(g1);

        // Hold dead-connection teardown in progress so we can cancel Caller 1 mid-teardown.
        let (entered_tx, entered_rx) = std::sync::mpsc::channel::<()>();
        let (release_tx, release_rx) = std::sync::mpsc::channel::<()>();
        let entered_tx = std::sync::Mutex::new(Some(entered_tx));
        let release_rx = std::sync::Mutex::new(release_rx);
        let gated = ProcessTeardownHandle::mock(move || {
            if let Some(tx) = entered_tx.lock().unwrap().take() {
                let _ = tx.send(());
            }
            let _ = release_rx
                .lock()
                .unwrap()
                .recv_timeout(std::time::Duration::from_secs(5));
            crate::acp::connection::kill_process_group(pgid1);
            true
        });
        {
            let mut state = pool.state.write().await;
            state
                .teardown_handles
                .insert(key.to_string(), gated.clone());
            let conn = state.active.get(key).cloned().unwrap();
            drop(state);
            conn.lock().await.replace_teardown_handle(gated);
        }

        // Caller 1 initiates dead-connection rebuild and is cancelled while teardown is blocked.
        let pool1 = Arc::clone(&pool);
        let caller1 =
            tokio::spawn(async move { pool1.acquire_session(key, None, &[], None).await });
        tokio::task::spawn_blocking(move || {
            entered_rx
                .recv_timeout(std::time::Duration::from_secs(5))
                .expect("caller 1 must start dead-connection teardown");
        })
        .await
        .unwrap();
        caller1.abort();
        let _ = caller1.await;

        // Release teardown -> detached task completes and clears `state.hibernating`,
        // leaving `suspended` + `suspended_dead_rebuild` recorded for Caller 2.
        release_tx.send(()).unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
        loop {
            if !pool.state.read().await.hibernating.contains_key(key) {
                break;
            }
            assert!(std::time::Instant::now() < deadline);
            tokio::time::sleep(std::time::Duration::from_millis(5)).await;
        }
        assert!(
            pool.state.read().await.suspended_dead_rebuild.contains(key),
            "dead-connection rebuild disposition must survive caller cancellation"
        );

        // Caller 2 encounters the non-`session_lost` `-32603` error on `session/load`
        // and must still fall back cleanly to `session/new` (`session_reset == true`, `is_fresh == false`).
        let g2 = pool
            .acquire_session(key, None, &[], None)
            .await
            .expect("second caller must preserve dead-connection session/new fallback");
        assert!(!g2.is_fresh());
        let (sid2, reset2) = pool
            .with_leased_connection(&g2, |conn| {
                Box::pin(
                    async move { Ok((conn.acp_session_id.clone().unwrap(), conn.session_reset)) },
                )
            })
            .await
            .unwrap();
        drop(g2);
        assert_ne!(sid2, sid1);
        assert!(reset2);
        assert!(
            !pool.state.read().await.suspended_dead_rebuild.contains(key),
            "dead-connection rebuild disposition must clear once replaced"
        );

        // Minor #3 (R10): `shutdown()` must also clear `suspended_dead_rebuild`
        // for already-suspended keys that are not in `state.active`.
        let already_suspended_key = "acp:already_suspended_dead_rebuild";
        {
            let mut state = pool.state.write().await;
            state.suspended.insert(
                already_suspended_key.to_string(),
                "sess_already_suspended".to_string(),
            );
            state
                .suspended_dead_rebuild
                .insert(already_suspended_key.to_string());
        }

        pool.shutdown().await;
        assert!(
            pool.state.read().await.suspended_dead_rebuild.is_empty(),
            "shutdown must clear suspended_dead_rebuild for already-suspended keys too"
        );
    }

    /// Reproduces Important #3 (R8): if an autonomous `session/update` arrives
    /// between `cleanup_idle`'s classification scan and `state.write()`, the
    /// `try_begin_hibernation(expected_seq)` fence must abort removal so live
    /// autonomous work is never killed.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cleanup_idle_skips_live_session_when_autonomous_activity_arrives_before_removal() {
        use crate::acp::protocol::JsonRpcMessage;

        let dir = tempfile::tempdir().unwrap();
        let pool = Arc::new(test_pool_with_mock_agent(&dir, 2, None, None, true));
        let key = "acp:ttl_autonomous_race";

        let guard = pool.acquire_session(key, None, &[], None).await.unwrap();
        let activity = pool
            .with_leased_connection(&guard, |conn| {
                Box::pin(async move {
                    conn.last_active = Instant::now() - std::time::Duration::from_secs(30);
                    Ok(conn.activity_handle())
                })
            })
            .await
            .unwrap();
        drop(guard);

        let reached = Arc::new(tokio::sync::Notify::new());
        let resume = Arc::new(tokio::sync::Notify::new());
        super::arm_pause(
            &super::CLEANUP_IDLE_BEFORE_WRITE_PAUSE,
            key,
            Arc::clone(&reached),
            Arc::clone(&resume),
        );

        let pool_clean = Arc::clone(&pool);
        let clean_task = tokio::spawn(async move { pool_clean.cleanup_idle(1).await });
        wait_notified(&reached, "reached").await;

        // Simulate an autonomous `session/update` arriving on the reader loop
        // right before `cleanup_idle` acquires `state.write()`.
        let mut autonomous_msg = JsonRpcMessage {
            id: None,
            method: Some("session/update".into()),
            params: Some(serde_json::json!({
                "sessionId": "sess_1",
                "update": {"sessionUpdate": "agent_message_chunk"}
            })),
            result: None,
            error: None,
            approval_token: None,
        };
        assert!(activity.note_reader_message(&mut autonomous_msg));

        resume.notify_one();
        clean_task.await.unwrap();

        let state = pool.state.read().await;
        assert!(
            state.active.contains_key(key),
            "cleanup_idle must not evict a session that received autonomous activity"
        );
        assert!(!state.hibernating.contains_key(key));
        assert!(!state.suspended.contains_key(key));
        drop(state);

        pool.shutdown().await;
    }

    /// Reproduces Minor #5 and Minor #6 (R8):
    /// - `reclaim_idle_session` returns `false` when teardown fails.
    /// - `restore_for_config(key, &[], None)` preserves previously stored `session_mcp_servers`.
    #[cfg(unix)]
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn reclaim_reports_teardown_failure_and_restore_for_config_preserves_mcp_servers() {
        use crate::acp::connection::ProcessTeardownHandle;

        let dir = tempfile::tempdir().unwrap();
        let pool = test_pool_with_mock_agent(&dir, 2, None, None, true);

        // 1. Minor #5: `reclaim_idle_session` returns `false` when teardown fails.
        let key_fail = "acp:reclaim_teardown_fail";
        let g_fail = pool
            .acquire_session(key_fail, None, &[], None)
            .await
            .unwrap();
        let pgid_fail = pool
            .with_leased_connection(&g_fail, |conn| {
                Box::pin(async move {
                    conn.last_active = Instant::now() - std::time::Duration::from_secs(30);
                    Ok(conn.child_pgid().unwrap())
                })
            })
            .await
            .unwrap();
        drop(g_fail);
        let failing_teardown = ProcessTeardownHandle::mock(move || {
            crate::acp::connection::kill_process_group(pgid_fail);
            false
        });
        {
            let mut state = pool.state.write().await;
            state
                .teardown_handles
                .insert(key_fail.to_string(), failing_teardown.clone());
            let conn = state.active.get(key_fail).cloned().unwrap();
            drop(state);
            conn.lock().await.replace_teardown_handle(failing_teardown);
        }
        // The worker that claims a new session may hold its connection a moment longer, and reclaim
        // passes over a held one, also returning false. Only its teardown leaves the barrier.
        tokio::time::timeout(std::time::Duration::from_secs(10), async {
            loop {
                assert!(
                    !pool.reclaim_idle_session(1).await,
                    "reclaim_idle_session must return false when teardown fails"
                );
                if pool.state.read().await.hibernating.contains_key(key_fail) {
                    break;
                }
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
        })
        .await
        .expect("the idle session is reclaimed once nothing holds it");
        assert_eq!(
            *pool
                .state
                .read()
                .await
                .hibernating
                .get(key_fail)
                .unwrap()
                .borrow(),
            super::TeardownStatus::Failed
        );
        let _ = pool.reset_session(key_fail).await;

        // 2. Minor #6: `restore_for_config(key, &[], None)` preserves saved `session_mcp_servers`.
        let key_cfg = "acp:restore_cfg_keeps_mcp";
        let saved_mcp = vec![serde_json::json!({
            "name": "kept-mcp",
            "type": "http",
            "url": "https://example.invalid/kept"
        })];
        let g_cfg = pool
            .acquire_session(key_cfg, None, &saved_mcp, None)
            .await
            .unwrap();
        pool.suspend_session_with_guard(key_cfg, Some(g_cfg))
            .await
            .unwrap();
        pool.restore_for_config(key_cfg, &[], None).await.unwrap();
        {
            let state = pool.state.read().await;
            assert_eq!(
                state.session_mcp_servers.get(key_cfg),
                Some(&saved_mcp),
                "restore_for_config with empty mcp_servers must preserve saved session_mcp_servers"
            );
        }
        let restored_mcp = pool
            .with_connection(key_cfg, |conn| {
                Box::pin(async move { Ok(conn.mcp_servers.clone()) })
            })
            .await
            .unwrap();
        assert_eq!(restored_mcp, saved_mcp);

        pool.shutdown().await;
    }
}
