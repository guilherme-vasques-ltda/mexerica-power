//! What each session's agent said lately, numbered, for a client that lost its connection.
//!
//! A server that restarts drops its connection and the agent goes on. What it says meanwhile is
//! kept here, in order, until the next `session/resume` takes it. What was sent as the connection
//! dropped may never have arrived either: a client that says the last number it got receives
//! everything after it, and one that sends no number only what nobody was there to hear.
use serde_json::{json, Value};
use std::{
    collections::{HashMap, VecDeque},
    sync::Mutex,
    time::{Duration, Instant},
};
use tokio::sync::mpsc::UnboundedSender;

const KEPT_FOR: Duration = Duration::from_secs(60 * 60);
const MAX_SESSION_BYTES: usize = 4 * 1024 * 1024;
/// What was already sent is kept only in case it did not arrive.
const MAX_SENT_BYTES: usize = 1024 * 1024;

#[derive(Default)]
pub struct MissedOutput(Mutex<HashMap<String, Output>>);

/// The last update a client got, and which numbering it belongs to. Empty from one that held the
/// session and got nothing yet.
pub struct Received {
    pub run: String,
    pub n: u64,
}

impl Received {
    pub fn from_resume(params: Option<&Value>) -> Option<Self> {
        let received = params?.pointer("/_meta/ai.mexerica~1outputReceived")?;
        Some(Self {
            run: received["run"].as_str().unwrap_or_default().into(),
            n: received["n"].as_u64().unwrap_or_default(),
        })
    }
}

struct Update {
    n: u64,
    payload: String,
    /// Whether it is a `runtime_state` that says the agent is working.
    active: Option<bool>,
    /// Nobody was there to hear it.
    missed: bool,
}

struct Output {
    /// Numbers start again with a new process, or once this was forgotten: the mark tells them apart.
    run: String,
    n: u64,
    updates: VecDeque<Update>,
    bytes: usize,
    snapshot: Option<String>,
    /// The state the oldest update left was said in: a client ignores text outside an active one.
    cut_state: Option<(String, bool)>,
    /// The newest update that no longer fits.
    cut: u64,
    /// Up to here it was said to a client that came before the one that holds the session.
    others: u64,
    /// Said while a turn that was let go of still hands over what it had: it goes after that.
    waiting: Option<Vec<Value>>,
    /// The session was closed: nothing is kept until a client resumes it.
    closed: bool,
    last: Instant,
}

impl Output {
    fn new() -> Self {
        Self {
            run: uuid::Uuid::new_v4().to_string(),
            n: 0,
            updates: VecDeque::new(),
            bytes: 0,
            snapshot: None,
            cut_state: None,
            cut: 0,
            others: 0,
            waiting: None,
            closed: false,
            last: Instant::now(),
        }
    }

    /// Over the limit the oldest go first: the end of an answer matters most.
    fn record(&mut self, update: &Value, missed: bool) {
        self.last = Instant::now();
        if self.closed {
            self.n += 1;
            return;
        }
        let active = (update["sessionUpdate"] == "runtime_state")
            .then(|| update["snapshot"]["state"] == "active");
        let payload = update.to_string();
        if active.is_some() {
            if missed && self.snapshot.as_ref() == Some(&payload) {
                return;
            }
            self.snapshot = Some(payload.clone());
        }
        self.n += 1;
        self.bytes += payload.len();
        self.updates.push_back(Update {
            n: self.n,
            payload,
            active,
            missed,
        });
        while let Some(oldest) = self.updates.front() {
            let limit = if oldest.missed {
                MAX_SESSION_BYTES
            } else {
                MAX_SENT_BYTES
            };
            if self.bytes <= limit {
                break;
            }
            let Some(cut) = self.updates.pop_front() else {
                break;
            };
            self.bytes -= cut.payload.len();
            self.cut = cut.n;
            if let Some(active) = cut.active {
                self.cut_state = Some((cut.payload, active));
            }
        }
    }

    fn keep(&mut self, update: Value) {
        match &mut self.waiting {
            Some(waiting) => waiting.push(update),
            None => self.record(&update, true),
        }
    }

    fn reopen(&mut self) {
        if self.closed {
            self.settle();
            self.closed = false;
        }
    }

    fn settle(&mut self) {
        for update in self.waiting.take().into_iter().flatten() {
            self.record(&update, true);
        }
    }
}

fn frame(session_id: &str, update: &str, output: Option<Value>) -> String {
    let session = Value::from(session_id);
    let meta = output
        .map(|output| format!(r#""_meta":{},"#, json!({ "ai.mexerica/output": output })))
        .unwrap_or_default();
    format!(
        r#"{{"jsonrpc":"2.0","method":"session/update","params":{{{meta}"sessionId":{session},"update":{update}}}}}"#
    )
}

impl MissedOutput {
    fn with<T>(&self, channel: &str, act: impl FnOnce(&mut Output) -> T) -> T {
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        all.retain(|_, output| output.last.elapsed() < KEPT_FOR);
        act(all.entry(channel.into()).or_insert_with(Output::new))
    }

    /// Numbers one `session/update` payload and sends it. Both happen under the lock, so updates
    /// arrive in the order of their numbers. False when the connection is gone: it stays here.
    pub fn send(
        &self,
        channel: &str,
        session_id: &str,
        update: &Value,
        out: &UnboundedSender<String>,
    ) -> bool {
        self.with(channel, |output| {
            output.record(update, out.is_closed());
            let number = json!({ "run": output.run, "n": output.n });
            out.send(frame(session_id, &update.to_string(), Some(number)))
                .is_ok()
        })
    }

    /// Keeps one `session/update` payload that nobody is there to hear.
    pub fn keep(&self, channel: &str, update: Value) {
        self.with(channel, |output| output.keep(update));
    }

    /// A turn was let go of and still hands over what it had: what is kept now goes after it.
    pub fn wait_for_turn(&self, channel: &str) {
        self.with(channel, |output| {
            output.waiting.get_or_insert_with(Vec::new);
        });
    }

    pub fn turn_handed_over(&self, channel: &str) {
        self.with(channel, Output::settle);
    }

    /// Hands over what this client did not get as `session/update` frames, oldest first.
    pub fn take(
        &self,
        channel: &str,
        session_id: &str,
        received: Option<&Received>,
    ) -> Vec<String> {
        self.with(channel, |output| {
            output.reopen();
            output.settle();
            let after = match received {
                Some(received) if received.run == output.run => received.n.max(output.others),
                // It held the session, and nothing said since then arrived.
                Some(_) => output.others,
                None => {
                    let missed = output.updates.iter().find(|update| update.missed);
                    output.others = missed.map_or(output.n, |update| update.n - 1);
                    output.others
                }
            };
            for update in &mut output.updates {
                update.missed = false;
            }
            let Some(first) = output.updates.iter().position(|update| update.n > after) else {
                return vec![];
            };
            let mut frames = vec![];
            if output.updates[first].active.is_none() {
                let before = output.updates.iter().take(first).rev();
                let state = before
                    .filter_map(|update| Some((&update.payload, update.active?)))
                    .next()
                    .or(output
                        .cut_state
                        .as_ref()
                        .map(|(state, active)| (state, *active)));
                if let Some((state, true)) = state {
                    frames.push(frame(session_id, state, None));
                }
            }
            let gap = received.is_some() && output.cut > after;
            for (index, update) in output.updates.iter().skip(first).enumerate() {
                let mut number = json!({ "run": output.run, "n": update.n });
                if gap && index == 0 {
                    number["gap"] = true.into();
                }
                frames.push(frame(session_id, &update.payload, Some(number)));
            }
            frames
        })
    }

    /// The session was closed: what its agent still says is for nobody.
    pub fn close(&self, channel: &str) {
        self.with(channel, |output| {
            *output = Output::new();
            output.closed = true;
        });
    }

    /// A client resumed the session, even while a turn from before the close still runs.
    pub fn reopen(&self, channel: &str) {
        self.with(channel, Output::reopen);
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
    use tokio::sync::mpsc::unbounded_channel;

    fn parse(frames: Vec<String>) -> Vec<Value> {
        frames
            .iter()
            .map(|frame| serde_json::from_str::<Value>(frame).unwrap()["params"].clone())
            .collect()
    }

    fn received(frame: &Value) -> Received {
        let output = &frame["_meta"]["ai.mexerica/output"];
        Received {
            run: output["run"].as_str().unwrap().into(),
            n: output["n"].as_u64().unwrap(),
        }
    }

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

        let frames = missed.take("acp_a", "sess_a", None);
        assert!(frames.iter().map(String::len).sum::<usize>() <= MAX_SESSION_BYTES + 1024);
        let first: Value = serde_json::from_str(&frames[0]).unwrap();
        assert_eq!(first["params"]["update"], active);
        let last: Value = serde_json::from_str(frames.last().unwrap()).unwrap();
        assert_eq!(last["params"]["update"]["n"], 5);
        assert_eq!(last["params"]["sessionId"], "sess_a");
        assert!(missed.take("acp_a", "sess_a", None).is_empty());

        missed.forget("acp_b");
        assert!(missed.take("acp_b", "sess_b", None).is_empty());
    }

    #[test]
    fn a_closed_session_keeps_nothing_until_it_is_resumed() {
        let output = MissedOutput::default();
        let (out, _sent) = unbounded_channel();
        let nothing = Received {
            run: String::new(),
            n: 0,
        };
        output.send("acp_a", "sess_a", &json!({"n": 1}), &out);
        output.close("acp_a");
        output.send("acp_a", "sess_a", &json!({"n": 2}), &out);
        output.wait_for_turn("acp_a");
        output.keep("acp_a", json!({"n": 3}));
        assert!(output.take("acp_a", "sess_a", Some(&nothing)).is_empty());

        output.keep("acp_a", json!({"n": 4}));
        let frames = parse(output.take("acp_a", "sess_a", Some(&nothing)));
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0]["update"]["n"], 4);
    }

    #[test]
    fn a_client_gets_exactly_what_came_after_the_last_update_it_received() {
        let output = MissedOutput::default();
        let (out, mut sent) = unbounded_channel();
        let active = json!({"sessionUpdate": "runtime_state", "snapshot": {"state": "active"}});
        output.send("acp_a", "sess_a", &active, &out);
        for n in 1..4 {
            output.send("acp_a", "sess_a", &json!({ "n": n }), &out);
        }
        let mut arrived = vec![];
        while let Ok(frame) = sent.try_recv() {
            arrived.push(frame);
        }
        // The connection drops with the last two still on their way.
        let last = received(&parse(arrived)[1]);
        drop(sent);
        assert!(!output.send("acp_a", "sess_a", &json!({"n": 4}), &out));
        output.wait_for_turn("acp_a");
        output.keep("acp_a", json!({"n": 6}));
        output.send("acp_a", "sess_a", &json!({"n": 5}), &out);
        output.turn_handed_over("acp_a");

        // Twice: the first replay may be lost too.
        for _ in 0..2 {
            let frames = parse(output.take("acp_a", "sess_a", Some(&last)));
            assert_eq!(frames[0]["update"], active);
            assert!(frames[0]["_meta"].is_null());
            let numbers: Vec<_> = frames[1..]
                .iter()
                .map(|f| f["update"]["n"].clone())
                .collect();
            assert_eq!(numbers, [2, 3, 4, 5, 6]);
            assert!(frames[1]["_meta"]["ai.mexerica/output"]["gap"].is_null());
        }

        // Another client took the session since: what was said to it is not said again.
        assert!(output.take("acp_a", "sess_a", None).is_empty());
        output.keep("acp_a", json!({"n": 7}));
        let frames = parse(output.take("acp_a", "sess_a", Some(&last)));
        assert_eq!(frames.last().unwrap()["update"]["n"], 7);
        assert_eq!(frames.len(), 2);

        // One that held the session and got nothing hears all that was said since it took it.
        let nothing =
            Received::from_resume(Some(&json!({"_meta": {"ai.mexerica/outputReceived": {}}})));
        let frames = parse(output.take("acp_a", "sess_a", nothing.as_ref()));
        assert_eq!(frames.last().unwrap()["update"]["n"], 7);
        assert_eq!(frames.len(), 2);
    }

    #[test]
    fn says_when_part_of_what_was_lost_no_longer_fits() {
        let output = MissedOutput::default();
        let (out, mut sent) = unbounded_channel();
        let chunk = "x".repeat(MAX_SENT_BYTES / 2);
        for n in 0..5 {
            output.send("acp_a", "sess_a", &json!({"n": n, "text": chunk}), &out);
        }
        let first = received(&parse(vec![sent.try_recv().unwrap()])[0]);
        let frames = parse(output.take("acp_a", "sess_a", Some(&first)));
        assert_eq!(frames[0]["_meta"]["ai.mexerica/output"]["gap"], true);
        assert_eq!(frames.last().unwrap()["update"]["n"], 4);
    }
}
