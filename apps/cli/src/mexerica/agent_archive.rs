//! Offline proof for a Linux agent. Authenticate the archive before extraction, including on restart.

use std::fs;
use std::io::{self, Read, Write};
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::path::Path;
use std::process::{Command, Stdio};

use anyhow::{ensure, Context, Result};
use sha2::{Digest, Sha256};

use super::{runtime_checksum, LINE_MAX_BYTES, RUNTIME_MAX_BYTES, VERSION};

const RECEIPT: &str = concat!(".receipt-", env!("CARGO_PKG_VERSION"));

pub(super) struct Package<'a> {
    pub dir: &'a Path,
    pub asset: &'a str,
    pub key: &'a [u8],
}

pub(super) fn cache_dir(platform: &str, version: &str) -> String {
    if platform.starts_with("linux-") {
        format!("{platform}-v{version}")
    } else {
        platform.into()
    }
}

impl Package<'_> {
    /// None means this version has not yet been installed. Never repair a changed copy on launch.
    pub fn cached(&self) -> Result<Option<bool>> {
        self.cached_in(None)
    }

    pub(super) fn cached_in(&self, scratch: Option<&Path>) -> Result<Option<bool>> {
        if matches!(self.dir.symlink_metadata(), Err(e) if e.kind() == io::ErrorKind::NotFound) {
            return Ok(None);
        }
        directory(self.dir)?;
        let receipt = self.dir.join(RECEIPT);
        let version = read(&self.dir.join(".version"), LINE_MAX_BYTES)?;
        if version != VERSION.as_bytes() {
            ensure!(!receipt.try_exists()?, "agent version mismatch");
            return Ok(None);
        }
        directory(&receipt)?;
        ensure!(fs::read_dir(&receipt)?.count() == 3, "unexpected agent receipt contents");
        let checksum = read(&receipt.join("checksum"), LINE_MAX_BYTES)?;
        let signature = read(&receipt.join("signature"), LINE_MAX_BYTES)?;
        let archive = read(&receipt.join("archive"), RUNTIME_MAX_BYTES)?;
        let (temp, engine) = self.extract(&archive, &checksum, &signature, scratch)?;
        check_tree(temp.path(), Some(self.dir), 2)?;
        Ok(Some(engine))
    }

    pub fn install(&self, archive: &[u8], checksum: &[u8], signature: &[u8]) -> Result<bool> {
        let (temp, engine) = self.extract(archive, checksum, signature, None)?;
        check_tree(temp.path(), None, 0)?;
        let receipt = temp.path().join(RECEIPT);
        fs::create_dir(&receipt)?;
        fs::write(receipt.join("archive"), archive)?;
        fs::write(receipt.join("checksum"), checksum)?;
        fs::write(receipt.join("signature"), signature)?;
        fs::write(temp.path().join(".version"), VERSION)?;
        if self.dir.try_exists()? {
            directory(self.dir)?;
            fs::remove_dir_all(self.dir)?;
        }
        fs::rename(temp.path(), self.dir)?;
        Ok(engine)
    }

    fn extract(
        &self, archive: &[u8], checksum: &[u8], signature: &[u8], scratch: Option<&Path>,
    ) -> Result<(tempfile::TempDir, bool)> {
        let expected = runtime_checksum(self.key, self.asset, checksum, signature)?;
        ensure!(crate::mexerica::hex(&Sha256::digest(archive)) == expected, "agent archive checksum mismatch");
        let parent = scratch.or_else(|| self.dir.parent()).context("missing runtime directory")?;
        fs::create_dir_all(parent)?;
        let temp = tempfile::Builder::new().permissions(fs::Permissions::from_mode(0o700)).tempdir_in(parent)?;
        let root = temp.path();
        // Pass the authenticated bytes directly. tar must not reopen an interchangeable path.
        let mut tar = Command::new("tar")
            .env_clear()
            .env("PATH", "/usr/bin:/bin")
            .args(["--no-same-owner", "-xpzf", "-", "-C"])
            .arg(root)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()?;
        let sent = tar.stdin.take().context("no archive input")?.write_all(archive);
        ensure!(tar.wait()?.success() && sent.is_ok(), "could not extract the agent package");
        fs::set_permissions(root, fs::Permissions::from_mode(0o700))?;
        ensure!(!root.join(RECEIPT).try_exists()? && !root.join(".version").try_exists()?, "invalid agent metadata");
        for name in ["host.mjs", "manifest.json", "openab"] {
            regular(&root.join(name))?;
        }
        let engine = root.join("mexerica-engine");
        let included = engine.try_exists()?;
        let inventory = root.join("engine-inventory.json");
        ensure!(inventory.try_exists()? == included, "incomplete agent package");
        if included {
            directory(&engine)?;
            ensure!(fs::read_dir(&engine)?.count() == 2, "unexpected engine resources");
            for file in [inventory, engine.join("core.mjs"), engine.join("THIRD-PARTY-NOTICES.txt")] {
                let info = regular(&file)?;
                ensure!(info.mode() & 0o733 == 0o400, "expected read-only engine resources");
            }
        }
        Ok((temp, included))
    }
}

fn directory(path: &Path) -> Result<()> {
    ensure!(path.symlink_metadata()?.is_dir(), "expected an agent directory");
    Ok(())
}

fn regular(path: &Path) -> Result<fs::Metadata> {
    let info = path.symlink_metadata()?;
    ensure!(info.is_file() && info.nlink() == 1, "expected a standalone agent file");
    Ok(info)
}

fn read(path: &Path, limit: usize) -> Result<Vec<u8>> {
    ensure!(regular(path)?.len() <= limit as u64, "agent receipt too large");
    let mut bytes = Vec::new();
    fs::File::open(path)?.take(limit as u64 + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() <= limit, "agent receipt too large");
    Ok(bytes)
}

fn digest(path: &Path) -> Result<[u8; 32]> {
    let mut hash = Sha256::new();
    let mut file = fs::File::open(path)?;
    let mut buffer = [0u8; 8192];
    loop {
        let count = file.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        hash.update(&buffer[..count]);
    }
    Ok(hash.finalize().into())
}

// Walk only the signed inventory. A cached root has two extra entries, the receipt and .version.
fn check_tree(expected: &Path, cached: Option<&Path>, extra: usize) -> Result<()> {
    let entries = fs::read_dir(expected)?.collect::<io::Result<Vec<_>>>()?;
    if let Some(dir) = cached {
        ensure!(fs::read_dir(dir)?.count() == entries.len() + extra, "agent file count changed");
    }
    for entry in entries {
        let path = entry.path();
        let other = cached.map(|dir| dir.join(entry.file_name()));
        let info = path.symlink_metadata()?;
        if let Some(file) = &other {
            ensure!(info.mode() == file.symlink_metadata()?.mode(), "agent file type or permissions changed");
        }
        if info.is_dir() {
            check_tree(&path, other.as_deref(), 0)?;
        } else {
            regular(&path)?;
            if let Some(file) = other {
                ensure!(regular(&file)?.len() == info.len() && digest(&file)? == digest(&path)?, "agent file changed");
            }
        }
    }
    Ok(())
}

#[cfg(test)]
#[path = "agent_archive_tests.rs"]
mod tests;
