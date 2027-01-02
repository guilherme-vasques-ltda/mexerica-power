//! Runs a program that can open only the folders it is given, whatever path it asks for. The kernel
//! decides at each open (Landlock), so a link is judged by the file it leads to, even one changed a
//! moment before. What the program starts is held the same way, and nothing takes it back.
use std::ffi::OsString;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

use anyhow::{ensure, Context, Result};
use landlock::{
    Access, AccessFs, CompatLevel, Compatible, PathBeneath, PathFd, Ruleset, RulesetAttr, RulesetCreatedAttr, ABI,
};

/// The first version that also decides who may empty a file.
const KERNEL: ABI = ABI::V3;
/// The system's own folders, where no person's files are.
const SYSTEM: [&str; 9] = ["/usr", "/bin", "/sbin", "/lib", "/lib64", "/etc", "/opt", "/proc", "/run/systemd/resolve"];
const DEVICES: [&str; 6] = ["/dev/null", "/dev/zero", "/dev/full", "/dev/random", "/dev/urandom", "/dev/tty"];

#[derive(clap::Args)]
pub struct Confine {
    /// A folder it may read and change.
    #[arg(long = "write")]
    write: Vec<PathBuf>,
    /// A folder it may only read.
    #[arg(long = "read")]
    read: Vec<PathBuf>,
    #[arg(last = true, required = true)]
    command: Vec<OsString>,
}

/// Replaces this process with the program. Returns only when it could not be held or started.
pub fn run(args: &Confine) -> Result<i32> {
    hold(&args.write, &args.read)?;
    let error = Command::new(&args.command[0]).args(&args.command[1..]).exec();
    Err(error).context("could not start the program")
}

fn hold(write: &[PathBuf], read: &[PathBuf]) -> Result<()> {
    let all = AccessFs::from_all(KERNEL);
    let reads = AccessFs::from_read(KERNEL);
    let mut rules = Ruleset::default()
        .set_compatibility(CompatLevel::HardRequirement)
        .handle_access(all)
        .context("this computer's Linux cannot keep an Agent in its folder")?
        .create()?
        .set_compatibility(CompatLevel::BestEffort);
    for path in SYSTEM.iter().map(Path::new).filter(|path| path.exists()) {
        rules = rules.add_rule(PathBeneath::new(PathFd::new(path)?, reads))?;
    }
    for path in DEVICES.iter().filter(|path| Path::new(path).exists()) {
        rules = rules.add_rule(PathBeneath::new(PathFd::new(path)?, AccessFs::ReadFile | AccessFs::WriteFile))?;
    }
    for (paths, access) in [(read, reads), (write, all)] {
        for path in paths {
            ensure!(path.is_absolute(), "a folder must be a full path");
            let folder = PathFd::new(path).with_context(|| format!("could not open {}", path.display()))?;
            rules = rules.add_rule(PathBeneath::new(folder, access))?;
        }
    }
    rules.restrict_self()?;
    Ok(())
}
