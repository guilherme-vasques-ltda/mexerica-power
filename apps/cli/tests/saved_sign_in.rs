// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//! A saved sign-in is sent only to the backend saved with it, and reading it
//! changes nothing. Each test runs the real binary against local listeners and
//! looks at what reached them and at the file afterwards.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::sync::{Arc, Mutex};

/// A local backend that answers every request the same way and keeps what it was sent.
struct Backend {
    url: String,
    seen: Arc<Mutex<Vec<String>>>,
}

impl Backend {
    fn answering(status: &'static str, body: &'static str) -> Self {
        Self::answering_after(status, body, || {})
    }

    fn answering_after(status: &'static str, body: &'static str, before_reply: impl Fn() + Send + 'static) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { continue };
                let mut head = Vec::new();
                let mut byte = [0u8; 1];
                while !head.ends_with(b"\r\n\r\n") && stream.read(&mut byte).unwrap_or(0) == 1 {
                    head.push(byte[0]);
                }
                log.lock().unwrap().push(String::from_utf8_lossy(&head).to_lowercase());
                before_reply();
                let _ = write!(
                    stream,
                    "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        Backend { url, seen }
    }

    fn requests(&self) -> Vec<String> {
        self.seen.lock().unwrap().clone()
    }
}

struct Home(PathBuf);

impl Home {
    fn with(name: &str, cli_yaml: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("nuphos-sign-in-test-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("cli.yaml"), cli_yaml).unwrap();
        Home(dir)
    }

    fn file(&self) -> String {
        std::fs::read_to_string(self.0.join("cli.yaml")).unwrap()
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Runs `nuphos` with no saved sign-in but `home`'s, and `trap` in place of any
/// HTTPS backend it would reach. The credential store is the machine's own:
/// where one answers, `login --token` keeps the made-up token there under the
/// test backend's loopback address, and the `logout` that follows removes it.
fn nuphos(home: &Path, trap: &Backend, api_url: Option<&str>, args: &[&str]) -> Output {
    let mut command = Command::new(env!("CARGO_BIN_EXE_nuphos"));
    command
        .args(args)
        .env_clear()
        .env("PATH", std::env::var_os("PATH").unwrap_or_default())
        .env("HOME", home)
        .env("NUPHOS_CLI_CONFIG", home.join("cli.yaml"))
        .env("HTTPS_PROXY", &trap.url)
        .env("NO_PROXY", "127.0.0.1");
    if let Some(api_url) = api_url {
        command.env("NUPHOS_API_URL", api_url);
    }
    command.output().unwrap()
}

#[cfg(unix)]
#[test]
fn logout_does_not_revoke_when_local_sign_out_cannot_be_saved() {
    use std::fs;
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};

    let backend = Backend::answering("200 OK", "{}");
    let trap = Backend::answering("500 Unexpected", "{}");
    let saved = format!(
        "api: {}\ntoken: synthetic\nuser: fixture-user\ncliToken:\n  kind: personal\n  id: fixture-device\n",
        backend.url
    );
    let home = Home::with("logout-read-only", &saved);
    fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(home.0.join("cli.yaml.session.lock")).unwrap();
    fs::set_permissions(&home.0, fs::Permissions::from_mode(0o550)).unwrap();
    let probe = home.0.join("writable");
    if fs::File::create_new(&probe).is_ok() {
        fs::set_permissions(&home.0, fs::Permissions::from_mode(0o750)).unwrap();
        return;
    }

    let output = nuphos(&home.0, &trap, None, &["logout"]);
    let old = nuphos(&home.0, &trap, None, &["auth", "status"]);
    let parent_mode = fs::metadata(&home.0).unwrap().permissions().mode() & 0o777;
    fs::set_permissions(&home.0, fs::Permissions::from_mode(0o750)).unwrap();
    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stderr).contains("no server revocation was attempted"));
    assert!(old.status.success());
    assert!(String::from_utf8_lossy(&old.stdout).contains("fixture-user"));
    assert_eq!(home.file(), saved);
    assert_eq!(parent_mode, 0o550);
    assert!(backend.requests().is_empty());

    assert!(nuphos(&home.0, &trap, None, &["logout"]).status.success());
    assert_eq!(backend.requests().len(), 1);
    assert!(trap.requests().is_empty());
    assert!(!home.file().contains("synthetic"));
}

#[test]
fn logout_waits_for_the_same_profiles_lock_without_revoking_on_timeout() {
    let backend = Backend::answering("200 OK", "{}");
    let trap = Backend::answering("500 Unexpected", "{}");
    let saved = format!("api: {}\ntoken: synthetic\ncliToken:\n  kind: personal\n  id: fixture-device\n", backend.url);
    let home = Home::with("logout-contended", &saved);
    let path = home.0.join("cli.yaml.session.lock");
    let lock = std::fs::File::create_new(&path).unwrap();
    lock.try_lock().unwrap();

    let output = nuphos(&home.0, &trap, None, &["logout"]);
    assert!(!output.status.success());
    assert!(text(&output).contains("timed out waiting for another CLI sign-in operation to finish"));
    assert_eq!(home.file(), saved);
    assert!(backend.requests().is_empty());
    assert!(trap.requests().is_empty());

    drop(lock);
    assert!(nuphos(&home.0, &trap, None, &["logout"]).status.success());
    assert_eq!(backend.requests().len(), 1);
    assert!(path.exists());
}

#[cfg(unix)]
#[test]
fn logout_rejects_a_lock_link_into_the_official_profile() {
    let backend = Backend::answering("200 OK", "{}");
    let trap = Backend::answering("500 Unexpected", "{}");
    let saved = format!("api: {}\ntoken: synthetic\ncliToken:\n  kind: personal\n  id: fixture-device\n", backend.url);
    let home = Home::with("logout-protected-lock", &saved);
    let official = home.0.join(".nuphos");
    std::fs::create_dir(&official).unwrap();
    let target = official.join("sentinel");
    std::os::unix::fs::symlink(&target, home.0.join("cli.yaml.session.lock")).unwrap();

    let output = nuphos(&home.0, &trap, None, &["logout"]);
    assert!(!output.status.success());
    assert!(text(&output).contains("must not point into a Nuphos installation"));
    assert!(!target.exists());
    assert_eq!(home.file(), saved);
    assert!(backend.requests().is_empty());
    assert!(trap.requests().is_empty());
}

fn text(output: &Output) -> String {
    format!("{}{}", String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr))
}

#[test]
fn a_delayed_rejection_does_not_clear_a_replacement_sign_in() {
    use std::sync::mpsc;
    use std::time::Duration;

    let (requested, request) = mpsc::channel();
    let (reply, wait) = mpsc::sync_channel(0);
    let backend = Backend::answering_after("401 Unauthorized", "{}", move || {
        let _ = requested.send(());
        let _ = wait.recv_timeout(Duration::from_secs(5));
    });
    let trap = Backend::answering("502 Trap", "{}");
    let home = Home::with("delayed-rejection", &format!("api: {}\ntoken: old-fixture\n", backend.url));
    let replacement = format!("api: {}\ntoken: new-fixture\n", backend.url);
    std::thread::scope(|scope| {
        let command = scope.spawn(|| nuphos(&home.0, &trap, None, &["token", "list"]));
        request.recv_timeout(Duration::from_secs(5)).unwrap();
        assert!(backend.requests()[0].contains("authorization: bearer old-fixture"));
        std::fs::write(home.0.join("cli.yaml"), &replacement).unwrap();
        reply.send(()).unwrap();
        assert!(!command.join().unwrap().status.success());
    });
    assert_eq!(home.file(), replacement);
    assert!(trap.requests().is_empty());
}

#[test]
fn a_sign_in_saved_on_one_backend_is_not_sent_to_the_one_the_environment_names() {
    let (a, b, trap) = (
        Backend::answering("500 Oops", "{}"),
        Backend::answering("200 OK", "{}"),
        Backend::answering("502 Trap", "{}"),
    );
    let saved = format!("api: {}\ntoken: tok-a\nuserInfo:\n  id: u1\n  email: alex@example.com\n", a.url);
    let home = Home::with("env", &saved);

    // On B the CLI is signed out: no command sends anything there, or to A.
    for args in [&["auth", "status"][..], &["token", "list"], &["team"]] {
        let output = nuphos(&home.0, &trap, Some(&b.url), args);
        assert!(!output.status.success(), "{args:?}: {}", text(&output));
        assert!(text(&output).contains("not signed in"), "{args:?}: {}", text(&output));
    }
    assert_eq!(nuphos(&home.0, &trap, Some(&b.url), &["auth", "list"]).status.code(), Some(0));
    assert!(b.requests().is_empty(), "{:?}", b.requests());
    assert!(a.requests().is_empty(), "{:?}", a.requests());
    assert_eq!(home.file(), saved, "reading must not change the file");

    // Without the variable the same file signs in on A, and only there.
    let output = nuphos(&home.0, &trap, None, &["token", "list"]);
    assert!(!output.status.success());
    let sent = a.requests();
    assert!(!sent.is_empty() && sent.iter().all(|r| r.contains("authorization: bearer tok-a")), "{sent:?}");
    assert!(b.requests().is_empty() && trap.requests().is_empty());
    assert_eq!(home.file(), saved);
}

#[test]
fn signing_out_on_another_backend_neither_revokes_nor_removes_the_saved_sign_in() {
    let (a, b, trap) =
        (Backend::answering("200 OK", "{}"), Backend::answering("200 OK", "{}"), Backend::answering("502 Trap", "{}"));
    let saved = format!("api: {}\ntoken: tok-a\ncliToken:\n  kind: personal\n  id: device-1\n", a.url);
    let home = Home::with("logout", &saved);

    let output = nuphos(&home.0, &trap, Some(&b.url), &["logout"]);
    assert!(output.status.success(), "{}", text(&output));
    assert!(a.requests().is_empty() && b.requests().is_empty(), "{:?} {:?}", a.requests(), b.requests());
    assert_eq!(home.file(), saved);

    // On its own backend the device sign-in is revoked there, then forgotten.
    let output = nuphos(&home.0, &trap, None, &["logout"]);
    assert!(output.status.success(), "{}", text(&output));
    let sent = a.requests();
    assert_eq!(sent.len(), 1, "{sent:?}");
    assert!(
        sent[0].starts_with("delete /auth/cli-tokens/device-1 ") && sent[0].contains("authorization: bearer tok-a")
    );
    assert!(b.requests().is_empty() && trap.requests().is_empty());
    assert!(!home.file().contains("tok-a"));
}

#[test]
fn a_sign_in_saved_with_no_backend_is_sent_nowhere_and_stays_in_the_file() {
    let (b, trap) = (
        Backend::answering("200 OK", r#"{"id":"u2","name":"Kim","email":"kim@example.com"}"#),
        Backend::answering("502 Trap", "{}"),
    );
    let saved =
        "token: tok-old\nkeychainAccount: old-item\ncliToken:\n  kind: personal\n  id: device-0\nuserInfo:\n  id: u1\n";
    let home = Home::with("unnamed", saved);

    // Signed out on the built-in backend and on one the environment names; signing out changes nothing.
    for api_url in [None, Some(b.url.as_str())] {
        for args in [&["auth", "status"][..], &["token", "list"]] {
            let output = nuphos(&home.0, &trap, api_url, args);
            assert!(text(&output).contains("not signed in"), "{api_url:?} {args:?}: {}", text(&output));
        }
        assert!(nuphos(&home.0, &trap, api_url, &["logout"]).status.success());
        let listed = nuphos(&home.0, &trap, api_url, &["auth", "list"]);
        assert!(text(&listed).contains("CLI: not signed in"), "{}", text(&listed));
    }
    assert!(b.requests().is_empty() && trap.requests().is_empty(), "{:?} {:?}", b.requests(), trap.requests());
    assert_eq!(home.file(), saved, "reading and signing out must not change the file");

    // A new sign-in is saved above it; the old one waits in the list as it was.
    let output = nuphos(&home.0, &trap, Some(&b.url), &["login", "--token", "tok-new"]);
    assert!(output.status.success(), "{}", text(&output));
    let sent = b.requests();
    assert!(!sent.is_empty() && sent.iter().all(|r| r.contains("authorization: bearer tok-new")), "{sent:?}");
    let file: serde_yaml::Value = serde_yaml::from_str(&home.file()).unwrap();
    assert_eq!(file["api"], b.url.as_str());
    assert_eq!(file["userInfo"]["id"], "u2");
    assert_eq!(file["accounts"].as_sequence().map(Vec::len), Some(1));
    assert_eq!(file["accounts"][0], serde_yaml::from_str::<serde_yaml::Value>(saved).unwrap());

    // Signing out of the new one leaves the old one there still, and revokes nothing of it.
    assert!(nuphos(&home.0, &trap, Some(&b.url), &["logout"]).status.success());
    let file: serde_yaml::Value = serde_yaml::from_str(&home.file()).unwrap();
    assert!(file.get("token").is_none() && file.get("keychainAccount").is_none());
    assert_eq!(file["accounts"][0], serde_yaml::from_str::<serde_yaml::Value>(saved).unwrap());
    assert!(b.requests().iter().all(|r| !r.contains("tok-old") && !r.contains("device-0")));
    assert!(trap.requests().is_empty());
}

#[test]
fn a_sign_in_whose_backend_is_blank_or_not_an_http_url_is_sent_nowhere_and_stays_in_the_file() {
    let (b, trap) = (Backend::answering("200 OK", "{}"), Backend::answering("502 Trap", "{}"));
    for (name, api) in [("blank", "''"), ("spaces", "'  '"), ("ftp", "ftp://a.example.com"), ("word", "nowhere")] {
        let saved =
            format!("api: {api}\ntoken: tok-old\ncliToken:\n  kind: personal\n  id: device-0\nuserInfo:\n  id: u1\n");
        let home = Home::with(name, &saved);

        // Signed out on the built-in backend and on one the environment names; signing out changes nothing.
        for api_url in [None, Some(b.url.as_str())] {
            for args in [&["auth", "status"][..], &["token", "list"]] {
                let output = nuphos(&home.0, &trap, api_url, args);
                assert!(text(&output).contains("not signed in"), "{name} {api_url:?} {args:?}: {}", text(&output));
            }
            let output = nuphos(&home.0, &trap, api_url, &["logout"]);
            assert!(output.status.success(), "{name} {api_url:?}: {}", text(&output));
            let listed = nuphos(&home.0, &trap, api_url, &["auth", "list"]);
            assert!(text(&listed).contains("CLI: not signed in"), "{name} {api_url:?}: {}", text(&listed));
        }
        assert!(
            b.requests().is_empty() && trap.requests().is_empty(),
            "{name}: {:?} {:?}",
            b.requests(),
            trap.requests()
        );
        assert_eq!(home.file(), saved, "{name}: reading and signing out must not change the file");
    }
}

#[test]
fn a_sign_in_that_shares_its_keychain_item_with_a_set_aside_one_is_neither_used_nor_revoked() {
    let (a, trap) = (Backend::answering("200 OK", "{}"), Backend::answering("502 Trap", "{}"));
    // The top sign-in names its backend, and the keychain item one saved with no backend names too.
    let saved = format!(
        "api: {}\nkeychainAccount: shared-item\ncliToken:\n  kind: personal\n  id: device-1\naccounts:\n- keychainAccount: shared-item\n",
        a.url
    );
    let home = Home::with("shared", &saved);

    for args in [&["auth", "status"][..], &["token", "list"]] {
        let output = nuphos(&home.0, &trap, None, args);
        assert!(text(&output).contains("not signed in"), "{args:?}: {}", text(&output));
    }
    let output = nuphos(&home.0, &trap, None, &["logout"]);
    assert!(output.status.success(), "{}", text(&output));
    assert!(a.requests().is_empty() && trap.requests().is_empty(), "{:?} {:?}", a.requests(), trap.requests());
    assert_eq!(home.file(), saved, "neither record is removed, and the item is not named for removal");
}
