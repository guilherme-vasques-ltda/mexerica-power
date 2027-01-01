//! `mexerica wacli`: the official wacli (openclaw/wacli, MIT), installed for the person to run by
//! hand (MEP-1945), for a computer without the app. It keeps the same folder and pins as the app's
//! Plugins page (`apps/desktop/electron/mexerica/wacli-component.ts`), needs no sign-in, and never
//! reads, moves or removes wacli's own session and messages.

use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use clap::Subcommand;
use serde_json::{json, Value};
use sha2::Digest as _;

use crate::mexerica::{hex, lang};

const VERSION: &str = "0.31.0";
/// The official release of that version; its checksums.txt names the archive hashes below.
const RELEASE: &str = "https://github.com/openclaw/wacli/releases/download/v0.31.0";
const MAX_ARCHIVE_BYTES: usize = 64 * 1024 * 1024;

pub const INSTALLED: &str = "wacli {version} is installed at {path}";
pub const HOW_TO_USE: &str = "To link your phone, run this in a terminal: {command}";
pub const NOT_GRANTED: &str = "Mexerica does not connect it to any Agent. Once you link your phone, though, an Agent that runs on this computer can read your messages and send in your name.";
pub const UPDATE_AVAILABLE: &str = "Version {version} is available. To update, run: mexerica wacli install";
pub const NOT_INSTALLED: &str = "wacli is not installed. To install it, run: mexerica wacli install";
pub const REMOVED: &str = "wacli was removed. Its session and messages stay.";
pub const DOWNLOAD_FAILED: &str = "Could not download wacli. Nothing was changed.";
pub const CHECKSUM_FAILED: &str = "The download did not match its checksum. Nothing was changed.";
pub const UNSUPPORTED: &str = "wacli does not run on this computer. Nothing was changed.";
pub const FOREIGN: &str = "Another file is already at {path}. It was left as it is. Move it and install again.";
pub const NEWER: &str = "A newer wacli is already installed. Nothing was changed.";

#[derive(Subcommand, Clone, Copy)]
pub enum WacliCommand {
    /// Download the official wacli, check it, and install or update it.
    Install,
    /// Show the installed version and how to run it.
    Status,
    /// Remove the program; wacli's session and messages stay.
    Uninstall,
}

/// What one system downloads, by the checksum of the archive and of the program inside it.
struct Build {
    archive: &'static str,
    archive_sha256: &'static str,
    program_sha256: &'static str,
}

fn build_for(os: &str, arch: &str) -> Option<Build> {
    let (archive, archive_sha256, program_sha256) = match (os, arch) {
        ("macos", "aarch64") => (
            "wacli_0.31.0_darwin_arm64.tar.gz",
            "94210577de74639d34f463d84adc44b07d9b75c46043a981efbe70d2a39a275e",
            "e25cd424c5b68239e88a35ebc32f1f826682793ce328d3a54e7027cb098c014b",
        ),
        ("macos", "x86_64") => (
            "wacli_0.31.0_darwin_amd64.tar.gz",
            "8f721f86a4b2425ac6636539a8c7b805c8436b59d73ef69dc2f29e344763610c",
            "1f43ba965d02849602fdd8b9f2ac7a1cfec9b3e06f87fb60ff5330f700224435",
        ),
        ("linux", "aarch64") => (
            "wacli_0.31.0_linux_arm64.tar.gz",
            "0ab1108db10bb32c0e4e2d92766e4914b99958c634c2baa0276531f1aad4ec23",
            "371cdf31ffee272726f61693f3edd7978d9c1e50a82df7904b597164dd771ee1",
        ),
        ("linux", "x86_64") => (
            "wacli_0.31.0_linux_amd64.tar.gz",
            "fc6cda6e09caa11512effd121388ea5395c5d54a748c0798a4dbe4704a83260d",
            "eb66c1622b639c0a263c7ced94e26544c83df7ac41be692f59071edd5aa629b3",
        ),
        _ => return None,
    };
    Some(Build { archive, archive_sha256, program_sha256 })
}

/// Why nothing changed; each has its own sentence.
#[derive(Debug)]
enum Failure {
    Download,
    Checksum,
    Unsupported,
    Foreign,
    Newer,
    Other(anyhow::Error),
}

impl<E: Into<anyhow::Error>> From<E> for Failure {
    fn from(error: E) -> Self {
        Failure::Other(error.into())
    }
}

/// What is in our folder: nothing, our program at a known version, or a file we did not put.
#[derive(Debug, PartialEq)]
enum Found {
    Nothing,
    Ours(String),
    Foreign,
}

fn sha256(bytes: &[u8]) -> String {
    hex(&sha2::Sha256::digest(bytes))
}

fn program(root: &Path) -> PathBuf {
    root.join("bin").join("wacli")
}

fn numbers(version: &str) -> Option<Vec<u64>> {
    let parts: Vec<u64> = version.split('.').map(|part| part.parse().ok()).collect::<Option<_>>()?;
    (parts.len() == 3).then_some(parts)
}

fn find(root: &Path, version: &str, build: Option<&Build>) -> Result<Found> {
    let bytes = match std::fs::read(program(root)) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Found::Nothing),
        Err(error) => return Err(error).context("cannot read the installed wacli"),
    };
    let found = sha256(&bytes);
    if build.is_some_and(|build| build.program_sha256 == found) {
        return Ok(Found::Ours(version.to_string()));
    }
    let state: Value = std::fs::read(root.join("state.json"))
        .ok()
        .and_then(|state| serde_json::from_slice(&state).ok())
        .unwrap_or_default();
    match state["version"].as_str().filter(|version| numbers(version).is_some()) {
        Some(kept) if state["sha256"] == found.as_str() => Ok(Found::Ours(kept.to_string())),
        _ => Ok(Found::Foreign),
    }
}

/// Whether the new program runs here and says its version, with an empty home and store.
fn says_version(program: &Path, version: &str, scratch: &Path) -> bool {
    std::process::Command::new(program)
        .arg("--version")
        .env_clear()
        .env("HOME", scratch)
        .env("WACLI_STORE_DIR", scratch.join("store"))
        .output()
        .is_ok_and(|out| {
            out.status.success() && String::from_utf8_lossy(&out.stdout).split_whitespace().any(|w| w == version)
        })
}

/// Unpacks a checked archive in `staging` and, only when the program inside matches and runs,
/// moves it over the installed one.
fn replace(root: &Path, version: &str, build: &Build, bytes: &[u8], staging: &Path) -> Result<(), Failure> {
    let archive = staging.join(build.archive);
    std::fs::write(&archive, bytes)?;
    let unpacked = std::process::Command::new("tar").arg("-xf").arg(&archive).arg("-C").arg(staging).status()?;
    if !unpacked.success() {
        return Err(Failure::Checksum);
    }
    let staged = staging.join("wacli");
    if sha256(&std::fs::read(&staged)?) != build.program_sha256 {
        return Err(Failure::Checksum);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&staged, std::fs::Permissions::from_mode(0o700))?;
    }
    if !says_version(&staged, version, staging) {
        return Err(Failure::Unsupported);
    }
    std::fs::copy(staging.join("LICENSE"), root.join("LICENSE"))?;
    std::fs::rename(&staged, program(root))?;
    let state = staging.join("state.json");
    std::fs::write(&state, json!({ "version": version, "sha256": build.program_sha256 }).to_string())?;
    std::fs::rename(&state, root.join("state.json"))?;
    Ok(())
}

/// Installs or updates from what `fetch` downloads; whatever fails, the installed one stays.
async fn install<F>(root: &Path, version: &str, build: Option<Build>, fetch: F) -> Result<(), Failure>
where
    F: AsyncFnOnce(&str) -> Result<Vec<u8>>,
{
    let build = build.ok_or(Failure::Unsupported)?;
    match find(root, version, Some(&build))? {
        Found::Foreign => return Err(Failure::Foreign),
        Found::Ours(installed) if numbers(&installed) > numbers(version) => return Err(Failure::Newer),
        Found::Ours(_) if sha256(&std::fs::read(program(root))?) == build.program_sha256 => return Ok(()),
        _ => {}
    }
    let bytes = fetch(build.archive).await.map_err(|_| Failure::Download)?;
    if sha256(&bytes) != build.archive_sha256 {
        return Err(Failure::Checksum);
    }
    std::fs::create_dir_all(root.join("bin"))?;
    let staging = tempfile::Builder::new().prefix(".staging-").tempdir_in(root)?;
    replace(root, version, &build, &bytes, staging.path())
}

/// The release host answers with a redirect; the checksum, not the address, proves the bytes.
async fn download(archive: &str) -> Result<Vec<u8>> {
    let client = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::limited(5))
        .user_agent(concat!("mexerica-cli/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(300))
        .build()?;
    let mut response = client.get(format!("{RELEASE}/{archive}")).send().await?.error_for_status()?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        anyhow::ensure!(bytes.len() + chunk.len() <= MAX_ARCHIVE_BYTES, "the download is too large");
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

/// Removes the program this CLI or the app installed, and nothing of wacli's own.
fn uninstall(root: &Path, version: &str, build: Option<&Build>) -> Result<bool> {
    if !matches!(find(root, version, build)?, Found::Ours(_)) {
        return Ok(false);
    }
    for file in [program(root), root.join("state.json"), root.join("LICENSE")] {
        match std::fs::remove_file(file) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => return Err(error.into()),
            _ => {}
        }
    }
    Ok(true)
}

fn root() -> Result<PathBuf> {
    let home = std::env::var_os("HOME").filter(|home| !home.is_empty()).context("HOME is not set")?;
    Ok(PathBuf::from(home).join(".mexerica").join("wacli"))
}

fn sentence(failure: Failure, path: &str) -> Result<String> {
    Ok(match failure {
        Failure::Download => lang::tr(DOWNLOAD_FAILED, &[]),
        Failure::Checksum => lang::tr(CHECKSUM_FAILED, &[]),
        Failure::Unsupported => lang::tr(UNSUPPORTED, &[]),
        Failure::Foreign => lang::tr(FOREIGN, &[("path", path)]),
        Failure::Newer => lang::tr(NEWER, &[]),
        Failure::Other(error) => return Err(error),
    })
}

/// What `status` says of what is in our folder, in the person's language.
fn lines(found: &Found, path: &str) -> Vec<String> {
    let version = match found {
        Found::Ours(version) => version,
        Found::Foreign => return vec![lang::tr(FOREIGN, &[("path", path)])],
        Found::Nothing => return vec![lang::tr(NOT_INSTALLED, &[])],
    };
    let mut lines = vec![lang::tr(INSTALLED, &[("version", version), ("path", path)])];
    if numbers(version) < numbers(VERSION) {
        lines.push(lang::tr(UPDATE_AVAILABLE, &[("version", VERSION)]));
    }
    lines.push(lang::tr(NOT_GRANTED, &[]));
    lines.push(lang::tr(HOW_TO_USE, &[("command", &format!("\"{path}\" auth"))]));
    lines
}

fn report(root: &Path, json: bool) -> Result<i32> {
    let found = find(root, VERSION, build_for(std::env::consts::OS, std::env::consts::ARCH).as_ref())?;
    let path = program(root).display().to_string();
    let installed = match &found {
        Found::Ours(version) => Some(version.as_str()),
        _ => None,
    };
    if json {
        println!("{}", json!({ "installed": installed, "latest": VERSION, "path": installed.map(|_| &path) }));
    } else {
        println!("{}", lines(&found, &path).join("\n"));
    }
    Ok(if installed.is_some() { 0 } else { 1 })
}

pub async fn command(command: WacliCommand, json: bool) -> Result<i32> {
    let root = root()?;
    let build = || build_for(std::env::consts::OS, std::env::consts::ARCH);
    match command {
        WacliCommand::Status => report(&root, json),
        WacliCommand::Install => match install(&root, VERSION, build(), download).await {
            Ok(()) => report(&root, json),
            Err(failure) => {
                eprintln!("{}", sentence(failure, &program(&root).display().to_string())?);
                Ok(1)
            }
        },
        WacliCommand::Uninstall => {
            let removed = uninstall(&root, VERSION, build().as_ref())?;
            if json {
                println!("{}", json!({ "removed": removed }));
            } else {
                println!("{}", lang::tr(if removed { REMOVED } else { NOT_INSTALLED }, &[]));
            }
            Ok(0)
        }
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn leak(text: String) -> &'static str {
        Box::leak(text.into_boxed_str())
    }

    /// A release like the project's, with a fictitious program, and what it downloads.
    fn release(script: &str) -> (Build, Vec<u8>) {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("wacli"), script).unwrap();
        std::fs::write(dir.path().join("LICENSE"), "MIT License").unwrap();
        let archive = dir.path().join("release.tar.gz");
        let made = std::process::Command::new("tar")
            .arg("-czf")
            .arg(&archive)
            .arg("-C")
            .arg(dir.path())
            .args(["./wacli", "./LICENSE"])
            .status()
            .unwrap();
        assert!(made.success());
        let bytes = std::fs::read(archive).unwrap();
        let build = Build {
            archive: "wacli_test.tar.gz",
            archive_sha256: leak(sha256(&bytes)),
            program_sha256: leak(sha256(script.as_bytes())),
        };
        (build, bytes)
    }

    fn saying(version: &str) -> String {
        format!("#!/bin/sh\necho \"wacli {version}\"\n")
    }

    async fn put(root: &Path, version: &str, script: &str) -> Result<(), Failure> {
        let (build, bytes) = release(script);
        install(root, version, Some(build), async move |_| Ok(bytes)).await
    }

    fn installed(root: &Path) -> String {
        std::fs::read_to_string(program(root)).unwrap()
    }

    #[tokio::test]
    async fn installs_then_updates_and_removes_only_the_program() {
        let home = tempfile::tempdir().unwrap();
        let session = home.path().join("session.db");
        std::fs::write(&session, "fictitious session").unwrap();
        let root = home.path().join(".mexerica/wacli");
        put(&root, "0.30.1", &saying("0.30.1")).await.unwrap();
        assert_eq!(find(&root, "0.30.2", None).unwrap(), Found::Ours("0.30.1".into()));
        put(&root, "0.30.2", &saying("0.30.2")).await.unwrap();
        assert_eq!(installed(&root), saying("0.30.2"));
        assert_eq!(find(&root, "0.30.2", None).unwrap(), Found::Ours("0.30.2".into()));
        assert!(uninstall(&root, "0.30.2", None).unwrap());
        assert_eq!(find(&root, "0.30.2", None).unwrap(), Found::Nothing);
        assert_eq!(std::fs::read_to_string(session).unwrap(), "fictitious session");
    }

    #[tokio::test]
    async fn whatever_fails_keeps_the_working_version() {
        let root = tempfile::tempdir().unwrap();
        let root = root.path();
        put(root, "0.30.1", &saying("0.30.1")).await.unwrap();

        let (build, _) = release(&saying("0.30.2"));
        let offline = install(root, "0.30.2", Some(build), async |_| anyhow::bail!("offline")).await;
        assert!(matches!(offline, Err(Failure::Download)));

        let (build, _) = release(&saying("0.30.2"));
        let changed = install(root, "0.30.2", Some(build), async |_| Ok(b"other".to_vec())).await;
        assert!(matches!(changed, Err(Failure::Checksum)));

        let (mut build, bytes) = release(&saying("0.30.2"));
        build.program_sha256 = leak(sha256(b"other"));
        let swapped = install(root, "0.30.2", Some(build), async move |_| Ok(bytes)).await;
        assert!(matches!(swapped, Err(Failure::Checksum)));

        assert!(matches!(put(root, "0.30.2", "#!/bin/sh\nexit 1\n").await, Err(Failure::Unsupported)));
        assert!(matches!(put(root, "0.30.0", &saying("0.30.0")).await, Err(Failure::Newer)));
        assert_eq!(installed(root), saying("0.30.1"));
        let left: Vec<_> = std::fs::read_dir(root).unwrap().map(|entry| entry.unwrap().file_name()).collect();
        assert_eq!(left.len(), 3, "{left:?}");
    }

    #[tokio::test]
    async fn a_file_it_did_not_put_there_stays() {
        let root = tempfile::tempdir().unwrap();
        let root = root.path();
        std::fs::create_dir_all(root.join("bin")).unwrap();
        std::fs::write(program(root), "the person's own build").unwrap();
        assert!(matches!(put(root, "0.30.2", &saying("0.30.2")).await, Err(Failure::Foreign)));
        assert!(!uninstall(root, "0.30.2", None).unwrap());
        assert_eq!(installed(root), "the person's own build");
    }

    #[test]
    fn status_fills_in_the_version_path_and_command() {
        let path = "/home/ana/.mexerica/wacli/bin/wacli";
        let said = lines(&Found::Ours("0.30.1".into()), path).join("\n");
        assert!(said.contains("0.30.1") && said.contains(VERSION) && said.contains(&format!("\"{path}\" auth")));
        assert!(lines(&Found::Foreign, path)[0].contains(path));
        assert!(!said.contains('{'), "{said}");
    }

    #[test]
    fn every_published_target_is_pinned_to_this_version() {
        for (os, arch) in [("linux", "x86_64"), ("linux", "aarch64"), ("macos", "x86_64"), ("macos", "aarch64")] {
            let build = build_for(os, arch).unwrap();
            assert!(build.archive.contains(VERSION) && RELEASE.ends_with(VERSION));
            assert_eq!((build.archive_sha256.len(), build.program_sha256.len()), (64, 64));
        }
        assert!(build_for("freebsd", "x86_64").is_none());
    }
}
