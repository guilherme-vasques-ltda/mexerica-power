use std::os::unix::fs::symlink;
use std::path::PathBuf;

use base64::Engine as _;
use ring::signature::{Ed25519KeyPair, KeyPair as _};

use super::*;

const TARGET: &str = "nuphos-agent-linux-x64.tar.gz";

struct Fixture {
    root: tempfile::TempDir,
    dir: PathBuf,
    key: Vec<u8>,
    archive: Vec<u8>,
    checksum: Vec<u8>,
    signature: Vec<u8>,
}

impl Fixture {
    fn new(with_engine: bool) -> Self {
        Self::with_inventory(with_engine, with_engine.then_some(0o400))
    }

    fn with_inventory(with_engine: bool, mode: Option<u32>) -> Self {
        let root = tempfile::tempdir().unwrap();
        let package = root.path().join("package");
        fs::create_dir(&package).unwrap();
        for name in ["host.mjs", "manifest.json", "openab"] {
            fs::write(package.join(name), name).unwrap();
        }
        if with_engine {
            let engine = package.join("mexerica-engine");
            fs::create_dir(&engine).unwrap();
            for name in ["core.mjs", "THIRD-PARTY-NOTICES.txt"] {
                fs::write(engine.join(name), name).unwrap();
                fs::set_permissions(engine.join(name), fs::Permissions::from_mode(0o444)).unwrap();
            }
        }
        if let Some(mode) = mode {
            let inventory = package.join("engine-inventory.json");
            fs::write(&inventory, r#"{"target":"linux-x64"}"#).unwrap();
            fs::set_permissions(inventory, fs::Permissions::from_mode(mode)).unwrap();
        }
        let output = Command::new("tar")
            .env("COPYFILE_DISABLE", "1")
            .args(["-czf", "-", "-C"])
            .arg(package)
            .arg(".")
            .output()
            .unwrap();
        assert!(output.status.success());
        let archive = output.stdout;
        let rng = ring::rand::SystemRandom::new();
        let pair = Ed25519KeyPair::from_pkcs8(Ed25519KeyPair::generate_pkcs8(&rng).unwrap().as_ref()).unwrap();
        let key = pair.public_key().as_ref().to_vec();
        let checksum = format!("{}  {TARGET}\n", crate::mexerica::hex(&Sha256::digest(&archive))).into_bytes();
        let header = format!("mexerica-release:cli/v{VERSION}/{TARGET}.sha256\n");
        let message = [header.as_bytes(), &checksum].concat();
        let signature = base64::engine::general_purpose::STANDARD.encode(pair.sign(&message)).into_bytes();
        let dir = root.path().join("linux-x64");
        Self { root, dir, key, archive, checksum, signature }
    }

    fn package(&self) -> Package<'_> {
        Package { dir: &self.dir, key: &self.key, asset: TARGET }
    }

    fn install(&self) -> Result<bool> {
        self.package().install(&self.archive, &self.checksum, &self.signature)
    }
}

#[test]
fn signed_linux_package_and_receipt_work_offline_only_for_their_target() {
    for with_engine in [false, true] {
        let fixture = Fixture::new(with_engine);
        let package = fixture.package();
        assert_eq!(package.cached().unwrap(), None);
        assert_eq!(fixture.install().unwrap(), with_engine);
        assert_eq!(package.cached().unwrap(), Some(with_engine));
        let other_target = Package { asset: "nuphos-agent-linux-arm64.tar.gz", ..package };
        assert!(other_target.cached().is_err());
        let production = Package { key: &crate::update::release_key(), ..package };
        assert!(production.cached().is_err());
        assert_eq!(fs::read_dir(fixture.root.path()).unwrap().count(), 2);
    }
}

#[test]
fn even_a_signed_engine_requires_a_read_only_inventory() {
    for mode in [None, Some(0o600), Some(0o555)] {
        let fixture = Fixture::with_inventory(true, mode);
        assert!(fixture.install().is_err(), "{mode:?}");
        assert!(!fixture.dir.exists());
    }
    assert!(Fixture::with_inventory(false, Some(0o400)).install().is_err());
    let fixture = Fixture::new(true);
    assert!(fixture.install().unwrap());
    assert_eq!(fixture.package().cached().unwrap(), Some(true));
    let inventory = fixture.dir.join("engine-inventory.json");
    fs::remove_file(&inventory).unwrap();
    fs::write(&inventory, r#"{"target":"linux-x86"}"#).unwrap();
    fs::set_permissions(&inventory, fs::Permissions::from_mode(0o400)).unwrap();
    assert!(fixture.package().cached().is_err());
}

#[test]
fn refuses_modified_files_even_when_the_version_marker_matches() {
    let fixture = Fixture::new(true);
    for entry in [
        "host.mjs",
        "openab",
        "manifest.json",
        "engine-inventory.json",
        "mexerica-engine/core.mjs",
        "mexerica-engine/THIRD-PARTY-NOTICES.txt",
        ".version",
    ] {
        fixture.install().unwrap();
        let path = fixture.dir.join(entry);
        fs::remove_file(&path).unwrap();
        fs::write(&path, "changed").unwrap();
        assert!(fixture.package().cached().is_err(), "{entry}");
        assert_eq!(fs::read_to_string(path).unwrap(), "changed");
    }
}

#[test]
fn missing_or_replaced_receipt_never_downgrades_to_version_only() {
    let fixture = Fixture::new(true);
    for entry in ["checksum", "signature", "archive"] {
        fixture.install().unwrap();
        let package = fixture.package();
        let file = fixture.dir.join(RECEIPT).join(entry);
        fs::write(&file, "bad").unwrap();
        assert!(package.cached().is_err());
        fs::remove_file(file).unwrap();
        assert!(package.cached().is_err());
    }
    fs::remove_dir_all(fixture.dir.join(RECEIPT)).unwrap();
    assert!(fixture.package().cached().is_err());
}

#[test]
fn refuses_unexpected_files_and_links_to_unchanged_bytes() {
    let fixture = Fixture::new(true);
    fixture.install().unwrap();
    let additional = fixture.dir.join("package.json");
    fs::write(&additional, "{}").unwrap();
    assert!(fixture.package().cached().is_err());
    fs::remove_file(additional).unwrap();
    let original = fixture.dir.join("host.mjs");
    let other = fixture.root.path().join("same.mjs");
    fs::rename(&original, &other).unwrap();
    symlink(&other, &original).unwrap();
    assert!(fixture.package().cached().is_err());
    fs::remove_file(&original).unwrap();
    fs::hard_link(other, original).unwrap();
    assert!(fixture.package().cached().is_err());
}

#[test]
fn a_bad_download_never_replaces_the_verified_installation() {
    let mut fixture = Fixture::new(true);
    fixture.install().unwrap();
    fixture.archive[0] ^= 1;
    assert!(fixture.install().is_err());
    assert_eq!(fixture.package().cached().unwrap(), Some(true));
}

#[test]
fn permissions_and_parent_directories_are_part_of_the_inventory() {
    let fixture = Fixture::new(true);
    fixture.install().unwrap();
    let engine = fixture.dir.join("mexerica-engine");
    let worker = engine.join("core.mjs");
    fs::set_permissions(&worker, fs::Permissions::from_mode(0o644)).unwrap();
    assert!(fixture.package().cached().is_err());
    fs::set_permissions(worker, fs::Permissions::from_mode(0o444)).unwrap();
    let other = fixture.root.path().join("moved");
    fs::rename(&engine, &other).unwrap();
    symlink(other, engine).unwrap();
    assert!(fixture.package().cached().is_err());
}

#[test]
fn upgrading_and_returning_select_distinct_linux_archives() {
    let old = cache_dir("linux-x64", "1.0.0");
    let new = cache_dir("linux-x64", "1.0.1");
    assert_ne!(old, new);
    assert_ne!(new, cache_dir("linux-arm64", "1.0.1"));
    assert_eq!(old, cache_dir("linux-x64", "1.0.0"));
    assert_eq!(cache_dir("darwin-x64", "1.0.0"), "darwin-x64");
}
