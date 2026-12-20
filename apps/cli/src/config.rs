// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//! Sign-in and preferences on disk. The CLI's sign-in is `cli.yaml` in the product config directory
//! and the desktop app's is `desktop.yaml` beside it; each signs in and out on
//! its own, and `nuphos login` starts from the desktop's sign-in when there is
//! one. The token itself is in the keychain where there is one (`secret.rs`);
//! the file names the item.
//!
//! A saved sign-in is sent only to the backend saved with it, compared by
//! scheme, host and effective port (`same_backend`). One saved with no backend
//! is sent to none, and a backend that is blank or not an http(s) URL is none
//! (`valid_backend`). Reading never changes the file or the keychain, and a
//! write leaves a sign-in saved with no backend as it is, set aside in
//! `accounts`. A keychain item such a sign-in names is never read, reused nor
//! removed: a new sign-in takes another item, and one that names its backend
//! and that same item is not used either (`sign_ins`).

use std::collections::HashMap;
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use anyhow::{bail, Context};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{local_paths, secret};

const DEFAULT_API_URL: &str = "https://api.mexerica.app";
const SESSION_LOCK_WAIT: Duration = Duration::from_secs(2);

/// As the desktop's `Config` (`apps/desktop/electron/auth/config.ts`).
#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct Session {
    /// Filled from the keychain by `target`; written to the file only
    /// when there is no keychain.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub token: Option<String>,
    /// The keychain item holding the token, when it is there.
    #[serde(rename = "keychainAccount", skip_serializing_if = "Option::is_none")]
    pub keychain_account: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub username: Option<String>,
    #[serde(rename = "userInfo", skip_serializing_if = "Option::is_none")]
    pub user_info: Option<Value>,
    /// A device or agent token's own record (`kind`, `name`, `teamId`), when
    /// the session is one.
    #[serde(rename = "cliToken", default, skip_serializing_if = "Option::is_none")]
    pub cli_token: Option<Value>,
    /// The backend that issued the token. The CLI talks to it whatever
    /// `cli.api-url` says since: the desktop moves that file when it switches
    /// accounts, and a token is never sent to another backend, nor to any
    /// backend when this is missing.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub api: Option<String>,
    /// The token is `MEXERICA_CLI_TOKEN`, not the saved sign-in, which must then
    /// be left alone when the token fails.
    #[serde(skip)]
    pub from_env: bool,
    /// The token is a desktop account's, for this run only (`--account`).
    #[serde(skip)]
    pub from_account: bool,
}

/// The desktop account `--account` names, used instead of the saved sign-in
/// for this run.
static ACCOUNT: std::sync::OnceLock<Session> = std::sync::OnceLock::new();

/// Whether this run uses a desktop account (`--account`) instead of the saved sign-in.
pub fn running_as_account() -> bool {
    ACCOUNT.get().is_some()
}

/// First non-empty (after trimming) value among `keys`, in order. Callers list
/// the `MEXERICA_*` name first and its legacy `NUPHOS_*` twin second, so an
/// empty `MEXERICA_*` falls back like the backend helpers do (MEP-395).
pub(crate) fn env_first(keys: &[&str]) -> Option<String> {
    keys.iter().filter_map(|key| std::env::var(key).ok()).map(|v| v.trim().to_string()).find(|v| !v.is_empty())
}

/// Whether commands authenticate with `MEXERICA_CLI_TOKEN` instead of the saved sign-in.
pub fn env_token_set() -> bool {
    env_token().is_some()
}

/// `MEXERICA_CLI_TOKEN` (legacy `NUPHOS_CLI_TOKEN`), when set to something: an
/// empty one is ignored everywhere, falling back to the twin name.
fn env_token() -> Option<String> {
    env_first(&["MEXERICA_CLI_TOKEN", "NUPHOS_CLI_TOKEN"])
}

/// Runs this process as `session`, a desktop account's sign-in.
pub fn use_account(session: Session) {
    let _ = ACCOUNT.set(Session { from_account: true, ..session });
}

/// What this client remembers between runs; the desktop keeps the same
/// choices in its own storage.
#[derive(Debug, Default, Serialize, Deserialize)]
pub struct Prefs {
    #[serde(default, rename = "teamId", skip_serializing_if = "Option::is_none")]
    pub team_id: Option<String>,
    /// Last runtime picked for new conversations, per team.
    #[serde(default, rename = "runtimeIds")]
    pub runtime_ids: HashMap<String, String>,
    /// The last pick in /full-access; none picked yet is `mexerica/approval_default.rs`'s call.
    #[serde(default, rename = "fullAccess", skip_serializing_if = "Option::is_none")]
    pub full_access: Option<bool>,
    /// The one-time notice about automatic approval was shown (MEP-1429).
    #[serde(default, rename = "approvalNotice", skip_serializing_if = "std::ops::Not::not")]
    pub approval_notice: bool,
}

/// `NUPHOS_CLI_CONFIG` or the product config directory, as on the desktop.
pub fn session_path() -> PathBuf {
    std::env::var_os("NUPHOS_CLI_CONFIG")
        .filter(|path| !path.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| local_paths::config_root().join("cli.yaml"))
}

/// The desktop app's sign-in beside this one: `cli.yaml` → `desktop.yaml`,
/// `cli.dev.yaml` → `desktop.dev.yaml` (`apps/desktop/electron/cli-config-path.ts`).
pub fn desktop_session_path() -> PathBuf {
    sibling(&session_path(), "desktop")
}

pub fn checked_path(path: &Path) -> anyhow::Result<PathBuf> {
    crate::protected_paths::mexerica_path(path, "NUPHOS_CLI_CONFIG")
}

pub fn validate_paths() -> anyhow::Result<()> {
    for path in [session_path(), desktop_session_path(), api_url_path(), prefs_path()] {
        checked_path(&path)?;
    }
    Ok(())
}

pub fn read_checked(path: &Path) -> Option<String> {
    fs::read_to_string(checked_path(path).ok()?).ok()
}

fn sibling(path: &std::path::Path, name: &str) -> PathBuf {
    let base = path.file_name().and_then(|n| n.to_str()).unwrap_or("cli.yaml");
    let file = match base.strip_prefix("cli") {
        Some(rest) => format!("{name}{rest}"),
        None => format!("{}.{name}.yaml", base.trim_end_matches(".yaml").trim_end_matches(".yml")),
    };
    path.with_file_name(file)
}

/// The desktop app's sign-in, to start the CLI's from, if `backend` issued it.
/// The caller passes the backend its sign-in runs on: resolving it again here
/// could pick another once the CLI's own sign-in, and its pin, is gone. Reading
/// its token from the keychain is what makes macOS ask once.
pub fn read_desktop_session(backend: &str) -> Option<Session> {
    let text = read_checked(&desktop_session_path())?;
    let mut session = desktop_session_for(&text, backend)?;
    if session.token.is_none() {
        session.token = secret::desktop_token(session.keychain_account.as_deref()?).ok().flatten();
    }
    session.keychain_account = None;
    session.token.is_some().then_some(session)
}

/// Whether the desktop app is signed in on `backend`, without reading its token.
pub fn desktop_signed_in(backend: &str) -> Option<String> {
    let text = read_checked(&desktop_session_path())?;
    let session = desktop_session_for(&text, backend)?;
    if session.token.is_none() && session.keychain_account.is_none() {
        return None;
    }
    let user = session.user_info.as_ref().and_then(|u| u["email"].as_str()).map(String::from);
    Some(user.or(session.user).unwrap_or_else(|| "you".into()))
}

/// The desktop's active sign-in in `text`, only if `backend` is the one saved
/// with it: a token is never sent to a backend that did not issue it. One saved
/// with no backend is not taken, nor one whose keychain item a sign-in saved
/// with no backend names too (`parked_items`).
fn desktop_session_for(text: &str, backend: &str) -> Option<Session> {
    let file = serde_yaml::from_str::<serde_yaml::Value>(text).ok()?;
    backend_of(&file).filter(|api| same_backend(api, backend))?;
    let session = serde_yaml::from_value::<Session>(file.clone()).ok()?;
    let shared = session.keychain_account.as_deref().is_some_and(|item| parked_items(&file).contains(&item));
    (!shared).then_some(session)
}

/// Whether `api` can be the backend saved with a sign-in: an http(s) URL.
/// Anything else, a blank one included, is no backend.
pub(crate) fn valid_backend(api: &str) -> bool {
    url::Url::parse(api.trim()).is_ok_and(|url| matches!(url.scheme(), "http" | "https") && url.has_host())
}

/// The backend saved with the sign-in `entry` of a sign-in file, when it has one.
pub(crate) fn backend_of(entry: &serde_yaml::Value) -> Option<&str> {
    entry.get("api").and_then(|api| api.as_str()).filter(|api| valid_backend(api))
}

/// The keychain items that the sign-ins saved with no backend name in the
/// desktop's `file`. A sign-in that names its backend and one of these items is
/// not used: whose token the item holds cannot be told, so nothing reads it.
pub(crate) fn parked_items(file: &serde_yaml::Value) -> Vec<&str> {
    let listed = file.get("accounts").and_then(|list| list.as_sequence()).map(Vec::as_slice).unwrap_or_default();
    std::iter::once(file)
        .chain(listed)
        .filter(|entry| backend_of(entry).is_none())
        .filter_map(|entry| entry.get("keychainAccount")?.as_str())
        .collect()
}

/// Whether two endpoints name one backend, as the desktop compares them
/// (`normalizedApi` in `apps/desktop/electron/auth/accounts.ts`): by origin,
/// with every loopback name as one host.
pub(crate) fn same_backend(a: &str, b: &str) -> bool {
    normalized_backend(a) == normalized_backend(b)
}

pub(crate) fn normalized_backend(api: &str) -> String {
    let Ok(mut url) = url::Url::parse(api.trim()) else {
        return api.trim().trim_end_matches('/').to_string();
    };
    if matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")) {
        let _ = url.set_host(Some("127.0.0.1"));
    }
    url.origin().ascii_serialization()
}

/// Paired with the sign-in file (`cli.yaml` → `cli.api-url`).
fn api_url_path() -> PathBuf {
    session_path().with_extension("api-url")
}

pub(crate) fn prefs_path() -> PathBuf {
    session_path().with_extension("tui.json")
}

/// `MEXERICA_API_URL` (legacy `NUPHOS_API_URL`, `ATLAS_API_URL` still
/// accepted), the endpoint saved on the desktop's sign-in screen, then the
/// Mexerica cloud.
pub fn api_url() -> String {
    backend_for(&read_session_file())
}

/// The backend this run talks to, given the saved sign-in `saved`.
fn backend_for(saved: &Session) -> String {
    if let Some(api) = ACCOUNT.get().and_then(|s| s.api.clone()) {
        return api;
    }
    if let Some(api) = env_api_override() {
        return api;
    }
    // The saved sign-in's own backend, before the shared endpoint file.
    if let Some(api) = saved.api.as_ref().filter(|_| env_token().is_none()) {
        return api.trim_end_matches('/').to_string();
    }
    read_checked(&api_url_path())
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_API_URL.to_string())
}

/// Override the provider chooser URL, otherwise use the selected backend.
pub fn login_url(api_url: &str) -> String {
    if let Some(v) = env_first(&["MEXERICA_LOGIN_URL", "NUPHOS_LOGIN_URL"]) {
        return v;
    }
    format!("{}/auth/social/login", api_url.trim_end_matches('/'))
}

/// The saved sign-in as its file has it, without reading the token from the
/// keychain: who it is and which backend, for listing. None when the backend
/// this run talks to is not the one saved with it.
pub fn saved_session() -> Session {
    saved_sign_in().1
}

/// The backend this run talks to and the saved sign-in it may send there, both
/// from one reading of the file, so the two always belong together.
fn saved_sign_in() -> (String, Session) {
    let saved = read_session_file();
    let backend = backend_for(&saved);
    let session = issued_by(saved, &backend);
    (backend, session)
}

/// `session`, only if `backend` is the one saved with it; else none, as if
/// signed out there, with the file and its keychain item left as they are. A
/// sign-in saved with no backend is none on every backend.
fn issued_by(session: Session, backend: &str) -> Session {
    match session.api.as_deref() {
        Some(api) if valid_backend(api) && same_backend(api, backend) => session,
        _ => Session::default(),
    }
}

/// An endpoint set in the environment, which outranks a sign-in's own backend.
pub fn env_api_override() -> Option<String> {
    ["MEXERICA_API_URL", "NUPHOS_API_URL", "ATLAS_API_URL"]
        .iter()
        .filter_map(|key| env_first(&[key]))
        .map(|v| v.trim_end_matches('/').to_string())
        .find(|v| !v.is_empty())
}

fn read_session_file() -> Session {
    let text = read_checked(&session_path()).unwrap_or_default();
    sign_ins(&text).0
}

/// The file `text` as this client may use it: the sign-in at its top, and the
/// ones a write leaves as they are. Those are every entry of `accounts`, which
/// this client never uses, and the top one when it cannot be used: saved with
/// no backend, or naming a keychain item that one of them names too, so whose
/// token the item holds cannot be told. That one is then none here. It waits in
/// `accounts` as it is with the keychain item it names, is given no backend
/// and joins no other sign-in.
fn sign_ins(text: &str) -> (Session, Vec<serde_yaml::Value>) {
    let Ok(serde_yaml::Value::Mapping(mut top)) = serde_yaml::from_str(text) else {
        return (Session::default(), Vec::new());
    };
    let mut kept = match top.remove("accounts") {
        Some(serde_yaml::Value::Sequence(list)) => list,
        _ => Vec::new(),
    };
    let top = serde_yaml::Value::Mapping(top);
    let shared = top.get("keychainAccount").and_then(|item| item.as_str()).is_some_and(|item| names(&kept, item));
    if backend_of(&top).is_some() && !shared {
        if let Ok(session) = serde_yaml::from_value::<Session>(top.clone()) {
            return (session, kept);
        }
    }
    if top.get("token").is_some() || top.get("keychainAccount").is_some() {
        kept.push(top);
    }
    (Session::default(), kept)
}

/// Whether one of the sign-ins `kept` as they are names the keychain item `item`.
fn names(kept: &[serde_yaml::Value], item: &str) -> bool {
    kept.iter().any(|entry| entry.get("keychainAccount").and_then(|i| i.as_str()) == Some(item))
}

/// Where this run sends its requests and the credential it sends there,
/// decided together. A saved sign-in comes with the backend saved with it, or
/// not at all: whether it may be used is settled before its keychain item is
/// read. `MEXERICA_CLI_TOKEN` is a credential of its own, for the backend the
/// environment or the endpoint file names. The variable is not `NUPHOS_TOKEN`,
/// which agent sandboxes use for a conversation. Reading changes neither the
/// file nor the keychain: a token in the file stays there until the next sign-in.
pub fn target() -> (String, Session) {
    if let Some(account) = ACCOUNT.get() {
        // A desktop account always names its backend (`accounts.rs`).
        return match &account.api {
            Some(api) => (api.clone(), account.clone()),
            None => (api_url(), Session::default()),
        };
    }
    let (backend, mut session) = saved_sign_in();
    if let Some(token) = env_token() {
        return (backend, Session { token: Some(token), from_env: true, ..Session::default() });
    }
    if session.token.is_none() {
        if let Some(account) = &session.keychain_account {
            session.token = match secret::get(account) {
                Ok(token) => token,
                Err(e) => {
                    eprintln!("mexerica: {e:#}");
                    None
                }
            };
        }
    }
    (backend, session)
}

/// Saves the sign-in, with the token in the keychain where there is one. A
/// session without a token signs out of its backend (the one this run talks to
/// when it names none), removing the keychain item too; a sign-in another
/// backend issued is then left alone.
///
/// A sign-in the file holds that this client cannot use is never replaced or
/// removed: it stays as it is, set aside in `accounts` (`sign_ins`), and its
/// keychain item is neither read, reused nor removed. Returns the saved
/// sign-in with its token and keychain item so the caller can use both.
pub fn write_session(session: &Session) -> anyhow::Result<Session> {
    write_session_with(session, write_private)
}

fn write_session_with(
    session: &Session,
    write: impl FnOnce(&Path, &[u8]) -> anyhow::Result<()>,
) -> anyhow::Result<Session> {
    let path = checked_path(&session_path())?;
    let _lock = lock_session(&path, SESSION_LOCK_WAIT)?;
    let backend = session.api.clone().unwrap_or_else(api_url);
    write_session_locked(&path, session, &backend, write)
}

pub fn sign_out() -> anyhow::Result<(String, Session)> {
    let path = checked_path(&session_path())?;
    let _lock = lock_session(&path, SESSION_LOCK_WAIT)?;
    let (backend, session) = target();
    write_session_locked(&path, &Session::default(), &backend, write_private)?;
    Ok((backend, session))
}

fn lock_session(path: &Path, wait: Duration) -> anyhow::Result<fs::File> {
    let mut name = path.file_name().context("the CLI session path must name a file")?.to_os_string();
    name.push(".session.lock");
    let lock_path = path.with_file_name(name);
    let checked = checked_path(&lock_path)?;
    match fs::symlink_metadata(&lock_path) {
        Ok(meta) if !meta.is_file() => bail!("the CLI session lock must be a regular file"),
        Ok(_) => {}
        Err(error) if error.kind() == ErrorKind::NotFound => {}
        Err(error) => return Err(error).context("checking the CLI session lock"),
    }
    create_private_dir(path.parent().context("the CLI session path must have a parent")?)?;
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(false);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let file = options.open(checked).context("opening the CLI session lock")?;
    let deadline = Instant::now() + wait;
    loop {
        match file.try_lock() {
            Ok(()) => return Ok(file),
            Err(fs::TryLockError::WouldBlock) => {
                let remaining = deadline.saturating_duration_since(Instant::now());
                if remaining.is_zero() {
                    bail!("timed out waiting for another CLI sign-in operation to finish");
                }
                std::thread::sleep(remaining.min(Duration::from_millis(20)));
            }
            Err(fs::TryLockError::Error(error)) => return Err(error).context("locking the CLI session"),
        }
    }
}

fn write_session_locked(
    path: &Path,
    session: &Session,
    backend: &str,
    write: impl FnOnce(&Path, &[u8]) -> anyhow::Result<()>,
) -> anyhow::Result<Session> {
    let (top, kept) = read_sign_ins(path)?;
    let Some(token) = &session.token else {
        let mine = issued_by(top, backend);
        if mine.token.is_some() || mine.keychain_account.is_some() {
            remove_sign_in(path, mine, kept, write)?;
        }
        return Ok(Session::default());
    };
    if !valid_backend(backend) {
        anyhow::bail!("a sign-in must name the backend that issued it, and `{backend}` is not one");
    }
    let previous = top.keychain_account;
    let mut stored = session.clone();
    stored.keychain_account = None;
    // Every saved token names the backend that issued it.
    stored.api = Some(backend.to_owned());
    if secret::enabled() {
        let base = keychain_account(session, backend);
        let account = loop {
            let candidate = format!("{base}#{}", uuid::Uuid::new_v4());
            if previous.as_deref() != Some(candidate.as_str()) && !names(&kept, &candidate) {
                break candidate;
            }
        };
        match secret::set(&account, token) {
            Ok(()) => {
                stored.token = None;
                stored.keychain_account = Some(account);
            }
            // Still signed in, only less safely: say so rather than fail.
            Err(e) => eprintln!("mexerica: keeping the session token in {} instead: {e:#}", path.display()),
        }
    }
    if let Err(error) = with_set_aside(&stored, kept).and_then(|text| write(path, text.as_bytes())) {
        if let Some(staged) = &stored.keychain_account {
            let _ = secret::delete(staged);
        }
        return Err(error);
    }
    if let Some(old) = previous {
        let _ = secret::delete(&old);
    }
    stored.token = session.token.clone();
    Ok(stored)
}

fn read_sign_ins(path: &Path) -> anyhow::Result<(Session, Vec<serde_yaml::Value>)> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(sign_ins(&text)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok((Session::default(), Vec::new())),
        Err(error) => Err(error.into()),
    }
}

fn remove_sign_in(
    path: &Path,
    session: Session,
    kept: Vec<serde_yaml::Value>,
    write: impl FnOnce(&Path, &[u8]) -> anyhow::Result<()>,
) -> anyhow::Result<()> {
    write(path, with_set_aside(&Session::default(), kept)?.as_bytes())?;
    if let Some(Err(e)) = session.keychain_account.map(|item| secret::delete(&item)) {
        eprintln!("mexerica: could not remove the session token from the keychain: {e:#}");
    }
    Ok(())
}

/// The file's text for `session` with the sign-ins set aside after it.
fn with_set_aside(session: &Session, kept: Vec<serde_yaml::Value>) -> anyhow::Result<String> {
    let mut file = serde_yaml::to_value(session)?;
    if let (serde_yaml::Value::Mapping(top), false) = (&mut file, kept.is_empty()) {
        top.insert("accounts".into(), serde_yaml::Value::Sequence(kept));
    }
    Ok(serde_yaml::to_string(&file)?)
}

/// One item per user and backend, so a dev backend's sign-in never replaces
/// Nuphos Cloud's.
fn keychain_account(session: &Session, backend: &str) -> String {
    let user = session.user_info.as_ref().and_then(|u| u["id"].as_str()).unwrap_or("default");
    format!("{user}@{backend}")
}

/// Removes the rejected sign-in only if it is still the saved sign-in.
pub fn forget_rejected(session: &Session) -> anyhow::Result<bool> {
    if session.from_env {
        anyhow::bail!("MEXERICA_CLI_TOKEN was rejected (revoked or expired); unset it or set a valid token");
    }
    if session.from_account {
        anyhow::bail!("that desktop account's sign-in was rejected; sign in to it again in Mexerica Desktop");
    }
    let (Some(backend), Some(rejected_token)) = (&session.api, &session.token) else { return Ok(false) };
    let path = checked_path(&session_path())?;
    let _lock = lock_session(&path, SESSION_LOCK_WAIT)?;
    let (top, kept) = read_sign_ins(&path)?;
    let mut saved = issued_by(top, backend);
    if saved.keychain_account != session.keychain_account {
        return Ok(false);
    }
    let token = match (saved.token.take(), &saved.keychain_account) {
        (None, Some(account)) => secret::get(account)?,
        (token, _) => token,
    };
    if token.as_ref() != Some(rejected_token) {
        return Ok(false);
    }
    remove_sign_in(&path, saved, kept, write_private)?;
    Ok(true)
}

/// Where `target` found the token, for `nuphos auth status`.
pub fn token_storage(session: &Session) -> String {
    if session.from_env {
        return "the MEXERICA_CLI_TOKEN environment variable".to_string();
    }
    if session.from_account {
        return "Mexerica Desktop's sign-in, for this run (--account)".to_string();
    }
    match &session.keychain_account {
        Some(_) => secret::STORE_NAME.to_string(),
        None => format!("plaintext in {}", session_path().display()),
    }
}

pub fn read_prefs() -> Prefs {
    read_checked(&prefs_path()).and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

pub fn write_prefs(prefs: &Prefs) {
    if let (Ok(path), Ok(text)) = (checked_path(&prefs_path()), serde_json::to_vec_pretty(prefs)) {
        let _ = write_private(&path, &text);
    }
}

pub fn write_private(path: &Path, data: &[u8]) -> anyhow::Result<()> {
    let dir = path.parent().filter(|dir| !dir.as_os_str().is_empty()).unwrap_or_else(|| Path::new("."));
    create_private_dir(dir)?;
    let mut options = tempfile::Builder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        options.permissions(fs::Permissions::from_mode(0o600));
    }
    let mut file = options.prefix(".nuphos-write-").tempfile_in(dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        file.as_file().set_permissions(fs::Permissions::from_mode(0o600))?;
    }
    file.write_all(data)?;
    file.as_file().sync_all()?;
    file.persist(path).map_err(|error| error.error)?;
    Ok(())
}

fn create_private_dir(path: &Path) -> std::io::Result<()> {
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(path)
}

#[cfg(test)]
pub(crate) mod tests {
    use std::path::{Path, PathBuf};
    use std::sync::Mutex;

    use super::{
        desktop_session_for, env_first, forget_rejected, issued_by, read_session_file, same_backend, saved_session,
        sibling, sign_ins, target, valid_backend, with_set_aside, write_private, write_session, Prefs, Session,
        DEFAULT_API_URL,
    };
    use crate::secret;

    /// The tests that point `NUPHOS_CLI_CONFIG` at a file of their own run one at a time.
    static OWN_FILE: Mutex<()> = Mutex::new(());

    /// A sign-in file of this test's own, holding `text`.
    fn own_file(name: &str, text: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("nuphos-cli-test-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::env::set_var("NUPHOS_CLI_CONFIG", dir.join("cli.yaml"));
        write_private(&dir.join("cli.yaml"), text.as_bytes()).unwrap();
        dir.join("cli.yaml")
    }

    fn yaml(text: &str) -> serde_yaml::Value {
        serde_yaml::from_str(text).unwrap()
    }

    /// What the test credential store holds for the CLI's item `account`, and whether it was read.
    fn item(account: &str) -> Option<String> {
        secret::imp::ITEMS.lock().unwrap().get(&(secret::SERVICE.to_string(), account.to_string())).cloned()
    }

    fn was_read(account: &str) -> bool {
        secret::imp::READS.lock().unwrap().contains(&format!("{}/{account}", secret::SERVICE.as_str()))
    }

    fn items_for(account_prefix: &str) -> Vec<(String, String)> {
        secret::imp::ITEMS
            .lock()
            .unwrap()
            .iter()
            .filter(|((service, account), _)| {
                service == secret::SERVICE.as_str() && account.starts_with(account_prefix)
            })
            .map(|((_, account), token)| (account.clone(), token.clone()))
            .collect()
    }

    #[test]
    fn a_backend_that_is_blank_or_not_an_http_url_is_no_backend() {
        for api in
            ["", "  ", "api.mexerica.app", "localhost:3718", "ftp://a.example.com", "file:///etc/hosts", "https://"]
        {
            assert!(!valid_backend(api), "{api:?}");
            let saved = Session {
                token: Some("tok-old".into()),
                keychain_account: Some("old-item".into()),
                api: Some(api.into()),
                ..Session::default()
            };
            let file = serde_yaml::to_string(&saved).unwrap();
            // Sent nowhere: not to what it names, not to the built-in backend.
            for backend in [api, DEFAULT_API_URL] {
                let none = issued_by(saved.clone(), backend);
                assert!(none.token.is_none() && none.keychain_account.is_none(), "{api:?} on {backend:?}");
                assert!(desktop_session_for(&file, backend).is_none(), "{api:?} on {backend:?}");
            }
            // Not the sign-in this client uses, so its item is never named; a write keeps it as it is.
            let (top, kept) = sign_ins(&file);
            assert!(top.token.is_none() && top.keychain_account.is_none() && top.api.is_none(), "{api:?}");
            assert_eq!(kept, vec![yaml(&file)], "{api:?}");
        }
        for api in ["https://a.example.com", " http://localhost:3718/ ", "HTTPS://A.example.com:8443"] {
            assert!(valid_backend(api), "{api:?}");
        }
    }

    #[test]
    fn a_new_sign_in_takes_another_keychain_item_than_one_a_set_aside_sign_in_names() {
        let _own = OWN_FILE.lock().unwrap_or_else(|e| e.into_inner());
        let api = "https://collide.example.com";
        // The item an older build may have named as this build names the new one.
        let theirs = format!("u9@{api}");
        let old = format!("keychainAccount: {theirs}\nuserInfo:\n  id: u9\n");
        let path = own_file("collide", &old);
        let on_disk = || yaml(&std::fs::read_to_string(&path).unwrap());
        secret::set(&theirs, "tok-old").unwrap();
        let new = |token: &str| Session {
            token: Some(token.into()),
            api: Some(api.into()),
            user_info: Some(serde_json::json!({ "id": "u9" })),
            ..Session::default()
        };

        // Into the keychain under a new name, which the file records; never into the file.
        write_session(&new("tok-new")).unwrap();
        let ours = on_disk()["keychainAccount"].as_str().unwrap().to_owned();
        assert!(ours.starts_with(&format!("{theirs}#")));
        assert!(on_disk().get("token").is_none());
        assert_eq!(on_disk()["accounts"], yaml(&format!("- keychainAccount: {theirs}\n  userInfo:\n    id: u9\n")));
        assert_eq!((item(&theirs).as_deref(), item(&ours).as_deref()), (Some("tok-old"), Some("tok-new")));

        // Read back from that item, and known by the same key as before.
        let (backend, session) = target();
        assert_eq!((backend.as_str(), session.token.as_deref()), (api, Some("tok-new")));
        assert_eq!(crate::accounts::key_of(&saved_session()), Some(theirs.clone()));
        assert!(was_read(&ours) && !was_read(&theirs));

        // Signing in again stages a new item. Signing out removes only the current item.
        write_session(&new("tok-newer")).unwrap();
        let replacement = on_disk()["keychainAccount"].as_str().unwrap().to_owned();
        assert!(replacement.starts_with(&format!("{theirs}#")));
        assert_ne!(replacement, ours);
        assert_eq!(item(&replacement).as_deref(), Some("tok-newer"));
        assert_eq!((item(&theirs).as_deref(), item(&ours)), (Some("tok-old"), None));
        write_session(&Session { api: Some(api.into()), ..Session::default() }).unwrap();
        assert_eq!((item(&theirs).as_deref(), item(&replacement)), (Some("tok-old"), None));
        assert_eq!(on_disk(), yaml(&format!("accounts:\n- keychainAccount: {theirs}\n  userInfo:\n    id: u9\n")));
        std::env::remove_var("NUPHOS_CLI_CONFIG");
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    #[cfg(unix)]
    fn a_failed_atomic_session_write_keeps_the_previous_token_and_parent_mode() {
        use std::fs;
        use std::os::unix::fs::PermissionsExt;

        let _own = OWN_FILE.lock().unwrap_or_else(|error| error.into_inner());
        let api = "https://rotate.example.test";
        let previous = format!("fixture@{api}");
        let prefix = format!("{previous}#");
        let text = format!("api: {api}\nkeychainAccount: {previous}\n");
        let path = own_file("rotate", &text);
        let dir = path.parent().unwrap();
        let blocked_destination = dir.join("blocked");
        fs::create_dir(&blocked_destination).unwrap();
        fs::set_permissions(dir, fs::Permissions::from_mode(0o750)).unwrap();
        secret::set(&previous, "earlier-fixture").unwrap();
        let replacement = Session {
            token: Some("replacement-fixture".into()),
            api: Some(api.into()),
            user_info: Some(serde_json::json!({ "id": "fixture" })),
            ..Session::default()
        };

        for session in [&replacement, &Session::default()] {
            let result = super::write_session_with(session, |active, bytes| {
                assert_eq!(active, path.canonicalize().unwrap());
                assert_eq!(item(&previous).as_deref(), Some("earlier-fixture"));
                if session.token.is_some() {
                    let staged = sign_ins(std::str::from_utf8(bytes).unwrap()).0.keychain_account.unwrap();
                    assert_eq!(items_for(&prefix), vec![(staged, "replacement-fixture".into())]);
                }
                write_private(&blocked_destination, bytes)
            });
            assert!(result.is_err());
            assert!(items_for(&prefix).is_empty());
            assert_eq!(target().1.token.as_deref(), Some("earlier-fixture"));
            assert_eq!(fs::read_to_string(&path).unwrap(), text);
            assert_eq!(fs::metadata(dir).unwrap().permissions().mode() & 0o777, 0o750);
            assert_eq!(fs::read_dir(dir).unwrap().count(), 3);
            assert_eq!(fs::metadata(dir.join("cli.yaml.session.lock")).unwrap().permissions().mode() & 0o777, 0o600);
        }

        write_session(&replacement).unwrap();
        assert_eq!(target().1.token.as_deref(), Some("replacement-fixture"));
        assert!(item(&previous).is_none());
        assert_eq!(fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        assert_eq!(fs::metadata(dir).unwrap().permissions().mode() & 0o777, 0o750);
        secret::delete(&saved_session().keychain_account.unwrap()).unwrap();
        std::env::remove_var("NUPHOS_CLI_CONFIG");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn concurrent_sign_ins_leave_one_live_credential_without_reusing_names() {
        use std::collections::HashSet;
        use std::sync::Barrier;

        let _own = OWN_FILE.lock().unwrap_or_else(|e| e.into_inner());
        let api = "https://concurrent.example.test";
        let prefix = format!("fixture@{api}#");
        let path = own_file("concurrent", "");
        let mut seen = HashSet::new();

        for round in 0..24 {
            let start = Barrier::new(2);
            let accounts = std::thread::scope(|scope| {
                let write = |index| {
                    let token = format!("fixture-{round}-{index}");
                    let session = Session {
                        token: Some(token.clone()),
                        api: Some(api.into()),
                        user_info: Some(serde_json::json!({ "id": "fixture" })),
                        ..Session::default()
                    };
                    let mut account = None;
                    start.wait();
                    super::write_session_with(&session, |path, bytes| {
                        account = sign_ins(std::str::from_utf8(bytes).unwrap()).0.keychain_account;
                        write_private(path, bytes)?;
                        std::thread::yield_now();
                        Ok(())
                    })
                    .unwrap();
                    (account.unwrap(), token)
                };
                let first = scope.spawn(move || write(0));
                let second = write(1);
                [first.join().unwrap(), second]
            });
            let active = saved_session().keychain_account.unwrap();
            let expected = &accounts.iter().find(|(account, _)| account == &active).unwrap().1;
            assert_eq!(items_for(&prefix), vec![(active, expected.clone())]);
            assert_eq!(target().1.token.as_deref(), Some(expected.as_str()));
            for (account, _) in accounts {
                assert!(seen.insert(account));
            }
        }

        super::sign_out().unwrap();
        assert!(items_for(&prefix).is_empty());
        std::env::remove_var("NUPHOS_CLI_CONFIG");
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_sign_in_that_shares_its_keychain_item_with_a_set_aside_one_is_not_used() {
        let _own = OWN_FILE.lock().unwrap_or_else(|e| e.into_inner());
        let api = "https://shared.example.com";
        let top = format!("api: {api}\nkeychainAccount: shared-item\nuserInfo:\n  id: u8\n");
        let text = format!("{top}accounts:\n- keychainAccount: shared-item\n");
        let path = own_file("shared", &text);
        secret::set("shared-item", "tok-shared").unwrap();

        // Signed out on its own backend, and the keychain is not asked.
        let (backend, session) = target();
        assert_ne!(backend, api);
        assert!(session.token.is_none() && session.keychain_account.is_none());
        assert!(saved_session().user_info.is_none());
        // Signing out, or a token its backend rejected, ends and removes nothing.
        write_session(&Session { api: Some(api.into()), ..Session::default() }).unwrap();
        let rejected = Session { token: Some("tok-shared".into()), api: Some(api.into()), ..Session::default() };
        forget_rejected(&rejected).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), text);

        // It takes a new sign-in; both records and the item stay as they were.
        let new = Session {
            token: Some("tok-new".into()),
            api: Some(api.into()),
            user_info: Some(serde_json::json!({ "id": "u8" })),
            ..Session::default()
        };
        write_session(&new).unwrap();
        let file = yaml(&std::fs::read_to_string(&path).unwrap());
        let new_item = file["keychainAccount"].as_str().unwrap();
        assert!(new_item.starts_with(&format!("u8@{api}#")));
        assert_eq!(item(new_item).as_deref(), Some("tok-new"));
        assert_eq!(
            file["accounts"],
            serde_yaml::Value::Sequence(vec![yaml("keychainAccount: shared-item\n"), yaml(&top)])
        );
        assert_eq!(item("shared-item").as_deref(), Some("tok-shared"));
        assert_eq!(target().1.token.as_deref(), Some("tok-new"));
        assert!(!was_read("shared-item"));

        // The desktop's file reads the same way; with the item its own, it is taken.
        assert!(desktop_session_for(&text, api).is_none());
        assert!(desktop_session_for(&top, api).is_some());
        let listed = format!("{top}accounts:\n- api: https://b.example.com\n  keychainAccount: shared-item\n");
        assert!(desktop_session_for(&listed, api).is_some());
        std::env::remove_var("NUPHOS_CLI_CONFIG");
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn a_sign_in_saved_with_no_backend_is_sent_to_no_backend() {
        let unnamed = || Session { token: Some("tok-old".into()), ..Session::default() };
        for backend in [DEFAULT_API_URL, "https://nuphos.example.com", "http://localhost:3718"] {
            assert!(issued_by(unnamed(), backend).token.is_none(), "{backend}");
            // Its keychain item is not even named, so nothing reads it.
            let item = Session { keychain_account: Some("u1@x".into()), ..Session::default() };
            assert!(issued_by(item, backend).keychain_account.is_none(), "{backend}");
            // The desktop's sign-in follows the same rule.
            assert!(desktop_session_for("token: tok-old\n", backend).is_none(), "{backend}");
            assert!(desktop_session_for("keychainAccount: u1@x\n", backend).is_none(), "{backend}");
        }
    }

    #[test]
    fn a_saved_sign_in_is_sent_only_to_the_backend_saved_with_it() {
        let saved = |api: &str| Session {
            token: Some("tok-a".into()),
            keychain_account: Some("u1@a".into()),
            api: Some(api.into()),
            ..Session::default()
        };
        let on = |api: &str, backend: &str| issued_by(saved(api), backend);
        assert_eq!(on("https://a.example.com", "https://a.example.com/").token.as_deref(), Some("tok-a"));
        assert_eq!(on(DEFAULT_API_URL, DEFAULT_API_URL).token.as_deref(), Some("tok-a"));
        // The default port is the same backend; the scheme, host and any other port are not.
        assert_eq!(on("https://a.example.com:443", "https://a.example.com").token.as_deref(), Some("tok-a"));
        for other in [
            "https://b.example.com",
            "http://a.example.com",
            "https://a.example.com:8443",
            "https://a.example.com.evil.test",
            DEFAULT_API_URL,
        ] {
            let none = on("https://a.example.com", other);
            assert!(none.token.is_none() && none.keychain_account.is_none(), "{other}");
        }
    }

    #[test]
    fn a_desktop_sign_in_is_taken_only_on_the_backend_that_issued_it() {
        let file = "api: https://nuphos.example.com\ntoken: tok-self\naccounts:\n  - api: https://api.nuphos.ai\n    token: tok-cloud\n";
        let on = |backend: &str| desktop_session_for(file, backend).and_then(|s| s.token);
        assert_eq!(on("https://nuphos.example.com/"), Some("tok-self".into()));
        assert_eq!(on("https://api.nuphos.ai"), None);
        assert_eq!(on("http://nuphos.example.com"), None);
        assert_eq!(on("https://nuphos.example.com:8443"), None);
    }

    #[test]
    fn a_write_sets_a_sign_in_with_no_backend_aside_as_it_is() {
        let file = "token: tok-old\nkeychainAccount: old-item\nuserInfo:\n  id: u1\nfuture: kept\n";
        let set_aside = |text: &str| sign_ins(text).1;
        let kept = set_aside(file);
        assert_eq!(kept, vec![serde_yaml::from_str::<serde_yaml::Value>(file).unwrap()]);
        // Given no backend, and not merged into the sign-in written above it.
        let new = Session { token: Some("tok-new".into()), api: Some(DEFAULT_API_URL.into()), ..Session::default() };
        let text = with_set_aside(&new, kept).unwrap();
        let written: serde_yaml::Value = serde_yaml::from_str(&text).unwrap();
        assert_eq!(written["token"], "tok-new");
        assert_eq!(written["api"], DEFAULT_API_URL);
        assert_eq!(written["accounts"][0], serde_yaml::from_str::<serde_yaml::Value>(file).unwrap());
        // A later write keeps it where it is, once.
        assert_eq!(set_aside(&text), vec![serde_yaml::from_str::<serde_yaml::Value>(file).unwrap()]);
        // A sign-in that names its backend is the one a write replaces.
        assert!(set_aside("api: https://a.example.com\ntoken: tok-a\n").is_empty());
        assert!(set_aside("{}\n").is_empty());
    }

    #[test]
    fn a_desktop_sign_in_with_an_api_that_is_not_a_string_is_not_taken() {
        assert!(desktop_session_for("api: 42\ntoken: tok\n", "https://api.nuphos.ai").is_none());
        assert!(desktop_session_for("api: [x]\ntoken: tok\n", "https://api.nuphos.ai").is_none());
    }

    #[test]
    fn one_backend_spelt_two_ways_is_one_backend() {
        assert!(same_backend("http://localhost:3718", "http://127.0.0.1:3718/"));
        assert!(same_backend("https://api.nuphos.ai/", " https://api.nuphos.ai"));
        assert!(!same_backend("http://127.0.0.1:3718", "http://127.0.0.1:3719"));
        assert!(!same_backend("http://nuphos.example.com", "https://nuphos.example.com"));
        let file = "api: http://localhost:3718\ntoken: tok-dev\n";
        assert_eq!(desktop_session_for(file, "http://127.0.0.1:3718").and_then(|s| s.token), Some("tok-dev".into()));
    }

    #[test]
    fn the_desktop_sign_in_sits_beside_the_cli_one() {
        assert_eq!(
            sibling(Path::new("/h/.config/nuphos/cli.yaml"), "desktop"),
            Path::new("/h/.config/nuphos/desktop.yaml")
        );
        assert_eq!(sibling(Path::new("/d/cli.dev.yaml"), "desktop"), Path::new("/d/desktop.dev.yaml"));
        assert_eq!(sibling(Path::new("/d/session.yaml"), "desktop"), Path::new("/d/session.desktop.yaml"));
    }

    #[test]
    fn a_keychain_session_names_the_item_and_reads_the_desktop_file() {
        let session = Session {
            keychain_account: Some("u1@https://api.nuphos.ai".into()),
            user: Some("Bruce".into()),
            ..Session::default()
        };
        let text = serde_yaml::to_string(&session).unwrap();
        assert!(text.contains("keychainAccount: u1@https://api.nuphos.ai"));
        assert!(!text.contains("token:"));

        // As the desktop app writes it, or an older version with the token.
        let desktop: Session = serde_yaml::from_str("keychainAccount: u1@x\nuserInfo:\n  id: u1\n").unwrap();
        assert_eq!(desktop.keychain_account.as_deref(), Some("u1@x"));
        assert!(desktop.token.is_none());
        let legacy: Session = serde_yaml::from_str("token: tok\n").unwrap();
        assert_eq!(legacy.token.as_deref(), Some("tok"));
    }

    #[test]
    fn a_rejected_sign_in_does_not_clear_a_new_keychain_item_for_the_same_token() {
        let _own = OWN_FILE.lock().unwrap_or_else(|e| e.into_inner());
        let path = own_file("delayed-keychain-rejection", "");
        let sign_in = Session {
            token: Some("fixture".into()),
            api: Some("https://delayed.example.test".into()),
            ..Session::default()
        };
        let rejected = write_session(&sign_in).unwrap();
        let replacement = write_session(&sign_in).unwrap();
        let old_item = rejected.keychain_account.as_deref().unwrap();
        let new_item = replacement.keychain_account.as_deref().unwrap();
        assert_ne!(old_item, new_item);
        assert!(item(old_item).is_none());
        let saved = std::fs::read_to_string(&path).unwrap();

        assert!(!forget_rejected(&rejected).unwrap());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), saved);
        assert_eq!(item(new_item), replacement.token);
        assert!(forget_rejected(&replacement).unwrap());
        assert!(item(new_item).is_none());
        assert!(read_session_file().keychain_account.is_none());

        std::env::remove_var("NUPHOS_CLI_CONFIG");
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    /// Tests that point `NUPHOS_CLI_CONFIG` at their own file.
    pub(crate) static CONFIG_ENV: std::sync::Mutex<()> = std::sync::Mutex::new(());

    #[test]
    fn env_first_prefers_the_new_name_and_falls_back_when_empty() {
        let _own = OWN_FILE.lock().unwrap_or_else(|e| e.into_inner());
        let fresh = "MEXERICA_TEST_FIRST_X";
        let legacy = "NUPHOS_TEST_FIRST_X";
        let keys = [fresh, legacy];

        std::env::remove_var(fresh);
        std::env::remove_var(legacy);
        assert_eq!(env_first(&keys), None);

        std::env::set_var(legacy, "legacy");
        assert_eq!(env_first(&keys).as_deref(), Some("legacy"));

        // Empty (or blank) new name falls back to the twin, like the backend.
        std::env::set_var(fresh, "");
        assert_eq!(env_first(&keys).as_deref(), Some("legacy"));
        std::env::set_var(fresh, "   ");
        assert_eq!(env_first(&keys).as_deref(), Some("legacy"));

        std::env::set_var(fresh, "new");
        assert_eq!(env_first(&keys).as_deref(), Some("new"));

        std::env::remove_var(fresh);
        std::env::remove_var(legacy);
    }

    #[test]
    fn a_rejected_env_token_keeps_the_saved_sign_in() {
        let _own = OWN_FILE.lock().unwrap_or_else(|e| e.into_inner());
        let dir = std::env::temp_dir().join(format!("nuphos-cli-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::env::set_var("NUPHOS_CLI_CONFIG", dir.join("cli.yaml"));
        let file = "api: https://a.example.com\ntoken: saved\nkeychainAccount: u1@x\n";
        write_private(&dir.join("cli.yaml"), file.as_bytes()).unwrap();

        let env = Session { token: Some("revoked".into()), from_env: true, ..Session::default() };
        assert!(forget_rejected(&env).is_err());
        let saved = read_session_file();
        assert_eq!(saved.token.as_deref(), Some("saved"));
        assert_eq!(saved.keychain_account.as_deref(), Some("u1@x"));

        // Rejected by another backend than the one saved with it: left as it is.
        let other =
            Session { token: Some("saved".into()), api: Some("https://b.example.com".into()), ..Session::default() };
        forget_rejected(&other).unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("cli.yaml")).unwrap(), file);

        // The saved sign-in itself rejected: signed out.
        let saved = Session { api: Some("https://a.example.com/".into()), ..read_session_file() };
        forget_rejected(&saved).unwrap();
        assert!(read_session_file().token.is_none());

        // One saved with no backend is never signed out: nothing sent it anywhere.
        let unnamed = "token: tok-old\nkeychainAccount: old-item\n";
        write_private(&dir.join("cli.yaml"), unnamed.as_bytes()).unwrap();
        forget_rejected(&Session { token: Some("tok-old".into()), ..Session::default() }).unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("cli.yaml")).unwrap(), unnamed);
        std::env::remove_var("NUPHOS_CLI_CONFIG");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn validation_after_interactive_login_clears_only_a_rejected_current_sign_in() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        let _own = OWN_FILE.lock().unwrap_or_else(|e| e.into_inner());
        tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(async {
            for (name, replace, reject) in [
                ("rejected-current", false, true),
                ("rejected-replaced", true, true),
                ("network-failure", false, false),
            ] {
                let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).await.unwrap();
                let api = format!("http://{}", listener.local_addr().unwrap());
                let path = own_file(name, &format!("api: {api}\n"));
                let replacement =
                    Session { token: Some("replacement-fixture".into()), api: Some(api.clone()), ..Session::default() };
                let (done, finished) = tokio::sync::oneshot::channel();
                let server = tokio::spawn(async move {
                    let (mut socket, _) = listener.accept().await.unwrap();
                    let mut request = Vec::new();
                    while !request.ends_with(b"\r\n\r\n") {
                        request.push(socket.read_u8().await.unwrap());
                    }
                    assert!(String::from_utf8_lossy(&request)
                        .to_ascii_lowercase()
                        .contains("authorization: bearer login-fixture"));
                    if replace {
                        write_session(&replacement).unwrap();
                    }
                    if reject {
                        socket
                            .write_all(b"HTTP/1.1 401 Unauthorized\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}")
                            .await
                            .unwrap();
                        let _ = finished.await;
                    }
                });
                let result = crate::sign_in_with(true, async |backend| {
                    write_session(&Session {
                        token: Some("login-fixture".into()),
                        api: Some(backend.into()),
                        ..Session::default()
                    })
                })
                .await;
                let _ = done.send(());
                server.await.unwrap();
                let saved = target().1;
                super::sign_out().unwrap();
                std::env::remove_var("NUPHOS_CLI_CONFIG");
                std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
                let error = result.err().unwrap();
                assert_eq!(error.downcast_ref::<crate::api::ApiError>().unwrap().status, if reject { 401 } else { 0 });
                let expected = if replace {
                    Some("replacement-fixture")
                } else if reject {
                    None
                } else {
                    Some("login-fixture")
                };
                assert_eq!(saved.token.as_deref(), expected, "{name}");
            }
        });
    }

    #[test]
    fn a_late_rejection_keeps_a_newer_sign_in() {
        let _own = OWN_FILE.lock().unwrap_or_else(|e| e.into_inner());
        let dir = tempfile::tempdir().unwrap();
        std::env::set_var("NUPHOS_CLI_CONFIG", dir.path().join("cli.yaml"));
        let rejected =
            Session { token: Some("old".into()), api: Some("https://a.example.com".into()), ..Session::default() };
        // `nuphos login` in another terminal while the rejected request was in flight.
        write_private(&dir.path().join("cli.yaml"), b"api: https://a.example.com\ntoken: new\n").unwrap();

        let result = forget_rejected(&rejected);
        let saved = read_session_file();
        std::env::remove_var("NUPHOS_CLI_CONFIG");
        result.unwrap();
        assert_eq!(saved.token.as_deref(), Some("new"));
    }

    #[cfg(unix)]
    #[test]
    fn a_save_replaces_the_file_instead_of_truncating_it() {
        use std::io::Read;
        use std::os::unix::fs::PermissionsExt;

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("cli.yaml");
        write_private(&path, b"token: first\n").unwrap();
        // Another CLI process reading the file while this one saves it.
        let mut reader = std::fs::File::open(&path).unwrap();
        write_private(&path, b"token: second\n").unwrap();

        let mut seen = String::new();
        reader.read_to_string(&mut seen).unwrap();
        assert_eq!(seen, "token: first\n");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "token: second\n");
        assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn full_access_is_unpicked_by_default_but_keeps_an_explicit_choice() {
        assert_eq!(Prefs::default().full_access, None);
        assert_eq!(serde_json::from_str::<Prefs>("{}").unwrap().full_access, None);
        assert_eq!(serde_json::from_str::<Prefs>(r#"{"fullAccess":true}"#).unwrap().full_access, Some(true));
        assert_eq!(serde_json::from_str::<Prefs>(r#"{"fullAccess":false}"#).unwrap().full_access, Some(false));
    }
}
