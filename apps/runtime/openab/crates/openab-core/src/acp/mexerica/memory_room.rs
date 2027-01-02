//! Mexerica (MEP-2978): how many conversations work at once follows the memory left on the computer.
//! A start that would take the host over the limit its person set (`memory-limit.json`) waits for
//! room instead of pushing what already works out of memory. Linux only; elsewhere the host itself
//! refuses new conversations above the limit, as before.
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

/// Names the host's `memory-limit.json`; unset, as on a server, nothing is held back.
const LIMIT_FILE: &str = "MEXERICA_MEMORY_LIMIT_FILE";
const DEFAULT_LIMIT: u64 = 90;
const MB: u64 = 1024 * 1024;
/// What a conversation is taken to need: the average of those open, within these bounds.
const LEAST: u64 = 150 * MB;
const MOST: u64 = 1024 * MB;
const UNKNOWN: u64 = 300 * MB;
/// How long an agent that just started takes to show in the host's own numbers.
const SETTLES: Duration = Duration::from_secs(20);

#[derive(Clone, Copy, Debug)]
pub(crate) struct HostMemory {
    pub used: u64,
    pub total: u64,
}

type Read = Box<dyn Fn() -> Option<HostMemory> + Send + Sync>;

pub(crate) struct MemoryRoom {
    limit_file: Option<PathBuf>,
    read: Read,
    /// One start decides at a time; the starts that do not show in the numbers yet.
    pub(crate) starting: tokio::sync::Mutex<Vec<(Instant, u64)>>,
    /// How long a start waits here before its message goes back to the queue.
    pub(crate) patience: Duration,
}

impl MemoryRoom {
    pub(crate) fn from_env() -> Self {
        Self::new(
            std::env::var_os(LIMIT_FILE).map(PathBuf::from),
            Box::new(host_memory),
            Duration::from_secs(45),
        )
    }

    pub(crate) fn new(limit_file: Option<PathBuf>, read: Read, patience: Duration) -> Self {
        Self {
            limit_file,
            read,
            starting: tokio::sync::Mutex::new(Vec::new()),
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

    /// Whether one more conversation fits beside those open and those still starting; if so, its
    /// place is taken. With none of either, waiting would free nothing of ours: it only waits while
    /// the computer is already over the limit.
    pub(crate) fn take(
        &self,
        starting: &mut Vec<(Instant, u64)>,
        limit: u64,
        open: &[i32],
        processes: &[(i32, u64)],
    ) -> bool {
        starting.retain(|(since, _)| since.elapsed() < SETTLES);
        let need = need_of(open, processes);
        let coming: u64 = starting.iter().map(|(_, bytes)| bytes).sum();
        let alone = open.is_empty() && starting.is_empty();
        let wanted = if alone { 0 } else { coming + need };
        let fits = (self.read)()
            .filter(|host| host.total > 0)
            .is_none_or(|host| host.used + wanted <= host.total / 100 * limit);
        if fits {
            starting.push((Instant::now(), need));
        }
        fits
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

/// The average memory of the agents open now, each with everything in its process group.
pub(crate) fn need_of(groups: &[i32], processes: &[(i32, u64)]) -> u64 {
    let sizes: Vec<u64> = groups
        .iter()
        .map(|group| {
            processes
                .iter()
                .filter(|(of, _)| of == group)
                .map(|(_, bytes)| bytes)
                .sum()
        })
        .filter(|bytes| *bytes > 0)
        .collect();
    if sizes.is_empty() {
        return UNKNOWN;
    }
    (sizes.iter().sum::<u64>() / sizes.len() as u64).clamp(LEAST, MOST)
}

/// Every process as its group and its resident memory.
pub(crate) fn processes() -> Vec<(i32, u64)> {
    let Ok(entries) = std::fs::read_dir("/proc") else {
        return Vec::new();
    };
    entries
        .filter_map(|entry| {
            let stat = std::fs::read_to_string(entry.ok()?.path().join("stat")).ok()?;
            let fields: Vec<&str> = stat.rsplit_once(')')?.1.split_whitespace().collect();
            Some((
                fields.get(2)?.parse().ok()?,
                fields.get(21)?.parse::<u64>().ok()? * 4096,
            ))
        })
        .collect()
}

fn host_memory() -> Option<HostMemory> {
    let raw = std::fs::read_to_string("/proc/meminfo").ok()?;
    let of = |name: &str| -> Option<u64> {
        let line = raw.lines().find(|line| line.starts_with(name))?;
        Some(line.split_whitespace().nth(1)?.parse::<u64>().ok()? * 1024)
    };
    let total = of("MemTotal:")?;
    let host = HostMemory {
        used: total.saturating_sub(of("MemAvailable:")?),
        total,
    };
    // A cloud computer caps its agents, in this group or one above it: the fullest counts.
    let own = std::fs::read_to_string("/proc/self/cgroup").unwrap_or_default();
    let caps = own
        .trim()
        .strip_prefix("0::/")
        .map(|group| capped_memory(Path::new("/sys/fs/cgroup"), group))
        .unwrap_or_default();
    Some(caps.into_iter().fold(host, fuller))
}

fn fuller(a: HostMemory, b: HostMemory) -> HostMemory {
    let share = |of: HostMemory, whole: HostMemory| u128::from(of.used) * u128::from(whole.total);
    if share(b, a) > share(a, b) {
        b
    } else {
        a
    }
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
    fn what_a_conversation_needs_follows_those_open() {
        let open = [(10, 100 * MB), (10, 500 * MB), (20, 200 * MB), (30, 9 * MB)];
        assert_eq!(need_of(&[10, 20], &open), 400 * MB);
        assert_eq!(need_of(&[30], &open), LEAST);
        assert_eq!(need_of(&[], &open), UNKNOWN);
        assert_eq!(need_of(&[99], &open), UNKNOWN);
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
        let read = move || Some(HostMemory { used, total });
        MemoryRoom::new(None, Box::new(read), Duration::ZERO)
    }

    #[test]
    fn those_that_start_together_count_even_with_none_open() {
        let room = room(2000 * MB);
        let mut starting = Vec::new();
        for _ in 0..5 {
            assert!(room.take(&mut starting, 90, &[], &[]));
        }
        assert!(!room.take(&mut starting, 90, &[], &[]));
        assert_eq!(starting.len(), 5);
    }

    #[test]
    fn alone_it_waits_only_for_a_computer_over_the_limit() {
        assert!(room(3500 * MB).take(&mut Vec::new(), 90, &[], &[]));
        assert!(!room(3700 * MB).take(&mut Vec::new(), 90, &[], &[]));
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
        // Products of sizes like these do not fit in 64 bits.
        let host = HostMemory {
            used: 12 << 30,
            total: 16 << 30,
        };
        assert_eq!(fuller(host, caps[0]).used, 7516192768);
        assert_eq!(fuller(caps[0], host).used, 7516192768);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn this_computer_can_be_read() {
        let host = host_memory().unwrap();
        assert!(host.used > 0 && host.used < host.total);
        assert!(processes().iter().any(|(_, bytes)| *bytes > MB));
    }
}
