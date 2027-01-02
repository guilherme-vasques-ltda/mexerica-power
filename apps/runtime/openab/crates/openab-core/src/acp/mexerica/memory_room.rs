//! Mexerica (MEP-2978): how many conversations work at once follows the memory left on the computer.
//! Each turn takes the place of what a turn is known to grow to there. One that would take the host
//! over the limit its person set (`memory-limit.json`) waits for room instead of pushing what
//! already works out of memory. Linux only; elsewhere the host itself refuses new conversations
//! above the limit, as before.
use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

/// Names the host's `memory-limit.json`; unset, as on a server, nothing is held back.
const LIMIT_FILE: &str = "MEXERICA_MEMORY_LIMIT_FILE";
const DEFAULT_LIMIT: u64 = 90;
/// Turns beside others stop this far below the limit: from 90% the host ends their commands.
const SPARE: u64 = 5;
const MB: u64 = 1024 * 1024;
/// What a turn grows to, its commands included: the largest of the last ones, and never less than
/// this. Light turns say nothing of the next one, which may start a build.
const LEAST: u64 = 500 * MB;
const RECENT: usize = 10;
/// A place taken by a turn that never ran is given back after this.
const UNUSED: Duration = Duration::from_secs(120);

#[derive(Clone, Copy, Debug)]
pub(crate) struct HostMemory {
    pub used: u64,
    pub total: u64,
}

/// The computer's memory and each tighter limit its agents run under: a turn must fit in all.
type Read = Box<dyn Fn() -> Vec<HostMemory> + Send + Sync>;

struct Turn {
    since: Instant,
    /// Its memory now and at most, once it runs.
    size: Option<(u64, u64)>,
    /// It waits for a person's decision, which can take hours: nothing is kept for it.
    asks: bool,
}

struct Turns {
    working: HashMap<String, Turn>,
    recent: VecDeque<u64>,
}

pub(crate) struct MemoryRoom {
    limit_file: Option<PathBuf>,
    read: Read,
    turns: Mutex<Turns>,
    /// Turns are let in one at a time, in the order they came.
    pub(crate) door: tokio::sync::Mutex<()>,
    /// How long a turn waits here before its message goes back to the queue.
    pub(crate) patience: Duration,
}

/// Gives a turn's place back however it ends.
pub(crate) struct Place<'a>(&'a MemoryRoom, &'a str);

impl Drop for Place<'_> {
    fn drop(&mut self) {
        self.0.ended(self.1);
    }
}

impl MemoryRoom {
    pub(crate) fn from_env() -> Self {
        Self::new(
            std::env::var_os(LIMIT_FILE).map(PathBuf::from),
            Box::new(host_memory),
            Duration::from_secs(30),
        )
    }

    pub(crate) fn new(limit_file: Option<PathBuf>, read: Read, patience: Duration) -> Self {
        Self {
            limit_file,
            read,
            turns: Mutex::new(Turns {
                working: HashMap::new(),
                recent: VecDeque::new(),
            }),
            door: tokio::sync::Mutex::new(()),
            patience,
        }
    }

    /// The share of the host's memory nothing new may pass, or `None` when nothing is held back.
    pub(crate) fn limit(&self) -> Option<u64> {
        if !cfg!(target_os = "linux") {
            return None;
        }
        limit_of(self.limit_file.as_deref()?)
    }

    fn turns(&self) -> MutexGuard<'_, Turns> {
        self.turns.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Takes a place for this turn when it fits beside those working; `own` is what its agent uses
    /// already. With `alone`, a turn with no other working goes in on a computer under its limit:
    /// waiting would free nothing.
    pub(crate) fn take(&self, key: &str, limit: u64, own: u64, alone: bool) -> bool {
        let mut turns = self.turns();
        turns
            .working
            .retain(|_, turn| turn.size.is_some() || turn.since.elapsed() < UNUSED);
        let levels: Vec<HostMemory> = (self.read)()
            .into_iter()
            .filter(|level| level.total > 0)
            .collect();
        if let Some(smallest) = levels.iter().map(|level| level.total).min() {
            let most = turns.recent.iter().copied().max().unwrap_or(0);
            let grows = most.max(LEAST).min(smallest / 2);
            let others = || turns.working.iter().filter(|(of, _)| *of != key);
            let coming: u64 = others()
                .filter(|(_, turn)| !turn.asks)
                .map(|(_, turn)| grows.saturating_sub(turn.size.map_or(0, |(now, _)| now)))
                .sum();
            let more = coming + grows.saturating_sub(own);
            let within = |more: u64, share: u64| {
                levels
                    .iter()
                    .all(|level| level.used + more <= level.total / 100 * share)
            };
            let fits = within(more, limit.min(DEFAULT_LIMIT) - SPARE);
            if !fits && !(alone && others().next().is_none() && within(0, limit)) {
                return false;
            }
        }
        turns.working.insert(
            key.to_string(),
            Turn {
                since: Instant::now(),
                size: None,
                asks: false,
            },
        );
        true
    }

    pub(crate) fn place<'a>(&'a self, key: &'a str) -> Place<'a> {
        Place(self, key)
    }

    /// What the turn uses now.
    pub(crate) fn seen(&self, key: &str, bytes: u64, asks: bool) {
        if let Some(turn) = self.turns().working.get_mut(key) {
            let most = turn.size.map_or(0, |(_, most)| most).max(bytes);
            turn.size = Some((bytes, most));
            turn.asks = asks;
        }
    }

    pub(crate) fn ended(&self, key: &str) {
        let mut turns = self.turns();
        let ended = turns.working.remove(key).and_then(|turn| turn.size);
        if let Some((_, most)) = ended.filter(|(_, most)| *most > 0) {
            turns.recent.push_back(most);
            if turns.recent.len() > RECENT {
                turns.recent.pop_front();
            }
        }
    }

    /// Those with a place, which must not be closed as conversations at rest.
    pub(crate) fn working(&self) -> Vec<String> {
        self.turns().working.keys().cloned().collect()
    }
}

/// The file is the person's choice; missing or unreadable, the host's default applies.
fn limit_of(file: &Path) -> Option<u64> {
    let saved: serde_json::Value = std::fs::read(file)
        .ok()
        .and_then(|raw| serde_json::from_slice(&raw).ok())
        .unwrap_or_default();
    if saved["enabled"].as_bool() == Some(false) {
        return None;
    }
    Some(
        saved["percent"]
            .as_u64()
            .filter(|percent| (70..=95).contains(percent))
            .unwrap_or(DEFAULT_LIMIT),
    )
}

/// A process, the one that started it, and the memory only it uses: what several share, such as the
/// program itself, would count once for each and make an agent look several times its size.
type Process = (i32, i32, u64);

/// The memory of `root` and of everything it started, commands with a group of their own included.
pub(crate) fn tree_bytes(root: i32, processes: &[Process]) -> u64 {
    let mut tree = vec![root];
    let mut next = 0;
    while let Some(&parent) = tree.get(next) {
        next += 1;
        for &(pid, by, _) in processes {
            if by == parent && !tree.contains(&pid) {
                tree.push(pid);
            }
        }
    }
    processes
        .iter()
        .filter(|(pid, _, _)| tree.contains(pid))
        .map(|(_, _, bytes)| bytes)
        .sum()
}

pub(crate) fn processes() -> Vec<Process> {
    let Ok(entries) = std::fs::read_dir("/proc") else {
        return Vec::new();
    };
    entries
        .filter_map(|entry| {
            let entry = entry.ok()?;
            let pid = entry.file_name().to_str()?.parse().ok()?;
            let stat = std::fs::read_to_string(entry.path().join("stat")).ok()?;
            let parent = stat.rsplit_once(')')?.1.split_whitespace().nth(1)?;
            let pages = std::fs::read_to_string(entry.path().join("statm")).ok()?;
            let mut pages = pages
                .split_whitespace()
                .skip(1)
                .filter_map(|count| count.parse::<u64>().ok());
            let (resident, shared) = (pages.next()?, pages.next()?);
            Some((
                pid,
                parent.parse().ok()?,
                resident.saturating_sub(shared) * 4096,
            ))
        })
        .collect()
}

fn host_memory() -> Vec<HostMemory> {
    let whole = || -> Option<HostMemory> {
        let raw = std::fs::read_to_string("/proc/meminfo").ok()?;
        let of = |name: &str| -> Option<u64> {
            let line = raw.lines().find(|line| line.starts_with(name))?;
            Some(line.split_whitespace().nth(1)?.parse::<u64>().ok()? * 1024)
        };
        let total = of("MemTotal:")?;
        Some(HostMemory {
            used: total.saturating_sub(of("MemAvailable:")?),
            total,
        })
    };
    let own = std::fs::read_to_string("/proc/self/cgroup").unwrap_or_default();
    let caps = own
        .trim()
        .strip_prefix("0::/")
        .map(|group| capped_memory(Path::new("/sys/fs/cgroup"), group))
        .unwrap_or_default();
    whole().into_iter().chain(caps).collect()
}

/// The memory of `group` and of each group above it that has a limit.
fn capped_memory(root: &Path, group: &str) -> Vec<HostMemory> {
    let read = |folder: &Path| -> Option<HostMemory> {
        let text = |file: &str| std::fs::read_to_string(folder.join(file)).ok();
        let total = text("memory.max")?
            .trim()
            .parse()
            .ok()
            .filter(|max| *max > 0)?;
        let cached = text("memory.stat")?
            .lines()
            .find_map(|line| line.strip_prefix("inactive_file ")?.parse::<u64>().ok())
            .unwrap_or(0);
        let used: u64 = text("memory.current")?.trim().parse().ok()?;
        Some(HostMemory {
            used: used.saturating_sub(cached),
            total,
        })
    };
    Path::new(group)
        .ancestors()
        .filter_map(|folder| read(&root.join(folder)))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_command_with_a_group_of_its_own_counts() {
        let all = [(10, 1, 100), (11, 10, 20), (12, 11, 300), (20, 1, 5)];
        assert_eq!(tree_bytes(10, &all), 420);
        assert_eq!(tree_bytes(99, &all), 0);
    }

    #[test]
    fn the_limit_is_the_one_the_person_set() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("memory-limit.json");
        assert_eq!(limit_of(&file), Some(90));
        std::fs::write(&file, r#"{"enabled":true,"percent":80}"#).unwrap();
        assert_eq!(limit_of(&file), Some(80));
        std::fs::write(&file, r#"{"enabled":false,"percent":80}"#).unwrap();
        assert_eq!(limit_of(&file), None);
    }

    fn room(used: u64) -> MemoryRoom {
        let total = 4000 * MB;
        let read = move || vec![HostMemory { used, total }];
        MemoryRoom::new(None, Box::new(read), Duration::ZERO)
    }

    /// How many of 20 turns that come together are let in.
    fn let_in(room: &MemoryRoom) -> usize {
        let keys: Vec<String> = (0..20).map(|n| format!("turn-{n}")).collect();
        let inside = keys
            .iter()
            .filter(|key| room.take(key, 90, 0, false))
            .count();
        for key in &keys {
            room.ended(key);
        }
        inside
    }

    #[test]
    fn turns_that_come_together_leave_room_for_what_they_grow_to() {
        let room = room(0);
        assert_eq!(let_in(&room), 6);
        // Light ones let no more in; a heavy one counts at once.
        for _ in 0..RECENT {
            room.take("light", 90, 0, false);
            room.seen("light", 160 * MB, false);
            room.ended("light");
        }
        assert_eq!(let_in(&room), 6);
        room.take("heavy", 90, 0, false);
        room.seen("heavy", 900 * MB, false);
        room.seen("heavy", 200 * MB, false);
        room.ended("heavy");
        assert_eq!(let_in(&room), 3);
    }

    #[test]
    fn what_already_grew_is_not_kept_twice_nor_for_one_that_asks() {
        let room = room(2800 * MB);
        assert!(room.take("one", 90, 0, false));
        assert!(!room.take("two", 90, 0, false));
        room.seen("one", 500 * MB, false);
        assert!(room.take("two", 90, 0, false));
        room.seen("one", 100 * MB, true);
        room.ended("two");
        assert!(room.take("two", 90, 0, false));
    }

    #[test]
    fn alone_it_waits_only_for_a_computer_over_the_limit() {
        assert!(!room(3500 * MB).take("one", 90, 0, false));
        assert!(room(3500 * MB).take("one", 90, 0, true));
        assert!(!room(3700 * MB).take("one", 90, 0, true));
        let busy = room(3000 * MB);
        assert!(busy.take("one", 90, 0, true));
        assert!(!busy.take("two", 90, 0, true));
    }

    #[test]
    fn a_limit_set_above_its_own_group_counts() {
        let root = tempfile::tempdir().unwrap();
        let group = |name: &str, max: &str, used: u64| {
            let dir = root.path().join(name);
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("memory.max"), max).unwrap();
            std::fs::write(dir.join("memory.current"), used.to_string()).unwrap();
            std::fs::write(dir.join("memory.stat"), "inactive_file 100\n").unwrap();
        };
        group("agents.slice", "8589934592", 7516192868);
        group("agents.slice/one.scope", "max", 1000);
        let caps = capped_memory(root.path(), "agents.slice/one.scope");
        assert_eq!(caps.len(), 1);
        assert_eq!(caps[0].used, 7516192768);

        // A roomy computer, emptier by share than its agents' own limit, does not hide that limit.
        let read = || {
            let level = |used, total| HostMemory {
                used: used * MB,
                total: total * MB,
            };
            vec![level(3000, 8000), level(100, 4000)]
        };
        let room = MemoryRoom::new(None, Box::new(read), Duration::ZERO);
        assert_eq!(let_in(&room), 6);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn this_computer_can_be_read() {
        let levels = host_memory();
        assert!(levels[0].used > 0 && levels[0].used < levels[0].total);
        assert!(tree_bytes(std::process::id() as i32, &processes()) > MB);
    }
}
