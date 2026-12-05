use std::fs;
use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};

use anyhow::{bail, Result};

fn windows_ordinary(path: &str) -> String {
    if path
        .get(..8)
        .is_some_and(|prefix| prefix.eq_ignore_ascii_case(r"\\?\UNC\"))
    {
        return format!(r"\\{}", &path[8..]);
    }
    path.strip_prefix(r"\\?\").unwrap_or(path).to_owned()
}

fn windows_key(path: &str) -> String {
    windows_ordinary(&path.replace('/', r"\"))
        .split('\\')
        .map(|part| part.trim_end_matches([' ', '.']).to_lowercase())
        .collect::<Vec<_>>()
        .join("/")
}

fn within(candidate: &Path, root: &Path, windows: bool) -> bool {
    if windows || cfg!(target_os = "macos") {
        let key = |value: &Path| {
            let value = value.to_string_lossy();
            if windows {
                windows_key(&value)
            } else {
                value.to_lowercase()
            }
        };
        let candidate = key(candidate);
        let root = key(root);
        return candidate == root
            || candidate
                .strip_prefix(&root)
                .is_some_and(|rest| rest.starts_with('/'));
    }
    candidate.starts_with(root)
}

fn official_roots() -> Vec<PathBuf> {
    let home = std::env::home_dir().filter(|path| path.is_absolute());
    let mut roots = Vec::new();
    let mut add = |base: Option<PathBuf>, names: &[&str]| {
        if let Some(base) = base {
            roots.extend(names.iter().map(|name| base.join(name)));
        }
    };
    let env = |name| {
        std::env::var_os(name)
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
    };
    add(
        home.clone(),
        &[
            ".nuphos",
            ".config/nuphos",
            ".local/share/nuphos",
            ".cache/nuphos",
        ],
    );
    if cfg!(windows) {
        add(
            home,
            &[
                "AppData/Roaming/Nuphos",
                "AppData/Roaming/k8s-gui",
                "AppData/Local/Nuphos",
                "AppData/Local/Programs/Nuphos",
            ],
        );
        add(env("APPDATA"), &["Nuphos", "k8s-gui"]);
        add(env("LOCALAPPDATA"), &["Nuphos", "Programs/Nuphos"]);
        add(env("ProgramFiles"), &["Nuphos"]);
        add(env("ProgramFiles(x86)"), &["Nuphos"]);
    } else {
        add(home.clone(), &[".config/Nuphos", ".config/k8s-gui"]);
        add(env("XDG_CONFIG_HOME"), &["Nuphos", "nuphos", "k8s-gui"]);
        add(env("XDG_DATA_HOME"), &["nuphos"]);
        add(env("XDG_CACHE_HOME"), &["nuphos"]);
        if cfg!(target_os = "macos") {
            add(
                home,
                &[
                    "Library/Application Support/Nuphos",
                    "Library/Application Support/k8s-gui",
                    "Applications/Nuphos.app",
                ],
            );
            roots.push(PathBuf::from("/Applications/Nuphos.app"));
        } else {
            roots.extend(["/opt/Nuphos", "/opt/nuphos"].map(PathBuf::from));
        }
    }
    roots
}

fn absolute(path: &Path) -> Result<PathBuf> {
    let path = unnormalized(path)?;
    let mut result = PathBuf::new();
    for component in path.components() {
        match component {
            Component::ParentDir => {
                result.pop();
            }
            Component::CurDir => {}
            _ => result.push(component.as_os_str()),
        }
    }
    Ok(result)
}

fn unnormalized(path: &Path) -> Result<PathBuf> {
    let path = ordinary(path.to_path_buf())?;
    if path.is_absolute() {
        return Ok(path);
    }
    if path.has_root() {
        return Ok(std::path::absolute(path)?);
    }
    Ok(std::env::current_dir()?.join(path))
}

fn ordinary(path: PathBuf) -> Result<PathBuf> {
    if cfg!(windows) {
        if let Some(Component::Prefix(prefix)) = path.components().next() {
            use std::path::Prefix;
            match prefix.kind() {
                Prefix::VerbatimDisk(_) | Prefix::VerbatimUNC(..) => {
                    return Ok(PathBuf::from(windows_ordinary(&path.to_string_lossy())));
                }
                Prefix::Verbatim(_) | Prefix::DeviceNS(_) => {
                    bail!("cannot verify a Windows device path")
                }
                _ => {}
            }
        }
    }
    Ok(path)
}

fn physical(path: &Path, check: impl Fn(&Path) -> Result<()>) -> Result<PathBuf> {
    let mut target = unnormalized(path)?;
    for _ in 0..=40 {
        check(&absolute(&target)?)?;
        let mut at = PathBuf::new();
        let mut parts = target.components();
        let mut redirected = None;
        while let Some(part) = parts.next() {
            if part == Component::ParentDir {
                at.pop();
                check(&at)?;
                continue;
            }
            if part == Component::CurDir {
                continue;
            }
            let next = at.join(part.as_os_str());
            if !matches!(part, Component::Normal(_)) {
                at = next;
                continue;
            }
            check(&next)?;
            let meta = match fs::symlink_metadata(&next) {
                Ok(meta) => meta,
                Err(err) if err.kind() == ErrorKind::NotFound => {
                    if parts.clone().any(|part| part == Component::ParentDir) {
                        bail!("cannot traverse a missing directory");
                    }
                    let missing = if parts.as_path().as_os_str().is_empty() {
                        next
                    } else {
                        next.join(parts.as_path())
                    };
                    check(&missing)?;
                    return Ok(missing);
                }
                Err(err) => return Err(err.into()),
            };
            #[cfg(windows)]
            let reparse = {
                use std::os::windows::fs::MetadataExt;
                meta.file_attributes() & 0x400 != 0
            };
            #[cfg(not(windows))]
            let reparse = false;
            let link = if meta.is_symlink() {
                Some(fs::read_link(&next)?)
            } else if reparse {
                fs::read_link(&next).ok()
            } else {
                None
            };
            if let Some(link) = link {
                redirected = Some(at.join(ordinary(link)?).join(parts.as_path()));
                break;
            }
            at = if cfg!(windows) {
                ordinary(fs::canonicalize(next)?)?
            } else {
                next
            };
            check(&at)?;
        }
        match redirected {
            Some(path) => target = path,
            None => return Ok(at),
        }
    }
    bail!("too many links in the path")
}

pub fn mexerica_path(path: &Path, setting: &str) -> Result<PathBuf> {
    let roots = official_roots()
        .into_iter()
        .map(|root| absolute(&root))
        .collect::<Result<Vec<_>>>()?;
    let reject = || anyhow::anyhow!("{setting} must not point into a Nuphos installation");
    let resolved = physical(path, |at| {
        if roots.iter().any(|root| within(at, root, cfg!(windows))) {
            return Err(reject());
        }
        Ok(())
    })?;
    if roots
        .iter()
        .filter_map(|root| physical(root, |_| Ok(())).ok())
        .any(|root| within(&resolved, &root, cfg!(windows)))
    {
        return Err(reject());
    }
    Ok(resolved)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn official_windows_roots_match_case_prefix_and_path_boundaries() {
        let root = Path::new(r"C:\Users\Example\AppData\Roaming\Nuphos");
        for candidate in [
            r"c:\users\EXAMPLE\AppData\Roaming\NUPHOS",
            r"\\?\C:\users\example\AppData\Roaming\Nuphos. \config\cli.yaml",
        ] {
            assert!(within(Path::new(candidate), root, true));
        }
        assert!(!within(
            Path::new(r"C:\Users\Example\AppData\Roaming\Nuphos-other\cli.yaml"),
            root,
            true
        ));
        assert!(within(
            Path::new(r"\\?\UNC\Server\Share\NUPHOS\agent"),
            Path::new(r"\\server\share\nuphos"),
            true
        ));
    }
}
