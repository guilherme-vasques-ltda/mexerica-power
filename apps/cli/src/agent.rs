// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//! `nuphos agent`: runs this computer's Claude Code and Codex as local agents
//! for Nuphos, as the desktop app does, without the app. The runtime (openab,
//! the ACP adapters and the desktop's host code) is a per-platform asset of
//! this CLI release, fetched on first use and run on the user's own Node, or
//! on Node.js 24 fetched from nodejs.org when the computer has no new enough one.

use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

use anyhow::{anyhow, bail, Context, Result};
use sha2::{Digest, Sha256};

use crate::config;
use crate::protected_paths::mexerica_path;

#[path = "mexerica/agent_archive.rs"]
mod agent_archive;

const VERSION: &str = env!("CARGO_PKG_VERSION");
const MIN_NODE: u64 = 22;

/// The join token from `--join`, `--join -` (stdin) or `MEXERICA_JOIN_TOKEN`
/// (legacy `NUPHOS_JOIN_TOKEN`, incl. when the new name is set but empty).
pub fn join_token(arg: Option<&str>) -> Result<Option<String>> {
    let token = match arg {
        Some("-") => {
            let mut line = String::new();
            std::io::stdin().read_line(&mut line).context("could not read the join token")?;
            line
        }
        Some(token) => token.to_owned(),
        None => crate::config::env_first(&["MEXERICA_JOIN_TOKEN", "NUPHOS_JOIN_TOKEN"]).unwrap_or_default(),
    };
    let token = token.trim();
    Ok((!token.is_empty()).then(|| token.to_owned()))
}

/// Where the host keeps this computer's identity and credential; the host gets
/// it as `MEXERICA_AGENT_HOME` (legacy `NUPHOS_AGENT_HOME` also written).
pub(crate) fn agent_home() -> Result<PathBuf> {
    let dir = std::env::var_os("MEXERICA_AGENT_HOME")
        .filter(|path| !path.is_empty())
        .or_else(|| std::env::var_os("NUPHOS_AGENT_HOME").filter(|path| !path.is_empty()))
        .map(PathBuf::from)
        .unwrap_or_else(|| crate::local_paths::data_root().join("agent"));
    mexerica_path(&dir, "NUPHOS_AGENT_HOME")
}

fn runtime_override() -> Result<Option<PathBuf>> {
    std::env::var_os("NUPHOS_LOCAL_RUNTIME_DIR")
        .filter(|path| !path.is_empty())
        .map(|path| mexerica_path(Path::new(&path), "NUPHOS_LOCAL_RUNTIME_DIR"))
        .transpose()
}

fn runtime_host(runtime: &Path) -> Result<PathBuf> {
    mexerica_path(&runtime.join("host.mjs"), "NUPHOS_LOCAL_RUNTIME_DIR")
}

pub fn validate_paths() -> Result<()> {
    let dir = agent_home()?;
    for name in ["device-identity.json", "device-credential.json"] {
        mexerica_path(&dir.join(name), "NUPHOS_AGENT_HOME")?;
    }
    if let Some(runtime) = runtime_override()? {
        runtime_host(&runtime)?;
    }
    Ok(())
}

/// Whether an earlier `--join` left this computer a credential. The host checks
/// it is still valid; this only decides whether to sign in first.
pub fn joined() -> bool {
    agent_home()
        .and_then(|dir| mexerica_path(&dir.join("device-credential.json"), "NUPHOS_AGENT_HOME"))
        .is_ok_and(|file| file.is_file())
}

/// Replaces this process with the host, so Ctrl-C reaches it directly and
/// it can stop the agents before exiting.
pub async fn run(join: Option<String>) -> Result<i32> {
    let data_dir = agent_home()?;
    let override_dir = runtime_override()?;
    let (node, node_bin) = node().await?;
    let (runtime, verified_engine) = match override_dir {
        Some(dir) => (dir, false),
        None => fetch(&self::data_dir()?.join("runtime")).await?,
    };
    let host_file = runtime_host(&runtime)?;
    let mut host = Command::new(node);
    if let Some(bin) = node_bin {
        // Agent CLIs installed with npm start through `env node`, so they find it too.
        let path = std::env::var_os("PATH").unwrap_or_default();
        host.env("PATH", std::env::join_paths(std::iter::once(bin).chain(std::env::split_paths(&path)))?);
    }
    if let Some(token) = join {
        host.env("MEXERICA_JOIN_TOKEN", &token);
        host.env("NUPHOS_JOIN_TOKEN", token);
    }
    // The session for a host on plain Node, which cannot read the keychain;
    // it drops the variable at once so the agents it starts never see it.
    let (api_url, session) = config::target();
    if let Some(token) = session.token {
        host.env("NUPHOS_SESSION_TOKEN", token);
    }
    // Under the service only: the restart `nuphos update` ends with starts the new one, so the
    // host updates this computer when idle (cli-auto-update.ts runs `<exe> update`).
    if crate::service::running() {
        host.env("NUPHOS_CLI_EXE", std::env::current_exe()?);
    }
    let error = host
        .arg(host_file)
        .arg(std::env::current_exe()?)
        .args(verified_engine.then_some("--verified-linux-engine"))
        .env("MEXERICA_AGENT_HOME", &data_dir)
        .env("NUPHOS_AGENT_HOME", data_dir)
        .env("NUPHOS_LOCAL_RUNTIME_DIR", &runtime)
        .env("MEXERICA_API_URL", &api_url)
        .env("NUPHOS_API_URL", api_url)
        .env("NUPHOS_CLI_VERSION", VERSION)
        .exec();
    Err(error).context("could not start node")
}

/// The Node.js LTS line fetched for a computer without a new enough Node.js, and its official builds.
/// 24, not 26: the official 26 build needs libatomic.so.1, which a minimal Linux does not have.
const NODE_FETCH: u64 = 24;
const NODE_DIST: &str = "https://nodejs.org/dist/latest-v24.x";

/// The Node.js on PATH when it is new enough. Otherwise Node.js 24 LTS kept in
/// Node in the product data directory, fetched once and checked against the release's
/// SHASUMS256.txt, with its bin directory to put first on the host's PATH.
async fn node() -> Result<(PathBuf, Option<PathBuf>)> {
    let Err(missing) = system_node() else {
        return Ok(("node".into(), None));
    };
    let root = data_dir()?.join("node");
    let dir = match fetched_node(&root) {
        Some(dir) => dir,
        None => {
            let platform = platform()?;
            eprintln!("{missing}; downloading Node.js {NODE_FETCH} for {platform} from nodejs.org…");
            let sums = get(format!("{NODE_DIST}/SHASUMS256.txt")).await?;
            let (sum, asset) = node_asset(&String::from_utf8_lossy(&sums), platform)
                .ok_or_else(|| anyhow!("no Node.js {NODE_FETCH} build for {platform} at {NODE_DIST}"))?;
            let archive = get(format!("{NODE_DIST}/{asset}")).await?;
            let dir = root.join(asset.trim_end_matches(".tar.gz"));
            // The archive holds one node-v…-<platform> folder.
            unpack(&archive, &sum, &asset, &root, &dir, &["--strip-components=1"])?;
            dir
        }
    };
    let bin = dir.join("bin");
    Ok((bin.join("node"), Some(bin)))
}

/// A Node.js fetched earlier, never a `.`-named staging folder a stopped download left behind.
fn fetched_node(root: &Path) -> Option<PathBuf> {
    std::fs::read_dir(root).ok()?.flatten().find_map(|entry| {
        let finished = !entry.file_name().to_string_lossy().starts_with('.');
        (finished && entry.path().join("bin/node").is_file()).then(|| entry.path())
    })
}

/// Whether `node` on PATH is Node.js 22 or newer; the error says what is missing.
fn system_node() -> Result<()> {
    let missing = || anyhow!("`mexerica agent` needs Node.js {MIN_NODE} or newer on PATH");
    let output = Command::new("node").arg("--version").output().map_err(|_| missing())?;
    let version = String::from_utf8_lossy(&output.stdout);
    let major: u64 = version.trim().trim_start_matches('v').split('.').next().and_then(|m| m.parse().ok()).unwrap_or(0);
    if major < MIN_NODE {
        bail!("{} (found {})", missing(), version.trim());
    }
    Ok(())
}

/// The checksum and file name of this platform's `.tar.gz` in a Node.js SHASUMS256.txt.
fn node_asset(sums: &str, platform: &str) -> Option<(String, String)> {
    sums.lines().find_map(|line| {
        let (sum, name) = line.split_once(char::is_whitespace)?;
        let name = name.trim();
        (name.starts_with("node-v") && name.ends_with(&format!("-{platform}.tar.gz")))
            .then(|| (sum.to_owned(), name.to_owned()))
    })
}

fn platform() -> Result<&'static str> {
    Ok(match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => "darwin-arm64",
        ("macos", "x86_64") => "darwin-x64",
        ("linux", "x86_64") => "linux-x64",
        ("linux", "aarch64") => "linux-arm64",
        (os, arch) => bail!("no local runtime for {os} {arch}"),
    })
}

fn data_dir() -> Result<PathBuf> {
    mexerica_path(&crate::local_paths::data_root(), "Mexerica data directory")
}

/// Linux keeps each authenticated runtime by version. macOS keeps the same path
/// across versions to preserve its Screen Recording and
/// Accessibility grants of the bundled helpers by path, so a new path asks again.
pub(crate) async fn fetch(root: &Path) -> Result<(PathBuf, bool)> {
    let platform = platform()?;
    let root = mexerica_path(root, "Mexerica runtime directory")?;
    let enabled = crate::mexerica::engine::ENABLED;
    let dir = if enabled { root.join(agent_archive::cache_dir(platform, VERSION)) } else { root.join(platform) };
    let asset = format!("nuphos-agent-{platform}.tar.gz");
    let key = crate::update::release_key();
    let linux = (enabled && platform.starts_with("linux-")).then_some(agent_archive::Package {
        dir: &dir,
        asset: &asset,
        key: &key,
    });
    if let Some(package) = &linux {
        if let Some(engine) = package.cached().context(crate::mexerica::lang::tr(
            "Could not verify the installed agent package. Reinstall this version of the CLI runtime.",
            &[],
        ))? {
            return Ok((dir, engine));
        }
    } else {
        let version = mexerica_path(&dir.join(".version"), "Mexerica runtime directory")?;
        if std::fs::read_to_string(&version).is_ok_and(|v| v == VERSION) {
            return Ok((dir, false));
        }
    }

    let base = runtime_base(std::env::var("NUPHOS_DOWNLOAD_URL").ok());
    eprintln!("Downloading the local runtime for {platform}…");
    let client = crate::update::client()?;
    let checksum = get_release(&client, &format!("{base}/{asset}.sha256"), LINE_MAX_BYTES).await?;
    let signature = get_release(&client, &format!("{base}/{asset}.sha256.sig"), LINE_MAX_BYTES).await?;
    let expected = runtime_checksum(&key, &asset, &checksum, &signature)?;
    let archive = get_release(&client, &format!("{base}/{asset}"), RUNTIME_MAX_BYTES).await?;
    if let Some(package) = linux {
        let engine = package.install(&archive, &checksum, &signature)?;
        return Ok((dir, engine));
    }
    unpack(&archive, &expected, &asset, &root, &dir, &[])?;
    std::fs::write(dir.join(".version"), VERSION)?;
    Ok((dir, false))
}

/// Where this CLI version's runtime is published (`v<version>/` beside its archives), or a mirror
/// of those files.
fn runtime_base(mirror: Option<String>) -> String {
    mirror.filter(|url| !url.is_empty()).unwrap_or_else(|| format!("{}/v{VERSION}", crate::update::DOWNLOADS))
}

/// The SHA-256 the runtime's `.sha256` names, only when the release key signed that file as this
/// version's: the runtime runs as the person, so a mirror or the site alone cannot change it.
fn runtime_checksum(key: &[u8], asset: &str, checksum: &[u8], signature: &[u8]) -> Result<String> {
    if !crate::update::signed_by(key, &format!("cli/v{VERSION}/{asset}.sha256"), checksum, signature) {
        bail!("the checksum of {asset} is not signed with the Mexerica release key");
    }
    crate::update::named_checksum(checksum)
}

/// The most the runtime archive may be.
const RUNTIME_MAX_BYTES: usize = 1024 * 1024 * 1024;
/// The most its checksum or signature file may be: one line each.
const LINE_MAX_BYTES: usize = 64 * 1024;

/// A release file, read over HTTPS from exactly `url` (no redirect, as `update.rs` reads them)
/// and refused once it passes `max` bytes.
async fn get_release(client: &reqwest::Client, url: &str, max: usize) -> Result<Vec<u8>> {
    let response = client.get(url).send().await.and_then(|r| r.error_for_status());
    let mut response = response.with_context(|| format!("could not download {url}"))?;
    if response.content_length().is_some_and(|len| len > max as u64) {
        bail!("{url} is larger than {max} bytes");
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.context("download interrupted")? {
        append_within(&mut bytes, &chunk, max).with_context(|| format!("{url} is larger than {max} bytes"))?;
    }
    Ok(bytes)
}

fn append_within(bytes: &mut Vec<u8>, chunk: &[u8], max: usize) -> Result<()> {
    if bytes.len() + chunk.len() > max {
        bail!("over {max} bytes");
    }
    bytes.extend_from_slice(chunk);
    Ok(())
}

async fn get(url: String) -> Result<Vec<u8>> {
    let response = reqwest::get(&url).await.and_then(|r| r.error_for_status());
    let bytes = response.with_context(|| format!("could not download {url}"))?.bytes().await;
    Ok(bytes.context("download interrupted")?.to_vec())
}

/// Checks `archive` against its SHA-256, unpacks it to `dir` under `root` in
/// place of an older version there and removes whatever else `root` held.
fn unpack(archive: &[u8], expected: &str, asset: &str, root: &Path, dir: &Path, tar_args: &[&str]) -> Result<()> {
    let actual: String = Sha256::digest(archive).iter().map(|b| format!("{b:02x}")).collect();
    if expected != actual {
        bail!("checksum mismatch for {asset}");
    }

    std::fs::create_dir_all(root)?;
    let staging =
        root.join(format!(".{}.{}", dir.file_name().unwrap_or_default().to_string_lossy(), std::process::id()));
    let _ = std::fs::remove_dir_all(&staging);
    std::fs::create_dir_all(&staging)?;
    let file = staging.with_extension("tar.gz");
    std::fs::write(&file, archive)?;
    let status = Command::new("tar").arg("-xzf").arg(&file).arg("-C").arg(&staging).args(tar_args).status();
    let _ = std::fs::remove_file(&file);
    if !status.is_ok_and(|s| s.success()) {
        let _ = std::fs::remove_dir_all(&staging);
        bail!("could not unpack {asset}");
    }
    let _ = std::fs::remove_dir_all(dir);
    std::fs::rename(&staging, dir)?;
    for old in std::fs::read_dir(root)?.flatten() {
        if old.path() != dir {
            let _ = std::fs::remove_dir_all(old.path());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use sha2::{Digest, Sha256};

    use super::{
        append_within, fetched_node, get_release, node_asset, runtime_base, runtime_checksum, unpack, VERSION,
    };

    const SUMS: &str = "\
1111  node-v22.21.1-darwin-arm64.tar.gz
2222  node-v22.21.1-darwin-arm64.tar.xz
3333  node-v22.21.1-linux-x64.tar.xz
4444  node-v22.21.1-linux-x64.tar.gz
5555  node-v22.21.1-linux-x64-musl.tar.gz
6666  node-v22.21.1-win-x64.zip
";

    #[test]
    fn fetches_the_runtime_from_this_versions_release_unless_a_mirror_is_named() {
        assert_eq!(runtime_base(None), format!("https://download.mexerica.app/cli/v{VERSION}"));
        assert_eq!(runtime_base(Some(String::new())), format!("https://download.mexerica.app/cli/v{VERSION}"));
        assert_eq!(runtime_base(Some("https://mirror.test/cli".into())), "https://mirror.test/cli");
    }

    #[test]
    fn trusts_only_a_runtime_checksum_the_release_key_signed_for_this_version() {
        use base64::Engine as _;
        use ring::signature::KeyPair as _;
        let rng = ring::rand::SystemRandom::new();
        let pair = ring::signature::Ed25519KeyPair::from_pkcs8(
            ring::signature::Ed25519KeyPair::generate_pkcs8(&rng).unwrap().as_ref(),
        )
        .unwrap();
        let other = ring::signature::Ed25519KeyPair::from_pkcs8(
            ring::signature::Ed25519KeyPair::generate_pkcs8(&rng).unwrap().as_ref(),
        )
        .unwrap();
        let key = pair.public_key().as_ref();
        let asset = "nuphos-agent-linux-x64.tar.gz";
        let sum = format!("{}  {asset}\n", "ab".repeat(32));
        let sign = |by: &ring::signature::Ed25519KeyPair, name: &str, body: &str| {
            let message = [format!("mexerica-release:{name}\n").as_bytes(), body.as_bytes()].concat();
            base64::engine::general_purpose::STANDARD.encode(by.sign(&message).as_ref()).into_bytes()
        };
        let name = format!("cli/v{VERSION}/{asset}.sha256");

        assert_eq!(runtime_checksum(key, asset, sum.as_bytes(), &sign(&pair, &name, &sum)).unwrap(), "ab".repeat(32));
        // Another version's checksum, another key, another body or no signature are refused.
        let old = format!("cli/v0.0.1/{asset}.sha256");
        assert!(runtime_checksum(key, asset, sum.as_bytes(), &sign(&pair, &old, &sum)).is_err());
        assert!(runtime_checksum(key, asset, sum.as_bytes(), &sign(&other, &name, &sum)).is_err());
        let tampered = format!("{}  {asset}\n", "cd".repeat(32));
        assert!(runtime_checksum(key, asset, tampered.as_bytes(), &sign(&pair, &name, &sum)).is_err());
        assert!(runtime_checksum(key, asset, sum.as_bytes(), b"").is_err());
        // The real release key did not sign a checksum made up here.
        let release = crate::update::release_key();
        assert!(runtime_checksum(&release, asset, sum.as_bytes(), &sign(&pair, &name, &sum)).is_err());
    }

    #[test]
    fn stops_reading_a_release_file_past_its_limit() {
        let mut bytes = Vec::new();
        append_within(&mut bytes, b"abc", 5).unwrap();
        append_within(&mut bytes, b"de", 5).unwrap();
        assert!(append_within(&mut bytes, b"f", 5).is_err());
        assert_eq!(bytes, b"abcde");
    }

    #[tokio::test]
    async fn reads_release_files_only_over_https() {
        let client = crate::update::client().unwrap();
        let refused = get_release(&client, "http://download.mexerica.app/cli/latest", 1024).await;
        assert!(refused.is_err());
    }

    #[test]
    fn picks_this_platforms_tar_gz() {
        assert_eq!(node_asset(SUMS, "linux-x64"), Some(("4444".into(), "node-v22.21.1-linux-x64.tar.gz".into())));
        assert_eq!(node_asset(SUMS, "darwin-arm64"), Some(("1111".into(), "node-v22.21.1-darwin-arm64.tar.gz".into())));
        assert_eq!(node_asset(SUMS, "linux-arm64"), None);
    }

    #[test]
    fn skips_a_staging_folder_a_stopped_download_left() {
        let root = std::env::temp_dir().join(format!("nuphos-node-test-{}", std::process::id()));
        let staging = root.join(".node-v22.21.1-linux-x64.123");
        std::fs::create_dir_all(staging.join("bin")).unwrap();
        std::fs::write(staging.join("bin/node"), "").unwrap();
        assert_eq!(fetched_node(&root), None);

        let done = root.join("node-v22.21.1-linux-x64");
        std::fs::create_dir_all(done.join("bin")).unwrap();
        std::fs::write(done.join("bin/node"), "").unwrap();
        assert_eq!(fetched_node(&root), Some(done));
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn unpacks_a_new_version_over_the_old_one_at_the_same_path() {
        let root = std::env::temp_dir().join(format!("nuphos-runtime-test-{}", std::process::id()));
        let dir = root.join("darwin-arm64");
        for version in ["0.1.0", "0.2.0"] {
            let src = std::env::temp_dir().join(format!("nuphos-runtime-src-{}-{version}", std::process::id()));
            std::fs::create_dir_all(&src).unwrap();
            std::fs::write(src.join("mac-screen-host"), version).unwrap();
            let tar = src.with_file_name(format!("nuphos-runtime-{}-{version}.tar.gz", std::process::id()));
            let status = std::process::Command::new("tar").arg("-czf").arg(&tar).arg("-C").arg(&src).arg(".").status();
            assert!(status.unwrap().success());
            let archive = std::fs::read(&tar).unwrap();
            let sum: String = Sha256::digest(&archive).iter().map(|b| format!("{b:02x}")).collect();
            unpack(&archive, &sum, "runtime", &root, &dir, &[]).unwrap();
            assert_eq!(std::fs::read_to_string(dir.join("mac-screen-host")).unwrap(), version);
            let _ = std::fs::remove_dir_all(&src);
            let _ = std::fs::remove_file(&tar);
        }
        assert_eq!(std::fs::read_dir(&root).unwrap().count(), 1);
        std::fs::remove_dir_all(&root).unwrap();
    }
}
