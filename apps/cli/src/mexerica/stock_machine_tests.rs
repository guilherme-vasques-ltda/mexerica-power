use super::*;

#[test]
fn only_https_or_this_computer() {
    assert_eq!(base("https://example.test/").unwrap(), "https://example.test/cloud-machines");
    assert!(base("http://127.0.0.1:8080").is_ok());
    assert!(base("http://example.test").is_err());
    assert!(base("https://user:pass@example.test").is_err());
}

#[test]
fn reads_what_the_system_says() {
    let release = "NAME=Ubuntu\nID=ubuntu\nVERSION_ID=\"24.04\"\n";
    assert_eq!(os_field(release, "ID"), "ubuntu");
    assert_eq!(os_field(release, "VERSION_ID"), "24.04");
    assert_eq!(memory_bytes("MemTotal:        8000000 kB\n"), 8_192_000_000);
    assert_eq!(free_bytes("Filesystem 1024-blocks Used Available\n/dev/a 10 2 8 20% /\n"), 8192);
}

#[test]
fn the_identity_is_private_and_each_new_one_differs() {
    let root = tempfile::tempdir().unwrap();
    let dir = root.path().join("state");
    let new = || {
        let pkcs8 = Ed25519KeyPair::generate_pkcs8(&ring::rand::SystemRandom::new()).unwrap();
        Identity { server: String::new(), key: STANDARD.encode(pkcs8.as_ref()), enrolled: true }
    };
    let first = new();
    save(&dir, &first).unwrap();

    let mode = |path: &Path| std::fs::metadata(path).unwrap().permissions().mode() & 0o777;
    assert_eq!(mode(&dir), 0o700);
    assert_eq!(mode(&dir.join("identity.json")), 0o600);
    assert_eq!(load(&dir).unwrap().key, first.key);
    assert_ne!(public_key(&pair(&first).unwrap()), public_key(&pair(&new()).unwrap()));
}

/// Answers each request by its path until the test ends, and counts the asks for a place in a team.
fn fake_server(asked: std::sync::Arc<std::sync::atomic::AtomicUsize>) -> String {
    use std::io::{BufRead as _, BufReader, Read as _, Write as _};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let (mut first, mut length) = (String::new(), 0);
            reader.read_line(&mut first).unwrap();
            loop {
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                if let Some(value) = line.to_lowercase().strip_prefix("content-length:") {
                    length = value.trim().parse().unwrap();
                }
                if line.trim().is_empty() {
                    break;
                }
            }
            reader.read_exact(&mut vec![0; length]).unwrap();
            let (status, body) = match first.split(' ').nth(1).unwrap() {
                "/cloud-machines/signal" => ("200 OK", r#"{"healthy":true,"problems":[],"intervalSeconds":1}"#),
                // No team has it the first time.
                "/cloud-machines/binding" if asked.fetch_add(1, std::sync::atomic::Ordering::SeqCst) == 0 => {
                    ("409 Conflict", "{}")
                }
                "/cloud-machines/binding" => ("200 OK", r#"{"token":"once"}"#),
                "/auth/devices/join" => {
                    ("201 Created", r#"{"deviceId":"device","userId":"user","credential":"secret","box":true}"#)
                }
                path => panic!("unexpected {path}"),
            };
            write!(
                stream,
                "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            )
            .unwrap();
        }
    });
    origin
}

#[tokio::test]
async fn joins_its_team_by_itself_and_only_once() {
    let root = tempfile::tempdir().unwrap();
    let asked = std::sync::Arc::default();
    let origin = fake_server(std::sync::Arc::clone(&asked));
    let pkcs8 = Ed25519KeyPair::generate_pkcs8(&ring::rand::SystemRandom::new()).unwrap();
    let identity = Identity { server: base(&origin).unwrap(), key: STANDARD.encode(pkcs8.as_ref()), enrolled: true };
    save(root.path(), &identity).unwrap();

    // It never ends by itself: enough for three reports, one second apart.
    let _ = tokio::time::timeout(Duration::from_millis(2_900), run(root.path())).await;

    let file = root.path().join("runtime/device-credential.json");
    let joined: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    assert_eq!(joined["credential"], "secret");
    assert_eq!(joined["apiUrl"], origin);
    assert_eq!(std::fs::metadata(file).unwrap().permissions().mode() & 0o777, 0o600);
    assert_eq!(asked.load(std::sync::atomic::Ordering::SeqCst), 2);
}
