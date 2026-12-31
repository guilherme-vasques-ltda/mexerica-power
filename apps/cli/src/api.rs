// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//! The Nuphos REST calls this client makes, plus the `POST /agent/chat` event
//! stream. Responses stay `serde_json::Value`: the client reads a handful of
//! fields and sends the rest back untouched.

use std::io::Write;
use std::time::Duration;

use futures_util::StreamExt;
pub use reqwest::Method;
use reqwest::StatusCode;
use serde_json::{json, Value};
use tokio::sync::mpsc::UnboundedSender;

#[path = "../../../brand/plugins-copy.rs"]
pub(crate) mod plugins_copy;

const CLIENT: &str = concat!("nuphos-cli/", env!("CARGO_PKG_VERSION"));
/// The backend heartbeats every ~5 s; this much silence means a dead socket.
const IDLE_TIMEOUT: Duration = Duration::from_secs(45);

#[derive(Debug)]
pub struct ApiError {
    pub status: u16,
    pub code: Option<String>,
    pub message: String,
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for ApiError {}

impl ApiError {
    fn invalid_path() -> Self {
        ApiError { status: 0, code: None, message: "Invalid request path.".into() }
    }
    fn network(e: reqwest::Error) -> Self {
        ApiError { status: 0, code: None, message: format!("Could not reach Mexerica: {e}") }
    }

    /// Reads an Atlas error body: `{ error: { code, message } }`.
    fn from_body(status: StatusCode, body: &str) -> Self {
        let parsed: Option<Value> = serde_json::from_str(body).ok();
        let error = parsed.as_ref().map(|v| v.get("error").unwrap_or(v));
        let code = error.and_then(|e| e["code"].as_str()).map(String::from);
        let message = error
            .and_then(|e| e["message"].as_str())
            .map(plugins_copy::error_message)
            .unwrap_or_else(|| format!("Mexerica returned status {}.", status.as_u16()));
        // The terminal cannot ask for the code; a fresh sign-in counts as a recent check.
        let message = if code.as_deref() == Some("reauth_required") {
            "This needs a recent two-factor check. Do it in the Mexerica app, or run `mexerica login` again."
                .to_string()
        } else {
            message
        };
        ApiError { status: status.as_u16(), code, message }
    }

    /// For `/auth/me`: the server rejected the token, as opposed to a network
    /// failure that says nothing about it.
    pub fn is_rejected_token(&self) -> bool {
        self.status == 401 || (self.status == 403 && self.code.as_deref() != Some("reauth_required"))
    }
}

#[derive(Clone)]
pub struct Api {
    base: String,
    token: String,
    http: reqwest::Client,
}

/// One event from a chat stream, tagged with the stream it belongs to so the
/// app can drop frames from a stream it has already replaced.
#[derive(Debug)]
pub enum StreamEvent {
    Frame(String, Value),
    /// The connection closed; `None` means cleanly.
    Ended(String, Option<String>),
}

impl Api {
    pub fn new(base: String, token: String) -> Self {
        Api { base, token, http: reqwest::Client::new() }
    }

    pub(crate) fn base(&self) -> &str {
        &self.base
    }

    /// A copy that goes straight to the server, through no proxy and no redirect, so a key cannot travel elsewhere,
    /// and sends `headers` on every call.
    pub(crate) fn pinned(&self, headers: &[(&'static str, &str)]) -> Result<Self, ApiError> {
        let mut map = reqwest::header::HeaderMap::new();
        for (name, value) in headers {
            map.insert(*name, reqwest::header::HeaderValue::from_str(value).expect("header value"));
        }
        let http = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .default_headers(map)
            .build()
            .map_err(ApiError::network)?;
        Ok(Api { base: self.base.clone(), token: self.token.clone(), http })
    }

    pub(crate) async fn call(
        &self,
        method: Method,
        path: &str,
        query: &[(&str, &str)],
        body: Option<&Value>,
    ) -> Result<Value, ApiError> {
        if !is_safe_request_path(path) {
            return Err(ApiError::invalid_path());
        }
        let mut request = self.request(method, path).query(query);
        if let Some(body) = body {
            request = request.json(body);
        }
        Self::send(request).await
    }

    fn request(&self, method: Method, path: &str) -> reqwest::RequestBuilder {
        self.http
            .request(method, format!("{}{}", self.base, path))
            .bearer_auth(&self.token)
            .header("accept", "application/json")
            .header("x-atlas-client", CLIENT)
            .timeout(Duration::from_secs(30))
    }

    async fn send(request: reqwest::RequestBuilder) -> Result<Value, ApiError> {
        let response = request.send().await.map_err(ApiError::network)?;
        let status = response.status();
        let text = response.text().await.map_err(ApiError::network)?;
        if !status.is_success() {
            return Err(ApiError::from_body(status, &text));
        }
        Ok(serde_json::from_str(&text).unwrap_or(Value::Null))
    }

    pub async fn me(&self) -> Result<Value, ApiError> {
        self.call(Method::GET, "/auth/me", &[], None).await
    }

    /// The signed-in user's device sign-ins and agent tokens.
    pub async fn cli_tokens(&self) -> Result<Vec<Value>, ApiError> {
        let v = self.call(Method::GET, "/auth/cli-tokens", &[], None).await?;
        Ok(v["tokens"].as_array().cloned().unwrap_or_default())
    }

    /// Mints an agent token: `{ token, cliToken }`. The secret is in this response only.
    pub async fn mint_cli_token(&self, body: &Value) -> Result<Value, ApiError> {
        self.call(Method::POST, "/auth/cli-tokens", &[], Some(body)).await
    }

    pub async fn revoke_cli_token(&self, id: &str) -> Result<Value, ApiError> {
        self.call(Method::DELETE, &format!("/auth/cli-tokens/{id}"), &[], None).await
    }

    /// Renames the agent token this CLI is signed in with.
    pub async fn set_agent_name(&self, name: &str) -> Result<Value, ApiError> {
        let body = serde_json::json!({ "name": name });
        self.call(Method::PATCH, "/auth/agent-profile", &[], Some(&body)).await
    }

    /// Sets the signed-in agent token's avatar; the backend re-encodes the image.
    pub async fn set_agent_avatar(&self, image: Vec<u8>) -> Result<Value, ApiError> {
        let request = self
            .request(Method::PUT, "/auth/agent-profile/avatar")
            .header("content-type", "application/octet-stream")
            .body(image);
        Self::send(request).await
    }

    pub async fn teams(&self) -> Result<Vec<Value>, ApiError> {
        let v = self.call(Method::GET, "/teams", &[], None).await?;
        Ok(v["teams"].as_array().cloned().unwrap_or_default())
    }

    pub async fn create_team(&self, name: &str) -> Result<Value, ApiError> {
        let v = self.call(Method::POST, "/teams", &[], Some(&json!({ "name": name }))).await?;
        Ok(v["team"].clone())
    }

    /// `scope` is `mine`, or `shared`: others' conversations I take part in.
    /// `search` matches titles and first messages.
    pub async fn conversations(&self, team: &str, scope: &str, search: Option<&str>) -> Result<Vec<Value>, ApiError> {
        let mut query =
            vec![("teamId", team), ("limit", "30"), ("scope", scope), ("sort", "activity"), ("archived", "exclude")];
        query.extend(search.map(|s| ("search", s)));
        let v = self.call(Method::GET, "/agent/conversations", &query, None).await?;
        Ok(v["conversations"].as_array().cloned().unwrap_or_default())
    }

    /// Every unarchived conversation in `scope`, for the Task list.
    pub async fn all_conversations(&self, team: &str, scope: &str) -> Result<Vec<Value>, ApiError> {
        Ok(self.conversation_pages(&[("teamId", team), ("scope", scope)], usize::MAX).await?.0)
    }

    /// My Bots in the team: conversations with an avatar, newest activity first.
    /// Reads up to `BOT_PAGES` pages; the flag says more remain.
    pub async fn bots(&self, team: &str) -> Result<(Vec<Value>, bool), ApiError> {
        const BOT_PAGES: usize = 10;
        self.conversation_pages(&[("teamId", team), ("scope", "mine"), ("bots", "true")], BOT_PAGES).await
    }

    /// Follows `nextCursor` for up to `pages` pages; the flag says more remain.
    async fn conversation_pages(&self, filter: &[(&str, &str)], pages: usize) -> Result<(Vec<Value>, bool), ApiError> {
        let mut conversations = Vec::new();
        let mut cursor: Option<String> = None;
        for _ in 0..pages {
            let mut query = vec![("limit", "100"), ("sort", "activity"), ("archived", "exclude")];
            query.extend_from_slice(filter);
            query.extend(cursor.as_deref().map(|c| ("cursor", c)));
            let v = self.call(Method::GET, "/agent/conversations", &query, None).await?;
            conversations.extend(v["conversations"].as_array().cloned().unwrap_or_default());
            match v["nextCursor"].as_str().filter(|_| v["hasMore"] == true) {
                Some(next) => cursor = Some(next.to_string()),
                None => return Ok((conversations, false)),
            }
        }
        Ok((conversations, true))
    }

    /// Creates a Bot: `{ sessionId, title, avatar }`.
    pub async fn create_bot(&self, team: &str, body: &Value) -> Result<Value, ApiError> {
        self.call(Method::POST, "/agent/bots", &[("teamId", team)], Some(body)).await
    }

    /// The sidebar favorites, pinned conversations among them: `{ entries, revision }`.
    pub async fn favorites(&self, team: &str) -> Result<Value, ApiError> {
        self.call(Method::GET, &format!("/teams/{team}/favorites"), &[], None).await
    }

    pub async fn set_favorites(&self, team: &str, entries: &Value, revision: &Value) -> Result<Value, ApiError> {
        let body = json!({ "entries": entries, "expectedRevision": revision });
        self.call(Method::PUT, &format!("/teams/{team}/favorites"), &[], Some(&body)).await
    }

    pub async fn archive(&self, team: &str, session: &str) -> Result<Value, ApiError> {
        let body = json!({ "archived": true, "teamId": team });
        self.call(Method::PATCH, &format!("/agent/conversations/{session}/archive"), &[("teamId", team)], Some(&body))
            .await
    }

    pub async fn conversation(&self, team: &str, session: &str) -> Result<Value, ApiError> {
        let query = [("teamId", team), ("tail", "50")];
        self.call(Method::GET, &format!("/agent/conversations/{session}"), &query, None).await
    }

    pub async fn runtimes(&self, team: &str) -> Result<Vec<Value>, ApiError> {
        self.runtime_catalog(team, crate::mexerica::engine::ENABLED).await
    }

    pub(crate) async fn runtime_catalog(&self, team: &str, enabled: bool) -> Result<Vec<Value>, ApiError> {
        let query: &[(&str, &str)] = if enabled { &[("mexericaEngine", "1")] } else { &[] };
        let v = self.call(Method::GET, &format!("/teams/{team}/agent-runtimes"), query, None).await?;
        let mut rows = v["runtimes"].as_array().cloned().unwrap_or_default();
        if !enabled {
            rows.retain(|row| !crate::mexerica::engine::embedded(row));
        }
        Ok(rows)
    }

    pub async fn vault_devices(&self) -> Result<Vec<Value>, ApiError> {
        let v = self.call(Method::GET, "/vault/devices", &[], None).await?;
        Ok(v["devices"].as_array().cloned().unwrap_or_default())
    }

    pub async fn vault_add_device(&self, name: &str, public_key: &str) -> Result<Value, ApiError> {
        let body = json!({ "name": name, "publicKey": public_key });
        Ok(self.call(Method::POST, "/vault/devices", &[], Some(&body)).await?["device"].take())
    }

    pub async fn vault_approve_device(&self, id: &str) -> Result<Value, ApiError> {
        let path = format!("/vault/devices/{}/approve", id);
        Ok(self.call(Method::POST, &path, &[], None).await?["device"].take())
    }

    /// Your saved voice keys: only the provider, last four characters and state, never the key.
    pub async fn voice_keys(&self) -> Result<Value, ApiError> {
        self.call(Method::GET, "/mexerica-voice/keys", &[], None).await
    }

    /// Whether the hidden order check is on, and the last four characters of the keys it uses.
    pub async fn outside_check(&self) -> Result<Value, ApiError> {
        self.call(Method::GET, "/mexerica-outside-check", &[], None).await
    }

    pub async fn voice_remove_key(&self, provider: &str) -> Result<(), ApiError> {
        self.remove(&format!("/mexerica-voice/keys/{}", provider)).await
    }

    /// Removed only when the server says so with 204; a page answering 200 is not its answer.
    pub(crate) async fn remove(&self, path: &str) -> Result<(), ApiError> {
        if !is_safe_request_path(path) {
            return Err(ApiError::invalid_path());
        }
        let response = self.request(Method::DELETE, path).send().await.map_err(ApiError::network)?;
        removed_on_204(response.status(), &response.text().await.unwrap_or_default())
    }

    pub async fn vault_remove_device(&self, id: &str) -> Result<(), ApiError> {
        self.call(Method::DELETE, &format!("/vault/devices/{}", id), &[], None).await.map(|_| ())
    }

    pub async fn vault_items(&self) -> Result<Vec<Value>, ApiError> {
        let v = self.call(Method::GET, "/vault/items", &[], None).await?;
        Ok(v["items"].as_array().cloned().unwrap_or_default())
    }

    pub async fn vault_item(&self, name: &str) -> Result<Value, ApiError> {
        Ok(self.call(Method::GET, &format!("/vault/items/{}", name), &[], None).await?["item"].take())
    }

    /// An item as a computer reads it with its device credential: `{ deviceId, item }`.
    pub async fn vault_computer_item(&self, name: &str, user: &str) -> Result<Value, ApiError> {
        self.call(Method::GET, &format!("/vault/computer/items/{}", name), &[("user", user)], None).await
    }

    /// `keys` wraps the item key for each device it is shared with: `[{ deviceId, wrapped }]`.
    /// `updated_at` is the item's as last read (None for a new one); a changed item is refused.
    pub async fn vault_put_item(
        &self,
        name: &str,
        ciphertext: &str,
        keys: &[Value],
        updated_at: Option<&str>,
    ) -> Result<Value, ApiError> {
        let body = json!({ "ciphertext": ciphertext, "keys": keys, "updatedAt": updated_at });
        let path = format!("/vault/items/{}", name);
        Ok(self.call(Method::PUT, &path, &[], Some(&body)).await?["item"].take())
    }

    pub async fn vault_delete_item(&self, name: &str) -> Result<(), ApiError> {
        self.call(Method::DELETE, &format!("/vault/items/{}", name), &[], None).await.map(|_| ())
    }

    /// A Task's Triggers, or with no Task the caller's own (the backend
    /// returns a bare array of up to 100).
    pub async fn triggers(&self, team: &str, session: Option<&str>) -> Result<Vec<Value>, ApiError> {
        let mut query = vec![("teamId", team)];
        if let Some(session) = session {
            query.push(("targetSessionId", session));
        }
        let v = self.call(Method::GET, "/agent/triggers", &query, None).await?;
        Ok(v.as_array().cloned().unwrap_or_default())
    }

    pub async fn trigger(&self, team: &str, id: &str) -> Result<Value, ApiError> {
        self.call(Method::GET, &format!("/agent/triggers/{id}"), &[("teamId", team)], None).await
    }

    /// A Trigger's token spend over the last 7 days.
    pub async fn trigger_usage(&self, team: &str, id: &str) -> Result<Value, ApiError> {
        self.call(Method::GET, &format!("/agent/triggers/{id}/usage"), &[("teamId", team)], None).await
    }

    /// `{ online, … }` — whether the agent answers yet.
    /// Only sign-in waits on this, so it also resumes a paused Box.
    pub async fn runtime_status(&self, team: &str, runtime: &str) -> Result<Value, ApiError> {
        self.call(Method::GET, &format!("/teams/{team}/agent-runtimes/{runtime}/status"), &[("wake", "1")], None).await
    }

    /// Starts (POST) or reads (GET) a Cloud agent's sign-in to its provider account.
    pub async fn runtime_login(&self, method: Method, team: &str, runtime: &str) -> Result<Value, ApiError> {
        self.call(method, &format!("/teams/{team}/agent-runtimes/{runtime}/login"), &[], None).await
    }

    pub async fn submit_runtime_login_code(
        &self,
        team: &str,
        runtime: &str,
        attempt: &str,
        code: &str,
    ) -> Result<Value, ApiError> {
        let body = json!({ "attemptId": attempt, "code": code });
        self.call(Method::POST, &format!("/teams/{team}/agent-runtimes/{runtime}/login/code"), &[], Some(&body)).await
    }

    /// The runtime's own model settings for a conversation not started yet,
    /// shaped like `model_config`; `pick` marks the chosen values.
    pub async fn runtime_model_config(&self, team: &str, runtime: &str, pick: &Value) -> Result<Value, ApiError> {
        let query: Vec<(&str, &str)> =
            pick.as_object().into_iter().flatten().filter_map(|(k, v)| v.as_str().map(|v| (k.as_str(), v))).collect();
        self.call(Method::GET, &format!("/teams/{team}/agent-runtimes/{runtime}/model-config"), &query, None).await
    }

    pub async fn model_config(&self, team: &str, session: &str) -> Result<Value, ApiError> {
        self.call(Method::GET, &format!("/agent/conversations/{session}/model-config"), &[("teamId", team)], None).await
    }

    pub async fn set_model_config(
        &self,
        team: &str,
        session: &str,
        config_id: &str,
        value: &str,
    ) -> Result<Value, ApiError> {
        let body = json!({ "configId": config_id, "value": value });
        self.call(
            Method::PATCH,
            &format!("/agent/conversations/{session}/model-config"),
            &[("teamId", team)],
            Some(&body),
        )
        .await
    }

    /// Full Access: whether your permission requests in the conversation are
    /// allowed without asking. Each person has their own; the owner and
    /// managers may read or change theirs.
    pub async fn full_access(&self, session: &str) -> Result<Value, ApiError> {
        self.call(Method::GET, "/agent/auto-mode/bypass", &[("sessionId", session)], None).await
    }

    pub async fn set_full_access(&self, session: &str, on: bool) -> Result<Value, ApiError> {
        let body = json!({ "sessionId": session, "bypass": on });
        self.call(Method::PUT, "/agent/auto-mode/bypass", &[], Some(&body)).await
    }

    /// Moves a conversation to another runtime. `history` carries only the
    /// transcript; `workspace` also carries files and needs the same provider.
    pub async fn move_runtime(&self, team: &str, session: &str, runtime: &str, mode: &str) -> Result<Value, ApiError> {
        let body = json!({ "runtimeId": runtime, "mode": mode, "teamId": team });
        self.call(Method::POST, &format!("/agent/conversations/{session}/runtime"), &[("teamId", team)], Some(&body))
            .await
    }

    /// Stops the runtime's current turn; the stream closes with the runtime's
    /// own terminal frames.
    pub async fn cancel_runtime(&self, team: &str, session: &str) -> Result<Value, ApiError> {
        self.call(Method::POST, &format!("/agent/conversations/{session}/cancel-runtime"), &[("teamId", team)], None)
            .await
    }

    /// Mexerica (MEP-1981): a summary can take minutes, so only silence ends the wait; the server
    /// writes a blank every few seconds until the answer.
    /// `renew` holds the `renewal` of each session the person agreed to restart, which nothing undoes.
    pub async fn compact(&self, team: &str, session: &str, renew: &[String]) -> Result<Value, ApiError> {
        let path = format!("/agent/conversations/{session}/compact");
        if !is_safe_request_path(&path) {
            return Err(ApiError::invalid_path());
        }
        let quiet = |_| ApiError { status: 0, code: None, message: "The connection went quiet for too long.".into() };
        let request = self
            .request(Method::POST, &path)
            .query(&[("teamId", team)])
            .json(&if renew.is_empty() { serde_json::json!({}) } else { serde_json::json!({ "renew": renew }) })
            .timeout(Duration::from_secs(3600));
        let response =
            tokio::time::timeout(IDLE_TIMEOUT, request.send()).await.map_err(quiet)?.map_err(ApiError::network)?;
        let status = response.status();
        let mut bytes = response.bytes_stream();
        let mut body: Vec<u8> = Vec::new();
        while let Some(chunk) = tokio::time::timeout(IDLE_TIMEOUT, bytes.next()).await.map_err(quiet)? {
            body.extend_from_slice(&chunk.map_err(ApiError::network)?);
        }
        let text = String::from_utf8_lossy(&body);
        if !status.is_success() {
            return Err(ApiError::from_body(status, &text));
        }
        Ok(serde_json::from_str(&text).unwrap_or(Value::Null))
    }

    /// Opens `POST /agent/chat` and forwards every event to `tx` until the
    /// server closes the stream. A runtime that is still starting answers 409
    /// `runtime_not_accepting_message`; that is retried before giving up.
    pub async fn chat(&self, body: Value, tx: UnboundedSender<StreamEvent>) {
        let stream_id = body["streamId"].as_str().unwrap_or_default().to_string();
        let result = self.chat_inner(&stream_id, &body, &tx).await;
        let _ = tx.send(StreamEvent::Ended(stream_id, result.err()));
    }

    async fn chat_inner(&self, stream_id: &str, body: &Value, tx: &UnboundedSender<StreamEvent>) -> Result<(), String> {
        let team = body["teamId"].as_str().unwrap_or_default();
        let session = body["id"].as_str().unwrap_or_default();
        let mut attempt = 0;
        let response = loop {
            let response = self
                .http
                .post(format!("{}/agent/chat", self.base))
                .bearer_auth(&self.token)
                .header("accept", "text/event-stream")
                // A compressed event stream gets buffered.
                .header("accept-encoding", "identity")
                .header("x-atlas-client", CLIENT)
                .header("x-atlas-url", format!("/teams/{team}/agent/{session}"))
                .json(body)
                .send()
                .await
                .map_err(|e| ApiError::network(e).message)?;
            let status = response.status();
            if status.is_success() {
                break response;
            }
            let error = ApiError::from_body(status, &response.text().await.unwrap_or_default());
            if error.code.as_deref() == Some("runtime_not_accepting_message") && attempt < 30 {
                attempt += 1;
                let _ = tx.send(StreamEvent::Frame(
                    stream_id.to_string(),
                    json!({ "type": "phase", "phase": "Waiting for the runtime to be ready" }),
                ));
                tokio::time::sleep(Duration::from_millis(500 * attempt.min(6))).await;
                continue;
            }
            return Err(error.message);
        };

        // `NUPHOS_DEBUG_FRAMES=<file>` appends every event, for debugging.
        let mut debug = std::env::var_os("NUPHOS_DEBUG_FRAMES").and_then(|path| {
            let mut options = std::fs::OpenOptions::new();
            options.create(true).append(true);
            // It holds whole conversations, like cli.yaml holds the token.
            #[cfg(unix)]
            std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
            options.open(path).ok()
        });
        let mut bytes = response.bytes_stream();
        let mut buffer: Vec<u8> = Vec::new();
        let mut data = String::new();
        loop {
            let chunk = match tokio::time::timeout(IDLE_TIMEOUT, bytes.next()).await {
                Err(_) => return Err("The connection went quiet for too long.".into()),
                Ok(None) => break,
                Ok(Some(Err(e))) => return Err(format!("Lost the connection to Mexerica: {e}")),
                Ok(Some(Ok(chunk))) => chunk,
            };
            buffer.extend_from_slice(&chunk);
            while let Some(newline) = buffer.iter().position(|&b| b == b'\n') {
                let raw: Vec<u8> = buffer.drain(..=newline).collect();
                let line = String::from_utf8_lossy(&raw[..raw.len() - 1]);
                let line = line.strip_suffix('\r').unwrap_or(&line);
                if line.is_empty() {
                    // A blank line ends the event.
                    if !data.is_empty() && data != "[DONE]" {
                        if let Some(file) = debug.as_mut() {
                            let _ = writeln!(file, "{stream_id} {data}");
                        }
                        if let Ok(frame) = serde_json::from_str::<Value>(&data) {
                            let _ = tx.send(StreamEvent::Frame(stream_id.to_string(), frame));
                        }
                    }
                    data.clear();
                } else if let Some(value) = line.strip_prefix("data:") {
                    if !data.is_empty() {
                        data.push('\n');
                    }
                    data.push_str(value.strip_prefix(' ').unwrap_or(value));
                }
                // `: heartbeat` comments and other fields are ignored.
            }
        }
        Ok(())
    }
}

/// A request path must start with one `/` and carry no dot segments, backslashes, `?`, `#`,
/// or percent-encoded dots, slashes, or backslashes. Callers pass query parameters separately.
fn is_safe_request_path(path: &str) -> bool {
    if !path.starts_with('/') || path.starts_with("//") {
        return false;
    }
    path.split('/').all(|segment| {
        let lower = segment.to_ascii_lowercase();
        lower != "."
            && lower != ".."
            && !lower.contains("%2e")
            && !lower.contains("%2f")
            && !lower.contains("%5c")
            && !segment.contains(['\\', '?', '#'])
    })
}

/// A removal counts only on the server's 204.
fn removed_on_204(status: StatusCode, body: &str) -> Result<(), ApiError> {
    match status {
        StatusCode::NO_CONTENT => Ok(()),
        status if status.is_success() => Err(ApiError {
            status: status.as_u16(),
            code: None,
            message: "Mexerica did not confirm the removal; try again".into(),
        }),
        status => Err(ApiError::from_body(status, body)),
    }
}

#[cfg(test)]
mod voice_tests {
    use super::{is_safe_request_path, removed_on_204, StatusCode};

    #[test]
    fn request_paths_reject_dot_and_encoded_segments() {
        for good in ["/agent/plans/plan-1_2", "/agent/chat", "/a/b.c/d"] {
            assert!(is_safe_request_path(good), "{good}");
        }
        for bad in [
            "",
            "agent/plans",
            "//other/x",
            "/a/../b",
            "/a/./b",
            "/a/%2e%2e/x",
            "/a/%2E%2E",
            "/a/b%2Fc",
            "/a/b%5cc",
            "/a\\b",
            "/a/b?x=1",
            "/a/b#x",
        ] {
            assert!(!is_safe_request_path(bad), "{bad}");
        }
    }

    #[test]
    fn a_voice_key_is_removed_only_on_204() {
        assert!(removed_on_204(StatusCode::NO_CONTENT, "").is_ok());
        assert!(removed_on_204(StatusCode::OK, "<html>maintenance</html>").is_err());
        assert_eq!(removed_on_204(StatusCode::NOT_FOUND, "").unwrap_err().status, 404);
    }
}
