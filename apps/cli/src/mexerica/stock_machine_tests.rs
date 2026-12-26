use super::*;

#[test]
fn only_https_or_this_computer() {
    assert_eq!(base("https://example.test/").unwrap(), "https://example.test/agent/cloud-machines");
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
