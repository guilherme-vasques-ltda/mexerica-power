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

/// Whether a new task starts in Full Access, from what `prefs` holds.
pub fn resolve(prefs: &Prefs, guarded: bool) -> bool {
    prefs.full_access.unwrap_or(guarded && prefs.approval_notice)
}

/// The prefs file as it is now: defaults when there is none, None when it exists but cannot be
/// read or parsed. Another process may have saved a pick since this one started.
fn on_disk() -> Option<Prefs> {
    let path = config::prefs_path();
    match std::fs::symlink_metadata(&path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Some(Prefs::default()),
        Err(_) => return None,
        Ok(_) => {}
    }
    config::read_checked(&path).and_then(|text| serde_json::from_str(&text).ok())
}

/// Brings the pick and the notice in `prefs` up to date with the file; false when it cannot be read.
pub fn reread(prefs: &mut Prefs) -> bool {
    let Some(disk) = on_disk() else { return false };
    prefs.full_access = disk.full_access;
    prefs.approval_notice = disk.approval_notice;
    true
}

/// Whether a new task starts in Full Access, read from the file right now: a file that cannot be
/// read asks first.
pub fn decide(prefs: &mut Prefs, guarded: bool) -> bool {
    reread(prefs) && resolve(prefs, guarded)
}

/// Once, for someone who never picked, on a server that checks destructive commands. Adds only the
/// mark to what the file holds, never this process's copy, and never touches a file it cannot
/// read. True only when the mark reads back, so a file that cannot be written keeps asking first.
pub fn take_notice(prefs: &mut Prefs, guarded: bool) -> bool {
    let Some(mut disk) = on_disk().filter(|_| guarded) else { return false };
    if disk.full_access.is_some() || disk.approval_notice {
        prefs.full_access = disk.full_access;
        prefs.approval_notice = disk.approval_notice;
        return false;
    }
    disk.approval_notice = true;
    config::write_prefs(&disk);
    reread(prefs) && prefs.full_access.is_none() && prefs.approval_notice
}

/// `exec` on a new task: the saved pick, or the server asked right before sending.
pub async fn exec_full_access(api: &Api, prefs: &mut Prefs) -> bool {
    if !reread(prefs) {
        return false;
    }
    if let Some(saved) = prefs.full_access {
        return saved;
    }
    let guarded = guarded(api).await;
    if take_notice(prefs, guarded) {
        eprintln!("{}", crate::mexerica::lang::tr(NOTICE, &[]));
    }
    decide(prefs, guarded)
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
    fn a_prefs_file_that_cannot_be_read_asks_first_and_is_left_alone() {
        let _env = CONFIG_ENV.lock().unwrap_or_else(|e| e.into_inner());
        let dir = tempfile::tempdir().unwrap();
        std::env::set_var("NUPHOS_CLI_CONFIG", dir.path().join("cli.yaml"));
        let path = config::prefs_path();
        std::fs::write(&path, b"{\"fullAccess\":fa").unwrap();
        let mut prefs = config::read_prefs();
        assert!(!take_notice(&mut prefs, true), "no notice over a file it cannot read");
        assert!(!decide(&mut prefs, true), "a file it cannot read asks first");
        assert_eq!(std::fs::read(&path).unwrap(), b"{\"fullAccess\":fa", "the file is not written over");

        std::fs::remove_file(&path).unwrap();
        std::fs::create_dir(&path).unwrap();
        let mut prefs = config::read_prefs();
        assert!(!take_notice(&mut prefs, true));
        assert!(!decide(&mut prefs, true));

        std::fs::remove_dir(&path).unwrap();
        let mut missing = config::read_prefs();
        assert!(take_notice(&mut missing, true), "no file yet is nothing picked");
        assert!(decide(&mut missing, true));
        std::env::remove_var("NUPHOS_CLI_CONFIG");
    }

    #[test]
    fn a_pick_saved_by_another_process_wins_and_the_notice_keeps_it() {
        let _env = CONFIG_ENV.lock().unwrap_or_else(|e| e.into_inner());
        let dir = tempfile::tempdir().unwrap();
        std::env::set_var("NUPHOS_CLI_CONFIG", dir.path().join("cli.yaml"));
        let mut stale = Prefs { approval_notice: true, ..Prefs::default() };
        config::write_prefs(&Prefs { full_access: Some(false), approval_notice: true, ..Prefs::default() });
        assert!(!decide(&mut stale, true), "the saved ask first is read right before sending");

        let mut stale = Prefs::default();
        let mut other = Prefs { full_access: Some(false), ..Prefs::default() };
        other.runtime_ids.insert("t1".into(), "r1".into());
        config::write_prefs(&other);
        assert!(!take_notice(&mut stale, true));
        let disk = config::read_prefs();
        assert_eq!(disk.full_access, Some(false), "the other process's pick is not written over");
        assert_eq!(disk.runtime_ids.get("t1").map(String::as_str), Some("r1"));

        let mut other = Prefs::default();
        other.runtime_ids.insert("t1".into(), "r2".into());
        config::write_prefs(&other);
        let mut stale = Prefs::default();
        assert!(take_notice(&mut stale, true));
        let disk = config::read_prefs();
        assert!(disk.approval_notice);
        assert_eq!(disk.runtime_ids.get("t1").map(String::as_str), Some("r2"), "only the mark is added");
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
