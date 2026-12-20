//! MEP-1429: the TUI's side of the default mode (approval_default.rs). The first turn of a task in
//! Full Access nobody picked asks the server again right before it goes out; esc meanwhile keeps
//! it from going out at all.

use serde_json::{json, Value};

use super::{App, Apply};
use crate::mexerica::approval_default::{guarded, resolve, take_notice, NOTICE};
use crate::mexerica::lang::tr;

#[derive(Default)]
pub(super) struct Approval {
    guarded: bool,
    /// The first turn waiting for the server: its stream id and the text to give back on esc.
    confirming: Option<(String, String)>,
}

impl App {
    /// Once the team is known: what the server checks, the notice once, and the new task's mode.
    pub(super) fn load_approval_default(&mut self) {
        let api = self.api.clone();
        self.background(false, async move {
            let answer = guarded(&api).await;
            Box::new(move |app: &mut App| {
                app.approval.guarded = answer;
                if take_notice(&mut app.prefs, answer) {
                    app.notice = Some(tr(NOTICE, &[]));
                }
                if app.is_new {
                    app.full_access = app.default_full_access();
                }
            }) as Apply
        });
    }

    pub(super) fn default_full_access(&self) -> bool {
        resolve(&self.prefs, self.approval.guarded)
    }

    pub(super) fn confirming(&self) -> bool {
        self.approval.confirming.is_some()
    }

    /// Sends `body`; a first turn in Full Access nobody picked waits for the server's answer.
    pub(super) fn start_first_stream(&mut self, mut body: Value, text: &str) {
        if self.prefs.full_access.is_some() || body["permissionMode"] != "bypass" {
            return self.start_stream(body);
        }
        let id = body["streamId"].as_str().unwrap_or_default().to_string();
        self.approval.confirming = Some((id.clone(), text.to_string()));
        let api = self.api.clone();
        self.background(true, async move {
            let answer = guarded(&api).await;
            Box::new(move |app: &mut App| {
                if app.approval.confirming.as_ref().is_none_or(|(waiting, _)| *waiting != id) {
                    return;
                }
                app.approval.confirming = None;
                app.approval.guarded = answer;
                app.full_access = app.default_full_access();
                body["permissionMode"] = json!(if app.full_access { "bypass" } else { "auto" });
                app.start_stream(body);
            }) as Apply
        });
    }

    /// Esc while the first turn waits: it is not sent and its text goes back to the composer.
    pub(super) fn cancel_confirming(&mut self) -> bool {
        let Some((_, text)) = self.approval.confirming.take() else { return false };
        self.messages.pop();
        self.is_new = true;
        self.set_input(text);
        self.notice = Some("Stopped before sending.".into());
        true
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::super::App;
    use crate::{api::Api, config::Prefs};

    fn app(prefs: Prefs) -> App {
        let mut app = App::new(Api::new("http://127.0.0.1:9".into(), String::new()), prefs);
        app.team = json!({ "id": "t1" });
        app
    }

    #[tokio::test]
    async fn a_saved_pick_is_sent_without_asking_again() {
        let mut app = app(Prefs { full_access: Some(true), ..Prefs::default() });
        app.start_first_stream(json!({ "streamId": "s1", "permissionMode": "bypass" }), "hi");
        assert!(!app.confirming());
        assert!(app.stream.is_some());
    }

    #[tokio::test]
    async fn esc_while_the_server_is_asked_keeps_the_first_turn_from_going_out() {
        let mut app = app(Prefs { approval_notice: true, ..Prefs::default() });
        app.is_new = false;
        app.messages.push(crate::transcript::user_message("hi"));
        app.start_first_stream(json!({ "streamId": "s1", "permissionMode": "bypass" }), "hi");
        assert!(app.confirming());
        assert!(app.stream.is_none());
        assert!(app.cancel_confirming());
        assert!(app.is_new && app.messages.is_empty());
        assert_eq!(app.input, "hi");
        let apply = app.apply_rx.recv().await.unwrap();
        apply(&mut app);
        assert!(app.stream.is_none(), "the answer that comes back after esc sends nothing");
    }

    #[tokio::test]
    async fn no_answer_from_the_server_starts_the_first_turn_asking_first() {
        let mut app = app(Prefs { approval_notice: true, ..Prefs::default() });
        app.full_access = true;
        app.start_first_stream(json!({ "streamId": "s1", "permissionMode": "bypass" }), "hi");
        let apply = app.apply_rx.recv().await.unwrap();
        apply(&mut app);
        assert!(!app.confirming());
        assert!(!app.full_access);
        assert!(app.stream.is_some());
    }
}
