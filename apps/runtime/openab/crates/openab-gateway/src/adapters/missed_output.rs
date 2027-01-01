//! What an agent says while no client holds its session.
//!
//! A server that restarts drops its connection and the agent goes on. Its output is kept here, in
//! order, until the next `session/resume` takes it, so an answer that ends in between still arrives.
use serde_json::Value;
use std::{
    collections::{HashMap, VecDeque},
    sync::Mutex,
    time::{Duration, Instant},
};

const KEPT_FOR: Duration = Duration::from_secs(60 * 60);
const MAX_SESSION_BYTES: usize = 4 * 1024 * 1024;

#[derive(Default)]
pub struct MissedOutput(Mutex<HashMap<String, Missed>>);

struct Missed {
    /// Each payload as sent, and whether it is a `runtime_state`.
    updates: VecDeque<(String, bool)>,
    bytes: usize,
    snapshot: Option<String>,
    /// The state the oldest update left was said in: a client ignores text outside an active one.
    cut_state: Option<String>,
    last: Instant,
}

impl MissedOutput {
    /// Keeps one `session/update` payload. Over the limit the oldest go first: the end of an
    /// answer matters most.
    pub fn keep(&self, channel: &str, update: Value) {
        let now = Instant::now();
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        all.retain(|_, missed| now.duration_since(missed.last) < KEPT_FOR);
        let missed = all.entry(channel.into()).or_insert_with(|| Missed {
            updates: VecDeque::new(),
            bytes: 0,
            snapshot: None,
            cut_state: None,
            last: now,
        });
        missed.last = now;
        let is_state = update["sessionUpdate"] == "runtime_state";
        let update = update.to_string();
        if is_state {
            if missed.snapshot.as_ref() == Some(&update) {
                return;
            }
            missed.snapshot = Some(update.clone());
        }
        missed.bytes += update.len();
        missed.updates.push_back((update, is_state));
        while missed.bytes > MAX_SESSION_BYTES {
            let Some((cut, is_state)) = missed.updates.pop_front() else {
                break;
            };
            missed.bytes -= cut.len();
            if is_state {
                missed.cut_state = Some(cut);
            }
        }
    }

    /// Hands over what was kept as `session/update` frames, oldest first.
    pub fn take(&self, channel: &str, session_id: &str) -> Vec<String> {
        let missed = self
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(channel)
            .filter(|missed| missed.last.elapsed() < KEPT_FOR);
        missed
            .into_iter()
            .flat_map(|missed| {
                let updates = missed.updates.into_iter().map(|(update, _)| update);
                missed.cut_state.into_iter().chain(updates)
            })
            .map(|update| {
                let session = Value::from(session_id);
                format!(
                    r#"{{"jsonrpc":"2.0","method":"session/update","params":{{"sessionId":{session},"update":{update}}}}}"#
                )
            })
            .collect()
    }

    pub fn forget(&self, channel: &str) {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(channel);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn keeps_the_end_of_an_answer_within_the_limit_and_hands_it_over_once() {
        let missed = MissedOutput::default();
        let chunk = "x".repeat(1024 * 1024);
        let active = json!({"sessionUpdate": "runtime_state", "snapshot": {"state": "active"}});
        missed.keep("acp_a", active.clone());
        for n in 0..6 {
            missed.keep("acp_a", json!({"n": n, "text": chunk}));
        }
        missed.keep("acp_b", json!({"n": 9}));

        let frames = missed.take("acp_a", "sess_a");
        assert!(frames.iter().map(String::len).sum::<usize>() <= MAX_SESSION_BYTES + 1024);
        let first: Value = serde_json::from_str(&frames[0]).unwrap();
        assert_eq!(first["params"]["update"], active);
        let last: Value = serde_json::from_str(frames.last().unwrap()).unwrap();
        assert_eq!(last["params"]["update"]["n"], 5);
        assert_eq!(last["params"]["sessionId"], "sess_a");
        assert!(missed.take("acp_a", "sess_a").is_empty());

        missed.forget("acp_b");
        assert!(missed.take("acp_b", "sess_b").is_empty());
    }
}
