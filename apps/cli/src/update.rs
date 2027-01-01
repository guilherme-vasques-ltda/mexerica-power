// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//! New releases: the TUI checks for one on start, and `mexerica update`
//! installs it. The newest version and each archive's checksum are trusted only
//! with a valid signature by the Mexerica release key built in below; the archive
//! is then checked against that checksum and installed with the install script
//! built into this binary, so no script is fetched and run.

use std::time::Duration;

use anyhow::{anyhow, bail, Context, Result};
use base64::Engine as _;
use sha2::Digest as _;

/// Where releases are published: `latest` names the newest, `v<version>/` holds
/// its archives, their checksums and the install script. Each file that names
/// what to install has its signature beside it, as `<file>.sig`.
pub(crate) const DOWNLOADS: &str = "https://download.mexerica.app/cli";

/// The public half of the Mexerica release key (ed25519), in base64.
const RELEASE_PUBLIC_KEY: &str = "iN5D/AbC+Naup838PgMN0bnkoY038wXjff6fi+89zxw=";

fn latest_url() -> String {
    format!("{DOWNLOADS}/latest")
}

/// What the release key signs for a file: its place on the download site, then
/// its bytes. A signature is valid only for the file it was made for, so an older
/// release's checksum cannot be served in a newer one's place.
fn signed_message(name: &str, bytes: &[u8]) -> Vec<u8> {
    [format!("mexerica-release:{name}\n").as_bytes(), bytes].concat()
}

/// Whether `signature` (base64) is the key's signature of `bytes` as the file `name`.
pub(crate) fn signed_by(public_key: &[u8], name: &str, bytes: &[u8], signature: &[u8]) -> bool {
    let Ok(text) = std::str::from_utf8(signature) else { return false };
    let Ok(signature) = base64::engine::general_purpose::STANDARD.decode(text.trim()) else { return false };
    ring::signature::UnparsedPublicKey::new(&ring::signature::ED25519, public_key)
        .verify(&signed_message(name, bytes), &signature)
        .is_ok()
}

/// The release key's public half, as raw bytes.
pub(crate) fn release_key() -> Vec<u8> {
    base64::engine::general_purpose::STANDARD.decode(RELEASE_PUBLIC_KEY).unwrap_or_default()
}

fn signed_by_release(name: &str, bytes: &[u8], signature: &[u8]) -> bool {
    signed_by(&release_key(), name, bytes, signature)
}

/// HTTPS only and no redirects: every file is read from exactly the address named.
pub(crate) fn client() -> Result<reqwest::Client> {
    Ok(reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(concat!("nuphos-cli/", env!("CARGO_PKG_VERSION")))
        .build()?)
}

async fn fetch(client: &reqwest::Client, url: &str, timeout: Duration) -> Result<Vec<u8>> {
    let response = client.get(url).timeout(timeout).send().await?.error_for_status()?;
    Ok(response.bytes().await?.to_vec())
}

/// The file `name` (its place under the download site) only when its signature
/// beside it is valid for it.
async fn signed(client: &reqwest::Client, name: &str) -> Result<Vec<u8>> {
    let url = &format!("{DOWNLOADS}/{name}");
    let timeout = Duration::from_secs(5);
    let signature_url = format!("{url}.sig");
    let (bytes, signature) = tokio::try_join!(fetch(client, url, timeout), fetch(client, &signature_url, timeout))?;
    if !signed_by_release(&format!("cli/{name}"), &bytes, &signature) {
        bail!("{url} is not signed with the Mexerica release key");
    }
    Ok(bytes)
}

async fn latest_release(client: &reqwest::Client) -> Result<String> {
    let text = String::from_utf8(signed(client, "latest").await?)?;
    let version = text.trim();
    parse(version).ok_or_else(|| anyhow!("unexpected version {version:?}"))?;
    Ok(version.to_string())
}

/// The newest published CLI version.
pub async fn latest() -> Option<String> {
    latest_release(&client().ok()?).await.ok()
}

fn parse(version: &str) -> Option<(u64, u64, u64)> {
    if version.bytes().any(|b| !b.is_ascii_digit() && b != b'.') {
        return None;
    }
    let mut parts = version.split('.').map(|p| p.parse().ok());
    let parsed = (parts.next()??, parts.next()??, parts.next()??);
    parts.next().is_none().then_some(parsed)
}

pub fn is_newer(version: &str) -> bool {
    match (parse(version), parse(env!("CARGO_PKG_VERSION"))) {
        (Some(new), Some(current)) => new > current,
        _ => false,
    }
}

/// The install script this binary shipped with.
const INSTALL_SCRIPT: &str = include_str!("../install.sh");

/// The release archive built for this system, as the release names it.
fn target() -> Option<&'static str> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => Some("aarch64-apple-darwin"),
        ("macos", "x86_64") => Some("x86_64-apple-darwin"),
        ("linux", "aarch64") => Some("aarch64-unknown-linux-musl"),
        ("linux", "x86_64") => Some("x86_64-unknown-linux-musl"),
        _ => None,
    }
}

/// The SHA-256 a signed `.sha256` file names, in lowercase hex.
pub(crate) fn named_checksum(file: &[u8]) -> Result<String> {
    let text = std::str::from_utf8(file)?;
    let sum = text.split_whitespace().next().unwrap_or_default().to_ascii_lowercase();
    if sum.len() != 64 || !sum.bytes().all(|b| b.is_ascii_hexdigit()) {
        bail!("unexpected checksum file");
    }
    Ok(sum)
}

/// The install script over the release in `archive`, which this process checked. A host still on the
/// token it joined with passes it on; the script would join again instead of ending.
fn install_script(archive: &std::path::Path, dir: &std::path::Path, version: &str) -> std::process::Command {
    let mut command = std::process::Command::new("sh");
    command
        .arg("-c")
        .arg(INSTALL_SCRIPT)
        .env("NUPHOS_ARCHIVE", archive)
        .env("NUPHOS_INSTALL_DIR", dir)
        .env("NUPHOS_VERSION", version)
        .env("MEXERICA_ONLY_NEWER", "1")
        .env_remove("NUPHOS_DOWNLOAD_URL")
        .env_remove("NUPHOS_LATEST_URL")
        .env_remove("NUPHOS_JOIN_TOKEN");
    command
}

/// `NUPHOS_NO_UPDATE_CHECK=1` turns the check on start off.
pub fn check_enabled() -> bool {
    std::env::var_os("NUPHOS_NO_UPDATE_CHECK").is_none()
}

/// `nuphos update`: installs the newest release over this binary.
pub async fn update() -> Result<i32> {
    let current = env!("CARGO_PKG_VERSION");
    let client = client()?;
    let latest = latest_release(&client)
        .await
        .map_err(|e| anyhow!("could not look up the newest release at {}: {e:#}", latest_url()))?;
    if !is_newer(&latest) {
        println!("mexerica {current} is up to date.");
        return Ok(0);
    }
    let Some(target) = target() else {
        bail!("no release is built for this system; download Mexerica from https://www.mexerica.app")
    };
    let exe = std::env::current_exe()?.canonicalize()?;
    let Some(dir) = exe.parent() else { bail!("cannot tell where mexerica is installed") };
    println!("Updating mexerica {current} → {latest}");
    let asset = format!("nuphos-{target}.tar.gz");
    let url = format!("{DOWNLOADS}/v{latest}/{asset}");
    let expected = named_checksum(&signed(&client, &format!("v{latest}/{asset}.sha256")).await?)
        .with_context(|| format!("could not read the checksum of {asset}"))?;
    let archive =
        fetch(&client, &url, Duration::from_secs(600)).await.with_context(|| format!("could not download {url}"))?;
    let actual: String = sha2::Sha256::digest(&archive).iter().map(|b| format!("{b:02x}")).collect();
    if actual != expected {
        bail!("checksum mismatch for {asset}");
    }
    let staging = tempfile::tempdir()?;
    let path = staging.path().join(&asset);
    std::fs::write(&path, &archive)?;
    let status = install_script(&path, dir, &latest).status()?;
    if !status.success() {
        bail!("the install script failed ({status})");
    }
    crate::service::restart_if_active();
    Ok(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_update_does_not_join_again() {
        let command = install_script("/a".as_ref(), "/b".as_ref(), "1.2.3");
        assert!(command.get_envs().any(|(key, value)| key == "NUPHOS_JOIN_TOKEN" && value.is_none()));
    }

    #[test]
    fn accepts_only_three_numeric_version_parts() {
        for invalid in [
            "1.2.3.4",
            "99.0.0.$(echo test)",
            "99.0.0.; echo test",
            "+1.2.3",
            "1.2.+3",
            "1..3",
            "1.2.3suffix",
            "1.2.3\n",
        ] {
            assert_eq!(parse(invalid), None, "accepted {invalid:?}");
        }
    }

    #[test]
    fn installs_with_the_script_it_shipped_with() {
        assert!(INSTALL_SCRIPT.starts_with("#!/bin/sh\n"));
        assert!(INSTALL_SCRIPT.contains("NUPHOS_ARCHIVE"));
    }

    #[test]
    fn the_script_trusts_the_same_release_key() {
        let raw = base64::engine::general_purpose::STANDARD.decode(RELEASE_PUBLIC_KEY).unwrap();
        assert_eq!(raw.len(), 32);
        let spki = [&[0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00][..], &raw].concat();
        let pem = base64::engine::general_purpose::STANDARD.encode(spki);
        assert!(INSTALL_SCRIPT.contains(&pem), "install.sh does not embed {pem}");
        let mut ssh = Vec::new();
        for part in [&b"ssh-ed25519"[..], &raw] {
            ssh.extend((part.len() as u32).to_be_bytes());
            ssh.extend(part);
        }
        let line = format!("ssh-ed25519 {}", base64::engine::general_purpose::STANDARD.encode(ssh));
        assert!(INSTALL_SCRIPT.contains(&line), "install.sh does not embed {line}");
    }

    #[test]
    fn trusts_only_a_valid_signature_by_the_key() {
        use ring::signature::KeyPair as _;
        let rng = ring::rand::SystemRandom::new();
        let pkcs8 = ring::signature::Ed25519KeyPair::generate_pkcs8(&rng).unwrap();
        let pair = ring::signature::Ed25519KeyPair::from_pkcs8(pkcs8.as_ref()).unwrap();
        let other = ring::signature::Ed25519KeyPair::generate_pkcs8(&rng).unwrap();
        let other = ring::signature::Ed25519KeyPair::from_pkcs8(other.as_ref()).unwrap();
        let encode = |sig: &[u8]| format!("{}\n", base64::engine::general_purpose::STANDARD.encode(sig)).into_bytes();
        let key = pair.public_key().as_ref();
        let body = b"0.36.4\n";
        let message = signed_message("cli/latest", body);
        assert_eq!(message, b"mexerica-release:cli/latest\n0.36.4\n");
        assert!(signed_by(key, "cli/latest", body, &encode(pair.sign(&message).as_ref())));
        assert!(!signed_by(key, "cli/latest", b"0.36.5\n", &encode(pair.sign(&message).as_ref())));
        assert!(!signed_by(key, "cli/latest", body, &encode(pair.sign(body).as_ref())));
        let old = signed_message("cli/v0.36.3/nuphos-x.tar.gz.sha256", body);
        assert!(!signed_by(key, "cli/v0.36.4/nuphos-x.tar.gz.sha256", body, &encode(pair.sign(&old).as_ref())));
        assert!(!signed_by(key, "cli/latest", body, &encode(other.sign(&message).as_ref())));
        assert!(!signed_by(key, "cli/latest", body, b"not base64"));
        assert!(!signed_by(key, "cli/latest", body, b""));
        assert!(!signed_by_release("cli/latest", body, &encode(pair.sign(&message).as_ref())));
    }

    #[test]
    fn reads_a_checksum_only_in_the_expected_form() {
        let sum = "ab".repeat(32);
        assert_eq!(named_checksum(format!("{sum}  nuphos-x.tar.gz\n").as_bytes()).unwrap(), sum);
        assert!(named_checksum(b"deadbeef  x\n").is_err());
        assert!(named_checksum(b"").is_err());
    }

    #[test]
    fn compares_versions_numerically() {
        assert_eq!(parse("0.10.2"), Some((0, 10, 2)));
        assert!(parse("1.2").is_none());
        assert!(is_newer("99.0.0"));
        assert!(!is_newer("0.0.1"));
        assert!(!is_newer("garbage"));
    }
}
