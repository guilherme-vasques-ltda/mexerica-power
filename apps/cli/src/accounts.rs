// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//! The accounts signed in to Nuphos Desktop, for `nuphos auth list/switch` and
//! `--account`. The desktop keeps the active one at the top of `desktop.yaml`
//! and the others in its `accounts` list, each with the backend that issued
//! its token (`apps/desktop/electron/auth/accounts.ts`). One saved with no
//! backend is not an account here: its token is sent nowhere. Nor is one that
//! names a keychain item such a sign-in names too: that item is never opened.

use std::fs;

use anyhow::{anyhow, bail, Result};
use serde_yaml::Value;

use crate::config::{self, Session};
use crate::secret;

/// One desktop account. Its token is read only when it is used.
pub struct DesktopAccount {
    /// `<user id>@<backend>`, as the desktop keys it.
    pub key: String,
    pub api: String,
    /// The email, else the name, for people to recognise it by.
    pub who: String,
    /// The account the desktop is using now.
    pub active: bool,
    session: Session,
}

impl DesktopAccount {
    /// Its sign-in, token included: from the file, or the desktop's keychain
    /// item, which is what makes macOS ask once.
    pub fn sign_in(&self) -> Result<Session> {
        let token = match &self.session.token {
            Some(token) => Some(token.clone()),
            None => match &self.session.keychain_account {
                Some(item) => secret::desktop_token(item)?,
                None => None,
            },
        };
        let token = token.ok_or_else(|| anyhow!("{} has to sign in again in Nuphos Desktop", self.who))?;
        Ok(Session { token: Some(token), keychain_account: None, api: Some(self.api.clone()), ..self.session.clone() })
    }
}

/// Every account signed in to Nuphos Desktop, the active one first.
pub fn desktop_accounts() -> Vec<DesktopAccount> {
    fs::read_to_string(config::desktop_session_path()).map(|text| desktop_accounts_in(&text)).unwrap_or_default()
}

fn desktop_accounts_in(text: &str) -> Vec<DesktopAccount> {
    let Ok(file) = serde_yaml::from_str::<Value>(text) else { return Vec::new() };
    let others = file.get("accounts").and_then(Value::as_sequence).cloned().unwrap_or_default();
    let parked = config::parked_items(&file);
    std::iter::once((file.clone(), true))
        .chain(others.into_iter().map(|entry| (entry, false)))
        .filter_map(|(entry, active)| account(&entry, active, &parked))
        .collect()
}

fn account(entry: &Value, active: bool, parked: &[&str]) -> Option<DesktopAccount> {
    // Only an entry saved with its backend: no other backend is guessed for it.
    let api = config::backend_of(entry)?.trim().trim_end_matches('/').to_string();
    let mut session = serde_yaml::from_value::<Session>(entry.clone()).ok()?;
    session.cli_token = None;
    if session.token.is_none() && session.keychain_account.is_none() {
        return None;
    }
    // An item a sign-in saved with no backend names too is never opened.
    if session.keychain_account.as_deref().is_some_and(|item| parked.contains(&item)) {
        return None;
    }
    let info = session.user_info.as_ref();
    let id = info.and_then(|u| u["id"].as_str()).unwrap_or("default");
    let who = info
        .and_then(|u| u["email"].as_str())
        .map(String::from)
        .or_else(|| session.user.clone())
        .unwrap_or_else(|| id.to_string());
    Some(DesktopAccount { key: format!("{id}@{}", config::normalized_backend(&api)), api, who, active, session })
}

/// The desktop account `selector` names: its key, or its email when only one
/// account has it (the same email on two backends needs the key).
pub fn find(accounts: Vec<DesktopAccount>, selector: &str) -> Result<DesktopAccount> {
    let selector = selector.trim();
    let mut matches: Vec<DesktopAccount> =
        accounts.into_iter().filter(|a| a.key == selector || a.who.eq_ignore_ascii_case(selector)).collect();
    match matches.len() {
        0 => bail!("no account `{selector}` is signed in to Nuphos Desktop; `nuphos auth list` shows them"),
        1 => Ok(matches.remove(0)),
        _ => bail!("`{selector}` is signed in on more than one backend; name it by its key (`nuphos auth list`)"),
    }
}

/// Whether an endpoint in the environment would send a switched-to account's
/// token to another backend than the one that issued it.
pub fn override_conflicts(env_api: Option<&str>, account_api: &str) -> bool {
    env_api.is_some_and(|env| !config::same_backend(env, account_api))
}

/// The CLI's own sign-in as a desktop key, to mark it in `nuphos auth list`.
/// Read from the file alone: a keychain item that cannot be opened right now
/// (say, over SSH with no session bus) still names a signed-in account. One
/// saved with no backend has no key.
pub fn key_of(session: &Session) -> Option<String> {
    if session.token.is_none() && session.keychain_account.is_none() {
        return None;
    }
    let id = session.user_info.as_ref().and_then(|u| u["id"].as_str()).unwrap_or("default");
    let api = session.api.as_deref().filter(|api| config::valid_backend(api))?;
    Some(format!("{id}@{}", config::normalized_backend(api)))
}

#[cfg(test)]
mod tests {
    use super::{desktop_accounts_in, find, key_of, override_conflicts};
    use crate::config::Session;

    const FILE: &str = "\
api: https://api.nuphos.ai
keychainAccount: alex@https://api.nuphos.ai
userInfo: { id: alex, email: alex@example.com }
accounts:
  - api: https://nuphos.example.com/
    token: tok-self
    userInfo: { id: alex, email: alex@example.com }
  - token: tok-legacy
    userInfo: { id: sam, email: sam@example.com }
  - api: http://localhost:3718
    token: tok-dev
    userInfo: { id: kim, email: kim@example.com }
  - api: 42
    token: tok-bad
    userInfo: { id: bad }
  - api: ''
    token: tok-blank
    userInfo: { id: blank, email: blank@example.com }
  - api: ftp://nuphos.example.com
    token: tok-ftp
    userInfo: { id: ftp, email: ftp@example.com }
";

    #[test]
    fn every_desktop_account_is_listed_with_the_backend_that_issued_it() {
        let accounts = desktop_accounts_in(FILE);
        let rows: Vec<(String, String, bool)> =
            accounts.iter().map(|a| (a.key.clone(), a.api.clone(), a.active)).collect();
        assert_eq!(
            rows,
            vec![
                ("alex@https://api.nuphos.ai".into(), "https://api.nuphos.ai".into(), true),
                ("alex@https://nuphos.example.com".into(), "https://nuphos.example.com".into(), false),
                ("kim@http://127.0.0.1:3718".into(), "http://localhost:3718".into(), false),
            ]
        );
    }

    #[test]
    fn an_account_saved_with_no_backend_is_not_an_account_on_any_backend() {
        // `sam` names no backend, and `bad`, `blank` and `ftp` name one that is not
        // an http(s) URL: none is listed, found by `--account` or `auth switch`,
        // nor given a backend.
        let accounts = desktop_accounts_in(FILE);
        for id in ["sam", "bad", "blank", "ftp"] {
            assert!(accounts.iter().all(|a| !a.key.starts_with(&format!("{id}@"))), "{id}");
            assert!(find(desktop_accounts_in(FILE), &format!("{id}@example.com")).is_err(), "{id}");
        }
        // The same for the desktop's active sign-in.
        assert!(desktop_accounts_in("token: tok-legacy\nuserInfo: { id: sam }\n").is_empty());
    }

    #[test]
    fn an_account_whose_keychain_item_a_sign_in_with_no_backend_names_is_not_an_account() {
        // `alex` (active) and `kim` (waiting) each name an item a sign-in saved with
        // no backend names too; `sam`'s item is its own.
        let file = "\
api: https://api.nuphos.ai
keychainAccount: shared
userInfo: { id: alex, email: alex@example.com }
accounts:
  - api: https://nuphos.example.com
    keychainAccount: shared-2
    userInfo: { id: kim, email: kim@example.com }
  - keychainAccount: shared
  - api: ''
    keychainAccount: shared-2
  - api: http://localhost:3718
    keychainAccount: own
    userInfo: { id: sam, email: sam@example.com }
";
        let keys: Vec<String> = desktop_accounts_in(file).into_iter().map(|a| a.key).collect();
        assert_eq!(keys, vec!["sam@http://127.0.0.1:3718"]);
        // Not found, so nothing switches to them or reads their item.
        for selector in ["alex@example.com", "alex@https://api.nuphos.ai", "kim@https://nuphos.example.com"] {
            assert!(find(desktop_accounts_in(file), selector).is_err(), "{selector}");
        }
        assert!(find(desktop_accounts_in(file), "sam@example.com").unwrap().sign_in().is_err());
        let reads = crate::secret::imp::READS.lock().unwrap().clone();
        let desktop = |item: &str| format!("computer.mexerica.desktop.session/{item}");
        assert!(reads.contains(&desktop("own")), "{reads:?}");
        assert!(!reads.contains(&desktop("shared")) && !reads.contains(&desktop("shared-2")), "{reads:?}");
    }

    #[test]
    fn an_account_is_named_by_its_key_or_an_email_only_one_has() {
        let pick = |s: &str| find(desktop_accounts_in(FILE), s).map(|a| a.key);
        assert_eq!(pick("KIM@example.com").unwrap(), "kim@http://127.0.0.1:3718");
        assert_eq!(pick("alex@https://nuphos.example.com").unwrap(), "alex@https://nuphos.example.com");
        assert!(pick("alex@example.com").unwrap_err().to_string().contains("more than one backend"));
        assert!(pick("nobody@example.com").is_err());
    }

    #[test]
    fn a_signed_in_account_carries_its_own_backend() {
        let accounts = desktop_accounts_in(FILE);
        let session = accounts[1].sign_in().unwrap();
        assert_eq!(session.token.as_deref(), Some("tok-self"));
        assert_eq!(session.api.as_deref(), Some("https://nuphos.example.com"));
    }

    #[test]
    fn a_keychain_reference_alone_still_names_the_cli_account() {
        let session = Session {
            keychain_account: Some("alex@https://api.nuphos.ai".into()),
            api: Some("https://api.nuphos.ai".into()),
            user_info: Some(serde_json::json!({ "id": "alex" })),
            ..Session::default()
        };
        assert_eq!(key_of(&session).as_deref(), Some("alex@https://api.nuphos.ai"));
        assert_eq!(key_of(&Session::default()), None);
        // No backend saved with it: no key, whatever backend this run talks to.
        assert_eq!(key_of(&Session { api: None, ..session }), None);
    }

    #[test]
    fn an_environment_endpoint_for_another_backend_blocks_a_switch() {
        assert!(override_conflicts(Some("https://api.nuphos.ai"), "https://nuphos.example.com"));
        assert!(!override_conflicts(Some("http://localhost:3718/"), "http://127.0.0.1:3718"));
        assert!(!override_conflicts(None, "https://nuphos.example.com"));
    }
}
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
