use std::path::PathBuf;
use std::sync::LazyLock;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Identity {
    pub profile_name: String,
    pub disk_slug: String,
    pub credential_service_prefix: String,
}

pub static IDENTITY: LazyLock<Identity> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../apps/backend/src/mexerica/identity.json")).expect("valid product identity")
});

pub fn credential_service(suffix: &str) -> String {
    format!("{}.{suffix}", IDENTITY.credential_service_prefix)
}

fn absolute_env(key: &str) -> Option<PathBuf> {
    std::env::var_os(key).map(PathBuf::from).filter(|value| value.is_absolute())
}

fn system_home() -> PathBuf {
    std::env::home_dir().filter(|value| value.is_absolute()).expect("an absolute system home directory")
}

fn resolve_config_root(windows: bool, base: Option<PathBuf>, home: impl FnOnce() -> PathBuf) -> PathBuf {
    if windows {
        return base
            .unwrap_or_else(|| home().join("AppData").join("Roaming"))
            .join(&IDENTITY.profile_name)
            .join("config");
    }
    base.unwrap_or_else(|| home().join(".config")).join(&IDENTITY.disk_slug)
}

pub fn config_root() -> PathBuf {
    let windows = cfg!(windows);
    let base = absolute_env(if windows { "APPDATA" } else { "XDG_CONFIG_HOME" });
    resolve_config_root(windows, base, system_home)
}

pub fn data_root() -> PathBuf {
    if cfg!(windows) {
        return absolute_env("LOCALAPPDATA")
            .unwrap_or_else(|| system_home().join("AppData").join("Local"))
            .join(&IDENTITY.profile_name);
    }
    absolute_env("XDG_DATA_HOME")
        .unwrap_or_else(|| system_home().join(".local").join("share"))
        .join(&IDENTITY.disk_slug)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn config_uses_windows_roaming_without_home() {
        let roaming = PathBuf::from(r"C:\Users\Example\AppData\Roaming");
        let root = resolve_config_root(true, Some(roaming.clone()), || panic!("must not need HOME"));
        assert_eq!(root, roaming.join("Mexerica").join("config"));
    }

    #[test]
    fn config_uses_xdg_or_user_home() {
        let xdg = PathBuf::from("/profile/config");
        assert_eq!(
            resolve_config_root(false, Some(xdg.clone()), || panic!("must not need HOME")),
            xdg.join("mexerica")
        );
        assert_eq!(
            resolve_config_root(false, None, || PathBuf::from("/profile")),
            PathBuf::from("/profile/.config/mexerica")
        );
    }
}
