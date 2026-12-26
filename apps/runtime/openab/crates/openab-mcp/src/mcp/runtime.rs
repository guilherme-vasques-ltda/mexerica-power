//! Per-server lifecycle manager. See ADR §5.4 + §5.7.
//!
//! Handles live behind `Arc<tokio::sync::RwLock<...>>` so `connect()` (async,
//! spawns child processes) is `Send` across `.await` and a background idle-
//! eviction task can share the map with foreground `mcp call` invocations
//! (ADR §5.7). Read-heavy / write-light fits `RwLock`.
//!
//! `connect()` uses a double-lock pattern: a short write lock to mark
//! `Connecting`, release the lock, run the rmcp handshake without holding
//! any lock, then re-acquire briefly to install the client or record the
//! failure. Holding the write lock across the `serve(...).await` would
//! starve every reader (including `statuses()` and the eviction scan) for
//! the duration of a child-process spawn + handshake.

use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant};

use anyhow::{anyhow, Context, Result};
use rmcp::model::{
    ClientInfo, CreateMessageRequestParams, CreateMessageResult, ElicitRequestParams, ElicitResult,
    ErrorData, ListRootsResult, LoggingLevel, LoggingMessageNotificationParam, Root,
    RootsCapabilities, SetLevelRequestParams,
};
use rmcp::service::{NotificationContext, RequestContext, RoleClient, RunningService};
use rmcp::transport::streamable_http_client::StreamableHttpClientTransportConfig;
use rmcp::transport::{
    AuthClient, AuthorizationManager, ConfigureCommandExt, CredentialStore,
    StreamableHttpClientTransport, TokioChildProcess,
};
use rmcp::{ClientHandler, ServiceExt};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::RwLock;
use tokio::task::AbortHandle;

use super::breaker::{ServerBreaker, Verdict};
use super::config::{parse_logging_level, McpConfig, ServerConfig};
use crate::auth::{auth_path, McpCredentialStore};

/// Ends every error that leaves a server in [`ServerStatus::NeedsAuth`].
pub(crate) const STORED_SIGN_IN_HINT: &str =
    "This server needs a stored OAuth sign-in, and this build has no command to create one";

/// Per-server cache of the most recent successful `tools/list` page, keyed by
/// configured server name. Deliberately a sibling `Arc` on the manager rather
/// than a field on `ServerHandle`: the handler holds a clone of this same `Arc`
/// and evicts its own entry on `notifications/tools/list_changed`, so parking it
/// on `ServerHandle` (which transitively owns the handler via `RunningService`)
/// would close an `Arc` cycle and leak. `StdMutex` is fine — the lock only
/// guards `HashMap` ops, never held across `.await` (row 503).
type ToolsCache = Arc<StdMutex<HashMap<String, Vec<rmcp::model::Tool>>>>;

/// MCP client-side callback handler. Overrides `get_info`, advertising the `roots`
/// capability (without `listChanged`: the root set never changes mid-session);
/// `list_roots`, returning that set as `file://` URIs (spec rows 363-384); and
/// `create_elicitation` / `create_message`, which return `-32602` because neither
/// capability is declared (spec §1, row 439).
#[derive(Clone, Debug, Default)]
pub struct OpenabClientHandler {
    /// Configured server name this connection belongs to. One handler
    /// instance per connection, so the handler can evict its own cache entry
    /// without the notification context (which carries no string server id).
    /// Empty only for the `Default` handler used by `get_info()`-only tests.
    server_name: String,
    /// Clone of the manager's per-server tools cache (`ToolsCache`). On
    /// `tools/list_changed` this handler drops its `server_name` entry so the
    /// next `fetch_tools` re-fetches (row 503).
    tools_cache: ToolsCache,
    /// The `roots` this client advertises and returns from `list_roots`.
    /// Shared (`Arc`) read-only across every connection's handler; computed
    /// once at manager construction (spec rows 363-384).
    roots: Arc<Vec<Root>>,
}

impl OpenabClientHandler {
    fn new(
        server_name: String,
        tools_cache: ToolsCache,
        roots: Arc<Vec<Root>>,
    ) -> Self {
        Self {
            server_name,
            tools_cache,
            roots,
        }
    }

    /// Evict this connection's cached `tools/list` page. Called from
    /// `on_tool_list_changed`; factored out so it can be unit-tested without
    /// fabricating a `NotificationContext` (row 503).
    fn invalidate_tools_cache(&self) {
        if let Ok(mut cache) = self.tools_cache.lock() {
            cache.remove(&self.server_name);
        }
        tracing::debug!(
            target: "mcp.cache",
            server = %self.server_name,
            "tools/list_changed: invalidated tools cache"
        );
    }
}

impl ClientHandler for OpenabClientHandler {
    fn get_info(&self) -> ClientInfo {
        // Advertise the `roots` capability so servers know they may call
        // `roots/list`. No `listChanged`: the root set is fixed for the
        // session (working dir + config allow-list), so we never emit
        // `notifications/roots/list_changed` (spec rows 363-384). Everything
        // else stays at the SDK default, byte-identical to the prior posture.
        let mut info = ClientInfo::default();
        info.capabilities.roots = Some(RootsCapabilities::default());
        info
    }

    fn list_roots(
        &self,
        _context: RequestContext<RoleClient>,
    ) -> impl std::future::Future<Output = Result<ListRootsResult, ErrorData>> + Send + '_ {
        std::future::ready(Ok(ListRootsResult::new((*self.roots).clone())))
    }

    fn create_elicitation(
        &self,
        _request: ElicitRequestParams,
        _context: RequestContext<RoleClient>,
    ) -> impl std::future::Future<Output = Result<ElicitResult, ErrorData>> + Send + '_ {
        // `get_info` advertises no `elicitation` capability, so any inbound
        // `elicitation/create` is a mode-not-declared violation — reject with -32602
        // (spec row 439) rather than the SDK default's silent decline.
        std::future::ready(Err(ErrorData::invalid_params(
            "elicitation capability not declared",
            None,
        )))
    }

    fn create_message(
        &self,
        _request: CreateMessageRequestParams,
        _context: RequestContext<RoleClient>,
    ) -> impl std::future::Future<Output = Result<CreateMessageResult, ErrorData>> + Send + '_ {
        // `sampling` is never advertised, so a request is a protocol violation.
        std::future::ready(Err(ErrorData::invalid_params(
            "sampling capability not declared",
            None,
        )))
    }

    fn on_logging_message(
        &self,
        params: LoggingMessageNotificationParam,
        context: NotificationContext<RoleClient>,
    ) -> impl std::future::Future<Output = ()> + Send + '_ {
        let server = context
            .peer
            .peer_info()
            .and_then(|i| i.server_info.as_ref().map(|s| s.name.clone()))
            .unwrap_or_else(|| "<unknown>".to_string());
        let logger = params.logger.clone().unwrap_or_default();

        // Never log `params.data` contents — a compromised server could smuggle
        // secrets through its log payloads (row 590 is aspirational). Record only
        // the JSON shape and, for strings, the byte length.
        let data_kind = match &params.data {
            serde_json::Value::Null => "null",
            serde_json::Value::Bool(_) => "bool",
            serde_json::Value::Number(_) => "number",
            serde_json::Value::String(_) => "string",
            serde_json::Value::Array(_) => "array",
            serde_json::Value::Object(_) => "object",
        };
        let data_bytes = match &params.data {
            serde_json::Value::String(s) => s.len(),
            _ => 0,
        };

        match params.level {
            LoggingLevel::Debug => tracing::debug!(
                target: "mcp.server_log",
                server = %server, logger = %logger, level = "debug",
                data_kind, data_bytes, "mcp server log message"
            ),
            LoggingLevel::Info | LoggingLevel::Notice => tracing::info!(
                target: "mcp.server_log",
                server = %server, logger = %logger, level = "info",
                data_kind, data_bytes, "mcp server log message"
            ),
            LoggingLevel::Warning => tracing::warn!(
                target: "mcp.server_log",
                server = %server, logger = %logger, level = "warning",
                data_kind, data_bytes, "mcp server log message"
            ),
            LoggingLevel::Error
            | LoggingLevel::Critical
            | LoggingLevel::Alert
            | LoggingLevel::Emergency => tracing::error!(
                target: "mcp.server_log",
                server = %server, logger = %logger, level = ?params.level,
                data_kind, data_bytes, "mcp server log message"
            ),
        }

        std::future::ready(())
    }

    fn on_tool_list_changed(
        &self,
        _context: NotificationContext<RoleClient>,
    ) -> impl std::future::Future<Output = ()> + Send + '_ {
        // The server announced its tool set changed: drop the cached page so
        // the next `fetch_tools` re-fetches (row 503). We identify the server
        // by this handler's own `server_name` — one handler per connection —
        // because the notification context carries no string server id.
        self.invalidate_tools_cache();
        std::future::ready(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ServerStatus {
    Disconnected,
    Connecting,
    Connected,
    NeedsAuth,
    Failed(String),
}

pub struct ServerHandle {
    pub name: String,
    pub config: ServerConfig,
    pub status: ServerStatus,
    /// `Arc` so foreground callers can clone a peer handle out under a
    /// short read lock, drop the guard, and then run `peer.list_all_tools()`
    /// / `peer.call_tool()` without holding any runtime lock across the
    /// I/O `.await` (avoids writer starvation + `Future is not Send` traps).
    pub client: Option<Arc<RunningService<RoleClient, OpenabClientHandler>>>,
    /// Last time a tool call entered (or a connect succeeded) for this server
    /// (ADR §5.7, decision A4). Drives both the idle-eviction age and the LRU
    /// victim choice for the concurrency cap.
    pub last_used: Instant,
    /// In-flight tool calls against this server (decision A4 = Option B). An
    /// `Arc<AtomicUsize>` rather than a plain `usize` so the RAII call guard in
    /// `meta_tool` can decrement it from a synchronous `Drop` without
    /// re-acquiring the async `handles` lock. Eviction/cap exclude any server
    /// with `in_flight > 0`, so a running call is never torn out from under.
    pub in_flight: Arc<AtomicUsize>,
}

impl std::fmt::Debug for ServerHandle {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ServerHandle")
            .field("name", &self.name)
            .field("config", &self.config)
            .field("status", &self.status)
            .field("client", &self.client.is_some())
            .field("in_flight", &self.in_flight.load(Ordering::Relaxed))
            .finish()
    }
}

/// Immutable, lock-free view of a configured server, so the facade can list
/// servers without coordinating with the async runtime.
#[derive(Debug, Clone)]
pub struct CatalogEntry {
    pub name: String,
}

/// Owns one `ServerHandle` per configured server, behind an async `RwLock`
/// so the foreground LLM path and the background eviction task can share it.
#[derive(Debug, Clone)]
pub struct McpRuntimeManager {
    handles: Arc<RwLock<HashMap<String, ServerHandle>>>,
    /// `auth.json` location of the per-server credential store.
    /// Injectable so tests can point at a tempdir instead of `$HOME`,
    /// avoiding cross-module HOME-env races (ADR §6.4).
    auth_path: PathBuf,
    /// Abort handle of the per-server periodic liveness-ping loop (rows
    /// 273-279). Installed when `connect()` succeeds for a server whose
    /// config opted in via `ping_interval_secs`; aborted on `disconnect`
    /// and on a fresh `connect` (so a reconnect replaces, not duplicates,
    /// the loop). `StdMutex` is fine: the lock only guards `HashMap` ops,
    /// never held across `.await`.
    ping_tasks: Arc<StdMutex<HashMap<String, AbortHandle>>>,
    /// Per-server circuit breaker (ADR §5.9). Counts consecutive
    /// transport-level failures; once tripped, short-circuits `connect`
    /// and tool-call dispatch until the cooldown elapses and a
    /// half-open probe succeeds.
    breaker: Arc<ServerBreaker>,
    /// Sorted-by-name snapshot of the configured servers. Frozen at
    /// `from_config` — never mutated, so it is safe to read without locking.
    catalog: Arc<[CatalogEntry]>,
    /// Per-server `tools/list` cache (see `ToolsCache`). Populated by
    /// `fetch_tools`, evicted by `OpenabClientHandler::on_tool_list_changed`
    /// (which holds a clone of this exact `Arc`). Spares the hot tool-call
    /// path a `tools/list` round-trip for the task-support guard (row 503).
    tools_cache: ToolsCache,
    /// `roots` advertised to every server (spec rows 363-384). Computed once
    /// from the working directory + `McpConfig.roots` allow-list; cloned into
    /// each connection's `OpenabClientHandler`. Static for the session, so no
    /// `notifications/roots/list_changed` is ever sent.
    roots: Arc<Vec<Root>>,
    /// Per-server OAuth client cache (rmcp `AuthClient` over an
    /// `AuthorizationManager`). Built lazily by `get_or_init_auth_client` and
    /// reused across reconnects: each entry wraps a single `AuthorizationManager`
    /// behind the client's internal `Arc<Mutex<…>>`, so concurrent `connect()`s
    /// share one refresh round-trip instead of each replaying a rotated
    /// refresh_token (which providers like Google cascade-revoke). The outer
    /// `tokio::Mutex` is held only for `HashMap` get/insert, never across the
    /// inner manager's network work.
    auth_clients: Arc<tokio::sync::Mutex<HashMap<String, AuthClient<reqwest::Client>>>>,
    /// Per-server connect serialization (#969 A2/C3). `connect()` holds the
    /// named server's lock across the whole dial so two concurrent callers
    /// can't both spawn a child / ping loop; the second waiter proceeds after
    /// the first finishes and hits the Connected fast-path. The outer
    /// `StdMutex` only guards `HashMap` get/insert (never across `.await`); the
    /// inner per-server `tokio::Mutex` is the one held across the dial. Shared
    /// across manager clones (it is an `Arc`), so serialization holds even when
    /// two sessions connect the same server concurrently.
    connect_locks: Arc<StdMutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>>,
    /// Idle-eviction TTL (ADR §5.7). A `Connected` server untouched for this
    /// long is disconnected by the background evictor. Zero disables it.
    idle_ttl: Duration,
    /// Cap on simultaneously-`Connected` servers (ADR §5.7). A fresh connect
    /// that would exceed this first evicts the LRU idle (`in_flight == 0`)
    /// server.
    max_concurrent: usize,
    /// Abort handle of the background idle-eviction loop. Single handle (unlike
    /// the per-server `ping_tasks` map); installed once by `start_eviction_loop`
    /// and aborted on a fresh start so the loop never duplicates. Same
    /// `StdMutex` discipline — only guards the `Option`, never across `.await`.
    eviction_task: Arc<StdMutex<Option<AbortHandle>>>,
}

impl McpRuntimeManager {
    pub fn from_config(cfg: McpConfig) -> Self {
        Self::from_config_with_auth_path(cfg, auth_path())
    }

    pub fn from_config_with_auth_path(cfg: McpConfig, auth_path: PathBuf) -> Self {
        let mut catalog: Vec<CatalogEntry> = cfg
            .servers
            .keys()
            .map(|name| CatalogEntry { name: name.clone() })
            .collect();
        catalog.sort_by(|a, b| a.name.cmp(&b.name));
        let roots = Arc::new(compute_roots(std::env::current_dir().ok(), &cfg.roots));
        let idle_ttl = cfg.idle_ttl();
        let max_concurrent = cfg.max_concurrent();
        let handles: HashMap<_, _> = cfg
            .servers
            .into_iter()
            .map(|(name, config)| {
                let handle = ServerHandle {
                    name: name.clone(),
                    config,
                    status: ServerStatus::Disconnected,
                    client: None,
                    last_used: Instant::now(),
                    in_flight: Arc::new(AtomicUsize::new(0)),
                };
                (name, handle)
            })
            .collect();
        Self {
            handles: Arc::new(RwLock::new(handles)),
            auth_path,
            ping_tasks: Arc::new(StdMutex::new(HashMap::new())),
            breaker: Arc::new(ServerBreaker::new()),
            catalog: catalog.into(),
            tools_cache: Arc::new(StdMutex::new(HashMap::new())),
            roots,
            auth_clients: Arc::new(tokio::sync::Mutex::new(HashMap::new())),
            connect_locks: Arc::new(StdMutex::new(HashMap::new())),
            idle_ttl,
            max_concurrent,
            eviction_task: Arc::new(StdMutex::new(None)),
        }
    }

    /// Cached `AuthClient` for `name`, built on first use from `server_url`.
    ///
    /// The manager seeds OAuth discovery (PRM/RFC8414) from `server_url` and
    /// persists credentials in the shared `auth.json` under the bare server
    /// name via [`McpCredentialStore`]. Cloning the cached entry shares one
    /// `AuthorizationManager` (and thus one single-flight refresh) across every
    /// reconnect for this server. Construction performs no network I/O — the
    /// first discovery/refresh happens lazily inside `get_access_token`.
    async fn get_or_init_auth_client(
        &self,
        name: &str,
        server_url: &str,
    ) -> Result<AuthClient<reqwest::Client>> {
        let mut cache = self.auth_clients.lock().await;
        if let Some(client) = cache.get(name) {
            return Ok(client.clone());
        }
        // rmcp's own `AuthorizationManager::new` client would verify through the
        // platform verifier, which panics in the standalone Android binary.
        let oauth_http = crate::http_client::OAuthHttp::new()
            .map_err(|e| anyhow!("mcp server {name:?} oauth http client build failed: {e}"))?;
        let mut manager =
            AuthorizationManager::new_with_oauth_http_client(server_url, Arc::new(oauth_http))
                .await
                .map_err(|e| anyhow!("mcp server {name:?} oauth init failed: {e}"))?;
        manager.set_credential_store(McpCredentialStore::new(
            self.auth_path.clone(),
            name.to_string(),
        ));
        // Bound the refresh round-trip (driven via `get_access_token`) so the
        // per-tenant lock held across it is provably released before another
        // process's lock deadline — see `crate::auth::REFRESH_HTTP_TIMEOUT`.
        let http = crate::http_client::client_builder()
            .timeout(crate::auth::REFRESH_HTTP_TIMEOUT)
            .build()
            .map_err(|e| anyhow!("mcp server {name:?} oauth http client build failed: {e}"))?;
        let client = AuthClient::new(http, manager);
        cache.insert(name.to_string(), client.clone());
        Ok(client)
    }

    /// Resolve an `oauth:` HTTP server to a `Dial` (no lock held).
    ///
    /// Reads the stored credentials via [`McpCredentialStore`] and decides:
    /// no/empty token → `NeedsAuth`; a still-valid token →
    /// dial straight away (the cached `AuthClient` injects the bearer per
    /// request); an expired token with a refresh token → let rmcp discover the
    /// authorization server and refresh, dialing on success and bouncing to
    /// `NeedsAuth` on failure. An expired token with no refresh token bounces
    /// directly without a network round-trip. Auth-level bounces return
    /// [`OauthDialError::NeedsAuth`] so the caller flips status to `NeedsAuth`
    /// without touching the circuit breaker; a contended refresh lock returns
    /// [`OauthDialError::Transient`] so the caller retries without forcing
    /// re-login or tripping the breaker.
    async fn resolve_oauth_dial(&self, name: &str, url: &str) -> Result<Dial, OauthDialError> {
        let needs_sign_in = || {
            OauthDialError::NeedsAuth(anyhow!(
                "mcp server {name:?} is not signed in. {STORED_SIGN_IN_HINT}"
            ))
        };
        let store = McpCredentialStore::new(self.auth_path.clone(), name.to_string());
        let Some(creds) = store.load().await.ok().flatten() else {
            return Err(needs_sign_in());
        };
        let (has_token, has_refresh, near_expiry) = classify_stored_creds(&creds);
        if !has_token {
            return Err(needs_sign_in());
        }
        let client = self
            .get_or_init_auth_client(name, url)
            .await
            .map_err(OauthDialError::NeedsAuth)?;
        if !near_expiry {
            return Ok(Dial::Http {
                url: url.to_string(),
                client: Some(client),
            });
        }
        if !has_refresh {
            return Err(needs_sign_in());
        }
        // Expired but refreshable. Serialise the refresh per-server across
        // processes (ADR §5.4 (b)): openab runs one process per Discord thread,
        // all sharing this server's stored creds, so two of them would otherwise
        // present the same `RT_old` and trip OAuth 2.1 §10.4 token-family
        // revocation. rmcp already single-flights within one process (shared
        // `AuthorizationManager` `Mutex`); this closes the cross-process gap.
        // The lock is held across the network refresh below. The double-check is
        // implicit: `mgr.initialize_from_store()` (called below) re-`load()`s
        // `auth.json` from disk, after which `get_access_token` skips the network
        // refresh when the loaded token is already fresh, so a process that loses
        // the race adopts the token the winner wrote.
        //
        // Cross-module invariant: the per-tenant refresh lock and the credential
        // entry must key off the *same* server identifier. `name` is passed both
        // to `lock_tenant_refresh` here and to `McpCredentialStore::new` above, so
        // the lock guards exactly the entry being refreshed — keep them in sync.
        //
        // Fail closed on a contended-lock timeout: a `Transient` error so the
        // caller retries WITHOUT forcing re-login (NeedsAuth) or tripping the
        // breaker. An unavailable lock also fails closed before refreshing.
        let _refresh_guard = match crate::auth::lock_tenant_refresh(&self.auth_path, name).await {
            crate::auth::RefreshLock::Held(g) => g,
            crate::auth::RefreshLock::Unavailable => {
                return Err(OauthDialError::Transient(anyhow!(
                    "mcp server {name:?} oauth refresh lock unavailable; retry after fixing the lock directory"
                )))
            }
            crate::auth::RefreshLock::TimedOut => {
                return Err(OauthDialError::Transient(anyhow!(
                    "mcp server {name:?} oauth refresh busy (lock contended); retry shortly"
                )))
            }
        };
        // rmcp needs the authorization server's metadata configured before it can
        // exchange the refresh token, so discover it now (network) and let
        // `get_access_token` perform the rotation. Failures surface as `NeedsAuth`.
        {
            let mut mgr = client.auth_manager.lock().await;
            mgr.initialize_from_store().await.map_err(|e| {
                OauthDialError::NeedsAuth(anyhow!(
                    "mcp server {name:?} oauth refresh failed: {e}. {STORED_SIGN_IN_HINT}"
                ))
            })?;
        }
        client.get_access_token().await.map_err(|e| {
            OauthDialError::NeedsAuth(anyhow!(
                "mcp server {name:?} oauth refresh failed: {e}. {STORED_SIGN_IN_HINT}"
            ))
        })?;
        Ok(Dial::Http {
            url: url.to_string(),
            client: Some(client),
        })
    }

    /// Cached `tools/list` page for `server`, if a prior `fetch_tools`
    /// populated it and no `tools/list_changed` invalidated it since. Clones
    /// out so callers hold no lock across the result (row 503).
    pub(crate) fn cached_tools(&self, server: &str) -> Option<Vec<rmcp::model::Tool>> {
        self.tools_cache.lock().ok()?.get(server).cloned()
    }

    /// Store the freshly-fetched `tools/list` page for `server` (row 503).
    pub(crate) fn store_tools(&self, server: &str, tools: &[rmcp::model::Tool]) {
        if let Ok(mut cache) = self.tools_cache.lock() {
            cache.insert(server.to_string(), tools.to_vec());
        }
    }

    /// Lock-free, synchronous access to the configured-server catalogue.
    /// See `CatalogEntry` for the rationale.
    pub fn catalog(&self) -> &[CatalogEntry] {
        &self.catalog
    }

    /// The configured `tool_filter` for one server, cloned out so the read
    /// guard is not held across an await point. `None` when the server is
    /// unknown or has no filter configured.
    pub(crate) async fn tool_filter(&self, server: &str) -> Option<super::config::ToolFilter> {
        let guard = self.handles.read().await;
        guard
            .get(server)
            .and_then(|h| h.config.tool_filter().cloned())
    }

    /// Snapshot of `(name, status)` sorted by name. Clones out so the read
    /// guard is dropped before returning — callers don't hold a lock.
    pub async fn statuses(&self) -> Vec<(String, ServerStatus)> {
        let mut out: Vec<_> = {
            let guard = self.handles.read().await;
            guard
                .iter()
                .map(|(name, h)| (name.clone(), h.status.clone()))
                .collect()
        };
        out.sort_by(|(a, _), (b, _)| a.cmp(b));
        out
    }

    /// Clone the live MCP client handle for `name` out from under a short
    /// read lock. The caller `.await`s on the returned `Arc` with no
    /// runtime lock held, so background writers (idle eviction, new
    /// `connect`s) are not starved by long-running tool calls.
    ///
    /// Errors if the server isn't configured or isn't currently
    /// `Connected`. Callers that want lazy-connect should run
    /// `connect(name)` first.
    pub async fn arc_peer(
        &self,
        name: &str,
    ) -> Result<Arc<RunningService<RoleClient, OpenabClientHandler>>> {
        let guard = self.handles.read().await;
        let handle = guard
            .get(name)
            .ok_or_else(|| anyhow!("no mcp server named {name:?}"))?;
        handle
            .client
            .as_ref()
            .cloned()
            .ok_or_else(|| anyhow!("mcp server {name:?} is not connected"))
    }

    /// Flag a server as needing (re)authentication after a request-time OAuth
    /// challenge (HTTP 401/403). The `connect` path only sets `NeedsAuth` on
    /// dial failure; a token that is valid-by-clock but rejected or
    /// under-scoped by the server only surfaces at the tool-call layer, so
    /// this lets that path move the handle to `NeedsAuth` too (row 424).
    pub async fn mark_needs_auth(&self, name: &str) {
        let mut handles = self.handles.write().await;
        if let Some(handle) = handles.get_mut(name) {
            handle.status = ServerStatus::NeedsAuth;
        }
    }

    /// Per-request timeout configured for `name` (ADR §5.6). Read out from
    /// under a short read lock so call sites can pass it to rmcp's
    /// `send_request_with_option` without holding a runtime lock across the
    /// request. Falls back to the schema default for an unknown server.
    pub async fn request_timeout(&self, name: &str) -> Duration {
        let guard = self.handles.read().await;
        guard
            .get(name)
            .map(|h| h.config.request_timeout())
            .unwrap_or_else(|| Duration::from_secs(60))
    }

    /// Tear down a live server connection (ADR §5.4 shutdown ladder).
    ///
    /// Takes the `Arc<RunningService>` out under a short write lock and flips
    /// the status to `Disconnected`, then drops the lock before signalling the
    /// cancellation token so no runtime lock is held across teardown. Cancelling
    /// the token breaks rmcp's serve loop (`QuitReason::Cancelled`), which calls
    /// `transport.close()` → `TokioChildProcess::graceful_shutdown`: stdin is
    /// closed, the child is given a fixed grace window, then SIGKILLed.
    ///
    /// Best-effort: `cancellation_token().cancel()` is the only teardown path
    /// reachable through the shared `Arc` (rmcp's `close()`/`cancel()` need
    /// owned/`&mut` access). It is fire-and-forget — we cannot `await` the
    /// child reap here — and rmcp emits no SIGTERM rung, so this is the partial
    /// ladder the SDK exposes today.
    pub async fn disconnect(&self, name: &str) -> Result<()> {
        let client = {
            let mut handles = self.handles.write().await;
            let handle = handles
                .get_mut(name)
                .ok_or_else(|| anyhow!("no mcp server named {name:?}"))?;
            handle.status = ServerStatus::Disconnected;
            handle.client.take()
        };
        self.abort_ping(name);
        if let Some(client) = client {
            client.cancellation_token().cancel();
        }
        Ok(())
    }

    /// Abort any in-flight periodic-ping loop for `name` (rows 273-279).
    /// Lock held only for the `HashMap::remove`, never across `.await`.
    fn abort_ping(&self, name: &str) {
        if let Some(handle) = self.ping_tasks.lock().unwrap().remove(name) {
            handle.abort();
        }
    }

    /// Spawn a per-server liveness-ping loop (MCP §5 ping / rows 273-279).
    /// Fires `ping` every `interval`, bounding each request by `timeout` via
    /// rmcp's cancellable-request path (auto-emits `notifications/cancelled`
    /// on expiry). A timeout or transport error is a liveness fault: it warns
    /// on `mcp.ping` and feeds the breaker `record_failure` so a hung server
    /// trips the circuit even when no foreground tool call is in flight. A
    /// healthy reply is genuine transport-level success → `record_success`.
    /// The loop holds an `Arc<RunningService>`; on `disconnect` the
    /// `AbortHandle` (stored in `ping_tasks`) is aborted and the Arc drops.
    fn spawn_ping_loop(
        &self,
        name: String,
        client: Arc<RunningService<RoleClient, OpenabClientHandler>>,
        interval: Duration,
        timeout: Duration,
    ) {
        let manager = self.clone();
        let key = name.clone();
        let task = tokio::spawn(async move {
            let mut ticker = tokio::time::interval(interval);
            ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            // First tick fires immediately; skip it so the first ping waits a
            // full interval after connect rather than racing the handshake.
            ticker.tick().await;
            loop {
                ticker.tick().await;
                let mut options = rmcp::service::PeerRequestOptions::no_options();
                options.timeout = Some(timeout);
                let request =
                    rmcp::model::ClientRequest::PingRequest(rmcp::model::PingRequest::default());
                let outcome = match client.send_request_with_option(request, options).await {
                    Ok(handle) => handle.await_response().await,
                    Err(e) => Err(e),
                };
                match outcome {
                    Ok(rmcp::model::ServerResult::EmptyResult(_)) => {
                        manager.breaker.record_success(&name);
                    }
                    Ok(other) => {
                        tracing::warn!(
                            target: "mcp.ping",
                            server = %name,
                            "unexpected ping response: {other:?}"
                        );
                    }
                    Err(e) => {
                        tracing::warn!(
                            target: "mcp.ping",
                            server = %name,
                            "ping failed: {}",
                            super::redact_secrets(&format!("{e}"))
                        );
                        // Let a passive ping failure trip the breaker only while
                        // it is still Closed. Once tripped, the foreground
                        // connect()/probe path owns failure accounting — passive
                        // pings here would clobber the in-flight probe flag and
                        // re-arm the cooldown (C4 / #969 F1).
                        if !manager.breaker.is_tripped(&name) {
                            manager.breaker.record_failure(&name);
                        }
                        // Once the breaker is open the transport is presumed
                        // dead. Tear the stale client down so connect()'s
                        // Connected fast-path / half-open probe can't fabricate a
                        // success by reusing a dead handle — every other transport
                        // fault routes through disconnect() (meta_tool), so the
                        // ping path must too, or the "Connected ⟹ healthy"
                        // invariant connect() relies on breaks (#969 F1).
                        // disconnect() aborts this loop; a later reconnect spawns a
                        // fresh one, so stop cleanly here.
                        if manager.breaker.is_tripped(&name) {
                            let _ = manager.disconnect(&name).await;
                            return;
                        }
                    }
                }
            }
        });
        if let Some(prev) = self
            .ping_tasks
            .lock()
            .unwrap()
            .insert(key, task.abort_handle())
        {
            prev.abort();
        }
    }

    /// Lazy-connect the named server (ADR §5.7). Idempotent if already
    /// `Connected` with a live client. HTTP servers with an `oauth:` block
    /// need stored credentials: without them `connect` marks the server
    /// `NeedsAuth` and returns an error rather than attempting an
    /// unauthenticated dial.
    pub async fn connect(&self, name: &str) -> Result<()> {
        // Serialize connects per server (#969 A2/C3): hold the named server's
        // lock across the whole dial so two concurrent callers can't both dial
        // + spawn a duplicate child / ping loop. The second waiter proceeds
        // once the first releases and hits the Connected fast-path below.
        let connect_lock = self.connect_lock_for(name);
        let _connect_guard = connect_lock.lock().await;
        // Connect-time `logging/setLevel` value (MCP §16 / row 584), captured
        // from config before `resolved` is consumed by the dial-plan match so
        // we can issue `set_level` once the handshake succeeds below. Assigned
        // on every path that reaches the dial; earlier paths return.
        let connect_log_level: Option<LoggingLevel>;
        let plan = {
            let mut guard = self.handles.write().await;
            let handle = guard
                .get_mut(name)
                .ok_or_else(|| anyhow!("no mcp server named {name:?}"))?;
            // Check the breaker before the connected fast path. Tool-call
            // transport failures can open the breaker while the client handle
            // remains installed; those calls must still be short-circuited
            // until the cooldown/probe cycle succeeds. `check` is stateful (it
            // arms `probe_in_flight` on the half-open transition), so capture
            // the verdict once and branch on it rather than re-checking.
            match self.breaker.check(name) {
                Verdict::Reject { retry_in_secs } => {
                    return Err(anyhow!(
                        "mcp server {name:?} circuit-breaker open — retry in {retry_in_secs}s"
                    ));
                }
                // Half-open probe. If the client is still installed and
                // Connected, reuse it as the probe instead of tearing down a
                // healthy connection: a transport fault routes through
                // `disconnect()` (meta_tool / ping loop), which drops the
                // client and flips status away from Connected — so Connected +
                // a live handle here means the probe succeeds without a redial.
                // Close the breaker and return. Otherwise fall through to a
                // fresh dial, whose outcome records success/failure (#969 C6).
                Verdict::AllowProbe => {
                    if matches!(handle.status, ServerStatus::Connected) && handle.client.is_some() {
                        self.breaker.record_success(name);
                        handle.last_used = Instant::now();
                        return Ok(());
                    }
                }
                Verdict::Allow => {
                    if matches!(handle.status, ServerStatus::Connected) && handle.client.is_some() {
                        handle.last_used = Instant::now();
                        return Ok(());
                    }
                }
            }
            let resolved = handle.config.resolved(name)?;
            connect_log_level = resolved.log_level().and_then(parse_logging_level);
            let plan = match resolved {
                ServerConfig::Stdio {
                    command, args, env, ..
                } => DialPlan::Dial(Dial::Stdio { command, args, env }),
                ServerConfig::Http {
                    url,
                    oauth: Some(_),
                    ..
                } => DialPlan::OauthHttp { url },
                ServerConfig::Http { url, .. } => DialPlan::Dial(Dial::Http { url, client: None }),
            };
            handle.status = ServerStatus::Connecting;
            plan
        };

        // Concurrency cap (ADR §5.7): this server is now `Connecting`, so a
        // fresh connection is imminent. Evict the LRU idle server(s) first if
        // the live `Connected` set is at the cap. Done outside the write lock
        // above because `disconnect()` re-acquires it; servers with an
        // in-flight call are excluded so a running call is never torn out.
        self.enforce_concurrency_cap(name).await;

        // Resolve the oauth dial outside the write lock so credential I/O and
        // a (possible) refresh round-trip don't block concurrent `statuses()`
        // reads. A missing/expired-unrefreshable token → `NeedsAuth` (the bounce
        // is an auth-level state, not a transport failure, so the breaker is
        // untouched). rmcp's `AuthClient` injects the bearer per request, so a
        // valid token resolves straight to a `Dial::Http` with the cached client.
        let dial = match plan {
            DialPlan::Dial(d) => d,
            DialPlan::OauthHttp { url } => match self.resolve_oauth_dial(name, &url).await {
                Ok(d) => d,
                Err(OauthDialError::NeedsAuth(e)) => {
                    let mut guard = self.handles.write().await;
                    if let Some(h) = guard.get_mut(name) {
                        // A concurrent connect() may have finished its
                        // dial while we were resolving. Don't clobber the winner's
                        // Connected status with NeedsAuth.
                        if !matches!(h.status, ServerStatus::Connected) {
                            h.status = ServerStatus::NeedsAuth;
                        }
                    }
                    return Err(e);
                }
                Err(OauthDialError::Transient(e)) => {
                    // Refresh lock contended (another process holds this server's
                    // refresh). Not an auth or transport failure — leave the status
                    // retryable (don't force re-login, don't trip the breaker); the
                    // next connect() retries cleanly once the holder releases.
                    let mut guard = self.handles.write().await;
                    if let Some(h) = guard.get_mut(name) {
                        if !matches!(h.status, ServerStatus::Connected) {
                            h.status = ServerStatus::Disconnected;
                        }
                    }
                    return Err(e);
                }
            },
        };

        let dial_result = dial
            .run(
                name,
                self.tools_cache.clone(),
                self.roots.clone(),
            )
            .await;

        let mut guard = self.handles.write().await;
        let handle = guard
            .get_mut(name)
            .ok_or_else(|| anyhow!("server {name:?} vanished during connect"))?;
        // Race guard: a concurrent connect() may have installed a client while
        // we were dialing. Yield to the winner — `dial_result` drops here,
        // killing the duplicate child via RunningService's Drop impl.
        if matches!(handle.status, ServerStatus::Connected) && handle.client.is_some() {
            return Ok(());
        }
        match dial_result {
            Ok(client) => {
                // Apply the operator-pinned MCP log level (row 584). Optional
                // capability — a failure must not abort an otherwise healthy
                // connection, so we warn and continue.
                // rmcp deprecates set_level (SEP-2577 removes MCP logging
                // upstream); the operator-facing `log_level` config keeps
                // working until rmcp actually drops the method.
                #[allow(deprecated)]
                if let Some(level) = connect_log_level {
                    if let Err(e) = client.set_level(SetLevelRequestParams::new(level)).await {
                        tracing::warn!(
                            target: "mcp.server_log",
                            server = %name,
                            "logging/setLevel failed: {e:#}"
                        );
                    }
                }
                handle.status = ServerStatus::Connected;
                handle.last_used = Instant::now();
                let client = Arc::new(client);
                handle.client = Some(client.clone());
                self.breaker.record_success(name);
                // Opt-in periodic liveness ping (rows 273-279). A reconnect
                // installs a fresh loop; `spawn_ping_loop` aborts any prior
                // one for this server so loops never accumulate.
                if let Some((interval, timeout)) = handle.config.ping_config() {
                    self.spawn_ping_loop(name.to_string(), client, interval, timeout);
                }
                Ok(())
            }
            Err(e) => {
                // Full (redacted) chain to tracing for operators; concise
                // (redacted) message to the caller-facing status + returned
                // error (row 37b: brevity for the LLM, detail in the logs).
                tracing::warn!(
                    server = %name,
                    "mcp connect failed: {}",
                    super::redact_secrets(&format!("{e:#}"))
                );
                handle.status = ServerStatus::Failed(super::concise_error_message(&e));
                self.breaker.record_failure(name);
                Err(anyhow!(super::concise_error_message(&e)))
            }
        }
    }

    /// Fetch (or lazily create) the per-server connect serialization lock
    /// (#969 A2/C3). The outer `StdMutex` is held only for the `HashMap`
    /// get/insert — never across the returned lock's `.await`.
    fn connect_lock_for(&self, name: &str) -> Arc<tokio::sync::Mutex<()>> {
        let mut locks = self
            .connect_locks
            .lock()
            .expect("connect_locks mutex poisoned");
        locks
            .entry(name.to_string())
            .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(())))
            .clone()
    }

    /// Record a tool-call outcome on the breaker. Called from
    /// `meta_tool::call_tool` after `peer.call_tool().await` returns.
    /// Wire-level `Ok` resets the counter regardless of `CallToolResult.is_error`
    /// (the `isError` bit is protocol-normal payload, not a transport fault).
    /// Wire-level `Err` is a transport-level failure and increments the
    /// counter — matching the single-counter / transport-only model from
    /// the #966 design decisions.
    pub fn record_tool_call_outcome(&self, name: &str, ok: bool) {
        if ok {
            self.breaker.record_success(name);
        } else {
            self.breaker.record_failure(name);
        }
    }

    /// Mark the start of a tool call against `name` (decision A4): bump
    /// `last_used` and the in-flight counter, returning a guard whose `Drop`
    /// decrements the counter on every exit path of `meta_tool::call_tool`.
    /// Call only after `connect()` succeeds, so the handle is present; returns
    /// `None` if the server vanished in between (caller proceeds without
    /// accounting).
    pub async fn begin_call(&self, name: &str) -> Option<InFlightGuard> {
        let mut guard = self.handles.write().await;
        let handle = guard.get_mut(name)?;
        handle.last_used = Instant::now();
        let counter = handle.in_flight.clone();
        counter.fetch_add(1, Ordering::Relaxed);
        Some(InFlightGuard { counter })
    }

    /// Evict LRU idle servers until the live `Connected` set is below
    /// `max_concurrent` (ADR §5.7), so the caller — mid-`connect`, already
    /// `Connecting` — can establish a fresh connection without exceeding the
    /// cap. Only `in_flight == 0` servers are eligible; if every Connected
    /// server is busy the cap is exceeded transiently rather than tearing out a
    /// running call. `connecting` is excluded from the candidate set.
    async fn enforce_concurrency_cap(&self, connecting: &str) {
        if self.max_concurrent == 0 {
            return;
        }
        loop {
            let victim = {
                let handles = self.handles.read().await;
                let connected = handles
                    .values()
                    .filter(|h| matches!(h.status, ServerStatus::Connected))
                    .count();
                if connected < self.max_concurrent {
                    return;
                }
                handles
                    .iter()
                    .filter(|(n, h)| {
                        n.as_str() != connecting
                            && matches!(h.status, ServerStatus::Connected)
                            && h.in_flight.load(Ordering::Relaxed) == 0
                    })
                    .min_by_key(|(_, h)| h.last_used)
                    .map(|(n, _)| n.clone())
            };
            match victim {
                Some(v) => {
                    tracing::info!(
                        server = %v,
                        "evicting LRU mcp server to honor concurrency cap"
                    );
                    let _ = self.disconnect(&v).await;
                }
                // Every Connected server is busy — proceed over the cap rather
                // than interrupt an in-flight call.
                None => return,
            }
        }
    }

    /// Start the background idle-eviction loop (ADR §5.7). Idempotent — a fresh
    /// call aborts any prior loop so it never duplicates. A zero `idle_ttl`
    /// disables eviction (no loop spawned). Mirrors `spawn_ping_loop`'s task
    /// discipline. Call once after construction (e.g. from `AcpServer::run`).
    pub fn start_eviction_loop(&self) {
        if self.idle_ttl.is_zero() {
            return;
        }
        // Sweep several times per TTL so a server is evicted within ~ttl + one
        // sweep; clamp so a short (test) TTL still sweeps promptly and a long
        // one doesn't wake too often.
        let sweep = (self.idle_ttl / 4).clamp(Duration::from_secs(5), Duration::from_secs(60));
        let manager = self.clone();
        let task = tokio::spawn(async move {
            let mut ticker = tokio::time::interval(sweep);
            ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            ticker.tick().await; // consume the immediate first tick
            loop {
                ticker.tick().await;
                manager.evict_idle().await;
            }
        });
        let prior = self
            .eviction_task
            .lock()
            .expect("eviction_task mutex poisoned")
            .replace(task.abort_handle());
        if let Some(prior) = prior {
            prior.abort();
        }
    }

    /// Disconnect every `Connected`, idle (`in_flight == 0`) server whose
    /// `last_used` is older than `idle_ttl` (ADR §5.7). Snapshots victims under
    /// a read lock, then disconnects each (which takes its own write lock).
    async fn evict_idle(&self) {
        let now = Instant::now();
        let victims: Vec<String> = {
            let handles = self.handles.read().await;
            handles
                .iter()
                .filter(|(_, h)| {
                    matches!(h.status, ServerStatus::Connected)
                        && h.in_flight.load(Ordering::Relaxed) == 0
                        && now.saturating_duration_since(h.last_used) >= self.idle_ttl
                })
                .map(|(n, _)| n.clone())
                .collect()
        };
        for v in victims {
            tracing::info!(server = %v, "evicting idle mcp server (idle_ttl elapsed)");
            let _ = self.disconnect(&v).await;
        }
    }
}

/// RAII guard from [`McpRuntimeManager::begin_call`]. Decrements the per-server
/// in-flight counter on drop, covering every exit path of tool-call dispatch
/// without per-return bookkeeping. `Drop` is synchronous (no `.await`) because
/// the counter is a standalone `AtomicUsize`, not behind the async `handles`
/// lock.
pub struct InFlightGuard {
    counter: Arc<AtomicUsize>,
}

impl Drop for InFlightGuard {
    fn drop(&mut self) {
        self.counter.fetch_sub(1, Ordering::Relaxed);
    }
}

/// Wall-clock seconds since Unix epoch. Saturates at 0 if the clock is
/// pre-epoch (would only happen on a misconfigured container).
fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Two-phase plan for `connect()`: most server types resolve directly to a
/// `Dial` under the write lock, but an `oauth:` HTTP server needs async
/// credential I/O (and possibly a refresh round-trip) that must not run while
/// the lock is held. `OauthHttp` defers that to `resolve_oauth_dial` after the
/// lock is released.
enum DialPlan {
    Dial(Dial),
    OauthHttp { url: String },
}

/// Why [`McpRuntimeManager::resolve_oauth_dial`] couldn't produce a `Dial`.
enum OauthDialError {
    /// Auth-level: missing / expired-unrefreshable creds, or a failed refresh.
    /// The caller moves the server to `NeedsAuth`.
    NeedsAuth(anyhow::Error),
    /// Transient: the per-tenant refresh lock was contended (another process is
    /// refreshing this server's token). Not an auth failure and not a transport
    /// failure — the caller leaves the status retryable, does NOT force re-login
    /// or trip the circuit breaker.
    Transient(anyhow::Error),
}

/// Per-transport dial parameters, extracted under the manager's write lock
/// then dialed without holding the lock. Flat (no nested `*Dial` structs)
/// because two variants don't warrant a dispatch enum.
enum Dial {
    Stdio {
        command: String,
        args: Vec<String>,
        env: HashMap<String, String>,
    },
    Http {
        url: String,
        /// rmcp OAuth client for oauth-protected servers (injects the bearer
        /// per request and refreshes as needed); `None` for anonymous HTTP.
        client: Option<AuthClient<reqwest::Client>>,
    },
}

/// Classify a stored OAuth credential without depending on oauth2's
/// `TokenResponse` trait (not re-exported by rmcp): round-trips through JSON
/// and inspects the standard token-response fields. Returns
/// `(has_access_token, has_refresh_token, near_expiry)`. A credential with no
/// `expires_in` is treated as long-lived (never near expiry).
pub(crate) fn classify_stored_creds(
    creds: &rmcp::transport::StoredCredentials,
) -> (bool, bool, bool) {
    let v = serde_json::to_value(creds).unwrap_or(serde_json::Value::Null);
    let tr = &v["token_response"];
    let nonempty = |key: &str| {
        tr.get(key)
            .and_then(|x| x.as_str())
            .map(|s| !s.is_empty())
            .unwrap_or(false)
    };
    let has_token = nonempty("access_token");
    let has_refresh = nonempty("refresh_token");
    let near_expiry = match (
        tr.get("expires_in").and_then(|x| x.as_u64()),
        v.get("token_received_at").and_then(|x| x.as_u64()),
    ) {
        (Some(expires_in), Some(received_at)) => {
            now_secs()
                .saturating_sub(received_at)
                .saturating_add(OAUTH_REFRESH_BUFFER_SECS)
                >= expires_in
        }
        _ => false,
    };
    (has_token, has_refresh, near_expiry)
}

/// Refresh a token this many seconds before its nominal expiry, so a dial
/// doesn't race a token that lapses mid-handshake.
const OAUTH_REFRESH_BUFFER_SECS: u64 = 60;

impl Dial {
    async fn run(
        self,
        name: &str,
        tools_cache: ToolsCache,
        roots: Arc<Vec<Root>>,
    ) -> Result<RunningService<RoleClient, OpenabClientHandler>> {
        match self {
            Dial::Stdio { command, args, env } => {
                let cmd = Command::new(&command).configure(|c| {
                    c.env_clear();
                    c.envs(stdio_child_env(&env));
                    c.args(&args);
                });
                // rmcp's `TokioChildProcess::new` inherits the child's stderr,
                // so `npx`/server startup errors vanish into container stderr.
                // Pipe it and tee each line into `tracing` tagged by server
                // (ADR §5.4 observability; spec Row 79). The reader task ends
                // on child exit (stderr EOF → `next_line` → `Ok(None)`).
                let (transport, stderr) = TokioChildProcess::builder(cmd)
                    .stderr(Stdio::piped())
                    .spawn()
                    .with_context(|| format!("spawn mcp child process {command:?}"))?;
                if let Some(stderr) = stderr {
                    let server = name.to_string();
                    tokio::spawn(async move {
                        let mut lines = BufReader::new(stderr).lines();
                        while let Ok(Some(line)) = lines.next_line().await {
                            tracing::warn!(server = %server, "mcp stderr: {line}");
                        }
                    });
                }
                OpenabClientHandler::new(
                    name.to_string(),
                    tools_cache,
                    roots,
                )
                .serve(transport)
                .await
                .with_context(|| format!("mcp handshake with {command:?}"))
            }
            // `with_client` yields a transport parameterised by the OAuth client,
            // a different type than the default `from_uri` transport, so each arm
            // runs `serve` itself rather than unifying to a single value.
            Dial::Http { url, client } => match client {
                Some(client) => {
                    let cfg = StreamableHttpClientTransportConfig::with_uri(url.as_str());
                    let transport = StreamableHttpClientTransport::with_client(client, cfg);
                    OpenabClientHandler::new(
                        name.to_string(),
                        tools_cache,
                        roots,
                    )
                    .serve(transport)
                    .await
                    .with_context(|| format!("mcp handshake with {url:?}"))
                }
                None => {
                    // Not `from_uri`: rmcp's default client would skip the pinned roots.
                    let cfg = StreamableHttpClientTransportConfig::with_uri(url.as_str());
                    let transport = StreamableHttpClientTransport::with_client(
                        crate::http_client::mcp_transport_client(),
                        cfg,
                    );
                    OpenabClientHandler::new(
                        name.to_string(),
                        tools_cache,
                        roots,
                    )
                    .serve(transport)
                    .await
                    .with_context(|| format!("mcp handshake with {url:?}"))
                }
            },
        }
    }
}

/// Build the MCP `roots` advertised to servers: the agent's working directory
/// followed by any `McpConfig.roots` allow-list entries (spec rows 363-384).
/// Each candidate is `canonicalize`d — which resolves `..` and symlinks to a
/// real absolute path, neutralizing path traversal (#372) — and kept only if
/// it resolves to an existing directory. Duplicates (after canonicalization)
/// are dropped so a config entry equal to the cwd isn't advertised twice.
/// Roots are returned as `file://` URIs named by their final path component.
fn compute_roots(cwd: Option<PathBuf>, extra: &[String]) -> Vec<Root> {
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let candidates = cwd
        .into_iter()
        .chain(extra.iter().map(|s| PathBuf::from(s.as_str())));
    for raw in candidates {
        let Ok(canonical) = raw.canonicalize() else {
            continue;
        };
        if !canonical.is_dir() {
            continue;
        }
        // An absolute path renders as `/a/b`, so `file://` + `/a/b` yields the
        // correct three-slash `file:///a/b` form.
        let uri = format!("file://{}", canonical.display());
        if !seen.insert(uri.clone()) {
            continue;
        }
        let name = canonical
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| uri.clone());
        out.push(Root::new(uri).with_name(name));
    }
    out
}

fn stdio_child_env(explicit: &HashMap<String, String>) -> HashMap<String, String> {
    let mut env = baseline_child_env();
    env.extend(explicit.clone());
    env
}

fn baseline_child_env() -> HashMap<String, String> {
    let mut env = HashMap::new();
    for key in baseline_env_keys() {
        if let Ok(val) = std::env::var(key) {
            env.insert((*key).to_string(), val);
        }
    }
    env
}

#[cfg(unix)]
fn baseline_env_keys() -> &'static [&'static str] {
    &["HOME", "PATH", "TERM", "USER"]
}

#[cfg(windows)]
fn baseline_env_keys() -> &'static [&'static str] {
    &[
        "HOME",
        "PATH",
        "TERM",
        "USERPROFILE",
        "USERNAME",
        "SystemRoot",
        "SystemDrive",
    ]
}

#[cfg(not(any(unix, windows)))]
fn baseline_env_keys() -> &'static [&'static str] {
    &["HOME", "PATH", "TERM"]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn from_config_initializes_each_server_disconnected() {
        let json = r#"{
            "mcpServers": {
                "fs": { "type": "stdio", "command": "mcp-server-filesystem" },
                "linear": { "type": "http", "url": "https://mcp.linear.app/mcp" }
            }
        }"#;
        let cfg: McpConfig = serde_json::from_str(json).unwrap();
        let mgr = McpRuntimeManager::from_config(cfg);
        let statuses = mgr.statuses().await;
        assert_eq!(statuses.len(), 2);
        for (_, status) in statuses {
            assert_eq!(status, ServerStatus::Disconnected);
        }
    }

    #[tokio::test]
    async fn empty_config_yields_empty_manager() {
        let mgr = McpRuntimeManager::from_config(McpConfig::default());
        assert!(mgr.statuses().await.is_empty());
        assert!(mgr.catalog().is_empty());
    }

    #[test]
    fn client_handler_advertises_only_roots_capability() {
        // Pins the capability posture: we declare `roots` (and serve it from
        // `list_roots`), but neither sampling nor elicitation (`create_message` and
        // `create_elicitation` return -32602).
        // `roots` carries no `listChanged`
        // — the root set is static for the session. If a future change wires
        // sampling/elicitation/tasks unconditionally it MUST flip the matching
        // capability, and this test will fail, forcing a deliberate re-audit
        // (spec rows 363-384/439, §390).
        let caps = OpenabClientHandler::default().get_info().capabilities;
        let roots = caps.roots.expect("must advertise roots");
        assert_eq!(
            roots.list_changed, None,
            "roots must not advertise listChanged (static root set)"
        );
        assert!(
            caps.sampling.is_none(),
            "must not advertise sampling"
        );
        assert!(
            caps.elicitation.is_none(),
            "must not advertise elicitation"
        );
    }

    #[test]
    fn on_tool_list_changed_evicts_only_its_own_server() {
        // Two handlers sharing one cache (as connections do via the manager's
        // sibling `Arc`): each evicts only its own `server_name` entry, leaving
        // the others warm (row 503).
        let cache: ToolsCache = Arc::new(StdMutex::new(HashMap::new()));
        cache
            .lock()
            .unwrap()
            .insert("alpha".to_string(), Vec::new());
        cache.lock().unwrap().insert("beta".to_string(), Vec::new());

        let alpha = OpenabClientHandler::new(
            "alpha".to_string(),
            cache.clone(),
            Arc::new(Vec::new()),
        );
        alpha.invalidate_tools_cache();

        let guard = cache.lock().unwrap();
        assert!(!guard.contains_key("alpha"), "alpha entry must be evicted");
        assert!(guard.contains_key("beta"), "beta entry must survive");
    }

    #[test]
    fn compute_roots_canonicalizes_dedups_and_drops_invalid() {
        let dir = tempfile::tempdir().unwrap();
        let cwd = dir.path().canonicalize().unwrap();
        let sub = cwd.join("sub");
        std::fs::create_dir(&sub).unwrap();
        let file = cwd.join("a-file");
        std::fs::write(&file, b"x").unwrap();

        let extra = vec![
            sub.to_string_lossy().into_owned(),
            // `cwd/sub/..` canonicalizes back to `cwd` — a duplicate of the
            // working-directory root, must be dropped.
            sub.join("..").to_string_lossy().into_owned(),
            // A regular file: not a directory, dropped.
            file.to_string_lossy().into_owned(),
            // Non-existent path: fails to canonicalize, dropped.
            cwd.join("nope").to_string_lossy().into_owned(),
        ];
        let roots = compute_roots(Some(cwd.clone()), &extra);

        let uris: Vec<&str> = roots.iter().map(|r| r.uri.as_str()).collect();
        assert_eq!(
            uris,
            vec![
                format!("file://{}", cwd.display()),
                format!("file://{}", sub.display()),
            ],
            "only cwd + sub survive, in order, deduped"
        );
        assert!(roots.iter().all(|r| r.name.is_some()), "roots are named");
    }

    #[test]
    fn handler_carries_advertised_roots() {
        // `list_roots` returns `ListRootsResult::new((*self.roots).clone())`,
        // but its `RequestContext` can't be fabricated without a live `Peer`
        // (same harness gap as the capability test), so assert on the field
        // the override closes over — that is what gets returned verbatim.
        let dir = tempfile::tempdir().unwrap();
        let cwd = dir.path().canonicalize().unwrap();
        let roots = Arc::new(compute_roots(Some(cwd.clone()), &[]));
        let handler = OpenabClientHandler::new(
            "srv".to_string(),
            Arc::new(StdMutex::new(HashMap::new())),
            roots.clone(),
        );
        assert_eq!(*handler.roots, *roots);
        assert_eq!(handler.roots.len(), 1);
        assert_eq!(handler.roots[0].uri, format!("file://{}", cwd.display()));
    }

    #[test]
    fn catalog_lists_every_server_sorted_by_name() {
        let json = r#"{
            "mcpServers": {
                "linear": {
                    "type": "http",
                    "url": "https://mcp.linear.app/mcp",
                    "oauth": { "provider": "linear", "scopes": ["read"] }
                },
                "fs": { "type": "stdio", "command": "mcp-server-filesystem" },
                "weather": { "type": "http", "url": "https://example/mcp" }
            }
        }"#;
        let cfg: McpConfig = serde_json::from_str(json).unwrap();
        let mgr = McpRuntimeManager::from_config(cfg);
        let cat = mgr.catalog();
        let names: Vec<&str> = cat.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, vec!["fs", "linear", "weather"]);
    }

    #[tokio::test]
    async fn statuses_sorted_by_name() {
        let json = r#"{
            "mcpServers": {
                "zed": { "type": "stdio", "command": "z" },
                "alpha": { "type": "stdio", "command": "a" },
                "mid": { "type": "stdio", "command": "m" }
            }
        }"#;
        let cfg: McpConfig = serde_json::from_str(json).unwrap();
        let mgr = McpRuntimeManager::from_config(cfg);
        let names: Vec<String> = mgr.statuses().await.into_iter().map(|(n, _)| n).collect();
        assert_eq!(names, vec!["alpha", "mid", "zed"]);
    }

    #[tokio::test]
    async fn connect_unknown_server_errors() {
        let mgr = McpRuntimeManager::from_config(McpConfig::default());
        let err = mgr.connect("missing").await.unwrap_err().to_string();
        assert!(err.contains("missing"), "expected 'missing' in {err}");
    }

    #[tokio::test]
    async fn connect_http_with_oauth_marks_needs_auth() {
        let cfg: McpConfig = serde_json::from_str(linear_builtin_cfg()).unwrap();
        let mgr = McpRuntimeManager::from_config(cfg);
        let err = mgr.connect("linear").await.unwrap_err().to_string();
        assert!(err.contains("linear"), "expected server name in {err}");
        assert!(err.contains(STORED_SIGN_IN_HINT), "expected hint in {err}");
        assert!(!err.contains("mcp login"), "no such command: {err}");
        assert_eq!(mgr.statuses().await[0].1, ServerStatus::NeedsAuth);
    }

    #[tokio::test]
    async fn connect_oauth_twice_keeps_needs_auth_sticky() {
        // Second connect() must NOT silently re-enter `Connecting` and
        // shadow the user-actionable state — the only path out of
        // `NeedsAuth` is a stored sign-in.
        let cfg: McpConfig = serde_json::from_str(linear_builtin_cfg()).unwrap();
        let mgr = McpRuntimeManager::from_config(cfg);
        assert!(mgr.connect("linear").await.is_err());
        assert!(mgr.connect("linear").await.is_err());
        assert_eq!(mgr.statuses().await[0].1, ServerStatus::NeedsAuth);
    }

    #[tokio::test]
    async fn connect_http_anonymous_to_dead_address_records_failed() {
        // 127.0.0.1:1 is a TCP port that no MCP server will ever bind. The
        // handshake `.serve()` future fails fast at the connect() syscall,
        // so this test stays hermetic — no network reachability assumed.
        let json = r#"{
            "mcpServers": {
                "dead": { "type": "http", "url": "http://127.0.0.1:1/mcp" }
            }
        }"#;
        let cfg: McpConfig = serde_json::from_str(json).unwrap();
        let mgr = McpRuntimeManager::from_config(cfg);
        let err = mgr.connect("dead").await.unwrap_err().to_string();
        assert!(err.contains("handshake"), "expected 'handshake' in {err}");
        match &mgr.statuses().await[0].1 {
            ServerStatus::Failed(_) => {}
            other => panic!("expected Failed, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn breaker_opens_after_threshold_consecutive_connect_failures() {
        // 127.0.0.1:1 hermetic dead-port (same pattern as the test above).
        // After FAIL_THRESHOLD dial failures the breaker trips, and the
        // next connect() short-circuits with the cooldown hint instead of
        // attempting another dial.
        let json = r#"{
            "mcpServers": {
                "dead": { "type": "http", "url": "http://127.0.0.1:1/mcp" }
            }
        }"#;
        let cfg: McpConfig = serde_json::from_str(json).unwrap();
        let mgr = McpRuntimeManager::from_config(cfg);
        for _ in 0..crate::mcp::breaker::FAIL_THRESHOLD {
            assert!(mgr.connect("dead").await.is_err());
        }
        let err = mgr.connect("dead").await.unwrap_err().to_string();
        assert!(
            err.contains("circuit-breaker open"),
            "expected breaker hint in {err}"
        );
        assert!(err.contains("retry in"), "expected retry hint in {err}");
    }

    #[tokio::test]
    async fn breaker_does_not_count_oauth_needs_auth_bounces() {
        // NeedsAuth is an auth-level state, not a transport-level failure;
        // the breaker must NOT trip after repeated NeedsAuth returns.
        let cfg: McpConfig = serde_json::from_str(linear_builtin_cfg()).unwrap();
        let mgr = McpRuntimeManager::from_config(cfg);
        for _ in 0..(crate::mcp::breaker::FAIL_THRESHOLD + 2) {
            let err = mgr.connect("linear").await.unwrap_err().to_string();
            assert!(
                err.contains(STORED_SIGN_IN_HINT),
                "expected NeedsAuth bounce, got {err}"
            );
        }
    }

    fn linear_builtin_cfg() -> &'static str {
        r#"{
            "mcpServers": {
                "linear": {
                    "type": "http",
                    "url": "https://mcp.linear.app/mcp",
                    "oauth": { "provider": "linear" }
                }
            }
        }"#
    }

    fn mgr_with_tempdir(cfg: McpConfig) -> (McpRuntimeManager, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let mgr = McpRuntimeManager::from_config_with_auth_path(cfg, dir.path().join("auth.json"));
        (mgr, dir)
    }

    #[tokio::test]
    async fn connect_to_missing_binary_records_failed() {
        let json = r#"{
            "mcpServers": {
                "broken": {
                    "type": "stdio",
                    "command": "/nonexistent/path/openab-mcp-test-stub-zzz"
                }
            }
        }"#;
        let cfg: McpConfig = serde_json::from_str(json).unwrap();
        let mgr = McpRuntimeManager::from_config(cfg);
        let err = mgr.connect("broken").await.unwrap_err().to_string();
        assert!(err.contains("spawn"), "expected 'spawn' in {err}");
        match &mgr.statuses().await[0].1 {
            ServerStatus::Failed(msg) => assert!(msg.contains("spawn")),
            other => panic!("expected Failed, got {other:?}"),
        }
    }

    #[test]
    fn stdio_child_env_keeps_only_baseline_plus_explicit() {
        let mut explicit = HashMap::new();
        explicit.insert("MCP_TOKEN".to_string(), "server-token".to_string());
        explicit.insert("PATH".to_string(), "/custom/bin".to_string());

        let env = stdio_child_env(&explicit);

        assert_eq!(
            env.get("MCP_TOKEN").map(String::as_str),
            Some("server-token")
        );
        assert_eq!(env.get("PATH").map(String::as_str), Some("/custom/bin"));
        assert!(!env.contains_key("DISCORD_BOT_TOKEN"));
        assert!(!env.contains_key("ANTHROPIC_API_KEY"));
    }

    fn dead_oauth_cfg() -> &'static str {
        // 127.0.0.1:1 dials hermetically (no reachable MCP server) so
        // tests can prove the connect() reached the dial — i.e. the
        // oauth branch didn't short-circuit at NeedsAuth — without any
        // network round-trip.
        r#"{
            "mcpServers": {
                "linear": {
                    "type": "http",
                    "url": "http://127.0.0.1:1/mcp",
                    "oauth": {
                        "provider": "linear",
                        "authorize_url": "https://linear.app/oauth/authorize",
                        "token_url": "https://api.linear.app/oauth/token",
                        "client_id": "linear-client",
                        "scopes": ["read"]
                    }
                }
            }
        }"#
    }

    /// Seed a native rmcp `StoredCredentials` entry (what the post-S2b connect
    /// read-path consumes) via `McpCredentialStore`. `expires_in`/`received_at`
    /// drive the near-expiry classification; `refresh_token = None` exercises
    /// the no-refresh bounce.
    async fn seed_mcp_creds(
        mgr: &McpRuntimeManager,
        name: &str,
        expires_in: Option<u64>,
        received_at: u64,
        refresh_token: Option<&str>,
    ) {
        use rmcp::transport::CredentialStore;
        let mut tr = serde_json::json!({
            "access_token": format!("atok-{name}"),
            "token_type": "bearer",
        });
        if let Some(e) = expires_in {
            tr["expires_in"] = serde_json::json!(e);
        }
        if let Some(rt) = refresh_token {
            tr["refresh_token"] = serde_json::json!(rt);
        }
        let creds: rmcp::transport::StoredCredentials = serde_json::from_value(serde_json::json!({
            "client_id": "linear-client",
            "token_response": tr,
            "granted_scopes": ["read"],
            "token_received_at": received_at,
        }))
        .unwrap();
        McpCredentialStore::new(mgr.auth_path.clone(), name.to_string())
            .save(creds)
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn connect_oauth_with_valid_cached_token_attempts_dial_not_needs_auth() {
        // Valid token cached → connect() must NOT bounce at NeedsAuth.
        // Dial reaches the dead address and fails at handshake — that
        // failure surface is the proof the bearer was injected.
        let cfg: McpConfig = serde_json::from_str(dead_oauth_cfg()).unwrap();
        let (mgr, _dir) = mgr_with_tempdir(cfg);
        seed_mcp_creds(&mgr, "linear", Some(100_000), now_secs(), Some("rtok")).await;
        let err = mgr.connect("linear").await.unwrap_err().to_string();
        assert!(err.contains("handshake"), "expected 'handshake' in {err}");
        match &mgr.statuses().await[0].1 {
            ServerStatus::Failed(_) => {}
            other => panic!("expected Failed, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn connect_oauth_expired_no_refresh_token_bounces_to_needs_auth() {
        // Expired token + empty refresh_token → no refresh attempt;
        // bounce directly to NeedsAuth. Proves the empty-refresh guard
        // short-circuits before the refresh POST.
        let cfg: McpConfig = serde_json::from_str(dead_oauth_cfg()).unwrap();
        let (mgr, _dir) = mgr_with_tempdir(cfg);
        seed_mcp_creds(&mgr, "linear", Some(1), 0, None).await;
        let err = mgr.connect("linear").await.unwrap_err().to_string();
        assert!(err.contains(STORED_SIGN_IN_HINT), "got: {err}");
        assert_eq!(mgr.statuses().await[0].1, ServerStatus::NeedsAuth);
    }

    #[tokio::test]
    async fn connect_oauth_expired_with_refresh_token_failed_refresh_bounces_to_needs_auth() {
        // Expired token + non-empty refresh_token → refresh attempted;
        // refresh fails (dead token_endpoint) → NeedsAuth bounce with refresh-failed
        // message. Proves the refresh path runs and that any failure
        // surfaces as user-actionable NeedsAuth.
        let cfg: McpConfig = serde_json::from_str(dead_oauth_cfg()).unwrap();
        let (mgr, _dir) = mgr_with_tempdir(cfg);
        seed_mcp_creds(&mgr, "linear", Some(1), 0, Some("rtok")).await;
        let err = mgr.connect("linear").await.unwrap_err().to_string();
        assert!(err.contains("oauth refresh failed"), "got: {err}");
        assert_eq!(mgr.statuses().await[0].1, ServerStatus::NeedsAuth);
    }

    #[tokio::test]
    async fn auth_client_cache_builds_once_and_reads_credential_store() {
        let cfg: McpConfig = serde_json::from_str(dead_oauth_cfg()).unwrap();
        let (mgr, _dir) = mgr_with_tempdir(cfg);
        // First build: no stored credentials → AuthorizationRequired. Proves the
        // McpCredentialStore is attached and rmcp's load path runs (no network).
        let client = mgr
            .get_or_init_auth_client("linear", "http://127.0.0.1:1/mcp")
            .await
            .unwrap();
        assert!(matches!(
            client.get_access_token().await,
            Err(rmcp::transport::AuthError::AuthorizationRequired)
        ));
        // Second call returns the cached entry rather than building a new
        // manager — the cache stays a single shared client per server.
        let _again = mgr
            .get_or_init_auth_client("linear", "http://127.0.0.1:1/mcp")
            .await
            .unwrap();
        assert_eq!(mgr.auth_clients.lock().await.len(), 1);
    }

    fn three_stdio_mgr() -> McpRuntimeManager {
        let cfg: McpConfig = serde_json::from_str(
            r#"{ "mcpServers": {
                "a": { "type": "stdio", "command": "x" },
                "b": { "type": "stdio", "command": "x" },
                "c": { "type": "stdio", "command": "x" }
            } }"#,
        )
        .unwrap();
        McpRuntimeManager::from_config(cfg)
    }

    /// Mark `name` Connected with a chosen idle age and in-flight count so the
    /// eviction/cap selectors can be exercised without a live transport.
    async fn force_connected(
        mgr: &McpRuntimeManager,
        name: &str,
        idle: Duration,
        in_flight: usize,
    ) {
        let mut handles = mgr.handles.write().await;
        let h = handles.get_mut(name).unwrap();
        h.status = ServerStatus::Connected;
        h.last_used = Instant::now() - idle;
        h.in_flight = Arc::new(AtomicUsize::new(in_flight));
    }

    async fn status_of(mgr: &McpRuntimeManager, name: &str) -> ServerStatus {
        mgr.handles.read().await.get(name).unwrap().status.clone()
    }

    #[tokio::test]
    async fn begin_call_guard_bumps_and_releases_in_flight() {
        let mgr = three_stdio_mgr();
        force_connected(&mgr, "a", Duration::ZERO, 0).await;
        let count = || async {
            mgr.handles
                .read()
                .await
                .get("a")
                .unwrap()
                .in_flight
                .load(Ordering::Relaxed)
        };
        assert_eq!(count().await, 0);
        {
            let _g = mgr.begin_call("a").await.expect("server present");
            assert_eq!(count().await, 1);
        }
        // Guard dropped → counter back to zero (covers every call-site return).
        assert_eq!(count().await, 0);
        // A vanished server yields no guard rather than panicking.
        assert!(mgr.begin_call("missing").await.is_none());
    }

    #[tokio::test]
    async fn evict_idle_drops_only_stale_unbusy_connected_servers() {
        let mut mgr = three_stdio_mgr();
        mgr.idle_ttl = Duration::from_secs(600);
        // a: stale + idle → evicted. b: stale but busy → kept. c: fresh → kept.
        force_connected(&mgr, "a", Duration::from_secs(700), 0).await;
        force_connected(&mgr, "b", Duration::from_secs(700), 1).await;
        force_connected(&mgr, "c", Duration::from_secs(10), 0).await;
        mgr.evict_idle().await;
        assert_eq!(status_of(&mgr, "a").await, ServerStatus::Disconnected);
        assert_eq!(status_of(&mgr, "b").await, ServerStatus::Connected);
        assert_eq!(status_of(&mgr, "c").await, ServerStatus::Connected);
    }

    #[tokio::test]
    async fn enforce_cap_evicts_lru_idle_and_spares_busy() {
        let mut mgr = three_stdio_mgr();
        mgr.max_concurrent = 2;
        // a and b are already Connected; c is mid-connect (Connecting), so it
        // is excluded from the Connected count. Admitting c would make 3 — over
        // the cap of 2 — so one idle Connected server must go. a is the LRU
        // (oldest last_used); b is newer.
        force_connected(&mgr, "a", Duration::from_secs(300), 0).await;
        force_connected(&mgr, "b", Duration::from_secs(10), 0).await;
        {
            let mut h = mgr.handles.write().await;
            h.get_mut("c").unwrap().status = ServerStatus::Connecting;
        }
        mgr.enforce_concurrency_cap("c").await;
        // a (LRU) evicted so the soon-to-be-Connected c lands at the cap; b kept.
        assert_eq!(status_of(&mgr, "a").await, ServerStatus::Disconnected);
        assert_eq!(status_of(&mgr, "b").await, ServerStatus::Connected);
        assert_eq!(status_of(&mgr, "c").await, ServerStatus::Connecting);
    }

    #[tokio::test]
    async fn enforce_cap_tolerates_overage_when_every_candidate_is_busy() {
        let mut mgr = three_stdio_mgr();
        mgr.max_concurrent = 1;
        // Both Connected servers are busy → none evictable; the cap is exceeded
        // transiently rather than tearing out a running call.
        force_connected(&mgr, "a", Duration::from_secs(300), 1).await;
        force_connected(&mgr, "b", Duration::from_secs(300), 1).await;
        mgr.enforce_concurrency_cap("c").await;
        assert_eq!(status_of(&mgr, "a").await, ServerStatus::Connected);
        assert_eq!(status_of(&mgr, "b").await, ServerStatus::Connected);
    }
}
