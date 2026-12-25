// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//! Shared MCP capability dispatcher (ADR §5.2 + §5.3): tool discovery
//! (`fetch_tools`), argument validation and `call_tool`.

use std::time::Instant;

use anyhow::{anyhow, Context, Result};
use rmcp::model::{
    CallToolRequest, ClientRequest, ListToolsRequest, PaginatedRequestParams, ServerResult,
};
use rmcp::service::{PeerRequestOptions, RoleClient, RunningService, ServiceError};
use rmcp::transport::streamable_http_client::StreamableHttpError;
use serde_json::Value;
use sha2::{Digest, Sha256};

use super::runtime::{McpRuntimeManager, OpenabClientHandler};

/// Fail fast if the server never advertised the `tools` capability in its
/// `InitializeResult`. Without this guard a `tools/list` or `tools/call`
/// against such a server surfaces as a generic JSON-RPC error; here we turn
/// it into a clear, server-named diagnostic (MCP capability gating, Row 65).
fn ensure_tools_capability(
    peer: &RunningService<RoleClient, OpenabClientHandler>,
    server: &str,
) -> Result<()> {
    let info = peer
        .peer_info()
        .ok_or_else(|| anyhow!("mcp server {server:?} returned no initialize result"))?;
    if info.capabilities.tools.is_none() {
        return Err(anyhow!(
            "mcp server {server:?} does not advertise tools capability"
        ));
    }
    Ok(())
}

/// Classify a request-time `ServiceError` as an MCP-server OAuth challenge.
/// rmcp flattens the transport's HTTP 401/403 + `WWW-Authenticate` into
/// `ServiceError::TransportSend(DynamicTransportError)` with the structured
/// `StreamableHttpError` boxed inside, so we downcast to the one concrete
/// transport error type both dial paths use (`StreamableHttpError<reqwest::Error>`:
/// the OAuth dial wraps `AuthClient<reqwest::Client>` whose `Error = reqwest::Error`,
/// and the plain dial uses rmcp's reqwest-0.13 client directly). Returns
/// `Some(required_scope)` on a challenge — the scope from a 403
/// `insufficient_scope`, or `None` for a plain 401 — and `None` when `e` is
/// not an auth challenge.
fn auth_challenge_scope(e: &ServiceError) -> Option<Option<String>> {
    let ServiceError::TransportSend(dyn_err) = e else {
        return None;
    };
    match dyn_err
        .error
        .downcast_ref::<StreamableHttpError<reqwest::Error>>()?
    {
        StreamableHttpError::AuthRequired(_) => Some(None),
        StreamableHttpError::InsufficientScope(s) => Some(s.required_scope.clone()),
        _ => None,
    }
}

/// Build the caller-facing error for a request-time OAuth challenge. The MCP
/// login flow is interactive (`mcp login <server>`, stdin paste-back), so an
/// automatic in-band reauth-and-retry is impossible here (row 424 ⚠️): the
/// best we can do is set `NeedsAuth` and tell the operator to re-login,
/// surfacing the challenge-provided scope when the server sent one.
fn needs_reauth_error(server: &str, required_scope: &Option<String>) -> anyhow::Error {
    match required_scope {
        Some(scope) if !scope.is_empty() => anyhow!(
            "mcp server {server:?} rejected the request — insufficient scope (server requires {scope:?}); re-authenticate with `mcp login {server} --scope {scope}`"
        ),
        _ => anyhow!(
            "mcp server {server:?} rejected the request (HTTP 401) — (re)authenticate with `mcp login {server}`"
        ),
    }
}

pub(crate) async fn call_tool(
    manager: &McpRuntimeManager,
    server: &str,
    tool: &str,
    arguments: Value,
) -> Result<(Value, Option<bool>)> {
    // Least-privilege gate (OAB MCP Facade ADR §6.5/§6.7): a tool the
    // operator filtered out must be unreachable even if the caller guesses
    // its name — `fetch_tools` hides it from discovery, this rejects
    // execution. Checked before connect so a blocked tool never even
    // spawns/dials the server.
    if let Some(filter) = manager.tool_filter(server).await {
        if !filter.allows(tool) {
            return Err(anyhow!(
                "tool {tool:?} on mcp server {server:?} is blocked by the configured tool_filter"
            ));
        }
    }
    // Lenient arg coercion: LLMs often send `null` or omit `arguments`
    // for no-arg tools; rejecting those would make zero-arg calls
    // fragile. Only real type errors (string, number, array, bool)
    // are refused.
    let args_map = match arguments {
        Value::Object(map) => map,
        Value::Null => serde_json::Map::new(),
        other => {
            return Err(anyhow!(
                "mcp call arguments must be a JSON object (or null/omitted for no-arg tools), got {other}"
            ));
        }
    };
    // Audit trail: hash the args actually sent on the wire (never the
    // plaintext — could carry secrets). sha2 is already a dep (auth.rs).
    let args_sha256 = Sha256::digest(serde_json::to_vec(&args_map).unwrap_or_default())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    let started = Instant::now();
    tracing::info!(
        target: "mcp.audit",
        server,
        tool,
        args_sha256 = %args_sha256,
        "mcp call_tool entry"
    );
    manager
        .connect(server)
        .await
        .with_context(|| format!("connect mcp server {server:?}"))?;
    // Mark this server in-flight for the duration of the call so idle eviction
    // and the concurrency cap never tear out a connection mid-request. The guard
    // decrements the counter on drop, covering every early-return below.
    let _call_guard = manager.begin_call(server).await;
    let peer = manager.arc_peer(server).await?;
    ensure_tools_capability(&peer, server)
        .with_context(|| format!("call_tool {tool:?} on {server:?}"))?;
    // Look up the tool definition once (served from the per-server tools cache,
    // row 503, when warm — normally no extra `tools/list` round-trip) and use it
    // for the pre-flight guard below. It rejects before any wire traffic, so it
    // must not touch the circuit breaker.
    let tools = fetch_tools(manager, server).await?;
    let tool_def = tools.iter().find(|t| t.name.as_ref() == tool);
    // Guard — validate arguments against the tool's declared `inputSchema`
    // using the schema's own JSON Schema dialect (MCP rows 19-20). A dialect the
    // validator cannot compile, or arguments that violate a compilable schema,
    // are refused here rather than relayed — the model gets the precise reason
    // and can self-correct, and no malformed call reaches the server.
    if let Some(t) = tool_def {
        if let Err(e) = validate_args(t.input_schema.as_ref(), &args_map) {
            tracing::info!(
                target: "mcp.audit",
                server,
                tool,
                args_sha256 = %args_sha256,
                duration_ms = started.elapsed().as_millis() as u64,
                outcome = "refused",
                is_error = true,
                "mcp call_tool exit"
            );
            return Err(e).with_context(|| format!("call_tool {tool:?} on {server:?}"));
        }
    }
    let timeout = manager.request_timeout(server).await;
    let params = rmcp::model::CallToolRequestParams::new(tool.to_string()).with_arguments(args_map);
    let request = ClientRequest::CallToolRequest(CallToolRequest::new(params));
    let mut options = PeerRequestOptions::no_options();
    options.timeout = Some(timeout);
    // Wire-level Err = transport failure → trips the breaker; wire-level
    // Ok (even with `isError: true`) resets it. See ADR §5.9 / #966 Q2.
    // On timeout rmcp auto-emits notifications/cancelled (reason "request
    // timeout") before surfacing ServiceError::Timeout (ADR §5.6).
    let send_result = async {
        peer.send_request_with_option(request, options)
            .await?
            .await_response()
            .await
    }
    .await;
    let result = match send_result {
        Ok(ServerResult::CallToolResult(r)) => {
            manager.record_tool_call_outcome(server, true);
            r
        }
        Ok(_) => {
            manager.record_tool_call_outcome(server, false);
            tracing::info!(
                target: "mcp.audit",
                server,
                tool,
                args_sha256 = %args_sha256,
                duration_ms = started.elapsed().as_millis() as u64,
                outcome = "err",
                is_error = true,
                "mcp call_tool exit"
            );
            return Err(anyhow!(
                "call_tool {tool:?} on {server:?}: unexpected non-CallToolResult response"
            ));
        }
        Err(e) => {
            if let ServiceError::Timeout { timeout } = e {
                tracing::info!(
                    target: "mcp.cancel",
                    server,
                    tool,
                    timeout_secs = timeout.as_secs(),
                    "mcp tools/call timed out; sent notifications/cancelled"
                );
            }
            // An OAuth challenge (HTTP 401/403) is not a transport fault, so it
            // must not trip the circuit breaker. Flag the server NeedsAuth and
            // return an actionable re-login error instead (row 424).
            if let Some(required_scope) = auth_challenge_scope(&e) {
                manager.mark_needs_auth(server).await;
                tracing::info!(
                    target: "mcp.audit",
                    server,
                    tool,
                    args_sha256 = %args_sha256,
                    duration_ms = started.elapsed().as_millis() as u64,
                    outcome = "auth_required",
                    is_error = true,
                    "mcp call_tool exit"
                );
                return Err(needs_reauth_error(server, &required_scope))
                    .with_context(|| format!("call_tool {tool:?} on {server:?}"));
            }
            // A JSON-RPC error reply (ServiceError::McpError) is a wire-level
            // response, not a transport fault — same class as `isError: true`.
            // It must not trip the breaker or tear down the live client. Mirror
            // the Ok-reset semantics above (ADR §5.9 error model).
            if matches!(e, ServiceError::McpError(_)) {
                manager.record_tool_call_outcome(server, true);
                tracing::info!(
                    target: "mcp.audit",
                    server,
                    tool,
                    args_sha256 = %args_sha256,
                    duration_ms = started.elapsed().as_millis() as u64,
                    outcome = "err",
                    is_error = true,
                    "mcp call_tool exit"
                );
                return Err(anyhow::Error::new(e))
                    .with_context(|| format!("call_tool {tool:?} on {server:?}"));
            }
            manager.record_tool_call_outcome(server, false);
            // Transport fault: the installed client is dead. Tear it down so the
            // next connect() redials instead of reusing a dead handle via the
            // Connected fast-path (#959 F1). Best-effort — teardown failure must
            // not mask the original transport error returned below.
            let _ = manager.disconnect(server).await;
            tracing::info!(
                target: "mcp.audit",
                server,
                tool,
                args_sha256 = %args_sha256,
                duration_ms = started.elapsed().as_millis() as u64,
                outcome = "err",
                is_error = true,
                "mcp call_tool exit"
            );
            return Err(anyhow::Error::new(e))
                .with_context(|| format!("call_tool {tool:?} on {server:?}"));
        }
    };
    tracing::info!(
        target: "mcp.audit",
        server,
        tool,
        args_sha256 = %args_sha256,
        duration_ms = started.elapsed().as_millis() as u64,
        outcome = "ok",
        is_error = result.is_error.unwrap_or(false),
        "mcp call_tool exit"
    );
    let is_error = result.is_error;
    let value = serde_json::to_value(&result).context("serialize CallToolResult")?;
    Ok((value, is_error))
}

/// Lazy-connect + list all tools on `server`. Shared by `list_tools` /
/// `describe_tool` / the `call` task-support guard. Serves from the manager's
/// per-server tools cache when warm (row 503) — the cache is evicted by
/// `OpenabClientHandler::on_tool_list_changed`, so a hit is current. On a miss
/// it paginates `tools/list` and repopulates. The `Arc<RunningService>` clone
/// lets the I/O `.await` run with no runtime lock held.
pub(crate) async fn fetch_tools(
    manager: &McpRuntimeManager,
    server: &str,
) -> Result<Vec<rmcp::model::Tool>> {
    if let Some(cached) = manager.cached_tools(server) {
        return Ok(cached);
    }
    manager
        .connect(server)
        .await
        .with_context(|| format!("connect mcp server {server:?}"))?;
    let _call_guard = manager.begin_call(server).await;
    let peer = manager.arc_peer(server).await?;
    ensure_tools_capability(&peer, server).with_context(|| format!("list_tools on {server:?}"))?;
    let timeout = manager.request_timeout(server).await;
    // Manual pagination mirroring rmcp's `list_all_tools`, but per-page
    // bounded by the configured request timeout (ADR §5.6). rmcp's helper
    // takes no options, so we drive `list_tools` ourselves.
    let mut tools = Vec::new();
    // The cursor is an opaque server token (MCP 2025-11-25 pagination): we
    // round-trip `next_cursor` verbatim into the next request's `cursor` and
    // never parse, synthesize, or persist it — its format is the server's
    // private concern and may change between pages.
    let mut cursor = None;
    loop {
        let request = ClientRequest::ListToolsRequest(ListToolsRequest::with_param(
            PaginatedRequestParams::default().with_cursor(cursor),
        ));
        let mut options = PeerRequestOptions::no_options();
        options.timeout = Some(timeout);
        let page = async {
            peer.send_request_with_option(request, options)
                .await?
                .await_response()
                .await
        }
        .await;
        match page {
            Ok(ServerResult::ListToolsResult(result)) => {
                manager.record_tool_call_outcome(server, true);
                tools.extend(result.tools);
                cursor = result.next_cursor;
                if cursor.is_none() {
                    break;
                }
            }
            Ok(_) => {
                manager.record_tool_call_outcome(server, false);
                return Err(anyhow!("list_tools on {server:?}: unexpected response"));
            }
            Err(e) => {
                if let ServiceError::Timeout { timeout } = e {
                    tracing::info!(
                        target: "mcp.cancel",
                        server,
                        timeout_secs = timeout.as_secs(),
                        "mcp tools/list timed out; sent notifications/cancelled"
                    );
                }
                // OAuth challenge (HTTP 401/403): not a transport fault — don't
                // trip the breaker. Flag NeedsAuth + return a re-login error (row 424).
                if let Some(required_scope) = auth_challenge_scope(&e) {
                    manager.mark_needs_auth(server).await;
                    return Err(needs_reauth_error(server, &required_scope))
                        .with_context(|| format!("list_tools on {server:?}"));
                }
                // JSON-RPC error reply (McpError) = wire-level response, not a
                // transport fault — don't trip the breaker (ADR §5.9).
                if matches!(e, ServiceError::McpError(_)) {
                    manager.record_tool_call_outcome(server, true);
                    return Err(anyhow::Error::new(e))
                        .with_context(|| format!("list_tools on {server:?}"));
                }
                manager.record_tool_call_outcome(server, false);
                return Err(anyhow::Error::new(e))
                    .with_context(|| format!("list_tools on {server:?}"));
            }
        }
    }
    // Least-privilege gate (OAB MCP Facade ADR §6.5): drop filtered-out
    // tools *before* caching so every discovery path — meta-tool
    // `list_tools`/`describe_tool` and facade `search_capabilities` —
    // sees one consistent, operator-approved surface. The cache holds the
    // filtered list; a config change is a process restart anyway.
    if let Some(filter) = manager.tool_filter(server).await {
        tools.retain(|t| filter.allows(t.name.as_ref()));
    }
    manager.store_tools(server, &tools);
    Ok(tools)
}

/// Validate a `call`'s `arguments` against the tool's declared `inputSchema`
/// before dispatching `tools/call` (MCP rows 19-20). `validator_for`
/// auto-selects the JSON Schema draft from the schema's `$schema` keyword
/// (draft-07, 2020-12, …; absent ⇒ implied 2020-12 default), so every dialect a
/// server may pin is honoured. A schema whose dialect the validator cannot
/// compile yields the spec's "unsupported dialect" error (row 20); arguments
/// that violate a compilable schema are rejected with every failing path so the
/// model can self-correct (row 19). An empty schema accepts anything.
pub(crate) fn validate_args(
    input_schema: &serde_json::Map<String, Value>,
    args: &serde_json::Map<String, Value>,
) -> Result<()> {
    if input_schema.is_empty() {
        return Ok(());
    }
    let schema = Value::Object(input_schema.clone());
    let validator = jsonschema::validator_for(&schema).map_err(|e| {
        anyhow!(
            "tool inputSchema declares a JSON Schema dialect openab-agent cannot validate ({e}); \
             the dialect is unsupported, so the call is refused (MCP rows 19-20)"
        )
    })?;
    let instance = Value::Object(args.clone());
    let errors: Vec<String> = validator
        .iter_errors(&instance)
        .map(|e| {
            let path = e.instance_path().to_string();
            if path.is_empty() {
                e.to_string()
            } else {
                format!("{path}: {e}")
            }
        })
        .collect();
    if errors.is_empty() {
        Ok(())
    } else {
        Err(anyhow!(
            "arguments do not satisfy the tool's inputSchema: {}",
            errors.join("; ")
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::config::McpConfig;
    use serde_json::json;

    fn mgr_from(json: &str) -> McpRuntimeManager {
        let cfg: McpConfig = serde_json::from_str(json).unwrap();
        McpRuntimeManager::from_config(cfg)
    }

    fn transport_send_error(inner: StreamableHttpError<reqwest::Error>) -> ServiceError {
        use rmcp::transport::DynamicTransportError;
        use std::any::TypeId;
        ServiceError::TransportSend(DynamicTransportError::from_parts(
            "test",
            TypeId::of::<()>(),
            Box::new(inner),
        ))
    }

    #[test]
    fn auth_challenge_scope_classifies_401_403_and_ignores_others() {
        use rmcp::transport::streamable_http_client::{AuthRequiredError, InsufficientScopeError};

        // Plain 401 → challenge with no scope.
        let e = transport_send_error(StreamableHttpError::AuthRequired(AuthRequiredError::new(
            "Bearer".into(),
        )));
        assert_eq!(auth_challenge_scope(&e), Some(None));

        // 403 insufficient_scope carrying a scope → challenge with that scope.
        let e = transport_send_error(StreamableHttpError::InsufficientScope(
            InsufficientScopeError::new("Bearer".into(), Some("repo:write".into())),
        ));
        assert_eq!(auth_challenge_scope(&e), Some(Some("repo:write".into())));

        // 403 without a parseable scope → challenge with no scope.
        let e = transport_send_error(StreamableHttpError::InsufficientScope(
            InsufficientScopeError::new("Bearer".into(), None),
        ));
        assert_eq!(auth_challenge_scope(&e), Some(None));

        // A non-auth ServiceError is not a challenge.
        assert_eq!(
            auth_challenge_scope(&ServiceError::Timeout {
                timeout: std::time::Duration::from_secs(1)
            }),
            None
        );
    }

    #[test]
    fn needs_reauth_error_mentions_login_and_scope() {
        let plain = needs_reauth_error("linear", &None).to_string();
        assert!(plain.contains("mcp login linear"), "got: {plain}");
        assert!(plain.contains("401"), "got: {plain}");

        let scoped = needs_reauth_error("linear", &Some("repo:write".into())).to_string();
        assert!(scoped.contains("mcp login linear"), "got: {scoped}");
        assert!(scoped.contains("repo:write"), "got: {scoped}");
        assert!(scoped.contains("insufficient scope"), "got: {scoped}");
    }

    fn schema_map(json: Value) -> serde_json::Map<String, Value> {
        json.as_object().unwrap().clone()
    }

    #[test]
    fn validate_args_empty_schema_accepts_anything() {
        let empty = serde_json::Map::new();
        let mut args = serde_json::Map::new();
        args.insert("anything".into(), json!(42));
        assert!(validate_args(&empty, &args).is_ok());
    }

    #[test]
    fn validate_args_default_dialect_enforces_constraints() {
        // No $schema => implied 2020-12 default (MCP rows 18-21).
        let schema = schema_map(json!({
            "type": "object",
            "properties": { "q": { "type": "string" } },
            "required": ["q"],
            "additionalProperties": false
        }));

        // Valid.
        assert!(validate_args(&schema, &schema_map(json!({ "q": "hi" }))).is_ok());

        // Missing required field.
        let err = validate_args(&schema, &schema_map(json!({})))
            .unwrap_err()
            .to_string();
        assert!(err.contains("inputSchema"), "got: {err}");
        assert!(err.contains("q") || err.contains("required"), "got: {err}");

        // Wrong type.
        let err = validate_args(&schema, &schema_map(json!({ "q": 123 })))
            .unwrap_err()
            .to_string();
        assert!(err.contains("inputSchema"), "got: {err}");
    }

    #[test]
    fn validate_args_honours_draft07_dialect() {
        // A server that pins draft-07 must be validated under draft-07, not
        // rejected (the exa/fs case). `validator_for` auto-selects the draft.
        let schema = schema_map(json!({
            "$schema": "http://json-schema.org/draft-07/schema#",
            "type": "object",
            "properties": { "n": { "type": "integer", "minimum": 1 } },
            "required": ["n"]
        }));

        assert!(validate_args(&schema, &schema_map(json!({ "n": 5 }))).is_ok());

        let err = validate_args(&schema, &schema_map(json!({ "n": 0 })))
            .unwrap_err()
            .to_string();
        assert!(err.contains("inputSchema"), "got: {err}");
    }

    #[test]
    fn validate_args_follows_local_refs_and_names_the_failing_path() {
        let schema = schema_map(json!({
            "type": "object",
            "properties": { "opts": { "$ref": "#/$defs/opts" } },
            "$defs": {
                "opts": {
                    "type": "object",
                    "properties": { "n": { "type": "integer", "minimum": 1 } },
                    "required": ["n"]
                }
            }
        }));
        assert!(validate_args(&schema, &schema_map(json!({ "opts": { "n": 2 } }))).is_ok());
        let err = validate_args(&schema, &schema_map(json!({ "opts": { "n": "x" } })))
            .unwrap_err()
            .to_string();
        assert!(err.contains("/opts/n: "), "got: {err}");
        assert!(err.contains("integer"), "got: {err}");
        let err = validate_args(&schema, &schema_map(json!({ "opts": { "n": 0 } })))
            .unwrap_err()
            .to_string();
        assert!(err.contains("/opts/n: "), "got: {err}");
        assert!(err.contains("minimum"), "got: {err}");
    }

    #[test]
    fn validate_args_unsupported_dialect_is_refused() {
        // A dialect the validator cannot compile => the spec's "unsupported
        // dialect" error (row 20), surfaced at call time.
        let schema = schema_map(json!({
            "$schema": "https://example.com/no-such-dialect",
            "type": "object"
        }));
        let err = validate_args(&schema, &serde_json::Map::new())
            .unwrap_err()
            .to_string();
        assert!(err.contains("unsupported"), "got: {err}");
    }

    #[tokio::test]
    async fn call_rejects_non_object_arguments() {
        let mgr = mgr_from(
            r#"{
                "mcpServers": {
                    "fs": { "type": "stdio", "command": "true" }
                }
            }"#,
        );
        let err = call_tool(&mgr, "fs", "read", json!("oops, a string"))
            .await
        .unwrap_err()
        .to_string();
        assert!(err.contains("must be a JSON object"), "got: {err}");
    }

    #[tokio::test]
    async fn call_null_arguments_passes_validation_and_reaches_connect() {
        // Null args should be coerced to {} and fail at the *connect* step
        // (binary doesn't exist), not at the validation step.
        let mgr = mgr_from(
            r#"{
                "mcpServers": {
                    "broken": {
                        "type": "stdio",
                        "command": "/nonexistent/openab-mcp-test-stub-zzz"
                    }
                }
            }"#,
        );
        let err = call_tool(&mgr, "broken", "read", Value::Null)
            .await
        .unwrap_err()
        .to_string();
        assert!(err.contains("connect mcp server"), "got: {err}");
        assert!(!err.contains("must be a JSON object"), "got: {err}");
    }

    /// Filter gate (OAB MCP Facade ADR §6.5): a filtered-out tool is
    /// rejected *before* any connect attempt. The server command here does
    /// not exist, so if the gate ran after connect this would fail with
    /// "connect mcp server" instead of the block message.
    #[tokio::test]
    async fn call_blocked_by_tool_filter_without_connecting() {
        let mgr = mgr_from(
            r#"{
                "mcpServers": {
                    "gmail": {
                        "type": "stdio",
                        "command": "/nonexistent/path/openab-mcp-test-stub-zzz",
                        "tool_filter": { "include": ["search_*", "get_*", "create_draft"] }
                    }
                }
            }"#,
        );
        let err = call_tool(&mgr, "gmail", "send_message", Value::Null)
            .await
        .unwrap_err()
        .to_string();
        assert!(
            err.contains("blocked by the configured tool_filter"),
            "got: {err}"
        );
    }
}
