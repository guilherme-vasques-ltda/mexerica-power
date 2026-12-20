//! MEP-1429: the TUI's side of the default mode (approval_default.rs). The first turn of a task in
//! Full Access nobody picked asks the server again right before it goes out; esc meanwhile keeps
//! it from going out at all.

use serde_json::{json, Value};

use super::{App, Apply};
use crate::mexerica::approval_default::{decide, guarded, reread, take_notice, NOTICE};
use crate::mexerica::lang::tr;

#[derive(Default)]
pub(super) struct Approval {
    guarded: bool,
    /// The first turn waiting for the server: its conversation, its stream id and the text to give back on esc.
    confirming: Option<Confirming>,
}

struct Confirming {
    session: String,
    stream: String,
    text: String,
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

    pub(super) fn default_full_access(&mut self) -> bool {
        decide(&mut self.prefs, self.approval.guarded)
    }

    pub(super) fn confirming(&self) -> bool {
        self.approval.confirming.is_some()
    }

    /// Sends `body`; a first turn in Full Access nobody picked waits for the server's answer.
    pub(super) fn start_first_stream(&mut self, mut body: Value, text: &str) {
        if body.get("permissionMode").is_none() {
            return self.start_stream(body);
        }
        let readable = reread(&mut self.prefs);
        if !readable || self.prefs.full_access.is_some() || body["permissionMode"] != "bypass" {
            self.full_access = readable && self.prefs.full_access.unwrap_or(self.full_access);
            body["permissionMode"] = json!(if self.full_access { "bypass" } else { "auto" });
            return self.start_stream(body);
        }
        let session = self.session_id.clone();
        let stream = body["streamId"].as_str().unwrap_or_default().to_string();
        self.approval.confirming =
            Some(Confirming { session: session.clone(), stream: stream.clone(), text: text.to_string() });
        let api = self.api.clone();
        self.background(true, async move {
            let answer = guarded(&api).await;
            Box::new(move |app: &mut App| {
                let current =
                    app.approval.confirming.as_ref().is_some_and(|c| c.stream == stream && c.session == session);
                if !current || app.session_id != session {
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

    /// Another task on screen: the first turn still waiting is not sent.
    pub(super) fn forget_confirming(&mut self) {
        self.approval.confirming = None;
    }

    /// Esc while the first turn waits: it is not sent and its text goes back to the composer.
    pub(super) fn cancel_confirming(&mut self) -> bool {
        let Some(Confirming { text, .. }) = self.approval.confirming.take() else { return false };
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

    use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};

    use super::super::{App, PickAction, Picker};
    use crate::config::tests::CONFIG_ENV;
    use crate::{api::Api, config, config::Prefs};

    /// The prefs file holds `prefs` too, as it would after a pick or the notice.
    fn app(prefs: Prefs) -> App {
        config::write_prefs(&prefs);
        let mut app = App::new(Api::new("http://127.0.0.1:9".into(), String::new()), prefs);
        app.team = json!({ "id": "t1" });
        app
    }

    fn config_dir() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        std::env::set_var("NUPHOS_CLI_CONFIG", dir.path().join("cli.yaml"));
        dir
    }

    fn waiting(app: &mut App) {
        app.is_new = false;
        app.messages.push(crate::transcript::user_message("hi"));
        app.start_first_stream(json!({ "streamId": "s1", "permissionMode": "bypass" }), "hi");
        assert!(app.confirming());
    }

    #[tokio::test]
    async fn a_saved_pick_is_sent_without_asking_again() {
        let _env = CONFIG_ENV.lock().unwrap_or_else(|e| e.into_inner());
        let _dir = config_dir();
        let mut app = app(Prefs { full_access: Some(true), ..Prefs::default() });
        app.start_first_stream(json!({ "streamId": "s1", "permissionMode": "bypass" }), "hi");
        assert!(!app.confirming());
        assert!(app.stream.is_some());
    }

    #[tokio::test]
    async fn esc_while_the_server_is_asked_keeps_the_first_turn_from_going_out() {
        let _env = CONFIG_ENV.lock().unwrap_or_else(|e| e.into_inner());
        let _dir = config_dir();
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
        let _env = CONFIG_ENV.lock().unwrap_or_else(|e| e.into_inner());
        let _dir = config_dir();
        let mut app = app(Prefs { approval_notice: true, ..Prefs::default() });
        app.full_access = true;
        app.start_first_stream(json!({ "streamId": "s1", "permissionMode": "bypass" }), "hi");
        let apply = app.apply_rx.recv().await.unwrap();
        apply(&mut app);
        assert!(!app.confirming());
        assert!(!app.full_access);
        assert!(app.stream.is_some());
    }

    #[tokio::test]
    async fn a_pick_saved_by_another_terminal_is_the_one_sent() {
        let _env = CONFIG_ENV.lock().unwrap_or_else(|e| e.into_inner());
        let _dir = config_dir();
        let mut app = app(Prefs { approval_notice: true, ..Prefs::default() });
        app.full_access = true;
        config::write_prefs(&Prefs { full_access: Some(false), approval_notice: true, ..Prefs::default() });
        app.start_first_stream(json!({ "streamId": "s1", "permissionMode": "bypass" }), "hi");
        assert!(!app.confirming(), "a saved pick needs no second ask");
        assert!(!app.full_access, "the other terminal's ask first wins");
        assert!(app.stream.is_some());
        assert_eq!(config::read_prefs().full_access, Some(false));
    }

    #[tokio::test]
    async fn esc_cancels_the_first_turn_even_with_the_task_list_open() {
        let _env = CONFIG_ENV.lock().unwrap_or_else(|e| e.into_inner());
        let _dir = config_dir();
        let mut app = app(Prefs { approval_notice: true, ..Prefs::default() });
        waiting(&mut app);
        app.picker =
            Some(Picker { title: "Tasks".into(), items: vec![], selected: 0, action: PickAction::Conversation });
        app.on_key(KeyEvent::new(KeyCode::Esc, KeyModifiers::NONE)).await;
        assert!(!app.confirming() && app.picker.is_none());
        assert_eq!(app.input, "hi");
        let apply = app.apply_rx.recv().await.unwrap();
        apply(&mut app);
        assert!(app.stream.is_none());
    }

    #[tokio::test]
    async fn switching_tasks_while_waiting_sends_nothing() {
        let _env = CONFIG_ENV.lock().unwrap_or_else(|e| e.into_inner());
        let _dir = config_dir();
        let mut app = app(Prefs { approval_notice: true, ..Prefs::default() });
        waiting(&mut app);
        app.new_conversation();
        assert!(!app.confirming(), "a new task drops the wait");
        let apply = app.apply_rx.recv().await.unwrap();
        apply(&mut app);
        assert!(app.stream.is_none(), "the old answer does not send the abandoned turn");
    }
}
