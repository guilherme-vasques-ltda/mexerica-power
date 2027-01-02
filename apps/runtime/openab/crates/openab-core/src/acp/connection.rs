// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
use crate::acp::pool::SessionStartError;
use crate::acp::protocol::{
    parse_config_options, parse_usage_report, ConfigOption, JsonRpcError, JsonRpcMessage,
    JsonRpcRequest, JsonRpcResponse, UsageReport,
};
use anyhow::{anyhow, Result};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin};
use tokio::sync::{mpsc, oneshot, Mutex};
use tokio::task::JoinHandle;
use tracing::{debug, error, info, trace};

#[path = "mexerica/quiet_updates.rs"]
pub(crate) mod quiet_updates;

/// Bounds both prompt-scoped and idle ACP notification buffering. When full,
/// the reader applies backpressure to the agent stdout pipe instead of growing
/// process memory without limit.
pub const ACP_NOTIFICATION_CAPACITY: usize = 1024;

/// Why an ACP request got no usable response, so callers can branch on the
/// cause instead of matching message text.
#[derive(Debug, thiserror::Error)]
pub enum AcpRequestError {
    /// The agent answered with a JSON-RPC error; its code and `data` are kept.
    #[error(transparent)]
    Agent(#[from] JsonRpcError),
    #[error("timeout waiting for {method} response")]
    Timeout { method: String },
    #[error("connection closed waiting for {method}")]
    ConnectionClosed {
        method: String,
        stderr: Option<String>,
    },
    /// The request could not be written, or its response was unusable.
    #[error(transparent)]
    Other(#[from] anyhow::Error),
}

type NotificationSender = Arc<Mutex<Option<mpsc::Sender<JsonRpcMessage>>>>;

async fn current_notification_sender(
    notify_tx: &NotificationSender,
) -> Option<mpsc::Sender<JsonRpcMessage>> {
    notify_tx.lock().await.clone()
}

/// Pick the most permissive selectable permission option from ACP options.
fn pick_best_option(options: &[Value]) -> Option<String> {
    let mut fallback: Option<&Value> = None;

    for kind in ["allow_always", "allow_once"] {
        if let Some(option) = options
            .iter()
            .find(|option| option.get("kind").and_then(|k| k.as_str()) == Some(kind))
        {
            return option
                .get("optionId")
                .and_then(|id| id.as_str())
                .map(str::to_owned);
        }
    }

    for option in options {
        let kind = option.get("kind").and_then(|k| k.as_str());
        if kind == Some("reject_once") || kind == Some("reject_always") {
            continue;
        }
        fallback = Some(option);
        break;
    }

    fallback
        .and_then(|option| option.get("optionId"))
        .and_then(|id| id.as_str())
        .map(str::to_owned)
}

/// Build a spec-compliant permission response with backward-compatible fallback.
pub fn build_permission_response(params: Option<&Value>) -> Value {
    match params
        .and_then(|p| p.get("options"))
        .and_then(|options| options.as_array())
    {
        None => json!({
            "outcome": {
                "outcome": "selected",
                "optionId": "allow_always"
            }
        }),
        Some(options) => {
            if let Some(option_id) = pick_best_option(options) {
                json!({
                    "outcome": {
                        "outcome": "selected",
                        "optionId": option_id
                    }
                })
            } else {
                json!({
                    "outcome": {
                        "outcome": "cancelled"
                    }
                })
            }
        }
    }
}

fn expand_env(val: &str) -> String {
    if val.starts_with("${") && val.ends_with('}') {
        let key = &val[2..val.len() - 1];
        std::env::var(key).unwrap_or_default()
    } else {
        val.to_string()
    }
}
use tokio::time::Instant;

/// A content block for the ACP prompt — either text or image.
#[derive(Debug, Clone)]
pub enum ContentBlock {
    Text { text: String },
    Image { media_type: String, data: String },
}

impl ContentBlock {
    pub fn to_json(&self) -> Value {
        match self {
            ContentBlock::Text { text } => json!({
                "type": "text",
                "text": text
            }),
            ContentBlock::Image { media_type, data } => json!({
                "type": "image",
                "data": data,
                "mimeType": media_type
            }),
        }
    }
}

#[derive(Default)]
struct HibernationFence {
    // Only the first Stop arms a deadline. The turn owns its lifetime.
    stop: Option<Arc<()>>,
    activity_seq: u64,
    hibernating: bool,
    pending_approvals: usize,
}

/// RAII token embedded in a queued `session/request_permission` [`JsonRpcMessage`].
/// Dropping the message anywhere — handled, rejected, cancelled mid-await, dropped
/// unread from a closed channel, or dropped with no subscriber — idempotently
/// releases its pending-approval count so session capacity can never leak.
pub(crate) struct PendingApprovalToken {
    activity: Arc<SessionActivity>,
    released: AtomicBool,
}

impl std::fmt::Debug for PendingApprovalToken {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PendingApprovalToken")
            .field("released", &self.released.load(Ordering::Relaxed))
            .finish()
    }
}

impl PendingApprovalToken {
    pub(crate) fn release(&self) {
        if !self.released.swap(true, Ordering::AcqRel) {
            self.activity.decrement_pending_approval();
        }
    }
}

impl Drop for PendingApprovalToken {
    fn drop(&mut self) {
        self.release();
    }
}

/// Lock-free view of session activity, readable without the connection mutex.
pub struct SessionActivity {
    pub execution: super::session_state::SessionState,
    connection_ended: AtomicBool,
    /// Milliseconds since process boot (monotonic) of the last observed activity.
    last_active_ms: AtomicU64,
    /// Milliseconds since process boot (monotonic) of the last autonomous reader
    /// update or permission resolution since the most recent client prompt, or 0.
    autonomous_activity_ms: AtomicU64,
    /// Active RAII `SessionGuard` leases pinning this session between
    /// `acquire_session` and prompt execution.
    active_leases: AtomicUsize,
    /// Serializes reader-loop activity arrival against proactive hibernation start.
    fence: std::sync::Mutex<HibernationFence>,
    /// True while a prompt turn is in flight (mutex likely held).
    prompt_in_flight: AtomicBool,
    /// Milliseconds since process boot when a client prompt began waiting on a
    /// human permission decision, or 0 when no wait is open.
    prompt_permission_wait_ms: AtomicU64,
    /// Milliseconds since process boot (monotonic) of the last update forwarded
    /// by the agent-initiated relay, or 0 before it forwards its first.
    ///
    /// Written only by that relay. An agent-initiated turn holds no connection
    /// mutex, never sets `prompt_in_flight`, and does not move `last_active_ms`
    /// — so without this stamp such a session is indistinguishable from an idle
    /// one, and sorts as the stalest, which makes it the pool's first pick.
    agent_relay_ms: AtomicU64,
    /// Milliseconds since process boot (monotonic) at which the agent-initiated
    /// relay started waiting for a permission decision, or 0 when it is not
    /// waiting.
    ///
    /// A permission wait is the one part of such a turn that is *supposed* to
    /// take arbitrarily long: a human is being asked. The relay is parked on
    /// that await, forwarding nothing, so `agent_relay_ms` ages out and the
    /// freshness window alone would hand the session to the eviction scan
    /// precisely while it waits — killing the turn the user is about to
    /// approve. Readers bound this themselves (see the pool's hung threshold);
    /// an open wait is not licence to pin a session forever.
    agent_permission_wait_ms: AtomicU64,
    /// Why the agent's CLI died, as the adapter announced it on stderr
    /// (see [`PROCESS_DEATH_PREFIX`]). Lets an interruption name its cause.
    process_death: std::sync::Mutex<Option<String>>,
    /// The agent's most recent stderr lines (redacted, bounded), so an internal
    /// error that carries no detail can still show what the agent last said.
    stderr_tail: std::sync::Mutex<std::collections::VecDeque<String>>,
    stderr_done: tokio::sync::Notify,
}

const STDERR_TAIL_LINES: usize = 20;
const STDERR_TAIL_BYTES: usize = 2_000;
/// One runaway line (a minified stack, a JSON dump) must not evict the whole tail.
const STDERR_LINE_CHARS: usize = 500;

/// Only lines that read like a failure are kept: that is what the person needs, and it
/// leaves out ordinary output (and the body of anything multi-line, such as a PEM key).
static ERROR_LIKE: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
    regex::Regex::new(
        r"(?i)\b(error|errno|exception|fail(s|ed|ure)?|fatal|panic(ked)?|denied|refused|forbidden|unauthori[sz]ed|timed? ?out|timeout|not found|no such|cannot|unable|invalid|abort(ed)?|killed|signal|out of memory|exit(ed)? (with )?(code|status))\b|(?-i:\bE[A-Z]{3,}\b)|^\s*at\s|Traceback|\.(rs|js|mjs|cjs|ts|py):\d+",
    )
    .expect("valid error pattern")
});

/// A line that may carry a credential is withheld whole: a partial mask can leak the
/// part it did not recognise. Named secrets, credential-shaped values and URLs with a
/// password all count.
static CREDENTIAL_LIKE: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
    regex::Regex::new(concat!(
        r"(?i)api[_-]?key|(token|key|secret|credential)s?\W{0,3}\s*[=:]|_token\b|access[_-]?token|refresh[_-]?token|id[_-]?token",
        r"|secret|passw(or)?d|passphrase|credential|authorization|\bbearer\s|\bbasic\s+[a-z0-9+/=]{8,}|cookie|private[_-]?key|-----(begin|end)",
        r"|\bsk[-_](live_|test_|proj-|ant-)?[a-z0-9]|\brk_(live|test)_|\bgh[pousr]_|\bgithub_pat_|\bglpat-|\bnpm_[a-z0-9]{20,}|\bxox[abprs]-",
        r"|\baiza[0-9a-z_-]{20,}|\b(akia|asia)[0-9a-z]{16}\b|\beyj[a-z0-9_-]{6,}\.[a-z0-9_-]{6,}\.|[a-z][a-z0-9+.-]*://[^/\s:@]+:[^/\s@]+@",
    ))
    .expect("valid credential pattern")
});

/// A long opaque run (a hash, a key) is masked in place: it never explains a failure.
static OPAQUE_RUN: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
    regex::Regex::new(r"[A-Za-z0-9+/_=-]{32,}").expect("valid opaque pattern")
});

/// The line as it may be shown, or `None` when it is not worth keeping.
fn redact_stderr_line(line: &str) -> Option<String> {
    if CREDENTIAL_LIKE.is_match(line) {
        return Some("[line withheld: it may contain a credential]".to_string());
    }
    if !ERROR_LIKE.is_match(line) {
        return None;
    }
    let line: String = if line.chars().count() > STDERR_LINE_CHARS {
        format!("{}…", line.chars().take(STDERR_LINE_CHARS).collect::<String>())
    } else {
        line.to_string()
    };
    let line = OPAQUE_RUN.replace_all(&line, |run: &regex::Captures| {
        let run = &run[0];
        let digits = run.chars().any(|c| c.is_ascii_digit());
        let letters = run.chars().any(|c| c.is_ascii_alphabetic());
        if digits && letters {
            "[redacted]".to_string()
        } else {
            run.to_string()
        }
    });
    Some(
        line.split(' ')
            .map(crate::redact::redact_session_ids)
            .collect::<Vec<_>>()
            .join(" ")
            .replace("```", "'''"),
    )
}

/// An internal error (-32603) that carries no detail gets the agent's recent
/// stderr as its `data.message`, so the person sees the likely cause, not a bare
/// "Internal error". Any other response is returned unchanged.
pub fn with_recent_stderr(mut msg: JsonRpcMessage, activity: &SessionActivity) -> JsonRpcMessage {
    let Some(err) = msg.error.as_mut() else {
        return msg;
    };
    if err.code != -32603 || err.data_message().is_some_and(|d| !d.trim().is_empty()) {
        return msg;
    }
    let Some(tail) = activity.stderr_tail() else {
        return msg;
    };
    let detail =
        format!("The agent gave no error details. Its last output on stderr:\n```\n{tail}\n```");
    match err.data.as_mut().and_then(Value::as_object_mut) {
        Some(map) => {
            map.insert("message".into(), Value::String(detail));
        }
        None => err.data = Some(json!({ "message": detail })),
    }
    msg
}

/// Stderr line prefix the Nuphos adapter patches (apps/runtime/image/process-death.mjs)
/// write once, right before exiting, with the reason their CLI died.
const PROCESS_DEATH_PREFIX: &str = "nuphos-process-death: ";

/// Mexerica (MEP-2978): why a conversation ended by `SessionPool::end_session_for_memory` stopped.
pub const ENDED_FOR_MEMORY: &str =
    "This computer ran out of memory, so this conversation was stopped. Its history is kept.";
/// The `error.data.kind` of a turn that ended that way.
pub const ENDED_FOR_MEMORY_KIND: &str = "machine_memory_full";

impl Default for SessionActivity {
    fn default() -> Self {
        Self::new()
    }
}

impl SessionActivity {
    pub fn new() -> Self {
        Self {
            execution: Default::default(),
            connection_ended: AtomicBool::new(false),
            last_active_ms: AtomicU64::new(Self::now_ms()),
            autonomous_activity_ms: AtomicU64::new(0),
            active_leases: AtomicUsize::new(0),
            fence: std::sync::Mutex::new(HibernationFence::default()),
            prompt_in_flight: AtomicBool::new(false),
            prompt_permission_wait_ms: AtomicU64::new(0),
            agent_relay_ms: AtomicU64::new(0),
            agent_permission_wait_ms: AtomicU64::new(0),
            process_death: Default::default(),
            stderr_tail: Default::default(),
            stderr_done: Default::default(),
        }
    }

    /// Subscriber replacement is not process termination. Shared with idle relays.
    pub fn connection_ended(&self) -> bool {
        self.connection_ended.load(Ordering::Acquire)
    }

    /// The adapter's own words for why its CLI died, if it said so.
    pub fn process_death(&self) -> Option<String> {
        self.process_death
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    /// Mexerica (MEP-2978): the host is about to end this agent to free memory.
    pub(crate) fn end_for_memory(&self) {
        *self.process_death.lock().unwrap_or_else(|e| e.into_inner()) =
            Some(ENDED_FOR_MEMORY.to_string());
    }

    fn note_stderr(&self, line: &str) {
        if let Some(message) = line.strip_prefix(PROCESS_DEATH_PREFIX) {
            *self.process_death.lock().unwrap_or_else(|e| e.into_inner()) =
                Some(message.to_string());
        }
        let Some(line) = redact_stderr_line(line) else {
            return;
        };
        let mut tail = self.stderr_tail.lock().unwrap_or_else(|e| e.into_inner());
        tail.push_back(line);
        while tail.len() > STDERR_TAIL_LINES
            || tail.iter().map(|l| l.len() + 1).sum::<usize>() > STDERR_TAIL_BYTES
        {
            tail.pop_front();
        }
    }

    /// The agent's recent stderr, oldest line first, or `None` when it said nothing.
    pub fn stderr_tail(&self) -> Option<String> {
        let tail = self.stderr_tail.lock().unwrap_or_else(|e| e.into_inner());
        (!tail.is_empty()).then(|| tail.iter().cloned().collect::<Vec<_>>().join("\n"))
    }

    fn clear_all_pending_approvals(&self) {
        let mut fence = self.fence.lock().unwrap_or_else(|e| e.into_inner());
        fence.pending_approvals = 0;
        self.prompt_permission_wait_ms.store(0, Ordering::Release);
        self.agent_permission_wait_ms.store(0, Ordering::Release);
    }

    fn mark_connection_ended(&self) {
        self.connection_ended.store(true, Ordering::Release);
        self.clear_all_pending_approvals();
        self.execution.set("interrupted");
    }

    /// Monotonic milliseconds since first use (process boot). SystemTime is
    /// unsuitable here: a wall-clock step (NTP, manual change) could make an
    /// active session look hours stale and trigger a false hung eviction.
    fn now_ms() -> u64 {
        use std::sync::OnceLock;
        static BOOT: OnceLock<std::time::Instant> = OnceLock::new();
        BOOT.get_or_init(std::time::Instant::now)
            .elapsed()
            .as_millis() as u64
    }

    pub fn touch(&self) {
        self.last_active_ms.store(Self::now_ms(), Ordering::Release);
    }

    /// A weak token expires when this prompt finishes, even if the next one
    /// starts immediately. Incoming frames cannot extend its deadline.
    pub(super) fn begin_stop(&self) -> Option<std::sync::Weak<()>> {
        let mut fence = self.fence.lock().unwrap_or_else(|e| e.into_inner());
        if !self.in_flight() || fence.stop.is_some() {
            return None;
        }
        Some(Arc::downgrade(fence.stop.insert(Arc::new(()))))
    }

    pub fn set_in_flight(&self, in_flight: bool) {
        if in_flight {
            // A new prompt's failure should show that prompt's output, not an earlier one's.
            self.stderr_tail
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .clear();
        }
        {
            let mut fence = self.fence.lock().unwrap_or_else(|e| e.into_inner());
            if in_flight {
                fence.activity_seq = fence.activity_seq.wrapping_add(1);
            }
            fence.stop = None;
            self.prompt_in_flight.store(in_flight, Ordering::Release);
        }
        self.execution
            .operation(if in_flight { "prompt" } else { "none" });
        if !in_flight {
            self.prompt_permission_wait_ms.store(0, Ordering::Release);
        }
    }

    /// Elapsed time since the last observed activity (saturating at zero).
    pub fn age(&self) -> std::time::Duration {
        let last = self.last_active_ms.load(Ordering::Acquire);
        std::time::Duration::from_millis(Self::now_ms().saturating_sub(last))
    }

    pub fn in_flight(&self) -> bool {
        self.prompt_in_flight.load(Ordering::Acquire)
    }

    pub fn begin_prompt_permission_wait(&self) {
        let mut fence = self.fence.lock().unwrap_or_else(|e| e.into_inner());
        fence.activity_seq = fence.activity_seq.wrapping_add(1);
        let _ = self.prompt_permission_wait_ms.compare_exchange(
            0,
            Self::now_ms().max(1),
            Ordering::AcqRel,
            Ordering::Acquire,
        );
    }

    pub fn end_prompt_permission_wait(&self) {
        let now = Self::now_ms().max(1);
        self.last_active_ms.store(now, Ordering::Release);
        self.autonomous_activity_ms.store(now, Ordering::Release);
        let mut fence = self.fence.lock().unwrap_or_else(|e| e.into_inner());
        fence.activity_seq = fence.activity_seq.wrapping_add(1);
        if fence.pending_approvals == 0 {
            self.prompt_permission_wait_ms.store(0, Ordering::Release);
        }
    }

    pub fn prompt_permission_wait_age(&self) -> Option<std::time::Duration> {
        let started = self.prompt_permission_wait_ms.load(Ordering::Acquire);

        (started != 0)
            .then(|| std::time::Duration::from_millis(Self::now_ms().saturating_sub(started)))
    }

    /// Record that the agent-initiated relay just forwarded an update.
    ///
    /// Clamped away from 0, which is the "never relayed" sentinel: `now_ms` is
    /// milliseconds since process boot, so a relay in the process's first
    /// millisecond would otherwise stamp itself as never having run and hand
    /// the session straight back to the eviction scan.
    pub fn mark_agent_relay(&self) {
        let now = Self::now_ms().max(1);
        self.agent_relay_ms.store(now, Ordering::Release);
        self.autonomous_activity_ms.store(now, Ordering::Release);
        let mut fence = self.fence.lock().unwrap_or_else(|e| e.into_inner());
        fence.activity_seq = fence.activity_seq.wrapping_add(1);
    }

    /// Elapsed time since the relay last forwarded an update, or `None` when it
    /// never has (an ordinary session that only ever served client prompts).
    pub fn agent_relay_age(&self) -> Option<std::time::Duration> {
        let last = self.agent_relay_ms.load(Ordering::Acquire);

        (last != 0).then(|| std::time::Duration::from_millis(Self::now_ms().saturating_sub(last)))
    }

    /// Record that the agent-initiated relay has started waiting for a
    /// permission decision. Idempotent: a re-entry keeps the original start, so
    /// the age readers see is the age of the wait, not of the last call.
    pub fn begin_agent_permission_wait(&self) {
        let mut fence = self.fence.lock().unwrap_or_else(|e| e.into_inner());
        fence.activity_seq = fence.activity_seq.wrapping_add(1);
        let _ = self.agent_permission_wait_ms.compare_exchange(
            0,
            Self::now_ms().max(1),
            Ordering::AcqRel,
            Ordering::Acquire,
        );
    }

    /// Record that the decision arrived (or the request failed): no wait is open.
    pub fn end_agent_permission_wait(&self) {
        let now = Self::now_ms().max(1);
        self.last_active_ms.store(now, Ordering::Release);
        self.autonomous_activity_ms.store(now, Ordering::Release);
        let mut fence = self.fence.lock().unwrap_or_else(|e| e.into_inner());
        fence.activity_seq = fence.activity_seq.wrapping_add(1);
        if fence.pending_approvals == 0 {
            self.agent_permission_wait_ms.store(0, Ordering::Release);
        }
    }

    /// Decrement the reader-tracked pending approval counter when a
    /// [`PendingApprovalToken`] is released or dropped. Clears permission wait
    /// stamps once no queued/open approvals remain.
    fn decrement_pending_approval(&self) {
        let mut fence = self.fence.lock().unwrap_or_else(|e| e.into_inner());
        fence.pending_approvals = fence.pending_approvals.saturating_sub(1);
        if fence.pending_approvals == 0 {
            self.prompt_permission_wait_ms.store(0, Ordering::Release);
            self.agent_permission_wait_ms.store(0, Ordering::Release);
        }
    }

    /// Whether any permission/approval request is currently open (prompt-scoped,
    /// agent-initiated, or just received by the reader loop before relay pickup).
    pub fn has_pending_approval(&self) -> bool {
        let pending = self
            .fence
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .pending_approvals;
        pending > 0
            || self.prompt_permission_wait_age().is_some()
            || self.agent_permission_wait_age().is_some()
    }

    /// Elapsed time since the last autonomous update or permission resolution
    /// after the most recent client prompt, or `None` if none has occurred.
    pub fn autonomous_activity_age(&self) -> Option<std::time::Duration> {
        let last = self.autonomous_activity_ms.load(Ordering::Acquire);
        (last != 0).then(|| std::time::Duration::from_millis(Self::now_ms().saturating_sub(last)))
    }

    pub(crate) fn clear_autonomous_activity(&self) {
        self.autonomous_activity_ms.store(0, Ordering::Release);
    }

    /// The session just opened: the earlier messages an agent repeats while it loads one are no
    /// turn of its own.
    fn session_opened(&self) {
        self.agent_relay_ms.store(0, Ordering::Release);
        self.clear_autonomous_activity();
        self.execution.initialized();
    }

    pub(crate) fn acquire_lease(&self) {
        self.active_leases.fetch_add(1, Ordering::AcqRel);
        let mut fence = self.fence.lock().unwrap_or_else(|e| e.into_inner());
        fence.activity_seq = fence.activity_seq.wrapping_add(1);
    }

    pub(crate) fn release_lease(&self) {
        let _ = self
            .active_leases
            .try_update(Ordering::AcqRel, Ordering::Acquire, |n| {
                Some(n.saturating_sub(1))
            });
    }

    pub fn has_active_lease(&self) -> bool {
        self.active_leases.load(Ordering::Acquire) > 0
    }

    pub(crate) fn active_lease_count(&self) -> usize {
        self.active_leases.load(Ordering::Acquire)
    }

    pub(crate) fn activity_seq(&self) -> u64 {
        self.fence
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .activity_seq
    }

    /// Record an incoming frame in the ACP reader loop, ordered atomically
    /// against [`Self::try_begin_hibernation`]. For `session/request_permission`
    /// frames, embeds a [`PendingApprovalToken`] in `msg` so any drop/cancel
    /// path automatically releases the approval count. Returns `false` if
    /// proactive hibernation already claimed the connection before this frame arrived.
    pub(crate) fn note_reader_message(self: &Arc<Self>, msg: &mut JsonRpcMessage) -> bool {
        let mut fence = self.fence.lock().unwrap_or_else(|e| e.into_inner());
        if fence.hibernating {
            return false;
        }
        fence.activity_seq = fence.activity_seq.wrapping_add(1);
        let now = Self::now_ms().max(1);
        self.last_active_ms.store(now, Ordering::Release);
        if msg.method.as_deref() == Some("session/request_permission") && msg.id.is_some() {
            fence.pending_approvals += 1;
            msg.approval_token = Some(PendingApprovalToken {
                activity: Arc::clone(self),
                released: AtomicBool::new(false),
            });
            if self.in_flight() {
                let _ = self.prompt_permission_wait_ms.compare_exchange(
                    0,
                    now,
                    Ordering::AcqRel,
                    Ordering::Acquire,
                );
            } else {
                self.autonomous_activity_ms.store(now, Ordering::Release);
                let _ = self.agent_permission_wait_ms.compare_exchange(
                    0,
                    now,
                    Ordering::AcqRel,
                    Ordering::Acquire,
                );
            }
        } else if quiet_updates::is_quiet_update(msg) {
            // Not a turn of the agent's own.
        } else if msg.method.as_deref() == Some("session/update") && !self.in_flight() {
            self.agent_relay_ms.store(now, Ordering::Release);
            self.autonomous_activity_ms.store(now, Ordering::Release);
        } else if msg.method.is_some() && !self.in_flight() {
            self.autonomous_activity_ms.store(now, Ordering::Release);
        }
        true
    }

    /// Atomically claim this session for proactive hibernation if and only if
    /// no reader activity, pending approval, active lease, in-flight turn,
    /// autonomous relay, or background execution state intervened since
    /// `expected_seq`.
    pub(crate) fn try_begin_hibernation(
        &self,
        expected_seq: u64,
        relay_grace: std::time::Duration,
    ) -> bool {
        let mut fence = self.fence.lock().unwrap_or_else(|e| e.into_inner());
        if fence.hibernating
            || fence.activity_seq != expected_seq
            || fence.pending_approvals > 0
            || self.in_flight()
            || self.prompt_permission_wait_age().is_some()
            || self.agent_permission_wait_age().is_some()
            || self.has_active_lease()
            || self
                .agent_relay_age()
                .is_some_and(|age| super::pool::relay_is_streaming(age, relay_grace))
            || !self.execution.idle_for_reclaim()
        {
            return false;
        }
        fence.hibernating = true;
        true
    }

    /// How long the open permission wait has lasted, or `None` when the relay
    /// is not waiting on one.
    pub fn agent_permission_wait_age(&self) -> Option<std::time::Duration> {
        let started = self.agent_permission_wait_ms.load(Ordering::Acquire);

        (started != 0)
            .then(|| std::time::Duration::from_millis(Self::now_ms().saturating_sub(started)))
    }

    #[cfg(test)]
    pub(crate) fn set_last_active_ms(&self, ms: u64) {
        self.last_active_ms.store(ms, Ordering::Release);
    }

    /// Collapse the phase-timing accessors above into one "what is this session
    /// doing, and for how long" summary, for diagnosing a stalled session without
    /// grepping logs. Precedence when more than one could apply: an open
    /// permission wait explains a silent turn best, so it wins over
    /// `prompt_in_flight`/`agent_relay`, which in turn win over `idle`.
    pub fn wait_phase(&self) -> Value {
        let relay_grace = std::time::Duration::from_secs(super::pool::AGENT_RELAY_GRACE_SECS);
        let (phase, elapsed) = if let Some(age) = self.prompt_permission_wait_age() {
            ("prompt_permission_wait", age)
        } else if let Some(age) = self.agent_permission_wait_age() {
            ("agent_permission_wait", age)
        } else if self.in_flight() {
            ("prompt_in_flight", self.age())
        } else if let Some(age) = self
            .agent_relay_age()
            .filter(|age| super::pool::relay_is_streaming(*age, relay_grace))
        {
            ("agent_relay", age)
        } else {
            ("idle", self.age())
        };
        json!({"phase": phase, "phaseElapsedMs": elapsed.as_millis() as u64})
    }
}

#[derive(Clone)]
pub struct PermissionResponder {
    stdin: Arc<Mutex<ChildStdin>>,
}

impl PermissionResponder {
    pub async fn respond(&self, request_id: Value, outcome: Value) -> Result<()> {
        let reply = JsonRpcResponse::new(request_id, outcome);
        let data = serde_json::to_string(&reply)?;
        let mut stdin = self.stdin.lock().await;
        stdin.write_all(format!("{data}\n").as_bytes()).await?;
        stdin.flush().await?;
        Ok(())
    }
}

pub struct AcpConnection {
    _proc: Child,
    /// PID of the direct child, used as the process group ID for cleanup.
    child_pgid: Option<i32>,
    /// Shared, idempotent process-tree teardown handle (Windows Job Object or
    /// Unix process group) shared with `SessionPool` so concurrent `Drop` and
    /// pool teardown always confirm exit against the exact same handle.
    teardown: ProcessTeardownHandle,
    stdin: Arc<Mutex<ChildStdin>>,
    next_id: Arc<AtomicU64>,
    pending: Arc<Mutex<HashMap<u64, oneshot::Sender<JsonRpcMessage>>>>,
    notify_tx: NotificationSender,
    /// Session-scoped subscriber for agent-initiated turns, kept apart from
    /// `notify_tx` so it survives a turn that never calls `prompt_done`.
    /// Installed by `prompt_done`; read by the reader loop as a fallback.
    idle_notify_tx: NotificationSender,
    pub acp_session_id: Option<String>,
    /// The MCP servers this agent's session was opened with. The agent reads
    /// their tool lists only then, so a later declaration needs a new process.
    pub mcp_servers: Vec<serde_json::Value>,
    /// Its env as it opened, without the credentials refreshed through files on every prompt.
    pub stable_env: Option<serde_json::Value>,
    pub supports_load_session: bool,
    /// The agent also offers `session/resume`: the same restore without replaying
    /// the history, which nobody here reads.
    supports_resume_session: bool,
    supports_steering: bool,
    /// Agent name from `initialize` (`agentInfo.name`), e.g. "Kiro CLI Agent".
    /// Used to gate agent-specific extension methods.
    pub agent_name: String,
    pub config_options: Vec<ConfigOption>,
    pub last_active: Instant,
    pub activity: Arc<SessionActivity>,
    pub session_reset: bool,
    /// Mexerica: the marker the next prompt's agent keeps until it begins something.
    pub unstarted_marker: Option<std::path::PathBuf>,
    _reader_handle: JoinHandle<()>,
    _stderr_handle: Option<JoinHandle<()>>,
    /// The pool must not route to this connection again, even if the reader has not
    /// observed the agent's exit yet. Set with [`AcpConnection::retire`] when a killed
    /// process outlives the grace the caller gave it.
    retired: bool,
    /// Revokes this session's facade token when the connection is dropped, on any evict path.
    /// Held only for its `Drop` side effect (never read).
    #[allow(dead_code)]
    facade_token_guard: Option<tokio_util::sync::DropGuard>,
}

/// Build the final set of env vars for the agent subprocess.
/// `explicit` ([agent].env) takes precedence over `inherit` ([agent].inherit_env).
/// Returns (merged env map, list of keys that were inherited from the process).
fn build_agent_env(
    explicit: &std::collections::HashMap<String, String>,
    inherit_keys: &[String],
) -> (std::collections::HashMap<String, String>, Vec<String>) {
    let mut result: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    let mut inherited: Vec<String> = Vec::new();

    for (k, v) in explicit {
        result.insert(k.clone(), expand_env(v));
    }

    for key in inherit_keys {
        if !result.contains_key(key) {
            if let Ok(v) = std::env::var(key) {
                result.insert(key.clone(), v);
                inherited.push(key.clone());
            }
        }
    }

    (result, inherited)
}

/// Reader loop body: reads JSON-RPC messages from `reader`, resolves pending
/// responses, and forwards agent-initiated requests, notifications, and stale
/// id-bearing messages to the active subscriber. The subscriber owns policy:
/// legacy chat surfaces auto-approve permissions, while opted-in ACP clients
/// can relay the request to their user before responding.
///
/// `stdin` answers the agent's own requests nothing past here would; tests that
/// don't need that pass `None`.
pub(crate) async fn run_reader_loop_with_state<R>(
    reader: R,
    pending: Arc<Mutex<HashMap<u64, oneshot::Sender<JsonRpcMessage>>>>,
    notify_tx: NotificationSender,
    idle_notify_tx: NotificationSender,
    execution: Option<Arc<SessionActivity>>,
    stdin: Option<Arc<Mutex<ChildStdin>>>,
) where
    R: AsyncRead + Unpin + Send + 'static,
{
    let mut reader = BufReader::new(reader);
    let mut line = String::new();
    loop {
        line.clear();
        match reader.read_line(&mut line).await {
            Ok(0) => break, // EOF
            Ok(_) => {}
            Err(e) => {
                error!("reader error: {e}");
                break;
            }
        }
        let mut msg: JsonRpcMessage = match serde_json::from_str(line.trim()) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if let Some(activity) = &execution {
            if !activity.note_reader_message(&mut msg) {
                break;
            }
            activity.execution.observe_and_stamp(msg.params.as_mut());
        }
        // Frames carry credentials and tool output; log only their routing.
        debug!(id = ?msg.id, method = msg.method.as_deref().unwrap_or(""), "acp_recv");

        // Response (has id, no method) → resolve pending AND forward to
        // subscriber. An id-bearing message WITH a method is a request FROM
        // the agent (e.g. session/request_permission); its id lives in the
        // agent's own JSON-RPC namespace and must never be matched against
        // our pending map — on a numeric collision the request would be
        // swallowed as the prompt's response, ending the turn with
        // "(no response)" and leaving the agent blocked forever on an answer
        // that never comes.
        if msg.method.is_none() {
            if let Some(id) = msg.id.as_ref().and_then(Value::as_u64) {
                let mut map = pending.lock().await;
                if let Some(tx) = map.remove(&id) {
                    // Forward to subscriber so they see the completion
                    if let Some(ntx) = current_notification_sender(&notify_tx).await {
                        // Clone the essential fields for the subscriber
                        let _ = ntx
                            .send(JsonRpcMessage {
                                id: Some(id.into()),
                                method: None,
                                result: msg.result.clone(),
                                error: msg.error.clone(),
                                params: None,
                                approval_token: None,
                            })
                            .await;
                    }
                    let _ = tx.send(msg);
                    continue;
                }
                // Stale id (#732): pending was already abandoned. Falls through
                // to subscriber forwarding; the adapter recv loop filters by
                // request_id so it can't leak into the next prompt.
                trace!(request_id = id, "stale id-bearing message after abandon");
            }
        }

        // Of the agent's own requests only `session/request_permission` has an answerer
        // past this point. Any other one (Antigravity's `elicitation/create`) would be
        // dropped there, leaving the agent to wait out the inactivity timeout in silence.
        // Refused at once, the agent carries on without it.
        if let (Some(id), Some(method), Some(stdin)) =
            (msg.id.clone(), msg.method.as_deref(), stdin.clone())
        {
            if method != "session/request_permission" {
                let refusal = json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "error": {"code": -32601, "message": format!("Method not found: {method}")},
                });
                tokio::spawn(async move { write_to_stdin(&stdin, &refusal.to_string()).await });
                continue;
            }
        }

        // Notification → forward to the turn's subscriber, and fall back to the
        // session-scoped idle subscriber when that turn is gone.
        //
        // `session_prompt` points `notify_tx` at the running turn and only
        // `prompt_done` hands the session back to the idle subscriber, so a turn
        // that never reaches it — its task dropped mid-flight, or an early
        // return before the recv loop — leaves `notify_tx` holding a sender
        // whose receiver died with that turn's stack frame. Every later
        // agent-initiated turn (a Claude Code background task reporting back, a
        // ScheduleWakeup firing) was then dropped here until the next client
        // prompt: the background listener was reclaimed along with the turn.
        // A closed channel returns the unsent message, so the fallback costs
        // nothing on the hot path and never duplicates a delivery.
        let msg = match current_notification_sender(&notify_tx).await {
            Some(tx) => match tx.send(msg).await {
                Ok(()) => continue,
                Err(unsent) => unsent.0,
            },
            None => msg,
        };
        if let Some(tx) = current_notification_sender(&idle_notify_tx).await {
            let _ = tx.send(msg).await;
        }
        // If neither subscriber accepted `msg` (or if a subscriber later drops
        // its receiver before reading `msg`), the embedded `PendingApprovalToken`
        // drops with `msg` and idempotently decrements the approval count.
    }

    if let Some(activity) = &execution {
        activity.mark_connection_ended();
    }
    // Connection closed — resolve all pending with error
    let mut map = pending.lock().await;
    for (_, tx) in map.drain() {
        let _ = tx.send(JsonRpcMessage {
            id: None,
            method: None,
            result: None,
            error: Some(crate::acp::protocol::JsonRpcError {
                code: -1,
                message: "connection closed".into(),
                data: None,
            }),
            params: None,
            approval_token: None,
        });
    }
    // Close the notify channels so rx.recv() returns None
    *notify_tx.lock().await = None;
    *idle_notify_tx.lock().await = None;
}

/// Bounded raw write to an agent's stdin, mirroring [`AcpConnection::send_raw`].
/// Standalone because the reader loop owns only an `Arc` clone of the stdin.
async fn write_to_stdin(stdin: &Arc<Mutex<ChildStdin>>, data: &str) -> Result<()> {
    tokio::time::timeout(std::time::Duration::from_secs(10), async {
        let mut w = stdin.lock().await;
        w.write_all(data.as_bytes()).await?;
        w.write_all(b"\n").await?;
        w.flush().await?;
        Ok::<(), anyhow::Error>(())
    })
    .await
    .map_err(|_| anyhow!("stdin write timeout"))??;
    Ok(())
}

/// Build a `Command` with the security baseline for the agent process: its own
/// process group for tree-wide kill, a cleared environment, and the minimal
/// HOME/PATH/user vars a subprocess needs to function. Callers layer stdio and
/// any additional env on top.
pub(crate) fn baseline_command(
    command: &str,
    args: &[String],
    working_dir: &str,
) -> tokio::process::Command {
    let mut cmd = tokio::process::Command::new(command);
    cmd.args(args).current_dir(working_dir);
    // Create a new process group so we can kill the entire tree.
    // SAFETY: setpgid is async-signal-safe (POSIX.1-2008) and called
    // before exec. Return value checked — failure means the child won't
    // have its own process group, so kill(-pgid) would be unsafe.
    //
    // Its own group also means it no longer dies with openab's, so on Linux the
    // kernel SIGKILLs it when openab dies, even by SIGKILL or the OOM killer.
    // The signal is tied to the spawning thread; agents are spawned from tokio
    // workers, which live as long as openab. prctl and getppid are
    // async-signal-safe; the getppid check covers openab dying before prctl.
    #[cfg(target_os = "linux")]
    let parent = std::process::id() as libc::pid_t;
    #[cfg(unix)]
    unsafe {
        cmd.pre_exec(move || {
            if libc::setpgid(0, 0) != 0 {
                return Err(std::io::Error::last_os_error());
            }
            #[cfg(target_os = "linux")]
            {
                if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL) != 0 {
                    return Err(std::io::Error::last_os_error());
                }
                if libc::getppid() != parent {
                    return Err(std::io::Error::from_raw_os_error(libc::ESRCH));
                }
            }
            Ok(())
        });
    }
    #[cfg(windows)]
    {
        cmd.creation_flags(windows_job::CREATE_NEW_PROCESS_GROUP);
    }
    // Clear inherited env to prevent credential leakage (e.g. DISCORD_BOT_TOKEN).
    // Only explicit values + essential baseline vars are passed through.
    cmd.env_clear();
    // Preserve the real HOME so agents can find OAuth/auth files
    // (~/.codex, ~/.claude, ~/.config/gh, etc.). working_dir is already set via
    // current_dir() above and is not necessarily the user's home directory.
    cmd.env(
        "HOME",
        std::env::var("HOME").unwrap_or_else(|_| working_dir.into()),
    );
    cmd.env(
        "PATH",
        std::env::var("PATH").unwrap_or_else(|_| "/usr/local/bin:/usr/bin:/bin".into()),
    );
    #[cfg(unix)]
    {
        cmd.env(
            "USER",
            std::env::var("USER").unwrap_or_else(|_| "agent".into()),
        );
    }
    #[cfg(windows)]
    {
        // Windows requires SystemRoot for DLL loading and basic OS functionality.
        // USERPROFILE is the Windows equivalent of HOME.
        cmd.env(
            "USERPROFILE",
            std::env::var("USERPROFILE").unwrap_or_else(|_| working_dir.into()),
        );
        cmd.env(
            "USERNAME",
            std::env::var("USERNAME").unwrap_or_else(|_| "agent".into()),
        );
        if let Ok(v) = std::env::var("SystemRoot") {
            cmd.env("SystemRoot", v);
        }
        if let Ok(v) = std::env::var("SystemDrive") {
            cmd.env("SystemDrive", v);
        }
    }
    cmd
}

/// Agent groups signalled and not yet gone. openab waits for them before it exits: an agent
/// still stopping keeps writing into its home, which the host deletes once openab is gone (#5383).
static STOPPING: std::sync::Mutex<Vec<std::thread::JoinHandle<()>>> =
    std::sync::Mutex::new(Vec::new());

fn track_stopping_thread(stopping: std::thread::JoinHandle<()>) {
    let mut all = STOPPING.lock().unwrap_or_else(|e| e.into_inner());
    all.retain(|handle| !handle.is_finished());
    all.push(stopping);
}

/// Interpret a fallback Windows `taskkill /T /F /PID` exit code together with a
/// live process probe (`process_still_alive`) when no Job Object is attached.
///
/// Only exit code `0` with `!process_still_alive` confirms tree termination.
/// Exit code `128` ("process not found") fails closed because without a Job
/// Object, absence of the root PID does not prove descendants have exited.
#[cfg(any(windows, test))]
fn windows_taskkill_confirmed_gone(exit_code: Option<i32>, process_still_alive: bool) -> bool {
    exit_code == Some(0) && !process_still_alive
}

#[cfg(any(windows, test))]
fn validate_resume_thread_count(
    prev_suspend_count: u32,
    os_error: impl FnOnce() -> std::io::Error,
) -> std::io::Result<()> {
    if prev_suspend_count == u32::MAX {
        return Err(os_error());
    }
    if prev_suspend_count != 1 {
        return Err(std::io::Error::other(format!(
            "unexpected ResumeThread previous suspend count {prev_suspend_count} (expected 1)"
        )));
    }
    Ok(())
}

/// Fail-closed coordinator for Windows suspended spawn: bind the suspended
/// child to its Job Object BEFORE resuming its primary thread. If attaching the
/// Job Object fails, `resume` is never called and the caller tears down the
/// still-suspended child. If resuming fails, the attached Job Object is
/// returned alongside the error so the caller can terminate the job and child.
#[cfg(any(windows, test))]
fn try_attach_job_and_resume<J>(
    attach: impl FnOnce() -> std::io::Result<J>,
    resume: impl FnOnce() -> std::io::Result<()>,
) -> Result<J, (Option<J>, std::io::Error)> {
    let job = attach().map_err(|err| (None, err))?;
    if let Err(err) = resume() {
        return Err((Some(job), err));
    }
    Ok(job)
}

#[cfg(windows)]
mod windows_job {
    use std::ffi::c_void;
    use std::ptr::NonNull;

    pub(crate) const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
    pub(crate) const CREATE_SUSPENDED: u32 = 0x0000_0004;
    pub(crate) const SPAWN_CREATION_FLAGS: u32 = CREATE_NEW_PROCESS_GROUP | CREATE_SUSPENDED;

    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x0000_2000;
    const JOB_OBJECT_BASIC_ACCOUNTING_INFORMATION: u32 = 1;
    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION: u32 = 9;
    const TH32CS_SNAPTHREAD: u32 = 0x0000_0004;
    const THREAD_SUSPEND_RESUME: u32 = 0x0002;
    const ERROR_BAD_LENGTH: i32 = 24;
    const INVALID_HANDLE_VALUE: *mut c_void = std::ptr::without_provenance_mut(usize::MAX);

    #[repr(C)]
    struct JobObjectBasicAccountingInformation {
        total_user_time: i64,
        total_kernel_time: i64,
        this_period_total_user_time: i64,
        this_period_total_kernel_time: i64,
        total_page_fault_count: u32,
        total_processes: u32,
        active_processes: u32,
        total_terminated_processes: u32,
    }

    #[repr(C)]
    struct JobObjectBasicLimitInformation {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: u32,
        minimum_working_set_size: usize,
        maximum_working_set_size: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }

    #[repr(C)]
    struct IoCounters {
        read_operation_count: u64,
        write_operation_count: u64,
        other_operation_count: u64,
        read_transfer_count: u64,
        write_transfer_count: u64,
        other_transfer_count: u64,
    }

    #[repr(C)]
    struct JobObjectExtendedLimitInformation {
        basic_limit_information: JobObjectBasicLimitInformation,
        io_info: IoCounters,
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory_used: usize,
        peak_job_memory_used: usize,
    }

    #[repr(C)]
    struct ThreadEntry32 {
        dw_size: u32,
        cnt_usage: u32,
        th32_thread_id: u32,
        th32_owner_process_id: u32,
        tp_base_pri: i32,
        tp_delta_pri: i32,
        dw_flags: u32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateJobObjectW(lp_job_attributes: *mut c_void, lp_name: *const u16) -> *mut c_void;
        fn SetInformationJobObject(
            h_job: *mut c_void,
            job_object_information_class: u32,
            lp_job_object_information: *const c_void,
            cb_job_object_information_length: u32,
        ) -> i32;
        fn AssignProcessToJobObject(h_job: *mut c_void, h_process: *mut c_void) -> i32;
        fn TerminateJobObject(h_job: *mut c_void, u_exit_code: u32) -> i32;
        fn QueryInformationJobObject(
            h_job: *mut c_void,
            job_object_information_class: u32,
            lp_job_object_information: *mut c_void,
            cb_job_object_information_length: u32,
            lp_return_length: *mut u32,
        ) -> i32;
        fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> *mut c_void;
        fn Thread32First(h_snapshot: *mut c_void, lpte: *mut ThreadEntry32) -> i32;
        fn Thread32Next(h_snapshot: *mut c_void, lpte: *mut ThreadEntry32) -> i32;
        fn OpenThread(
            dw_desired_access: u32,
            b_inherit_handle: i32,
            dw_thread_id: u32,
        ) -> *mut c_void;
        fn ResumeThread(h_thread: *mut c_void) -> u32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    struct AutoHandle(*mut c_void);

    impl Drop for AutoHandle {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }

    fn snapshot_threads() -> std::io::Result<AutoHandle> {
        for attempt in 0..3 {
            let raw = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0) };
            if !raw.is_null() && raw != INVALID_HANDLE_VALUE {
                return Ok(AutoHandle(raw));
            }
            let err = std::io::Error::last_os_error();
            if err.raw_os_error() == Some(ERROR_BAD_LENGTH) && attempt < 2 {
                continue;
            }
            return Err(err);
        }
        Err(std::io::Error::other(
            "failed to snapshot Windows threads for suspended child",
        ))
    }

    /// Resume the suspended primary thread of a process spawned with
    /// `CREATE_SUSPENDED` after `AssignProcessToJobObject` has bound it.
    pub(crate) fn resume_process_threads(pid: u32) -> std::io::Result<()> {
        let snap = snapshot_threads()?;
        let mut entry: ThreadEntry32 = unsafe { std::mem::zeroed() };
        entry.dw_size = std::mem::size_of::<ThreadEntry32>() as u32;
        if unsafe { Thread32First(snap.0, &mut entry) } == 0 {
            return Err(std::io::Error::last_os_error());
        }
        let mut resumed = 0usize;
        loop {
            if entry.dw_size >= 16 && entry.th32_owner_process_id == pid {
                let raw_thread =
                    unsafe { OpenThread(THREAD_SUSPEND_RESUME, 0, entry.th32_thread_id) };
                if raw_thread.is_null() {
                    return Err(std::io::Error::last_os_error());
                }
                let thread = AutoHandle(raw_thread);
                let prev_suspend_count = unsafe { ResumeThread(thread.0) };
                super::validate_resume_thread_count(
                    prev_suspend_count,
                    std::io::Error::last_os_error,
                )?;
                resumed += 1;
            }
            entry.dw_size = std::mem::size_of::<ThreadEntry32>() as u32;
            if unsafe { Thread32Next(snap.0, &mut entry) } == 0 {
                break;
            }
        }
        if resumed == 0 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::NotFound,
                format!("no suspended primary thread found for pid {pid}"),
            ));
        }
        Ok(())
    }

    pub(crate) struct JobHandle(NonNull<c_void>);

    // SAFETY: Win32 Job Object HANDLEs are kernel handles safe to transfer across threads.
    unsafe impl Send for JobHandle {}
    unsafe impl Sync for JobHandle {}

    impl JobHandle {
        pub(crate) fn assign_process(process_handle: *mut c_void) -> std::io::Result<Self> {
            let raw = unsafe { CreateJobObjectW(std::ptr::null_mut(), std::ptr::null()) };
            let Some(job) = NonNull::new(raw) else {
                return Err(std::io::Error::last_os_error());
            };
            let mut info: JobObjectExtendedLimitInformation = unsafe { std::mem::zeroed() };
            info.basic_limit_information.limit_flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let configured = unsafe {
                SetInformationJobObject(
                    job.as_ptr(),
                    JOB_OBJECT_EXTENDED_LIMIT_INFORMATION,
                    (&info as *const JobObjectExtendedLimitInformation).cast::<c_void>(),
                    std::mem::size_of::<JobObjectExtendedLimitInformation>() as u32,
                )
            };
            if configured == 0 {
                let err = std::io::Error::last_os_error();
                unsafe {
                    CloseHandle(job.as_ptr());
                }
                return Err(err);
            }
            let assigned = unsafe { AssignProcessToJobObject(job.as_ptr(), process_handle) };
            if assigned == 0 {
                let err = std::io::Error::last_os_error();
                unsafe {
                    CloseHandle(job.as_ptr());
                }
                return Err(err);
            }
            Ok(Self(job))
        }

        fn active_processes(&self) -> Option<u32> {
            let mut info: JobObjectBasicAccountingInformation = unsafe { std::mem::zeroed() };
            let ok = unsafe {
                QueryInformationJobObject(
                    self.0.as_ptr(),
                    JOB_OBJECT_BASIC_ACCOUNTING_INFORMATION,
                    (&mut info as *mut JobObjectBasicAccountingInformation).cast::<c_void>(),
                    std::mem::size_of::<JobObjectBasicAccountingInformation>() as u32,
                    std::ptr::null_mut(),
                )
            };
            (ok != 0).then_some(info.active_processes)
        }

        /// Terminate every process in the job (leader + all descendants) and poll
        /// until `active_processes == 0` within `limit`.
        pub(crate) fn terminate_and_wait(&self, limit: std::time::Duration) -> bool {
            let terminated = unsafe { TerminateJobObject(self.0.as_ptr(), 1) } != 0;
            if !terminated && self.active_processes() != Some(0) {
                return false;
            }
            let deadline = std::time::Instant::now() + limit;
            loop {
                if self.active_processes() == Some(0) {
                    return true;
                }
                if std::time::Instant::now() >= deadline {
                    return false;
                }
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
        }
    }

    impl Drop for JobHandle {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0.as_ptr());
            }
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum TeardownPhase {
    Idle,
    InProgress,
    Finished(bool),
}

enum TeardownBackend {
    Os {
        pgid: Option<i32>,
        #[cfg(windows)]
        job: Option<windows_job::JobHandle>,
    },
    #[cfg(test)]
    Mock {
        run: Arc<dyn Fn() -> bool + Send + Sync>,
    },
}

struct ProcessTeardownInner {
    backend: TeardownBackend,
    state: std::sync::Mutex<TeardownPhase>,
    condvar: std::sync::Condvar,
}

impl ProcessTeardownInner {
    fn finish(&self, exited: bool) {
        let mut phase = self.state.lock().unwrap_or_else(|e| e.into_inner());
        *phase = TeardownPhase::Finished(exited);
        self.condvar.notify_all();
    }

    fn run_terminate_and_wait(&self) -> bool {
        match &self.backend {
            TeardownBackend::Os {
                pgid,
                #[cfg(windows)]
                job,
            } => {
                #[cfg(windows)]
                if let Some(job) = job {
                    return job.terminate_and_wait(std::time::Duration::from_millis(3000));
                }
                match (*pgid).filter(|p| *p > 0) {
                    Some(pgid) => {
                        #[cfg(unix)]
                        {
                            kill_process_group_blocking(pgid)
                        }
                        #[cfg(windows)]
                        {
                            run_windows_taskkill(pgid)
                        }
                    }
                    None => true,
                }
            }
            #[cfg(test)]
            TeardownBackend::Mock { run } => run(),
        }
    }
}

struct TeardownInProgressGuard<'a> {
    inner: &'a ProcessTeardownInner,
    completed: bool,
}

impl<'a> TeardownInProgressGuard<'a> {
    fn new(inner: &'a ProcessTeardownInner) -> Self {
        Self {
            inner,
            completed: false,
        }
    }

    fn finish(mut self, exited: bool) {
        self.completed = true;
        self.inner.finish(exited);
    }
}

impl Drop for TeardownInProgressGuard<'_> {
    fn drop(&mut self) {
        if !self.completed {
            self.inner.finish(false);
        }
    }
}

/// Shared, idempotent process-tree teardown handle for an [`AcpConnection`].
///
/// Stored both on `AcpConnection` and lock-free in `SessionPool` so that even
/// when a concurrent `Arc<Mutex<AcpConnection>>` clone prevents `Arc::try_unwrap`,
/// `Drop` and the pool waiter coordinate on the exact same Windows Job Object
/// (or Unix process group) and observe the same tree-exit confirmation.
#[derive(Clone)]
pub(crate) struct ProcessTeardownHandle {
    inner: Arc<ProcessTeardownInner>,
}

impl ProcessTeardownHandle {
    #[cfg(not(windows))]
    fn new_unix(pgid: Option<i32>) -> Self {
        Self {
            inner: Arc::new(ProcessTeardownInner {
                backend: TeardownBackend::Os { pgid },
                state: std::sync::Mutex::new(TeardownPhase::Idle),
                condvar: std::sync::Condvar::new(),
            }),
        }
    }

    #[cfg(windows)]
    fn new_windows(pgid: Option<i32>, job: Option<windows_job::JobHandle>) -> Self {
        Self {
            inner: Arc::new(ProcessTeardownInner {
                backend: TeardownBackend::Os { pgid, job },
                state: std::sync::Mutex::new(TeardownPhase::Idle),
                condvar: std::sync::Condvar::new(),
            }),
        }
    }

    #[cfg(test)]
    pub(crate) fn mock(run: impl Fn() -> bool + Send + Sync + 'static) -> Self {
        Self {
            inner: Arc::new(ProcessTeardownInner {
                backend: TeardownBackend::Mock { run: Arc::new(run) },
                state: std::sync::Mutex::new(TeardownPhase::Idle),
                condvar: std::sync::Condvar::new(),
            }),
        }
    }

    #[cfg(windows)]
    fn has_process_target(&self) -> bool {
        match &self.inner.backend {
            TeardownBackend::Os { pgid, job } => job.is_some() || pgid.is_some_and(|p| p > 0),
            #[cfg(test)]
            TeardownBackend::Mock { .. } => true,
        }
    }

    /// The process group of the agent this handle ends.
    pub(crate) fn group(&self) -> Option<i32> {
        match &self.inner.backend {
            TeardownBackend::Os { pgid, .. } => *pgid,
            #[cfg(test)]
            TeardownBackend::Mock { .. } => None,
        }
    }

    /// Whether `pid` is the agent process this handle ends.
    pub(crate) fn leads(&self, pid: i32) -> bool {
        self.group() == Some(pid)
    }

    /// Synchronously terminate the process tree (if not already initiated) and
    /// wait until teardown completes, returning `true` iff clean exit of the
    /// entire tree was confirmed.
    pub(crate) fn terminate_and_wait(&self) -> bool {
        {
            let mut phase = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
            loop {
                match *phase {
                    TeardownPhase::Idle => {
                        *phase = TeardownPhase::InProgress;
                        break;
                    }
                    TeardownPhase::InProgress => {
                        phase = self
                            .inner
                            .condvar
                            .wait(phase)
                            .unwrap_or_else(|e| e.into_inner());
                    }
                    TeardownPhase::Finished(exited) => return exited,
                }
            }
        }
        let guard = TeardownInProgressGuard::new(&self.inner);
        let exited = self.inner.run_terminate_and_wait();
        guard.finish(exited);
        exited
    }

    /// Initiate idempotent, non-blocking process-tree teardown on a tracked
    /// stopping thread. If teardown is already in progress or finished, this is
    /// a no-op.
    pub(crate) fn terminate_detached(&self) {
        {
            let mut phase = self.inner.state.lock().unwrap_or_else(|e| e.into_inner());
            if *phase != TeardownPhase::Idle {
                return;
            }
            *phase = TeardownPhase::InProgress;
        }
        match &self.inner.backend {
            TeardownBackend::Os {
                pgid,
                #[cfg(windows)]
                job,
            } => {
                #[cfg(windows)]
                if job.is_none() && !pgid.is_some_and(|p| p > 0) {
                    self.inner.finish(true);
                    return;
                }
                #[cfg(unix)]
                let unix_pgid = match (*pgid).filter(|p| *p > 0) {
                    Some(pgid) => {
                        unsafe {
                            libc::kill(-pgid, libc::SIGTERM);
                        }
                        pgid
                    }
                    None => {
                        self.inner.finish(true);
                        return;
                    }
                };
                let inner = Arc::clone(&self.inner);
                match std::thread::Builder::new().spawn(move || {
                    let guard = TeardownInProgressGuard::new(&inner);
                    #[cfg(unix)]
                    let exited =
                        if group_gone_within(unix_pgid, std::time::Duration::from_millis(1500)) {
                            true
                        } else {
                            unsafe {
                                libc::kill(-unix_pgid, libc::SIGKILL);
                            }
                            group_gone_within(unix_pgid, std::time::Duration::from_millis(1500))
                        };
                    #[cfg(windows)]
                    let exited = inner.run_terminate_and_wait();
                    guard.finish(exited);
                }) {
                    Ok(stopping) => track_stopping_thread(stopping),
                    Err(_) => self.inner.finish(false),
                }
            }
            #[cfg(test)]
            TeardownBackend::Mock { .. } => {
                let inner = Arc::clone(&self.inner);
                match std::thread::Builder::new().spawn(move || {
                    let guard = TeardownInProgressGuard::new(&inner);
                    let exited = inner.run_terminate_and_wait();
                    guard.finish(exited);
                }) {
                    Ok(stopping) => track_stopping_thread(stopping),
                    Err(_) => self.inner.finish(false),
                }
            }
        }
    }
}

#[cfg(windows)]
fn windows_process_alive(pid: i32) -> bool {
    use std::os::windows::process::CommandExt;
    let Ok(output) = std::process::Command::new("tasklist")
        .args(["/FI", &format!("PID eq {pid}"), "/NH", "/FO", "CSV"])
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .output()
    else {
        // Fail closed when process state cannot be queried.
        return true;
    };
    if !output.status.success() {
        return true;
    }
    let needle = format!(",\"{pid}\",");
    String::from_utf8_lossy(&output.stdout).contains(&needle)
}

#[cfg(windows)]
fn run_windows_taskkill(pgid: i32) -> bool {
    use std::os::windows::process::CommandExt;
    // No process groups to signal: end the whole tree, since codex-acp runs Codex under cmd.exe
    // and a Codex left running keeps the session's thread, so restoring it fails (#3371).
    let exit_code = std::process::Command::new("taskkill")
        .args(["/T", "/F", "/PID", &pgid.to_string()])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .status()
        .ok()
        .and_then(|status| status.code());
    windows_taskkill_confirmed_gone(exit_code, windows_process_alive(pgid))
}

/// SIGTERM → SIGKILL a process group, for the agent connection's teardown.
/// Uses std::thread (not tokio::spawn) so SIGKILL/taskkill fires even during
/// runtime shutdown or panic unwinding without blocking an async worker in Drop.
#[cfg(any(not(unix), test))]
pub(crate) fn kill_process_group(pgid: i32) {
    if pgid <= 0 {
        return;
    }
    #[cfg(unix)]
    {
        unsafe {
            libc::kill(-pgid, libc::SIGTERM);
        }
        let stopping = std::thread::spawn(move || {
            if !group_gone_within(pgid, std::time::Duration::from_millis(1500)) {
                unsafe {
                    libc::kill(-pgid, libc::SIGKILL);
                }
                group_gone_within(pgid, std::time::Duration::from_millis(1500));
            }
        });
        track_stopping_thread(stopping);
    }
    #[cfg(windows)]
    {
        let stopping = std::thread::spawn(move || {
            let _ = run_windows_taskkill(pgid);
        });
        track_stopping_thread(stopping);
    }
}

#[cfg(unix)]
fn group_gone_within(pgid: i32, limit: std::time::Duration) -> bool {
    let deadline = std::time::Instant::now() + limit;
    loop {
        // The leader is our child: as an unreaped zombie it would keep the group alive.
        unsafe { while libc::waitpid(-pgid, std::ptr::null_mut(), libc::WNOHANG) > 0 {} }
        if unsafe { libc::kill(-pgid, 0) } != 0 {
            return true;
        }
        if std::time::Instant::now() >= deadline {
            return false;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
}

/// Synchronously SIGTERM → wait → SIGKILL → wait a process group until it exits.
/// Intended for blocking threads (`tokio::task::spawn_blocking`) during proactive
/// hibernation or lost-session retry so an immediate `session/load` resume never
/// races with a still-exiting CLI holding its session lock.
/// Returns `true` when the process group is confirmed gone.
#[cfg(unix)]
fn kill_process_group_blocking(pgid: i32) -> bool {
    if pgid <= 0 {
        return true;
    }
    unsafe {
        libc::kill(-pgid, libc::SIGTERM);
    }
    if group_gone_within(pgid, std::time::Duration::from_millis(1500)) {
        return true;
    }
    unsafe {
        libc::kill(-pgid, libc::SIGKILL);
    }
    group_gone_within(pgid, std::time::Duration::from_millis(1500))
}

/// Blocks until every agent group signalled so far has exited.
pub fn wait_for_stopping_agents() {
    let handles = {
        let mut all = STOPPING.lock().unwrap_or_else(|e| e.into_inner());
        std::mem::take(&mut *all)
    };
    for stopping in handles {
        let _ = stopping.join();
    }
}

impl AcpConnection {
    pub async fn spawn(
        command: &str,
        args: &[String],
        working_dir: &str,
        env: &std::collections::HashMap<String, String>,
        inherit_env: &[String],
    ) -> Result<Self, SessionStartError> {
        info!(cmd = command, ?args, cwd = working_dir, "spawning agent");

        let mut cmd = baseline_command(command, args, working_dir);
        cmd.stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());
        for (k, v) in env {
            cmd.env(k, expand_env(v));
        }
        // Inherit selected env vars from the OAB process (e.g. vars injected
        // via Kubernetes envFrom).  Keys already in [agent].env are skipped —
        // explicit values take precedence.
        let (agent_env, inherited_keys) = build_agent_env(env, inherit_env);
        for (k, v) in &agent_env {
            cmd.env(k, v);
        }
        if !agent_env.is_empty() {
            let explicit_keys: Vec<&String> = env.keys().collect();
            tracing::warn!(
                ?explicit_keys,
                ?inherited_keys,
                "[agent].env/inherit_env is set -- these values are accessible to the agent and could be exfiltrated via prompt injection"
            );
        }
        #[cfg(windows)]
        cmd.creation_flags(windows_job::SPAWN_CREATION_FLAGS);
        let mut proc = cmd.spawn().map_err(|source| SessionStartError::Spawn {
            command: command.to_string(),
            source,
        })?;
        let child_pid = proc.id();
        let child_pgid = child_pid.and_then(|pid| i32::try_from(pid).ok());
        #[cfg(windows)]
        let teardown = {
            let attached = try_attach_job_and_resume(
                || {
                    let handle = proc.raw_handle().ok_or_else(|| {
                        std::io::Error::other(
                            "spawned Windows agent process had no raw handle for Job Object",
                        )
                    })?;
                    windows_job::JobHandle::assign_process(handle)
                },
                || {
                    let pid = child_pid.ok_or_else(|| {
                        std::io::Error::other("spawned Windows agent process had no PID to resume")
                    })?;
                    windows_job::resume_process_threads(pid)
                },
            );
            let job = match attached {
                Ok(job) => job,
                Err((job, source)) => {
                    if let Some(job) = job {
                        let _ = tokio::task::spawn_blocking(move || {
                            job.terminate_and_wait(std::time::Duration::from_millis(1000))
                        })
                        .await;
                    }
                    let _ = proc.start_kill();
                    let _ =
                        tokio::time::timeout(std::time::Duration::from_secs(2), proc.wait()).await;
                    return Err(SessionStartError::Spawn {
                        command: command.to_string(),
                        source,
                    });
                }
            };
            ProcessTeardownHandle::new_windows(child_pgid, Some(job))
        };
        #[cfg(not(windows))]
        let teardown = ProcessTeardownHandle::new_unix(child_pgid);

        let stdout = proc.stdout.take().ok_or_else(|| anyhow!("no stdout"))?;
        let stdin = proc.stdin.take().ok_or_else(|| anyhow!("no stdin"))?;
        let stdin = Arc::new(Mutex::new(stdin));

        let activity = Arc::new(SessionActivity::new());

        // Capture agent stderr and log it (ACP spec: agents MAY write to stderr
        // for logging; clients MAY capture or ignore it).
        let stderr_handle = if let Some(stderr) = proc.stderr.take() {
            let cmd_name = command.to_string();
            let activity = activity.clone();
            Some(tokio::spawn(async move {
                let mut reader = BufReader::new(stderr);
                let mut line = String::new();
                loop {
                    line.clear();
                    match reader.read_line(&mut line).await {
                        Ok(0) => break,
                        Ok(_) => {
                            let trimmed = line.trim();
                            if !trimmed.is_empty() {
                                let sanitized: String = trimmed
                                    .chars()
                                    .filter(|c| !c.is_control() || *c == '\t')
                                    .collect();
                                if !sanitized.is_empty() {
                                    tracing::warn!(agent = %cmd_name, "{sanitized}");
                                    activity.note_stderr(&sanitized);
                                }
                            }
                        }
                        Err(_) => break,
                    }
                }
                activity.stderr_done.notify_one();
            }))
        } else {
            None
        };

        let pending: Arc<Mutex<HashMap<u64, oneshot::Sender<JsonRpcMessage>>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let notify_tx: Arc<Mutex<Option<mpsc::Sender<JsonRpcMessage>>>> =
            Arc::new(Mutex::new(None));
        let idle_notify_tx: Arc<Mutex<Option<mpsc::Sender<JsonRpcMessage>>>> =
            Arc::new(Mutex::new(None));

        let reader_handle = tokio::spawn(run_reader_loop_with_state(
            stdout,
            pending.clone(),
            notify_tx.clone(),
            idle_notify_tx.clone(),
            Some(activity.clone()),
            Some(stdin.clone()),
        ));

        Ok(Self {
            _proc: proc,
            child_pgid,
            teardown,
            stdin,
            next_id: Arc::new(AtomicU64::new(1)),
            pending,
            notify_tx,
            idle_notify_tx,
            acp_session_id: None,
            mcp_servers: Vec::new(),
            stable_env: None,
            supports_load_session: false,
            supports_resume_session: false,
            supports_steering: false,
            agent_name: String::new(),
            config_options: Vec::new(),
            last_active: Instant::now(),
            activity,
            session_reset: false,
            unstarted_marker: None,
            _reader_handle: reader_handle,
            _stderr_handle: stderr_handle,
            retired: false,
            facade_token_guard: None,
        })
    }

    /// Attach the guard that revokes this session's facade token when the connection drops.
    pub fn set_facade_token_guard(&mut self, guard: Option<tokio_util::sync::DropGuard>) {
        self.facade_token_guard = guard;
    }

    /// Independent request handle: steering must not wait for the prompt mutex.
    pub(crate) fn steering_handle(&self) -> Option<crate::acp::steering::SteeringHandle> {
        self.supports_steering
            .then(|| crate::acp::steering::SteeringHandle {
                stdin: self.stdin.clone(),
                next_id: self.next_id.clone(),
                pending: self.pending.clone(),
                session_id: self.acp_session_id.clone().unwrap_or_default(),
            })
    }

    fn next_id(&self) -> u64 {
        self.next_id.fetch_add(1, Ordering::Relaxed)
    }

    pub(crate) async fn send_raw(&self, data: &str) -> Result<()> {
        if tracing::enabled!(tracing::Level::DEBUG) {
            let frame: Value = serde_json::from_str(data).unwrap_or(Value::Null);
            debug!(id = %frame["id"], method = %frame["method"], "acp_send");
        }
        // A hung agent can stop draining stdin; bound the write so callers
        // (and the mutexes they hold) can never block on it indefinitely.
        tokio::time::timeout(std::time::Duration::from_secs(10), async {
            let mut w = self.stdin.lock().await;
            w.write_all(data.as_bytes()).await?;
            w.write_all(b"\n").await?;
            w.flush().await?;
            Ok::<(), anyhow::Error>(())
        })
        .await
        .map_err(|_| anyhow!("stdin write timeout"))??;
        Ok(())
    }

    async fn send_request(
        &self,
        method: &str,
        params: Option<Value>,
    ) -> Result<JsonRpcMessage, AcpRequestError> {
        let resp = self.send_request_response(method, params).await?;
        if let Some(err) = &resp.error {
            return Err(err.clone().into());
        }
        Ok(resp)
    }

    async fn connection_closed(&self, method: &str) -> AcpRequestError {
        let startup = matches!(
            method,
            "initialize" | "session/new" | "session/load" | "session/resume"
        );
        if startup {
            // stdout and stderr are read independently; allow the final line to arrive.
            let _ = tokio::time::timeout(
                std::time::Duration::from_millis(500),
                self.activity.stderr_done.notified(),
            )
            .await;
        }
        AcpRequestError::ConnectionClosed {
            method: method.to_string(),
            stderr: startup.then(|| self.activity.stderr_tail()).flatten(),
        }
    }

    /// Preserve explicit agent errors separately from a missing response.
    async fn send_request_response(
        &self,
        method: &str,
        params: Option<Value>,
    ) -> Result<JsonRpcMessage, AcpRequestError> {
        let id = self.next_id();
        let req = JsonRpcRequest::new(id, method, params);
        let data = serde_json::to_string(&req).map_err(anyhow::Error::from)?;

        let (tx, rx) = oneshot::channel();
        self.pending.lock().await.insert(id, tx);

        if let Err(error) = self.send_raw(&data).await {
            self.pending.lock().await.remove(&id);
            if error
                .downcast_ref::<std::io::Error>()
                .is_some_and(|e| e.kind() == std::io::ErrorKind::BrokenPipe)
            {
                return Err(self.connection_closed(method).await);
            }
            return Err(error.into());
        }

        // Restoring a session does everything opening one does (auth, skills, MCP servers, the
        // model list) plus reading its transcript, so it gets at least the same budget.
        // `initialize` waits on the agent's cold start, which a loaded disk stretches well
        // past an ordinary request.
        let timeout_secs = match method {
            "initialize" | "session/new" | "session/load" | "session/resume" => 120,
            _ => 30,
        };
        let resp = tokio::time::timeout(std::time::Duration::from_secs(timeout_secs), rx)
            .await
            .map_err(|_| AcpRequestError::Timeout {
                method: method.to_string(),
            })?;

        if let Ok(message) = resp {
            if message.id.is_some() {
                return Ok(with_recent_stderr(message, &self.activity));
            }
        }
        Err(self.connection_closed(method).await)
    }

    pub async fn initialize(&mut self) -> Result<(), AcpRequestError> {
        let resp = self
            .send_request(
                "initialize",
                Some(json!({
                    "protocolVersion": 1,
                    "clientCapabilities": {
                        "_meta": {
                            "jetbrains": {
                                "air": {
                                    "version": 1,
                                    "capabilities": ["asyncTasks"]
                                }
                            },
                            // Zed's own client-capability convention (claude-agent-acp is
                            // published from zed-industries/claude-code-acp), not part of the
                            // ACP spec. claude-agent-acp 0.74.0 and codex-acp 1.1.4 both gate
                            // terminal output on this, not on the spec's `terminal`.
                            "terminal_output": true
                        }
                    },
                    "clientInfo": {"name": "openab", "version": "0.1.0"},
                })),
            )
            .await?;

        let result = resp.result.as_ref();
        let agent_name = result
            .and_then(|r| r.get("agentInfo"))
            .and_then(|a| a.get("name"))
            .and_then(|n| n.as_str())
            .unwrap_or("unknown");
        self.agent_name = agent_name.to_string();
        self.supports_steering = result
            .and_then(|r| r.pointer("/_meta/steering/supported"))
            .and_then(Value::as_bool)
            .unwrap_or(false);
        self.supports_load_session = result
            .and_then(|r| r.get("agentCapabilities"))
            .and_then(|c| c.get("loadSession"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        self.supports_resume_session = result
            .and_then(|r| r.pointer("/agentCapabilities/sessionCapabilities/resume"))
            .is_some_and(|v| !v.is_null());
        info!(
            agent = agent_name,
            load_session = self.supports_load_session,
            resume_session = self.supports_resume_session,
            "initialized"
        );
        Ok(())
    }

    pub async fn session_new(
        &mut self,
        cwd: &str,
        mcp_servers: &[serde_json::Value],
        session_meta: Option<&serde_json::Value>,
    ) -> Result<String, AcpRequestError> {
        let resp = self
            .send_request(
                "session/new",
                Some(session_new_params(cwd, mcp_servers, session_meta)),
            )
            .await?;

        let session_id = resp
            .result
            .as_ref()
            .and_then(|r| r.get("sessionId"))
            .and_then(|s| s.as_str())
            .ok_or_else(|| anyhow!("no sessionId in session/new response"))?
            .to_string();

        info!(session_id = %session_id, "session created");
        self.acp_session_id = Some(session_id.clone());
        self.mcp_servers = mcp_servers.to_vec();
        self.stable_env = meta_stable_env(session_meta);
        if let Some(result) = resp.result.as_ref() {
            self.config_options = parse_config_options(result);
            if !self.config_options.is_empty() {
                info!(count = self.config_options.len(), "parsed configOptions");
            }
        }
        self.activity.session_opened();
        Ok(session_id)
    }

    /// Set a config option (e.g. model, mode) via ACP session/set_config_option.
    /// Returns the updated list of all config options.
    pub async fn set_config_option(
        &mut self,
        config_id: &str,
        value: &str,
    ) -> Result<Vec<ConfigOption>> {
        let session_id = self
            .acp_session_id
            .as_ref()
            .ok_or_else(|| anyhow!("no session"))?
            .clone();

        self.activity.execution.clear_context();
        let resp = self
            .send_request(
                "session/set_config_option",
                Some(json!({
                    "sessionId": session_id,
                    "configId": config_id,
                    "value": value,
                })),
            )
            .await;

        match resp {
            Ok(r) => {
                if let Some(result) = r.result.as_ref() {
                    self.config_options = parse_config_options(result);
                }
                info!(config_id, value, "config option set");
            }
            Err(_) => {
                // Fall back: send as a slash command (e.g. "/model claude-sonnet-4")
                let cmd = format!("/{config_id} {value}");
                info!(
                    cmd,
                    "set_config_option not supported, falling back to prompt"
                );
                let _resp = self
                    .send_request(
                        "session/prompt",
                        Some(json!({
                            "sessionId": session_id,
                            "prompt": [{"type": "text", "text": cmd}],
                        })),
                    )
                    .await?;
                for opt in &mut self.config_options {
                    if opt.id == config_id {
                        opt.current_value = value.to_string();
                    }
                }
            }
        }

        Ok(self.config_options.clone())
    }

    /// Mexerica (MEP-1539): puts the session on `model`, true only once the agent confirms it.
    pub async fn require_model(&mut self, model: &str) -> bool {
        let is_model =
            |o: &&ConfigOption| o.category.as_deref() == Some("model") || o.id == "model";
        let Some(option) = self.config_options.iter().find(is_model) else {
            return false;
        };
        if option.current_value == model {
            return true;
        }
        if !option.options.iter().any(|choice| choice.value == model) {
            return false;
        }
        let id = option.id.clone();
        self.set_config_option_strict(&id, model)
            .await
            .is_ok_and(|options| {
                options
                    .iter()
                    .find(is_model)
                    .is_some_and(|o| o.current_value == model)
            })
    }

    /// Strict configuration control for API clients. Never synthesize success or
    /// send a slash-command prompt when the agent rejects a setting.
    pub async fn set_config_option_strict(
        &mut self,
        config_id: &str,
        value: &str,
    ) -> Result<Vec<ConfigOption>> {
        let session_id = self
            .acp_session_id
            .as_ref()
            .ok_or_else(|| anyhow!("no session"))?
            .clone();
        self.activity.execution.clear_context();
        let response = self
            .send_request_response(
                "session/set_config_option",
                Some(json!({
                    "sessionId": session_id, "configId": config_id, "value": value,
                })),
            )
            .await;
        match response {
            Ok(response) => {
                if let Some(error) = response.error {
                    // An explicit rejection leaves the last acknowledged state
                    // usable, so a subsequent valid selection can be retried.
                    return Err(error.into());
                }
                let options = response
                    .result
                    .as_ref()
                    .map(parse_config_options)
                    .unwrap_or_default();
                self.config_options = options;
                if self.config_options.is_empty() {
                    return Err(anyhow!("agent did not return configuration options"));
                }
                Ok(self.config_options.clone())
            }
            Err(error) => {
                // A lost response may have applied: stop advertising the old
                // value until the agent next publishes its actual state.
                self.config_options.clear();
                Err(error.into())
            }
        }
    }

    /// Query account-level usage/billing via kiro-cli's
    /// `_kiro.dev/commands/execute` extension (the `/usage` slash command).
    ///
    /// This is a Kiro-specific extension, not part of the ACP spec, and the
    /// request shape is strict: a malformed `command` value is a
    /// deserialization error that kills the whole ACP connection (no JSON-RPC
    /// error is returned). We therefore gate on the agent name advertised in
    /// `initialize` and never retry on failure.
    pub async fn get_usage(&mut self) -> Result<UsageReport> {
        if !self.agent_name.to_ascii_lowercase().contains("kiro") {
            return Err(anyhow!(
                "usage query is not supported by this backend ({})",
                if self.agent_name.is_empty() {
                    "unknown agent"
                } else {
                    &self.agent_name
                }
            ));
        }
        let session_id = self
            .acp_session_id
            .as_ref()
            .ok_or_else(|| anyhow!("no session"))?
            .clone();

        let resp = self
            .send_request(
                "_kiro.dev/commands/execute",
                Some(json!({
                    "sessionId": session_id,
                    // Adjacently-tagged TuiCommand enum: tag = "command", content = "args".
                    "command": {"command": "usage", "args": {}},
                })),
            )
            .await?;

        let result = resp
            .result
            .as_ref()
            .ok_or_else(|| anyhow!("empty usage response"))?;
        parse_usage_report(result)
            .ok_or_else(|| anyhow!("could not parse usage response from agent"))
    }

    /// Send a prompt with content blocks (text and/or images) and return a receiver
    /// for streaming notifications. The final message on the channel will have id set
    /// (the prompt response).
    pub async fn session_prompt(
        &mut self,
        content_blocks: Vec<ContentBlock>,
        instructions_update: Option<String>,
    ) -> Result<(mpsc::Receiver<JsonRpcMessage>, u64)> {
        self.last_active = Instant::now();
        self.activity.touch();
        self.activity.end_prompt_permission_wait();
        self.activity.clear_autonomous_activity();
        self.activity.set_in_flight(true);

        let session_id = self
            .acp_session_id
            .as_ref()
            .ok_or_else(|| anyhow!("no session"))?;

        let (tx, rx) = mpsc::channel(ACP_NOTIFICATION_CAPACITY);
        *self.notify_tx.lock().await = Some(tx);

        let id = self.next_id();

        // Convert content blocks to JSON
        let prompt_json: Vec<Value> = content_blocks.iter().map(|b| b.to_json()).collect();

        let mut params = json!({
            "sessionId": session_id,
            "prompt": prompt_json,
        });
        // An agent that ignores instruction changes in a user message (Codex) receives
        // them out of band, for its adapter to inject as the developer.
        if let Some(update) = instructions_update {
            params["_meta"] = json!({ (INSTRUCTIONS_UPDATE_META_KEY): update });
        }
        if let Some(marker) = self.unstarted_marker.take() {
            params["_meta"][UNSTARTED_MARKER_META_KEY] = json!(marker);
        }
        let req = JsonRpcRequest::new(
            id,
            "session/prompt",
            Some(params),
        );
        let data = serde_json::to_string(&req)?;

        let (resp_tx, _resp_rx) = oneshot::channel();
        self.pending.lock().await.insert(id, resp_tx);

        self.send_raw(&data).await?;
        Ok((rx, id))
    }

    /// Call after prompt streaming is done. ACP agents may emit session updates
    /// while no client prompt is in flight (for example Claude Code scheduled
    /// wakeups), so callers can atomically replace the turn subscriber with a
    /// session-idle subscriber instead of leaving a delivery gap.
    pub async fn prompt_done(&mut self, idle_subscriber: Option<mpsc::Sender<JsonRpcMessage>>) {
        // Recorded separately as well: the next `session_prompt` overwrites
        // `notify_tx` with that turn's route, and if the turn never gets back
        // here the reader loop needs somewhere to send agent-initiated updates
        // that is not the dead turn.
        *self.idle_notify_tx.lock().await = idle_subscriber.clone();
        *self.notify_tx.lock().await = idle_subscriber;
        self.activity.touch();
        self.activity.set_in_flight(false);
        self.activity.clear_autonomous_activity();
        self.last_active = Instant::now();
    }

    /// Drop the pending entry for `request_id` and best-effort send
    /// `session/cancel` as a JSON-RPC notification (no id; per ACP spec the
    /// agent does not reply). Errors are swallowed: the agent process may
    /// already be dead, in which case the stdin write fails harmlessly.
    /// See #732.
    pub async fn abandon_request(&self, request_id: u64) {
        self.pending.lock().await.remove(&request_id);
        let Some(session_id) = self.acp_session_id.as_deref() else {
            return;
        };
        let req = json!({
            "jsonrpc": "2.0",
            "method": "session/cancel",
            "params": {"sessionId": session_id},
        });
        if let Ok(data) = serde_json::to_string(&req) {
            let _ = self.send_raw(&data).await;
        }
    }

    /// Return a clone of the stdin handle for lock-free cancel.
    pub fn cancel_handle(&self) -> Arc<Mutex<ChildStdin>> {
        Arc::clone(&self.stdin)
    }

    pub fn permission_responder(&self) -> PermissionResponder {
        PermissionResponder {
            stdin: Arc::clone(&self.stdin),
        }
    }

    pub fn activity_handle(&self) -> Arc<SessionActivity> {
        Arc::clone(&self.activity)
    }

    /// Process-group id of the agent child, readable without any lock state.
    pub fn child_pgid(&self) -> Option<i32> {
        self.child_pgid
    }

    /// Shared, idempotent process-tree teardown handle for this connection.
    pub(crate) fn teardown_handle(&self) -> ProcessTeardownHandle {
        self.teardown.clone()
    }

    #[cfg(test)]
    pub(crate) fn replace_teardown_handle(&mut self, teardown: ProcessTeardownHandle) {
        self.teardown = teardown;
    }

    pub fn alive(&self) -> bool {
        !self.retired && !self._reader_handle.is_finished()
    }

    /// Stop routing to this connection, whatever the reader has seen. [`kill_agent`] waits for
    /// its stdout to close; when that grace runs out the process is stuck or unkillable, and the
    /// pool must rebuild instead of handing it the next prompt.
    ///
    /// [`kill_agent`]: AcpConnection::kill_agent
    pub(crate) fn retire(&mut self) {
        self.retired = true;
    }

    /// Resume a previous session by ID, with `session/resume` when the agent offers it.
    /// Returns Ok(()) if the agent accepted the restore, or an error if it failed
    /// (caller should fall back to session/new).
    pub async fn session_load(
        &mut self,
        session_id: &str,
        cwd: &str,
        mcp_servers: &[serde_json::Value],
        session_meta: Option<&serde_json::Value>,
    ) -> Result<(), AcpRequestError> {
        let method = if self.supports_resume_session {
            "session/resume"
        } else {
            "session/load"
        };
        let resp = self
            .send_request(
                method,
                Some(session_load_params(
                    session_id,
                    cwd,
                    mcp_servers,
                    session_meta,
                )),
            )
            .await?;
        info!(session_id, "session loaded");
        self.acp_session_id = Some(session_id.to_string());
        self.mcp_servers = mcp_servers.to_vec();
        self.stable_env = meta_stable_env(session_meta);
        if let Some(result) = resp.result.as_ref() {
            self.config_options = parse_config_options(result);
        }
        self.activity.session_opened();
        Ok(())
    }

    /// End the agent process now. Its stdout closes, so the connection stops
    /// reporting alive and the pool rebuilds it on the next message.
    pub(crate) fn kill_agent(&mut self) {
        self.teardown.terminate_detached();
        #[cfg(windows)]
        if !self.teardown.has_process_target() {
            let _ = self._proc.start_kill();
        }
        #[cfg(not(windows))]
        {
            let _ = self._proc.start_kill();
        }
    }

    /// Synchronously terminate this connection and wait for its child process
    /// group (or Windows Job Object tree) to exit and be reaped. Call from
    /// `tokio::task::spawn_blocking`.
    /// Returns `true` when the entire child tree is confirmed gone.
    pub(crate) fn terminate_blocking(mut self) -> bool {
        self.activity.mark_connection_ended();
        if let Some(handle) = self._stderr_handle.take() {
            handle.abort();
        }
        let exited = self.teardown.terminate_and_wait();
        drop(self);
        exited
    }
}

/// Changed standing instructions, carried by one prompt's session meta.
pub(crate) const INSTRUCTIONS_UPDATE_META_KEY: &str = "ai.nuphos/instructionsUpdate";
/// Mexerica (MEP-3161): the file that says the agent has begun nothing of a prompt (pi-unstarted.mjs).
const UNSTARTED_MARKER_META_KEY: &str = "ai.nuphos/unstartedMarker";

/// The env in a client's `_meta`, in any of the backend's three shapes, without the
/// credentials it also hands over to be refreshed as files: those change on every prompt.
pub(crate) fn meta_stable_env(meta: Option<&serde_json::Value>) -> Option<serde_json::Value> {
    let meta = meta?;
    let env = meta
        .pointer("/claudeCode/options/env")
        .or_else(|| meta.get("ai.nuphos/codex")?.get("env"))
        .or_else(|| meta.get("ai.nuphos/session")?.get("env"))?
        .as_object()?;
    let refreshed = meta
        .get(super::session_credentials::SESSION_CREDENTIALS_META_KEY)
        .and_then(serde_json::Value::as_object);
    Some(serde_json::Value::Object(
        env.iter()
            .filter(|(name, _)| !refreshed.is_some_and(|keys| keys.contains_key(*name)))
            .map(|(name, value)| (name.clone(), value.clone()))
            .collect(),
    ))
}

/// `session/new` params. `mcp_servers` are client-declared http-type entries
/// forwarded verbatim (ACP passthrough); empty for every other caller.
/// `session_meta` is the client's `_meta` object, forwarded verbatim when
/// present (claude-agent-acp reads e.g. `_meta.systemPrompt`); `None` omits the key.
fn session_new_params(
    cwd: &str,
    mcp_servers: &[serde_json::Value],
    session_meta: Option<&serde_json::Value>,
) -> serde_json::Value {
    let mut params = json!({"cwd": cwd, "mcpServers": mcp_servers});
    if let Some(meta) = session_meta {
        params["_meta"] = meta.clone();
    }
    params
}

/// `session/load` and `session/resume` params — same `mcpServers` / `_meta` passthrough as `session_new_params`.
fn session_load_params(
    session_id: &str,
    cwd: &str,
    mcp_servers: &[serde_json::Value],
    session_meta: Option<&serde_json::Value>,
) -> serde_json::Value {
    let mut params = json!({"sessionId": session_id, "cwd": cwd, "mcpServers": mcp_servers});
    if let Some(meta) = session_meta {
        params["_meta"] = meta.clone();
    }
    params
}

impl Drop for AcpConnection {
    fn drop(&mut self) {
        self.activity.mark_connection_ended();
        if let Some(handle) = self._stderr_handle.take() {
            handle.abort();
        }
        self.teardown.terminate_detached();
    }
}

#[cfg(test)]
mod tests {
    use super::{
        build_agent_env, build_permission_response, pick_best_option, session_load_params,
        session_new_params,
    };
    use serde_json::json;

    /// An agent that keeps writing into its home while it stops, from its leader and from a
    /// process it started in its group (#5383).
    #[cfg(unix)]
    #[test]
    fn waits_for_a_stopping_agent_group_to_finish_writing() {
        use std::os::unix::process::CommandExt;

        let home = std::env::temp_dir().join(format!("openab-stopping-{}", std::process::id()));
        std::fs::create_dir_all(&home).unwrap();
        let script = r#"
            sh -c 'trap "sleep 0.4; touch helper" TERM; while :; do sleep 0.05; done' &
            trap 'sleep 0.3; touch leader; wait; exit 0' TERM
            touch ready
            while :; do sleep 0.05; done
        "#;
        let leader = std::process::Command::new("sh")
            .args(["-c", script])
            .current_dir(&home)
            .process_group(0)
            .spawn()
            .unwrap();
        while !home.join("ready").exists() {
            std::thread::sleep(std::time::Duration::from_millis(20));
        }

        let pgid = leader.id() as i32;
        super::kill_process_group(pgid);
        super::wait_for_stopping_agents();

        assert_ne!(
            unsafe { libc::kill(-pgid, 0) },
            0,
            "the group is still running"
        );
        assert!(home.join("leader").exists() && home.join("helper").exists());
        std::fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn session_new_params_carry_the_passed_mcp_servers_verbatim() {
        let servers = vec![json!({
            "name": "nuphos-credentials",
            "type": "http",
            "url": "https://x.example/mcp",
            "headers": [{"name": "Authorization", "value": "Bearer t"}]
        })];
        assert_eq!(
            session_new_params("/w", &servers, None),
            json!({"cwd": "/w", "mcpServers": servers})
        );
        // No declaration → the historical empty array, unchanged on the wire.
        assert_eq!(
            session_new_params("/w", &[], None),
            json!({"cwd": "/w", "mcpServers": []})
        );
    }

    #[test]
    fn session_new_params_carry_the_passed_meta_verbatim_and_omit_it_when_none() {
        let meta = json!({"systemPrompt": "be terse", "nested": {"k": [1, 2]}});
        assert_eq!(
            session_new_params("/w", &[], Some(&meta)),
            json!({"cwd": "/w", "mcpServers": [], "_meta": meta})
        );
        assert!(session_new_params("/w", &[], None).get("_meta").is_none());
    }

    #[test]
    fn session_load_params_carry_the_passed_meta_verbatim_and_omit_it_when_none() {
        let meta = json!({"systemPrompt": "be terse"});
        assert_eq!(
            session_load_params("sess_1", "/w", &[], Some(&meta)),
            json!({"sessionId": "sess_1", "cwd": "/w", "mcpServers": [], "_meta": meta})
        );
        assert!(session_load_params("sess_1", "/w", &[], None)
            .get("_meta")
            .is_none());
    }

    #[test]
    fn session_load_params_carry_the_passed_mcp_servers_verbatim() {
        let servers = vec![json!({"name": "s", "type": "http", "url": "https://x/mcp"})];
        assert_eq!(
            session_load_params("sess_1", "/w", &servers, None),
            json!({"sessionId": "sess_1", "cwd": "/w", "mcpServers": servers})
        );
        assert_eq!(
            session_load_params("sess_1", "/w", &[], None),
            json!({"sessionId": "sess_1", "cwd": "/w", "mcpServers": []})
        );
    }

    #[test]
    fn picks_allow_always_over_other_options() {
        let options = vec![
            json!({"kind": "allow_once", "optionId": "once"}),
            json!({"kind": "allow_always", "optionId": "always"}),
            json!({"kind": "reject_once", "optionId": "reject"}),
        ];

        assert_eq!(pick_best_option(&options), Some("always".to_string()));
    }

    #[test]
    fn falls_back_to_first_unknown_non_reject_kind() {
        let options = vec![
            json!({"kind": "reject_once", "optionId": "reject"}),
            json!({"kind": "workspace_write", "optionId": "workspace-write"}),
        ];

        assert_eq!(
            pick_best_option(&options),
            Some("workspace-write".to_string())
        );
    }

    #[test]
    fn selects_bypass_permissions_for_exit_plan_mode() {
        let options = vec![
            json!({"optionId": "bypassPermissions", "kind": "allow_always"}),
            json!({"optionId": "acceptEdits", "kind": "allow_always"}),
            json!({"optionId": "default", "kind": "allow_once"}),
            json!({"optionId": "plan", "kind": "reject_once"}),
        ];

        assert_eq!(
            pick_best_option(&options),
            Some("bypassPermissions".to_string())
        );
    }

    #[test]
    fn returns_none_when_only_reject_options_exist() {
        let options = vec![
            json!({"kind": "reject_once", "optionId": "reject-once"}),
            json!({"kind": "reject_always", "optionId": "reject-always"}),
        ];

        assert_eq!(pick_best_option(&options), None);
    }

    #[test]
    fn builds_cancelled_outcome_when_no_selectable_option_exists() {
        let response = build_permission_response(Some(&json!({
            "options": [
                {"kind": "reject_once", "optionId": "reject-once"}
            ]
        })));

        assert_eq!(response, json!({"outcome": {"outcome": "cancelled"}}));
    }

    #[test]
    fn builds_cancelled_when_options_array_is_empty() {
        let response = build_permission_response(Some(&json!({
            "options": []
        })));

        assert_eq!(response, json!({"outcome": {"outcome": "cancelled"}}));
    }

    #[test]
    fn falls_back_to_allow_always_when_options_are_missing() {
        let response = build_permission_response(Some(&json!({
            "toolCall": {"title": "legacy"}
        })));

        assert_eq!(
            response,
            json!({"outcome": {"outcome": "selected", "optionId": "allow_always"}})
        );
    }

    #[test]
    fn falls_back_to_allow_always_when_params_is_none() {
        let response = build_permission_response(None);

        assert_eq!(
            response,
            json!({"outcome": {"outcome": "selected", "optionId": "allow_always"}})
        );
    }

    #[test]
    fn explicit_env_takes_precedence_over_inherit_env() {
        let key = "OAB_TEST_PRECEDENCE";
        std::env::set_var(key, "from_process");
        let mut explicit = std::collections::HashMap::new();
        explicit.insert(key.to_string(), "from_config".to_string());
        let inherit = vec![key.to_string()];

        let (result, inherited) = build_agent_env(&explicit, &inherit);

        assert_eq!(result.get(key).unwrap(), "from_config");
        assert!(!inherited.contains(&key.to_string()));
        std::env::remove_var(key);
    }

    #[test]
    fn inherit_env_copies_from_process() {
        let key = "OAB_TEST_INHERIT";
        std::env::set_var(key, "process_value");
        let explicit = std::collections::HashMap::new();
        let inherit = vec![key.to_string()];

        let (result, inherited) = build_agent_env(&explicit, &inherit);

        assert_eq!(result.get(key).unwrap(), "process_value");
        assert!(inherited.contains(&key.to_string()));
        std::env::remove_var(key);
    }

    #[test]
    fn inherit_env_skips_missing_vars() {
        let explicit = std::collections::HashMap::new();
        let inherit = vec!["OAB_TEST_NONEXISTENT_VAR_12345".to_string()];

        let (result, inherited) = build_agent_env(&explicit, &inherit);

        assert!(!result.contains_key("OAB_TEST_NONEXISTENT_VAR_12345"));
        assert!(inherited.is_empty());
    }

    /// Stands in for openab in `agents_die_with_openab`: spawns an agent from a
    /// tokio worker, as openab does, writes its pid and waits to be killed.
    #[cfg(target_os = "linux")]
    #[test]
    fn agents_die_with_openab_child() {
        let Some(pid_file) = std::env::var_os("OPENAB_PDEATHSIG_TEST_PID_FILE") else {
            return;
        };
        let rt = tokio::runtime::Runtime::new().unwrap();
        let agent = rt.block_on(async {
            tokio::spawn(async {
                super::baseline_command("sleep", &["600".into()], "/")
                    .stdin(std::process::Stdio::null())
                    .stdout(std::process::Stdio::null())
                    .stderr(std::process::Stdio::null())
                    .spawn()
                    .unwrap()
            })
            .await
            .unwrap()
        });
        std::fs::write(&pid_file, agent.id().unwrap().to_string()).unwrap();
        std::thread::sleep(std::time::Duration::from_secs(600));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn agents_die_with_openab() {
        let dir = tempfile::tempdir().unwrap();
        let pid_file = dir.path().join("agent.pid");
        let mut openab = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "acp::connection::tests::agents_die_with_openab_child",
            ])
            .env("OPENAB_PDEATHSIG_TEST_PID_FILE", &pid_file)
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();
        let wait = |done: &dyn Fn() -> bool| {
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
            while !done() && std::time::Instant::now() < deadline {
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            done()
        };
        assert!(
            wait(&|| std::fs::read_to_string(&pid_file).is_ok_and(|s| !s.is_empty())),
            "openab never spawned the agent"
        );
        let pid = std::fs::read_to_string(&pid_file).unwrap();
        let alive = || {
            std::fs::read_to_string(format!("/proc/{pid}/stat"))
                // Killed but not yet reaped by whoever inherited it counts as dead.
                .is_ok_and(|s| !s.rsplit_once(')').unwrap().1.trim_start().starts_with('Z'))
        };
        assert!(alive());
        openab.kill().unwrap(); // SIGKILL: openab gets no chance to clean up.
        openab.wait().unwrap();
        let died = wait(&|| !alive());
        if !died {
            unsafe { libc::kill(pid.parse().unwrap(), libc::SIGKILL) };
        }
        assert!(died, "agent {pid} outlived openab");
    }
}

#[cfg(all(test, unix))]
mod request_error_tests {
    use super::{AcpConnection, AcpRequestError};

    async fn load_against(script: &str) -> Result<(), AcpRequestError> {
        let args = vec!["-c".to_string(), script.to_string()];
        let mut conn = AcpConnection::spawn("sh", &args, ".", &Default::default(), &[])
            .await
            .unwrap();
        conn.session_load("sid", ".", &[], None).await
    }

    #[tokio::test]
    async fn an_agent_rejection_keeps_its_code() {
        let reply = r#"read line; printf '{"jsonrpc":"2.0","id":%s,"error":{"code":-32002,"message":"Resource not found"}}\n' "$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')"; sleep 5"#;
        match load_against(reply).await {
            Err(AcpRequestError::Agent(err)) => assert_eq!(err.code, -32002),
            other => panic!("expected an agent error, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn a_startup_failure_shows_the_agents_error_output() {
        let result = load_against("echo 'dsh: fatal uncaught exception: YAMLException: invalid config' >&2; read line; exit 1").await;
        let Err(error) = result else {
            panic!("expected a startup failure")
        };
        let message = crate::error_display::format_user_error(
            &crate::acp::pool::SessionStartError::Request(error),
        );
        assert!(
            message.contains("YAMLException: invalid config"),
            "{message}"
        );
    }

    #[tokio::test]
    async fn an_agent_that_exits_before_the_request_keeps_its_output() {
        let args = vec![
            "-c".into(),
            "echo 'Error: invalid config' >&2; exit 1".into(),
        ];
        let mut conn = AcpConnection::spawn("sh", &args, ".", &Default::default(), &[])
            .await
            .unwrap();
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        let error = conn.session_load("sid", ".", &[], None).await.unwrap_err();
        let message = crate::error_display::format_user_error(
            &crate::acp::pool::SessionStartError::Request(error),
        );
        assert!(message.contains("Error: invalid config"), "{message}");
    }

    #[tokio::test]
    async fn an_agent_that_exits_is_a_closed_connection() {
        match load_against("read line").await {
            Err(AcpRequestError::ConnectionClosed { method, .. }) => {
                assert_eq!(method, "session/load")
            }
            other => panic!("expected a closed connection, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn an_agent_that_offers_resume_is_restored_with_it() {
        let args = vec!["-c".to_string(), "read line".to_string()];
        let mut conn = AcpConnection::spawn("sh", &args, ".", &Default::default(), &[])
            .await
            .unwrap();
        conn.supports_resume_session = true;
        match conn.session_load("sid", ".", &[], None).await {
            Err(AcpRequestError::ConnectionClosed { method, .. }) => {
                assert_eq!(method, "session/resume")
            }
            other => panic!("expected a closed connection, got {other:?}"),
        }
    }
}

/// A process that outlived `kill_agent`'s grace must stop being routable even though its reader
/// has seen no EOF. No timing here: the reader stays alive for the whole test.
#[cfg(all(test, unix))]
mod retirement_tests {
    use super::AcpConnection;

    #[tokio::test]
    async fn a_retired_connection_stops_reporting_alive() {
        let args = vec!["-c".to_string(), "sleep 30".to_string()];
        let mut conn = AcpConnection::spawn("sh", &args, ".", &Default::default(), &[])
            .await
            .unwrap();
        assert!(conn.alive());
        conn.retire();
        assert!(
            !conn.alive(),
            "a retired connection must not take the next prompt"
        );
    }
}

/// The agent's process group is signalled once per connection: `kill_agent` and then dropping
/// the connection sent it SIGTERM twice, and a second stop signal can hang a process in the
/// group that is still handling the first (#4727).
#[cfg(all(test, unix))]
mod group_kill_tests {
    use super::AcpConnection;

    #[tokio::test]
    async fn killing_the_agent_then_dropping_the_connection_signals_the_group_once() {
        let dir = tempfile::tempdir().unwrap();
        let log = dir.path().join("signals");
        // A child of the agent, in its group, that counts the SIGTERMs it gets: `kill_agent`
        // SIGKILLs the agent itself.
        let child = dir.path().join("child.py");
        std::fs::write(
            &child,
            "import signal, sys, time\n\
             signal.signal(signal.SIGTERM, lambda *_: open(sys.argv[1], 'a').write('term\\n'))\n\
             open(sys.argv[1], 'a').close()\n\
             while True: time.sleep(1)\n",
        )
        .unwrap();
        let args = vec![
            "-c".to_string(),
            format!("python3 {} {} & wait", child.display(), log.display()),
        ];
        let mut conn = AcpConnection::spawn("sh", &args, ".", &Default::default(), &[])
            .await
            .unwrap();
        let terms = || {
            std::fs::read_to_string(&log)
                .ok()
                .map(|s| s.lines().count())
        };
        for _ in 0..200 {
            if terms().is_some() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        }

        conn.kill_agent();
        drop(conn);
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        assert_eq!(terms(), Some(1));
    }
}

#[cfg(test)]
mod reader_loop_tests {
    use super::*;
    use std::collections::HashMap;
    use std::sync::Arc;
    use tokio::io::{duplex, AsyncWriteExt};
    use tokio::sync::{mpsc, oneshot, Mutex};

    #[tokio::test]
    async fn permission_request_is_forwarded_to_the_active_subscriber() {
        let (agent_side, broker_side) = duplex(4096);
        let (broker_reader, _broker_writer) = tokio::io::split(broker_side);
        let pending = Arc::new(Mutex::new(HashMap::new()));
        let (notify_tx, mut notify_rx) = mpsc::channel(1);
        let subscriber: NotificationSender = Arc::new(Mutex::new(Some(notify_tx)));

        let idle: NotificationSender = Arc::new(Mutex::new(None));
        let reader = tokio::spawn(run_reader_loop(broker_reader, pending, subscriber, idle));
        let (_agent_reader, mut agent_writer) = tokio::io::split(agent_side);
        agent_writer
            .write_all(
                br#"{"jsonrpc":"2.0","id":41,"method":"session/request_permission","params":{"sessionId":"inner","toolCall":{"title":"kubectl patch"},"options":[{"optionId":"allow","kind":"allow_once"},{"optionId":"reject","kind":"reject_once"}]}}"#,
            )
            .await
            .unwrap();
        agent_writer.write_all(b"\n").await.unwrap();

        let forwarded =
            tokio::time::timeout(std::time::Duration::from_millis(100), notify_rx.recv())
                .await
                .expect("permission request must not be consumed by the broker")
                .expect("subscriber must remain connected");
        assert_eq!(forwarded.id, Some(41.into()));
        assert_eq!(
            forwarded.method.as_deref(),
            Some("session/request_permission")
        );

        reader.abort();
    }

    // The agent numbers its own requests independently of the broker's ids.
    // When an agent request id collides with a pending broker request id, the
    // request must still reach the subscriber as a request — not resolve the
    // pending entry as if it were the response (which ended real turns with
    // "(no response)" and left the agent blocked forever on the permission).
    #[tokio::test]
    async fn agent_request_with_colliding_id_does_not_resolve_pending() {
        let (agent_side, broker_side) = duplex(4096);
        let (broker_reader, _broker_writer) = tokio::io::split(broker_side);
        let pending = Arc::new(Mutex::new(HashMap::new()));
        let (prompt_tx, mut prompt_rx) = oneshot::channel();
        pending.lock().await.insert(3u64, prompt_tx);
        let (notify_tx, mut notify_rx) = mpsc::channel(4);
        let subscriber: NotificationSender = Arc::new(Mutex::new(Some(notify_tx)));

        let idle: NotificationSender = Arc::new(Mutex::new(None));
        let reader = tokio::spawn(run_reader_loop(
            broker_reader,
            pending.clone(),
            subscriber,
            idle,
        ));
        let (_agent_reader, mut agent_writer) = tokio::io::split(agent_side);
        // Agent-initiated request whose id collides with the pending prompt id 3.
        agent_writer
            .write_all(
                br#"{"jsonrpc":"2.0","id":3,"method":"session/request_permission","params":{"sessionId":"inner","options":[{"optionId":"allow","kind":"allow_once"}]}}"#,
            )
            .await
            .unwrap();
        agent_writer.write_all(b"\n").await.unwrap();

        let forwarded =
            tokio::time::timeout(std::time::Duration::from_millis(100), notify_rx.recv())
                .await
                .expect("colliding request must be forwarded, not swallowed")
                .expect("subscriber must remain connected");
        assert_eq!(
            forwarded.method.as_deref(),
            Some("session/request_permission"),
            "the request must keep its method so the recv loop can answer it"
        );
        assert!(
            pending.lock().await.contains_key(&3),
            "the pending prompt must remain unresolved"
        );
        assert!(
            prompt_rx.try_recv().is_err(),
            "the prompt oneshot must not fire from the agent's request"
        );

        // The real response (no method) still resolves the pending entry.
        agent_writer
            .write_all(br#"{"jsonrpc":"2.0","id":3,"result":{"stopReason":"end_turn"}}"#)
            .await
            .unwrap();
        agent_writer.write_all(b"\n").await.unwrap();
        let resolved = tokio::time::timeout(std::time::Duration::from_millis(100), prompt_rx)
            .await
            .expect("response must resolve the pending prompt")
            .expect("oneshot must deliver");
        assert!(resolved.result.is_some());

        reader.abort();
    }

    #[tokio::test]
    async fn notification_channel_backpressures_at_capacity() {
        let (tx, mut rx) = mpsc::channel::<JsonRpcMessage>(ACP_NOTIFICATION_CAPACITY);
        let message = || JsonRpcMessage {
            id: None,
            method: Some("session/update".into()),
            result: None,
            error: None,
            params: None,
            approval_token: None,
        };

        for _ in 0..ACP_NOTIFICATION_CAPACITY {
            tx.send(message()).await.unwrap();
        }
        let mut blocked = Box::pin(tx.send(message()));

        assert!(
            tokio::time::timeout(std::time::Duration::from_millis(10), &mut blocked)
                .await
                .is_err(),
            "a full subscriber channel must apply backpressure"
        );
        rx.recv().await.unwrap();
        tokio::time::timeout(std::time::Duration::from_secs(1), blocked)
            .await
            .expect("send should resume after capacity is released")
            .unwrap();
    }

    #[tokio::test]
    async fn blocked_notification_send_does_not_hold_subscriber_lock() {
        let (tx, _rx) = mpsc::channel::<JsonRpcMessage>(1);
        tx.send(JsonRpcMessage {
            id: None,
            method: Some("session/update".into()),
            result: None,
            error: None,
            params: None,
            approval_token: None,
        })
        .await
        .unwrap();
        let notify_tx: NotificationSender = Arc::new(Mutex::new(Some(tx)));
        let sender = current_notification_sender(&notify_tx).await.unwrap();
        let blocked = tokio::spawn(async move {
            sender
                .send(JsonRpcMessage {
                    id: None,
                    method: Some("session/update".into()),
                    result: None,
                    error: None,
                    params: None,
                    approval_token: None,
                })
                .await
        });

        tokio::task::yield_now().await;
        let _guard = tokio::time::timeout(std::time::Duration::from_millis(100), notify_tx.lock())
            .await
            .expect("subscriber replacement must not wait for channel capacity");
        blocked.abort();
    }

    /// Reader loop over an in-memory stdout, with a subscriber already attached.
    fn spawn_reader_loop() -> (
        tokio::io::DuplexStream,
        Arc<Mutex<HashMap<u64, oneshot::Sender<JsonRpcMessage>>>>,
        mpsc::Receiver<JsonRpcMessage>,
        JoinHandle<()>,
    ) {
        let (writer, reader) = duplex(8 * 1024);
        let pending = Arc::default();
        let (sub_tx, sub_rx) = mpsc::channel(ACP_NOTIFICATION_CAPACITY);
        let handle = tokio::spawn(run_reader_loop(
            reader,
            Arc::clone(&pending),
            Arc::new(Mutex::new(Some(sub_tx))),
            Arc::new(Mutex::new(None)),
        ));
        (writer, pending, sub_rx, handle)
    }

    /// #732 stale-id path: when a response arrives for an id the broker has
    /// already abandoned, the reader must (a) not crash, (b) leave `pending`
    /// untouched, and (c) still forward the message to whoever is currently
    /// subscribed — the adapter recv loop is responsible for filtering by
    /// request_id so the stray response never leaks into the next prompt.
    #[tokio::test]
    async fn stale_id_response_is_forwarded_without_pending_entry() {
        let (mut agent_stdout_writer, pending, mut sub_rx, handle) = spawn_reader_loop();

        let stale = b"{\"jsonrpc\":\"2.0\",\"id\":42,\"result\":{\"stopReason\":\"ok\"}}\n";
        agent_stdout_writer.write_all(stale).await.unwrap();
        agent_stdout_writer.flush().await.unwrap();

        let forwarded = tokio::time::timeout(std::time::Duration::from_secs(2), sub_rx.recv())
            .await
            .expect("subscriber should receive stale message before timeout")
            .expect("subscriber channel should not be closed");
        assert_eq!(forwarded.id, Some(42.into()));
        assert!(pending.lock().await.is_empty());

        drop(agent_stdout_writer);
        handle.await.unwrap();
    }

    /// JSON-RPC lets an agent pick string ids for its own requests, and Antigravity does
    /// for `session/request_permission`. Such a request must reach the subscriber (which
    /// answers it with the same id), not vanish as an unparsable line and leave the
    /// agent waiting for an answer until the inactivity timeout.
    #[tokio::test]
    async fn agent_request_with_a_string_id_is_forwarded() {
        let (mut agent_stdout_writer, _pending, mut sub_rx, handle) = spawn_reader_loop();

        let request = json!({
            "jsonrpc": "2.0",
            "id": "front:3",
            "method": "session/request_permission",
            "params": {"sessionId": "s1", "options": [{"optionId": "allow", "kind": "allow_once"}]},
        });
        agent_stdout_writer
            .write_all(format!("{request}\n").as_bytes())
            .await
            .unwrap();
        agent_stdout_writer.flush().await.unwrap();

        let forwarded = tokio::time::timeout(std::time::Duration::from_secs(2), sub_rx.recv())
            .await
            .expect("the permission request should reach the subscriber")
            .expect("subscriber channel should not be closed");
        assert_eq!(json!(forwarded.id), json!("front:3"));
        assert_eq!(forwarded.method.as_deref(), Some("session/request_permission"));

        drop(agent_stdout_writer);
        handle.await.unwrap();
    }

    /// Matched-id path: when a response's id is in `pending`, the loop must
    /// resolve the oneshot AND forward a copy to the subscriber so the
    /// adapter's recv loop sees the completion. Guards against regressions
    /// that would suppress the forward branch while keeping resolve.
    #[tokio::test]
    async fn matched_id_response_resolves_pending_and_forwards() {
        let (mut agent_stdout_writer, pending, mut sub_rx, handle) = spawn_reader_loop();
        let (resp_tx, resp_rx) = oneshot::channel();
        pending.lock().await.insert(7, resp_tx);

        let payload = b"{\"jsonrpc\":\"2.0\",\"id\":7,\"result\":{\"stopReason\":\"end_turn\"}}\n";
        agent_stdout_writer.write_all(payload).await.unwrap();
        agent_stdout_writer.flush().await.unwrap();

        let resolved = tokio::time::timeout(std::time::Duration::from_secs(2), resp_rx)
            .await
            .expect("oneshot should resolve")
            .expect("oneshot should not be cancelled");
        assert_eq!(resolved.id, Some(7.into()));

        let forwarded = tokio::time::timeout(std::time::Duration::from_secs(2), sub_rx.recv())
            .await
            .expect("subscriber should receive forwarded copy")
            .expect("subscriber channel should not be closed");
        assert_eq!(forwarded.id, Some(7.into()));
        assert!(pending.lock().await.is_empty());

        drop(agent_stdout_writer);
        handle.await.unwrap();
    }

    /// Regression: the background listener must outlive the turn it was
    /// installed after. A turn that ends without `prompt_done` leaves its own
    /// (now closed) sender parked in `notify_tx`; every agent-initiated update
    /// after it — a background task reporting back, a ScheduleWakeup — used to
    /// be dropped there until the next client prompt.
    #[tokio::test]
    async fn notification_falls_back_to_idle_subscriber_when_the_turn_is_gone() {
        let (mut agent_stdout_writer, agent_stdout_reader) = duplex(8 * 1024);
        let pending: Arc<Mutex<HashMap<u64, oneshot::Sender<JsonRpcMessage>>>> =
            Arc::new(Mutex::new(HashMap::new()));

        // The turn is gone: its receiver dropped with the task's stack frame.
        let (turn_tx, turn_rx) = mpsc::channel::<JsonRpcMessage>(ACP_NOTIFICATION_CAPACITY);
        drop(turn_rx);
        let notify_tx: NotificationSender = Arc::new(Mutex::new(Some(turn_tx)));

        let (idle_tx, mut idle_rx) = mpsc::channel(ACP_NOTIFICATION_CAPACITY);
        let idle_notify_tx: NotificationSender = Arc::new(Mutex::new(Some(idle_tx)));

        let handle = tokio::spawn(run_reader_loop(
            agent_stdout_reader,
            pending.clone(),
            notify_tx.clone(),
            idle_notify_tx.clone(),
        ));

        agent_stdout_writer
            .write_all(
                br#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"inner","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"background task finished"}}}}"#,
            )
            .await
            .unwrap();
        agent_stdout_writer.write_all(b"\n").await.unwrap();
        agent_stdout_writer.flush().await.unwrap();

        let forwarded = tokio::time::timeout(std::time::Duration::from_secs(2), idle_rx.recv())
            .await
            .expect("idle subscriber should receive the autonomous update")
            .expect("idle subscriber channel should not be closed");
        assert_eq!(forwarded.method.as_deref(), Some("session/update"));

        drop(agent_stdout_writer);
        handle.await.unwrap();
    }

    #[test]
    fn session_activity_touch_advances_last_active() {
        let activity = SessionActivity::new();
        // Warm the monotonic clock past zero so a backdated value is older.
        std::thread::sleep(std::time::Duration::from_millis(10));
        activity.set_last_active_ms(0);
        let before = activity.age();
        activity.touch();
        assert!(activity.age() < before);
        // Backdated last_active yields a positive age; touch resets it near zero.
        activity.set_last_active_ms(0);
        assert!(activity.age() >= std::time::Duration::from_millis(10));
        activity.touch();
        assert!(activity.age() < std::time::Duration::from_secs(60));
        // A future timestamp must not underflow: age saturates at zero.
        activity.set_last_active_ms(u64::MAX);
        assert_eq!(activity.age(), std::time::Duration::ZERO);
    }

    #[test]
    fn session_activity_keeps_only_the_announced_process_death() {
        let activity = SessionActivity::new();
        activity.note_stderr("Session x: Claude Agent process died: terminated by signal SIGKILL");
        assert_eq!(activity.process_death(), None);
        activity.note_stderr("nuphos-process-death: Claude Code ran out of memory.");
        assert_eq!(
            activity.process_death().as_deref(),
            Some("Claude Code ran out of memory.")
        );
    }

    #[test]
    fn stderr_tail_is_bounded_redacted_and_reset_per_prompt() {
        let activity = SessionActivity::new();
        assert_eq!(activity.stderr_tail(), None);
        for i in 0..30 {
            activity.note_stderr(&format!("Error: step {i} failed"));
        }
        let tail = activity.stderr_tail().unwrap();
        assert_eq!(tail.lines().count(), STDERR_TAIL_LINES);
        assert!(tail.starts_with("Error: step 10") && tail.ends_with("step 29 failed"));

        activity.note_stderr("Authorization: Bearer abc123");
        activity.note_stderr("Error: cannot resume sess_0f8c2b9e-0000-4000-8000-000000000000");
        activity.note_stderr("Error: ```injected fence");
        let tail = activity.stderr_tail().unwrap();
        assert!(!tail.contains("abc123"));
        assert!(tail.contains("[line withheld: it may contain a credential]"));
        assert!(!tail.contains("sess_0f8c2b9e"));
        assert!(!tail.contains("```"));

        activity.note_stderr(&format!("Error: {}", "x".repeat(3_000)));
        let tail = activity.stderr_tail().unwrap();
        assert!(tail.len() <= STDERR_TAIL_BYTES);
        assert!(tail.ends_with('…'), "a long line is cut, not dropped");

        activity.set_in_flight(true);
        assert_eq!(activity.stderr_tail(), None);
    }

    #[test]
    fn stderr_tail_keeps_failures_and_never_a_credential() {
        let leaks = [
            "NUPHOS_TOKEN=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl failed",
            "Error: request failed with eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln",
            "Error: AWS AKIAIOSFODNN7EXAMPLE was denied",
            "Error: connect postgres://admin:hunter2@db.internal:5432/app refused",
            "Error: fetch https://user:pw@example.com/x failed",
            "Error: invalid key AIzaSyA1234567890abcdefghijklmnopqrstu",
            "Error: glpat-abcdefghijklmnopqrst rejected",
            "Error: npm_abcdefghijklmnopqrstuvwxyz0123 unauthorized",
            "Error: sk_live_abcdef123456 declined",
            "Error: header Basic dXNlcjpwYXNzd29yZA== refused",
            "Error: GITHUB_PAT: github_pat_11ABCDEFG denied",
        ];
        for leak in leaks {
            assert_eq!(
                redact_stderr_line(leak).as_deref(),
                Some("[line withheld: it may contain a credential]"),
                "{leak}"
            );
        }

        // A multi-line private key: its body and END line are not failures, so none of it is kept.
        let activity = SessionActivity::new();
        for line in [
            "-----BEGIN EC PRIVATE KEY-----",
            "MHcCAQEEIBkg4LVWM9nuwNSk3yByxZpYRTBnVJk5oa8+3yZx2EwJoAoGCCqGSM49",
            "AwEHoUQDQgAE7zLHXl9C9KzJSlp0Pa0yA+0zSAJUKsXTv2VtzOdQzv6L4a8pAbJ1",
            "-----END EC PRIVATE KEY-----",
            "listening on port 8080",
        ] {
            activity.note_stderr(line);
        }
        let tail = activity.stderr_tail().unwrap_or_default();
        assert!(!tail.contains("MHcCAQEE") && !tail.contains("AwEHoUQ"), "{tail}");
        assert!(!tail.contains("listening on port"));

        // The cause survives; the opaque session-home hash in its path does not.
        let enospc = redact_stderr_line(
            "Error: ENOSPC: no space left on device, mkdir '/home/node/.nuphos/session-homes/3f9a2b7c1d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f5061728394a5b6c7d8e'",
        )
        .unwrap();
        assert!(enospc.contains("ENOSPC: no space left on device"));
        assert!(enospc.contains("[redacted]") && !enospc.contains("3f9a2b7c1d4e"));
    }

    #[test]
    fn a_bare_internal_error_gains_the_recent_stderr() {
        let activity = SessionActivity::new();
        activity.note_stderr("Error: ENOSPC: no space left on device, mkdir '/home/node/x'");
        let bare = JsonRpcMessage {
            id: Some(7.into()),
            method: None,
            result: None,
            error: Some(crate::acp::protocol::JsonRpcError {
                code: -32603,
                message: "Internal error".into(),
                data: Some(json!({})),
            }),
            params: None,
            approval_token: None,
        };

        let enriched = with_recent_stderr(bare, &activity);
        let detail = enriched.error.unwrap().data_message().unwrap().to_string();
        assert!(detail.starts_with("The agent gave no error details."));
        assert!(detail.contains("ENOSPC: no space left on device"));
    }

    #[test]
    fn an_error_with_its_own_detail_or_another_code_is_left_alone() {
        let activity = SessionActivity::new();
        activity.note_stderr("unrelated noise");
        let error = |code, data| JsonRpcMessage {
            id: Some(7.into()),
            method: None,
            result: None,
            error: Some(crate::acp::protocol::JsonRpcError {
                code,
                message: "Internal error".into(),
                data,
            }),
            params: None,
            approval_token: None,
        };

        let detailed = with_recent_stderr(
            error(-32603, Some(json!({"message": "model not found"}))),
            &activity,
        );
        assert_eq!(
            detailed.error.unwrap().data_message().as_deref(),
            Some("model not found")
        );
        let auth = with_recent_stderr(error(-32000, None), &activity);
        assert_eq!(auth.error.unwrap().data, None);
    }

    #[test]
    fn session_activity_agent_relay_age_is_none_until_the_relay_stamps_it() {
        let activity = SessionActivity::new();
        // An ordinary session that only ever served client prompts must stay
        // evictable: touch() and set_in_flight() are not relay activity.
        activity.touch();
        activity.set_in_flight(true);
        assert!(activity.agent_relay_age().is_none());
        activity.mark_agent_relay();
        assert!(activity
            .agent_relay_age()
            .is_some_and(|age| age < std::time::Duration::from_secs(60)));
    }

    #[test]
    fn session_activity_permission_wait_keeps_its_original_start() {
        let activity = SessionActivity::new();

        assert!(activity.agent_permission_wait_age().is_none());
        activity.begin_agent_permission_wait();
        let first = activity.agent_permission_wait_age();

        assert!(first.is_some());
        // A second request while one is open must not restart the clock, or a
        // chatty agent could keep a stale wait looking fresh forever.
        activity.begin_agent_permission_wait();
        assert!(activity.agent_permission_wait_age() >= first);
        activity.end_agent_permission_wait();
        assert!(activity.agent_permission_wait_age().is_none());
    }

    #[test]
    fn stop_deadline_belongs_only_to_the_prompt_that_received_it() {
        let activity = SessionActivity::new();
        assert!(activity.begin_stop().is_none());
        activity.set_in_flight(true);
        let first = activity.begin_stop().unwrap();
        activity.touch();
        assert!(activity.begin_stop().is_none());
        assert!(first.upgrade().is_some());
        activity.set_in_flight(false);
        assert!(first.upgrade().is_none());
        activity.set_in_flight(true);
        let next = activity.begin_stop().unwrap();
        assert!(!first.ptr_eq(&next));
        assert!(first.upgrade().is_none());
        assert!(next.upgrade().is_some());
    }

    #[test]
    fn session_activity_set_in_flight_round_trips() {
        let activity = SessionActivity::new();
        assert!(!activity.in_flight());
        activity.set_in_flight(true);
        assert!(activity.in_flight());
        activity.set_in_flight(false);
        assert!(!activity.in_flight());
    }

    #[test]
    fn session_activity_prompt_permission_wait_round_trips() {
        let activity = SessionActivity::new();
        assert!(activity.prompt_permission_wait_age().is_none());
        activity.begin_prompt_permission_wait();
        assert!(activity.prompt_permission_wait_age().is_some());
        activity.end_prompt_permission_wait();
        assert!(activity.prompt_permission_wait_age().is_none());
        activity.begin_prompt_permission_wait();
        activity.set_in_flight(false);
        assert!(activity.prompt_permission_wait_age().is_none());
    }

    #[test]
    fn wait_phase_is_idle_by_default() {
        let activity = SessionActivity::new();
        assert_eq!(activity.wait_phase()["phase"], "idle");
    }

    #[test]
    fn wait_phase_reports_prompt_in_flight() {
        let activity = SessionActivity::new();
        activity.set_in_flight(true);
        assert_eq!(activity.wait_phase()["phase"], "prompt_in_flight");
    }

    #[test]
    fn wait_phase_reports_agent_relay_when_only_the_relay_is_active() {
        let activity = SessionActivity::new();
        activity.mark_agent_relay();
        assert_eq!(activity.wait_phase()["phase"], "agent_relay");
    }

    #[test]
    fn wait_phase_prefers_prompt_permission_wait_over_in_flight() {
        let activity = SessionActivity::new();
        activity.set_in_flight(true);
        activity.begin_prompt_permission_wait();
        assert_eq!(activity.wait_phase()["phase"], "prompt_permission_wait");
    }

    #[test]
    fn wait_phase_prefers_agent_permission_wait_over_agent_relay() {
        let activity = SessionActivity::new();
        activity.mark_agent_relay();
        activity.begin_agent_permission_wait();
        assert_eq!(activity.wait_phase()["phase"], "agent_permission_wait");
    }

    #[test]
    fn wait_phase_prefers_prompt_permission_wait_over_agent_permission_wait() {
        let activity = SessionActivity::new();
        activity.begin_agent_permission_wait();
        activity.begin_prompt_permission_wait();
        assert_eq!(activity.wait_phase()["phase"], "prompt_permission_wait");
    }

    #[test]
    fn wait_phase_elapsed_ms_tracks_the_open_wait() {
        let activity = SessionActivity::new();
        activity.begin_prompt_permission_wait();
        std::thread::sleep(std::time::Duration::from_millis(50));
        let elapsed = activity.wait_phase()["phaseElapsedMs"].as_u64().unwrap();
        // A generous lower bound: CI runners can undercount a short sleep by a
        // few ms, and this only needs to prove elapsed time is tracked at all.
        assert!(elapsed >= 20, "elapsed was {elapsed}ms");
    }

    #[tokio::test]
    async fn replacing_idle_receiver_does_not_report_a_connection_failure() {
        let (mut writer, reader) = duplex(8192);
        let activity = Arc::new(super::SessionActivity::new());
        let (old_tx, mut old_rx) = mpsc::channel(ACP_NOTIFICATION_CAPACITY);
        let notify: NotificationSender = Arc::new(Mutex::new(Some(old_tx.clone())));
        let idle: NotificationSender = Arc::new(Mutex::new(Some(old_tx)));
        let handle = tokio::spawn(super::run_reader_loop_with_state(
            reader,
            Arc::new(Mutex::new(HashMap::new())),
            notify.clone(),
            idle.clone(),
            Some(activity.clone()),
            None,
        ));
        let frame = b"{\"jsonrpc\":\"2.0\",\"method\":\"session/update\",\"params\":{\"update\":{\"sessionUpdate\":\"agent_message_chunk\",\"content\":{\"type\":\"text\",\"text\":\"working\"}}}}\n";
        writer.write_all(frame).await.unwrap();
        assert!(old_rx.recv().await.is_some());
        // The exact prompt_done handoff drops the old relay's final senders.
        let (next_tx, mut next_rx) = mpsc::channel(ACP_NOTIFICATION_CAPACITY);
        *idle.lock().await = Some(next_tx.clone());
        *notify.lock().await = Some(next_tx);
        assert!(old_rx.recv().await.is_none());
        assert!(!activity.connection_ended());
        writer.write_all(frame).await.unwrap();
        assert!(next_rx.recv().await.is_some());
        // A real EOF still ends the replacement relay with a failure signal.
        drop(writer);
        handle.await.unwrap();
        assert!(next_rx.recv().await.is_none());
        assert!(activity.connection_ended());
    }

    #[tokio::test]
    async fn reader_loop_clears_pending_approval_on_undelivered_drop_and_eof() {
        let perm_frame = b"{\"jsonrpc\":\"2.0\",\"id\":42,\"method\":\"session/request_permission\",\"params\":{\"sessionId\":\"sess_1\",\"options\":[]}}\n";

        // Case 1: permission request arrives with no active or idle subscriber.
        // Dropping the frame without a recipient must clear pending approval immediately.
        let (mut writer1, reader1) = duplex(8192);
        let activity1 = Arc::new(super::SessionActivity::new());
        let handle1 = tokio::spawn(super::run_reader_loop_with_state(
            reader1,
            Arc::new(Mutex::new(HashMap::new())),
            Arc::new(Mutex::new(None)),
            Arc::new(Mutex::new(None)),
            Some(activity1.clone()),
            None,
        ));
        writer1.write_all(perm_frame).await.unwrap();
        // Send a second harmless frame and wait briefly so the first frame has been processed.
        writer1
            .write_all(b"{\"jsonrpc\":\"2.0\",\"method\":\"session/update\",\"params\":{}}\n")
            .await
            .unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
        while activity1.autonomous_activity_age().is_none() {
            assert!(std::time::Instant::now() < deadline);
            tokio::time::sleep(std::time::Duration::from_millis(5)).await;
        }
        assert!(
            !activity1.has_pending_approval(),
            "undelivered permission request must not leak pending approval"
        );
        drop(writer1);
        handle1.await.unwrap();

        // Case 2: permission request IS delivered, then connection hits EOF before approval resolves.
        let (mut writer2, reader2) = duplex(8192);
        let activity2 = Arc::new(super::SessionActivity::new());
        let (idle_tx, mut idle_rx) = mpsc::channel(ACP_NOTIFICATION_CAPACITY);
        let handle2 = tokio::spawn(super::run_reader_loop_with_state(
            reader2,
            Arc::new(Mutex::new(HashMap::new())),
            Arc::new(Mutex::new(None)),
            Arc::new(Mutex::new(Some(idle_tx))),
            Some(activity2.clone()),
            None,
        ));
        writer2.write_all(perm_frame).await.unwrap();
        let delivered = idle_rx.recv().await.expect("permission frame delivered");
        assert_eq!(
            delivered.method.as_deref(),
            Some("session/request_permission")
        );
        assert!(activity2.has_pending_approval());

        drop(writer2);
        handle2.await.unwrap();
        assert!(activity2.connection_ended());
        assert!(
            !activity2.has_pending_approval(),
            "EOF must clear open pending approvals so capacity is never leaked"
        );
    }

    #[tokio::test]
    async fn queued_permission_request_dropped_unread_releases_pending_approval() {
        let perm_frame = b"{\"jsonrpc\":\"2.0\",\"id\":99,\"method\":\"session/request_permission\",\"params\":{\"sessionId\":\"sess_1\",\"options\":[]}}\n";
        let (mut writer, reader) = duplex(8192);
        let activity = Arc::new(super::SessionActivity::new());
        let (idle_tx, idle_rx) = mpsc::channel(ACP_NOTIFICATION_CAPACITY);
        let handle = tokio::spawn(super::run_reader_loop_with_state(
            reader,
            Arc::new(Mutex::new(HashMap::new())),
            Arc::new(Mutex::new(None)),
            Arc::new(Mutex::new(Some(idle_tx))),
            Some(activity.clone()),
            None,
        ));

        // Send a permission request into the idle channel and confirm it is tracked.
        writer.write_all(perm_frame).await.unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
        while !activity.has_pending_approval() {
            assert!(std::time::Instant::now() < deadline);
            tokio::time::sleep(std::time::Duration::from_millis(5)).await;
        }
        // Wait briefly so the frame is queued inside `idle_rx` while the reader stays alive.
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        assert!(!activity.connection_ended());

        // Drop the receiver WITHOUT reading the queued permission message.
        drop(idle_rx);

        assert!(
            !activity.has_pending_approval(),
            "dropping an unread queued permission request must release the approval count immediately"
        );

        drop(writer);
        handle.await.unwrap();
    }

    #[test]
    fn wait_for_stopping_agents_releases_mutex_while_joining_handles() {
        use std::sync::{Arc as StdArc, Barrier};

        let entered = StdArc::new(Barrier::new(2));
        let release = StdArc::new(Barrier::new(2));
        let entered_bg = StdArc::clone(&entered);
        let release_bg = StdArc::clone(&release);

        super::track_stopping_thread(std::thread::spawn(move || {
            entered_bg.wait();
            release_bg.wait();
        }));
        entered.wait();

        let waiter = std::thread::spawn(super::wait_for_stopping_agents);

        // Poll until `wait_for_stopping_agents` has drained `STOPPING` and is blocked in `.join()`.
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
        loop {
            if let Ok(guard) = super::STOPPING.try_lock() {
                if guard.is_empty() {
                    break;
                }
            }
            assert!(
                std::time::Instant::now() < deadline,
                "wait_for_stopping_agents must not hold STOPPING lock while joining"
            );
            std::thread::sleep(std::time::Duration::from_millis(5));
        }

        // Concurrent teardown registration must succeed while `wait_for_stopping_agents` is joining.
        super::track_stopping_thread(std::thread::spawn(|| {}));

        release.wait();
        waiter.join().unwrap();
        super::wait_for_stopping_agents();
    }

    #[test]
    fn windows_taskkill_status_interpretation_requires_confirmed_exit() {
        assert!(super::windows_taskkill_confirmed_gone(Some(0), false));
        assert!(!super::windows_taskkill_confirmed_gone(Some(0), true));
        // Without a Job Object, exit code 128 only says the root PID is absent
        // and cannot confirm descendants exited, so fallback fails closed.
        assert!(!super::windows_taskkill_confirmed_gone(Some(128), false));
        assert!(!super::windows_taskkill_confirmed_gone(Some(128), true));
        assert!(!super::windows_taskkill_confirmed_gone(Some(1), false));
        assert!(!super::windows_taskkill_confirmed_gone(Some(5), false));
        assert!(!super::windows_taskkill_confirmed_gone(None, false));
    }

    #[test]
    fn windows_attach_job_and_resume_fails_closed_and_validates_resume_count() {
        use std::sync::atomic::{AtomicUsize, Ordering};

        // 1. ResumeThread validation: accept ONLY previous suspend count == 1.
        assert!(super::validate_resume_thread_count(1, || {
            panic!("os_error must not be queried on success")
        })
        .is_ok());
        for bad in [0u32, 2, 3] {
            let err = super::validate_resume_thread_count(bad, || {
                panic!("os_error must not be queried for non-MAX count")
            })
            .expect_err("non-1 ResumeThread suspend count must fail closed");
            assert!(err.to_string().contains("expected 1"), "unexpected: {err}");
        }
        let max_err =
            super::validate_resume_thread_count(u32::MAX, || std::io::Error::from_raw_os_error(5))
                .expect_err("u32::MAX must surface OS error");
        assert_eq!(max_err.raw_os_error(), Some(5));

        // 2. When Job Object assignment fails, resume must NEVER be invoked.
        let resume_calls = AtomicUsize::new(0);
        let err = super::try_attach_job_and_resume::<u32>(
            || Err(std::io::Error::other("AssignProcessToJobObject failed")),
            || {
                resume_calls.fetch_add(1, Ordering::SeqCst);
                Ok(())
            },
        )
        .expect_err("failed job attachment must fail closed");
        assert!(err.0.is_none(), "no job handle should be returned");
        assert_eq!(
            resume_calls.load(Ordering::SeqCst),
            0,
            "suspended child must never be resumed when Job Object attachment fails"
        );

        // 3. When ResumeThread returns != 1, error carries the attached job for teardown.
        let err = super::try_attach_job_and_resume(
            || Ok(42u32),
            || {
                super::validate_resume_thread_count(2, || {
                    std::io::Error::other("unexpected os error")
                })
            },
        )
        .expect_err("ResumeThread count != 1 must fail closed");
        assert_eq!(err.0, Some(42u32));

        // 4. Happy path: attach succeeds and ResumeThread == 1 returns the Job handle.
        let job = super::try_attach_job_and_resume(
            || Ok(99u32),
            || {
                super::validate_resume_thread_count(1, || {
                    std::io::Error::other("unexpected os error")
                })
            },
        )
        .expect("attach + ResumeThread == 1 must succeed");
        assert_eq!(job, 99u32);
    }

    #[test]
    fn shared_teardown_handle_coordinates_detached_drop_and_blocking_waiters() {
        use std::sync::{
            atomic::{AtomicUsize, Ordering},
            Arc, Barrier,
        };

        // Scenario 1: Drop calls `terminate_detached()` first while multiple waiters
        // call `terminate_and_wait()`. Backend must run strictly once and all waiters
        // must observe `true` (never falling back to PID-based exit-code-128 checks).
        let calls = Arc::new(AtomicUsize::new(0));
        let entered = Arc::new(Barrier::new(2));
        let release = Arc::new(Barrier::new(2));

        let calls_run = Arc::clone(&calls);
        let entered_run = Arc::clone(&entered);
        let release_run = Arc::clone(&release);
        let handle = super::ProcessTeardownHandle::mock(move || {
            calls_run.fetch_add(1, Ordering::SeqCst);
            entered_run.wait();
            release_run.wait();
            true
        });

        handle.terminate_detached();
        entered.wait();

        let h1 = handle.clone();
        let h2 = handle.clone();
        let w1 = std::thread::spawn(move || h1.terminate_and_wait());
        let w2 = std::thread::spawn(move || h2.terminate_and_wait());

        // Calling terminate_detached() again while InProgress is a no-op.
        handle.terminate_detached();
        release.wait();

        assert!(w1.join().unwrap());
        assert!(w2.join().unwrap());
        // Already Finished(true): subsequent waiter returns immediately without re-running.
        assert!(handle.terminate_and_wait());
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        super::wait_for_stopping_agents();

        // Scenario 2: Failure (`false`) from the shared handle propagates cleanly to all waiters.
        let fail_calls = Arc::new(AtomicUsize::new(0));
        let fail_calls_run = Arc::clone(&fail_calls);
        let fail_handle = super::ProcessTeardownHandle::mock(move || {
            fail_calls_run.fetch_add(1, Ordering::SeqCst);
            std::thread::sleep(std::time::Duration::from_millis(25));
            false
        });
        fail_handle.terminate_detached();
        assert!(!fail_handle.terminate_and_wait());
        assert!(!fail_handle.terminate_and_wait());
        assert_eq!(fail_calls.load(Ordering::SeqCst), 1);
        super::wait_for_stopping_agents();
    }

    #[cfg(windows)]
    #[test]
    fn windows_job_suspended_spawn_captures_descendants_and_confirms_exit() {
        use std::os::windows::io::AsRawHandle;
        use std::os::windows::process::CommandExt;

        let marker = std::env::temp_dir().join(format!(
            "openab-win-job-test-{}-{}.txt",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let script = format!(
            "start /b cmd /c \"ping -n 30 127.0.0.1 >nul\" & echo ready>\"{}\" & ping -n 30 127.0.0.1 >nul",
            marker.display()
        );
        let mut child = std::process::Command::new("cmd")
            .args(["/C", &script])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .creation_flags(super::windows_job::SPAWN_CREATION_FLAGS)
            .spawn()
            .expect("spawn suspended cmd");

        let pid = child.id();
        let job = super::windows_job::JobHandle::assign_process(child.as_raw_handle())
            .expect("assign suspended child to Job Object");
        super::windows_job::resume_process_threads(pid)
            .expect("resume suspended child primary thread");

        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while !marker.exists() {
            assert!(
                std::time::Instant::now() < deadline,
                "resumed child did not run and create marker"
            );
            std::thread::sleep(std::time::Duration::from_millis(20));
        }

        let handle = super::ProcessTeardownHandle::new_windows(i32::try_from(pid).ok(), Some(job));
        // Simulate Drop initiating detached teardown while pool waits on the same shared handle.
        handle.terminate_detached();
        assert!(
            handle.terminate_and_wait(),
            "shared Job Object handle must confirm active_processes == 0"
        );
        assert!(
            handle.terminate_and_wait(),
            "repeated confirmation on shared Job Object handle must stay true"
        );
        let _ = child.wait();
        let _ = std::fs::remove_file(&marker);
        super::wait_for_stopping_agents();
    }
}

#[cfg(test)]
async fn run_reader_loop<R: AsyncRead + Unpin + Send + 'static>(
    reader: R,
    pending: Arc<Mutex<HashMap<u64, oneshot::Sender<JsonRpcMessage>>>>,
    notify_tx: NotificationSender,
    idle_notify_tx: NotificationSender,
) {
    run_reader_loop_with_state(reader, pending, notify_tx, idle_notify_tx, None, None).await;
}
