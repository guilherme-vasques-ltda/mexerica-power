//! Proof that an admitted prompt never reached the agent.
//!
//! The runtime admits a prompt before its agent session is open. A marker file is
//! kept from admission until the prompt goes to the agent, and outlives the
//! process. Removing it is the claim on the prompt: this runtime removes it to
//! deliver, or the client reclaims it to send the prompt again, never both.
//!
//! A prompt that never arrived leaves no marker. Only the process it was sent to
//! can say so, which the client proves by naming that process (`instance`); one
//! still on its way when it is given back is refused on arrival.

use std::collections::{hash_map::Entry, HashMap};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

const KEPT_FOR: Duration = Duration::from_secs(7 * 24 * 60 * 60);

pub struct UndeliveredPrompts {
    dir: PathBuf,
    instance: String,
    /// Every prompt that arrived here or was given back, and whether it was given back.
    known: Mutex<HashMap<PathBuf, bool>>,
    /// Markers of the prompts this process still means to deliver, by channel.
    held: Mutex<HashMap<String, Vec<PathBuf>>>,
}

impl UndeliveredPrompts {
    pub fn open(dir: PathBuf) -> Self {
        prune(&dir);
        Self {
            dir,
            instance: uuid::Uuid::new_v4().to_string(),
            known: Mutex::default(),
            held: Mutex::default(),
        }
    }

    /// Names this process to the client.
    pub fn instance(&self) -> &str {
        &self.instance
    }

    /// False when the client already has this prompt back: it must not run here.
    pub fn arrived(&self, channel: &str, prompt_id: &str) -> bool {
        self.path(channel, prompt_id)
            .is_none_or(|path| !*self.known().entry(path).or_insert(false))
    }

    /// Best effort: a prompt with no marker is not offered back after a restart.
    pub fn hold(&self, channel: &str, prompt_id: &str) {
        let Some(path) = self.path(channel, prompt_id) else {
            return;
        };
        let mut held = self.held();
        if let Err(error) =
            std::fs::create_dir_all(&self.dir).and_then(|()| std::fs::File::create(&path).map(drop))
        {
            tracing::warn!(%error, "could not record an admitted prompt");
            return;
        }
        let markers = held.entry(channel.into()).or_default();
        if !markers.contains(&path) {
            markers.push(path);
        }
    }

    /// Called as the channel's prompt is about to go to the agent. An error means
    /// the client may have it back already, so it must not be delivered here.
    pub fn deliver(&self, channel: &str) -> io::Result<()> {
        let mut held = self.held();
        // Refused or not, this delivery is over: a later prompt starts clean.
        let Some(markers) = held.remove(channel) else {
            return Ok(());
        };
        // Prompts batched into one delivery leave together.
        for marker in markers {
            std::fs::remove_file(marker)?;
        }
        self.sync()
    }

    /// True once, for a prompt that no process means to deliver any more, or that never
    /// arrived at `sent_to`, this very process.
    pub fn reclaim(&self, channel: &str, prompt_id: &str, sent_to: Option<&str>) -> bool {
        let Some(path) = self.path(channel, prompt_id) else {
            return false;
        };
        let held = self.held();
        if held
            .get(channel)
            .is_some_and(|markers| markers.contains(&path))
        {
            return false;
        }
        if std::fs::remove_file(&path).is_ok() {
            return self.sync().is_ok();
        }
        if sent_to != Some(self.instance.as_str()) {
            return false;
        }
        match self.known().entry(path) {
            Entry::Occupied(_) => false,
            Entry::Vacant(entry) => {
                entry.insert(true);
                true
            }
        }
    }

    /// The sender stopped the channel's turn: none of its prompts is offered back.
    pub fn forget(&self, channel: &str) {
        let mut held = self.held();
        held.remove(channel);
        let prefix = format!("{channel}.");
        for entry in std::fs::read_dir(&self.dir).into_iter().flatten().flatten() {
            if entry.file_name().to_string_lossy().starts_with(&prefix) {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }

    /// `None` for a name that is no UUID, which could point outside the directory.
    fn path(&self, channel: &str, prompt_id: &str) -> Option<PathBuf> {
        uuid::Uuid::parse_str(prompt_id).ok()?;
        Some(self.dir.join(format!("{channel}.{prompt_id}")))
    }

    /// A removal must survive a crash before anyone acts on it.
    fn sync(&self) -> io::Result<()> {
        #[cfg(unix)]
        std::fs::File::open(&self.dir)?.sync_all()?;
        Ok(())
    }

    fn known(&self) -> MutexGuard<'_, HashMap<PathBuf, bool>> {
        self.known.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn held(&self) -> MutexGuard<'_, HashMap<String, Vec<PathBuf>>> {
        self.held.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

fn prune(dir: &Path) {
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let modified = entry.metadata().and_then(|meta| meta.modified());
        if modified
            .ok()
            .and_then(|at| at.elapsed().ok())
            .is_some_and(|age| age > KEPT_FOR)
        {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "173201f5-7973-4186-ae78-e63c2988d1b9";
    const OTHER: &str = "9a1c7d52-0d1e-4a55-8a53-0a8f3b0b7c11";

    fn scratch() -> PathBuf {
        std::env::temp_dir().join(format!("undelivered-{}", uuid::Uuid::new_v4()))
    }

    #[test]
    fn a_prompt_lost_with_its_process_is_given_back_once() {
        let dir = scratch();
        let first = UndeliveredPrompts::open(dir.clone());
        first.hold("acp_a", ID);
        assert!(!first.reclaim("acp_a", ID, None), "still meant to be delivered");

        let restarted = UndeliveredPrompts::open(dir.clone());
        assert!(!restarted.reclaim("acp_b", ID, None), "another channel's");
        assert!(restarted.reclaim("acp_a", ID, None));
        assert!(!restarted.reclaim("acp_a", ID, None));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_delivered_prompt_is_never_given_back() {
        let dir = scratch();
        let first = UndeliveredPrompts::open(dir.clone());
        first.hold("acp_a", ID);
        first.hold("acp_a", ID);
        first.hold("acp_a", OTHER);
        first.deliver("acp_a").unwrap();
        // The pool may send the same prompt again to a replaced agent.
        first.deliver("acp_a").unwrap();

        let restarted = UndeliveredPrompts::open(dir.clone());
        assert!(!restarted.reclaim("acp_a", ID, None));
        assert!(!restarted.reclaim("acp_a", OTHER, None));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_reclaimed_prompt_is_never_delivered() {
        let dir = scratch();
        let stale = UndeliveredPrompts::open(dir.clone());
        stale.hold("acp_a", ID);
        assert!(UndeliveredPrompts::open(dir.clone()).reclaim("acp_a", ID, None));

        assert!(stale.deliver("acp_a").is_err());

        stale.hold("acp_a", OTHER);
        stale.deliver("acp_a").expect("a later prompt is delivered");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_stopped_prompt_is_not_given_back() {
        let dir = scratch();
        let first = UndeliveredPrompts::open(dir.clone());
        first.hold("acp_a", ID);
        first.forget("acp_a");
        first.deliver("acp_a").unwrap();

        assert!(!UndeliveredPrompts::open(dir.clone()).reclaim("acp_a", ID, None));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_prompt_that_never_arrived_is_given_back_once_by_the_process_it_was_sent_to() {
        let dir = scratch();
        let store = UndeliveredPrompts::open(dir.clone());
        let here = store.instance().to_string();
        assert!(!store.reclaim("acp_a", ID, None), "an older client");
        assert!(!store.reclaim("acp_a", ID, Some(OTHER)), "sent before a restart");
        assert!(store.reclaim("acp_a", ID, Some(&here)));
        assert!(!store.reclaim("acp_a", ID, Some(&here)));
        assert!(!store.arrived("acp_a", ID), "refused when it arrives late");

        assert!(store.arrived("acp_a", OTHER));
        store.hold("acp_a", OTHER);
        store.deliver("acp_a").unwrap();
        assert!(!store.reclaim("acp_a", OTHER, Some(&here)), "the agent had it");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_name_that_is_no_uuid_writes_nothing() {
        let dir = scratch();
        let store = UndeliveredPrompts::open(dir.clone());
        store.hold("acp_a", "../escape");
        assert!(!store.reclaim("acp_a", "../escape", None));
        assert!(!dir.exists());
    }
}
