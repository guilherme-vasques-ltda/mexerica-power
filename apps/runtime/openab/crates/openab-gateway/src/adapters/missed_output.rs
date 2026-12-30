//! What an agent says while no client holds its session.
//!
//! A server that restarts drops its connection and the agent goes on. Its output is kept here, in
//! order, until the next `session/resume` takes it, so an answer that ends in between still arrives.
use serde_json::{json, Value};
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
    updates: VecDeque<(Value, usize)>,
    bytes: usize,
    snapshot: Option<Value>,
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
            last: now,
        });
        missed.last = now;
        if update["sessionUpdate"] == "runtime_state" {
            if missed.snapshot.as_ref() == Some(&update) {
                return;
            }
            missed.snapshot = Some(update.clone());
        }
        let size = update.to_string().len();
        missed.bytes += size;
        missed.updates.push_back((update, size));
        while missed.bytes > MAX_SESSION_BYTES {
            let Some((_, size)) = missed.updates.pop_front() else {
                break;
            };
            missed.bytes -= size;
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
            .flat_map(|missed| missed.updates)
            .map(|(update, _)| {
                json!({"jsonrpc":"2.0","method":"session/update","params":{"sessionId":session_id,"update":update}}).to_string()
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

    #[test]
    fn keeps_the_end_of_an_answer_within_the_limit_and_hands_it_over_once() {
        let missed = MissedOutput::default();
        let chunk = "x".repeat(1024 * 1024);
        for n in 0..6 {
            missed.keep("acp_a", json!({"n": n, "text": chunk}));
        }
        missed.keep("acp_b", json!({"n": 9}));

        let frames = missed.take("acp_a", "sess_a");
        assert!(frames.iter().map(String::len).sum::<usize>() <= MAX_SESSION_BYTES + 1024);
        let last: Value = serde_json::from_str(frames.last().unwrap()).unwrap();
        assert_eq!(last["params"]["update"]["n"], 5);
        assert_eq!(last["params"]["sessionId"], "sess_a");
        assert!(missed.take("acp_a", "sess_a").is_empty());

        missed.forget("acp_b");
        assert!(missed.take("acp_b", "sess_b").is_empty());
    }
}
