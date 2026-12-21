//! MEP-1429: the TUI prefs file, which more than one terminal reads and changes. Each change is
//! made to what the file holds right then, under a lock, so a pick another terminal saved is never
//! written over; a file that exists but cannot be read or parsed is never written at all.

use std::fs;
use std::path::Path;
use std::time::{Duration, Instant};

use crate::config::{self, Prefs};

const LOCK_WAIT: Duration = Duration::from_secs(2);

/// The file as it is now: defaults when there is none, None when it exists but cannot be read or
/// parsed.
pub fn on_disk() -> Option<Prefs> {
    let path = config::prefs_path();
    match fs::symlink_metadata(&path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Some(Prefs::default()),
        Err(_) => return None,
        Ok(_) => {}
    }
    config::read_checked(&path).and_then(|text| serde_json::from_str(&text).ok())
}

/// Held while one process reads and writes the file; None when it cannot be taken in time.
pub fn lock() -> Option<fs::File> {
    let mut name = config::prefs_path().into_os_string();
    name.push(".lock");
    let path = config::checked_path(Path::new(&name)).ok()?;
    let mut dir = fs::DirBuilder::new();
    dir.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut dir, 0o700);
    dir.create(path.parent()?).ok()?;
    if fs::symlink_metadata(&path).is_ok_and(|meta| !meta.is_file()) {
        return None;
    }
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(false);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let file = options.open(&path).ok()?;
    let deadline = Instant::now() + LOCK_WAIT;
    loop {
        match file.try_lock() {
            Ok(()) => return Some(file),
            Err(fs::TryLockError::WouldBlock) if Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(20))
            }
            Err(_) => return None,
        }
    }
}

/// Under the lock: `change` made to what the file holds now, written back. None, writing nothing,
/// when the file cannot be locked, read or written.
pub fn update<T>(change: impl FnOnce(&mut Prefs) -> T) -> Option<T> {
    let _lock = lock()?;
    let mut disk = on_disk()?;
    let out = change(&mut disk);
    config::write_prefs(&disk).ok()?;
    Some(out)
}

/// One change, for this run in `prefs` and on disk without writing over what other terminals
/// saved; `prefs` then holds their picks too. False means the change was only made in memory.
pub fn save(prefs: &mut Prefs, change: impl Fn(&mut Prefs)) -> bool {
    change(prefs);
    if update(&change).is_none() {
        return false;
    }
    if let Some(disk) = on_disk() {
        *prefs = disk;
        change(prefs);
    }
    true
}
