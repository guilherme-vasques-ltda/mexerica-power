//! MEP-1429: the mode new tasks start in when nobody picked one in /full-access. A saved pick
//! always wins. With none, Full Access only on a server that announces the destructive command
//! check (`catastropheGuard: 1` on `GET /agent/bots/capabilities`) and once the one-time notice
//! is on disk; an older server, no answer or a notice that cannot be saved keeps asking first.

use serde_json::Value;

use crate::api::{Api, Method};
use crate::config::{self, Prefs};

pub const CAPABILITIES_PATH: &str = "/agent/bots/capabilities";
pub const NOTICE: &str =
    "Actions are now approved automatically. Dangerous commands still ask for confirmation. Type /full-access to ask first.";

/// Only `catastropheGuard: 1` counts: a missing key, an old server or a strange answer does not.
pub fn offered(features: &Value) -> bool {
    features.get("catastropheGuard").and_then(Value::as_f64) == Some(1.0)
}

/// Asks the server; no answer counts as no check.
pub async fn guarded(api: &Api) -> bool {
    api.call(Method::GET, CAPABILITIES_PATH, &[], None).await.is_ok_and(|features| offered(&features))
}

/// Whether a new task starts in Full Access.
pub fn resolve(prefs: &Prefs, guarded: bool) -> bool {
    prefs.full_access.unwrap_or(guarded && prefs.approval_notice)
}

/// Once, for someone who never picked, on a server that checks destructive commands. True only
/// when the notice reads back from disk, so a file that cannot be written keeps asking first.
pub fn take_notice(prefs: &mut Prefs, guarded: bool) -> bool {
    if !guarded || prefs.full_access.is_some() || prefs.approval_notice {
        return false;
    }
    prefs.approval_notice = true;
    config::write_prefs(prefs);
    prefs.approval_notice = config::read_prefs().approval_notice;
    prefs.approval_notice
}

/// `exec` on a new task: the saved pick, or the server asked right before sending.
pub async fn exec_full_access(api: &Api, prefs: &mut Prefs) -> bool {
    if let Some(saved) = prefs.full_access {
        return saved;
    }
    let guarded = guarded(api).await;
    if take_notice(prefs, guarded) {
        eprintln!("{}", crate::mexerica::lang::tr(NOTICE, &[]));
    }
    resolve(prefs, guarded)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::config::tests::CONFIG_ENV;

    fn prefs(text: &str) -> Prefs {
        serde_json::from_str(text).unwrap()
    }

    #[test]
    fn only_catastrophe_guard_one_counts() {
        assert!(offered(&json!({ "catastropheGuard": 1, "later": true })));
        for answer in
            [json!({}), json!({ "catastropheGuard": true }), json!({ "catastropheGuard": 2 }), json!(null), json!("1")]
        {
            assert!(!offered(&answer), "{answer}");
        }
    }

    #[test]
    fn a_saved_pick_wins_and_nothing_saved_needs_the_check_and_the_notice() {
        assert!(resolve(&prefs(r#"{"fullAccess":true}"#), false));
        assert!(!resolve(&prefs(r#"{"fullAccess":false,"approvalNotice":true}"#), true));
        assert!(!resolve(&prefs("{}"), true), "no notice on record yet");
        assert!(!resolve(&prefs(r#"{"approvalNotice":true}"#), false), "an older server keeps asking first");
        assert!(resolve(&prefs(r#"{"approvalNotice":true}"#), true));
    }

    #[test]
    fn the_notice_is_taken_once_and_only_when_saved() {
        let _env = CONFIG_ENV.lock().unwrap_or_else(|e| e.into_inner());
        let dir = tempfile::tempdir().unwrap();
        std::env::set_var("NUPHOS_CLI_CONFIG", dir.path().join("cli.yaml"));
        let mut fresh = Prefs::default();
        assert!(!take_notice(&mut fresh, false), "no notice on an older server");
        assert!(take_notice(&mut fresh, true));
        assert!(!take_notice(&mut fresh, true), "only once");
        assert!(config::read_prefs().approval_notice);
        let mut picked = prefs(r#"{"fullAccess":false}"#);
        assert!(!take_notice(&mut picked, true), "someone who picked sees no notice");

        let blocker = dir.path().join("not-a-folder");
        std::fs::write(&blocker, b"").unwrap();
        std::env::set_var("NUPHOS_CLI_CONFIG", blocker.join("cli.yaml"));
        let mut unsaved = Prefs::default();
        assert!(!take_notice(&mut unsaved, true));
        assert!(!resolve(&unsaved, true), "a notice that cannot be saved keeps asking first");
        std::env::remove_var("NUPHOS_CLI_CONFIG");
    }

    #[test]
    fn prefs_keep_nothing_saved_apart_from_a_saved_ask_first() {
        assert_eq!(Prefs::default().full_access, None);
        assert_eq!(prefs("{}").full_access, None);
        assert_eq!(prefs(r#"{"fullAccess":false}"#).full_access, Some(false));
        let text = serde_json::to_string(&Prefs::default()).unwrap();
        assert!(!text.contains("fullAccess") && !text.contains("approvalNotice"), "{text}");
        let saved = serde_json::to_string(&Prefs { full_access: Some(false), ..Prefs::default() }).unwrap();
        assert!(saved.contains(r#""fullAccess":false"#), "{saved}");
    }

    #[test]
    fn the_notice_and_the_wait_read_in_the_terminal_language() {
        use crate::mexerica::lang::{tr_in, WAIT_FOR_REPLY};
        for text in [NOTICE, WAIT_FOR_REPLY] {
            assert_ne!(tr_in(Some("pt-BR"), text, &[]), text);
            assert_eq!(tr_in(None, text, &[]), text);
        }
        assert!(tr_in(Some("pt-BR"), NOTICE, &[]).contains("/full-access"));
    }
}
