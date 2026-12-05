// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//! New releases: the TUI checks for one on start, and `mexerica update`
//! installs it by running the install script published with that release, so
//! what runs is what shipped with it rather than whatever is on main.

use std::time::Duration;

use anyhow::{anyhow, bail, Result};

/// Where releases are published: `latest` names the newest, `v<version>/` holds
/// its archives, their checksums and the install script.
const DOWNLOADS: &str = "https://download.mexerica.app/cli";

fn latest_url() -> String {
    format!("{DOWNLOADS}/latest")
}

/// The newest published CLI version.
pub async fn latest() -> Option<String> {
    let text = reqwest::Client::new()
        .get(latest_url())
        .header("user-agent", concat!("nuphos-cli/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?
        .text()
        .await
        .ok()?;
    let version = text.trim();
    parse(version).map(|_| version.to_string())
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

const UPDATES_ENABLED: bool = true;

/// `NUPHOS_NO_UPDATE_CHECK=1` turns the check on start off.
pub fn check_enabled() -> bool {
    UPDATES_ENABLED && std::env::var_os("NUPHOS_NO_UPDATE_CHECK").is_none()
}

/// `nuphos update`: installs the newest release over this binary.
pub async fn update() -> Result<i32> {
    let current = env!("CARGO_PKG_VERSION");
    if !UPDATES_ENABLED {
        println!("mexerica {current}: automatic updates are off in this build. To update, build the CLI from source.");
        return Ok(0);
    }
    let latest = latest().await.ok_or_else(|| anyhow!("could not look up the newest release at {}", latest_url()))?;
    if !is_newer(&latest) {
        println!("mexerica {current} is up to date.");
        return Ok(0);
    }
    let exe = std::env::current_exe()?.canonicalize()?;
    let Some(dir) = exe.parent() else { bail!("cannot tell where mexerica is installed") };
    println!("Updating mexerica {current} → {latest}");
    let release = format!("{DOWNLOADS}/v{latest}");
    let status = std::process::Command::new("sh")
        .arg("-c")
        .arg(format!("curl -fsSL --proto '=https' {release}/install.sh | sh"))
        .env("NUPHOS_DOWNLOAD_URL", &release)
        .env("NUPHOS_INSTALL_DIR", dir)
        .env("NUPHOS_VERSION", &latest)
        .status()?;
    if status.success() {
        crate::service::restart_if_active();
    }
    Ok(status.code().unwrap_or(1))
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn reads_releases_from_the_download_site() {
        assert_eq!(latest_url(), "https://download.mexerica.app/cli/latest");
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
