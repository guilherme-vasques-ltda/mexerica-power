#![cfg(unix)]

use std::fs::{self, File, FileTimes};
use std::os::unix::fs::{symlink, PermissionsExt};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, UNIX_EPOCH};

struct Home(PathBuf);

impl Home {
    fn new() -> Self {
        let home = std::env::temp_dir().join(format!("mexerica-paths-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&home).unwrap();
        Self(fs::canonicalize(home).unwrap())
    }

    fn cli(&self) -> Command {
        let mut command = Command::new(env!("CARGO_BIN_EXE_nuphos"));
        command.env_clear().env("HOME", &self.0).env("PATH", self.0.join("bin"));
        command
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn sentinel(path: &Path, data: &str) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, data).unwrap();
    File::options()
        .write(true)
        .open(path)
        .unwrap()
        .set_times(
            FileTimes::new()
                .set_accessed(UNIX_EPOCH + Duration::from_secs(1))
                .set_modified(UNIX_EPOCH + Duration::from_secs(1)),
        )
        .unwrap();
}

fn untouched(path: &Path, data: &str) {
    assert_eq!(fs::metadata(path).unwrap().accessed().unwrap(), UNIX_EPOCH + Duration::from_secs(1));
    assert_eq!(fs::read_to_string(path).unwrap(), data);
}

#[test]
fn cli_refuses_official_sign_in_and_sidecar_destinations_without_reading() {
    let home = Home::new();
    let official = home.0.join(".config/nuphos");
    let alias = home.0.join("config-alias");
    let dangling = home.0.join("dangling");
    let parent_alias = home.0.join("parent-alias");
    let custom = home.0.join("custom");
    let config = official.join("cli.yaml");
    let api = official.join("cli.api-url");
    sentinel(&config, "official sign-in fixture");
    sentinel(&api, "official endpoint fixture");
    symlink(&official, &alias).unwrap();
    symlink(official.join("absent"), &dangling).unwrap();
    fs::create_dir(official.join("nested")).unwrap();
    symlink(official.join("nested"), home.0.join("pivot")).unwrap();
    symlink("pivot/..", &parent_alias).unwrap();
    for root in [&official, &alias, &dangling, &parent_alias] {
        let output =
            home.cli().env("NUPHOS_CLI_CONFIG", root.join("cli.yaml")).args(["auth", "status"]).output().unwrap();
        assert!(!output.status.success());
        assert!(String::from_utf8_lossy(&output.stderr)
            .contains("NUPHOS_CLI_CONFIG must not point into a Nuphos installation"));
    }
    fs::create_dir(&custom).unwrap();
    symlink(&api, custom.join("cli.api-url")).unwrap();
    let output =
        home.cli().env("NUPHOS_CLI_CONFIG", custom.join("cli.yaml")).args(["auth", "status"]).output().unwrap();
    assert!(!output.status.success());
    assert!(
        String::from_utf8_lossy(&output.stderr).contains("NUPHOS_CLI_CONFIG must not point into a Nuphos installation")
    );
    assert!(!official.join("absent").exists());
    untouched(&config, "official sign-in fixture");
    untouched(&api, "official endpoint fixture");
    fs::remove_file(custom.join("cli.api-url")).unwrap();
    fs::write(custom.join("cli.yaml"), "token: fixture\nuser: custom-fixture\napi: https://custom.example.test\n")
        .unwrap();
    let output =
        home.cli().env("NUPHOS_CLI_CONFIG", custom.join("cli.yaml")).args(["auth", "status"]).output().unwrap();
    assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
    assert!(String::from_utf8_lossy(&output.stdout).contains("custom-fixture"));
}

#[test]
#[cfg(target_os = "linux")]
fn cli_refuses_packaged_linux_profile_under_default_and_xdg_config() {
    let home = Home::new();
    let xdg = home.0.join("xdg");
    for base in [home.0.join(".config"), xdg.clone()] {
        let official = base.join("Nuphos");
        let config = official.join("cli.yaml");
        let alias = base.join("alias");
        let missing = official.join("not-installed");
        sentinel(&config, "official sign-in fixture");
        symlink(&official, &alias).unwrap();

        let run = |dir: &Path| {
            let mut cli = home.cli();
            if base == xdg {
                cli.env("XDG_CONFIG_HOME", &xdg);
            }
            cli.env("NUPHOS_CLI_CONFIG", dir.join("cli.yaml")).args(["auth", "status"]).output().unwrap()
        };
        for dir in [&official, &alias, &missing, &alias.join("not-installed")] {
            let output = run(dir);
            assert!(!output.status.success());
            assert!(String::from_utf8_lossy(&output.stderr)
                .contains("NUPHOS_CLI_CONFIG must not point into a Nuphos installation"));
        }
        untouched(&config, "official sign-in fixture");
        assert!(!missing.exists());
        for dir in [&base, &base.join("Nuphos-neighbor")] {
            sentinel(&dir.join("cli.yaml"), "token: fixture\nuser: custom-fixture\napi: https://custom.example.test\n");
            let output = run(dir);
            assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
            assert!(String::from_utf8_lossy(&output.stdout).contains("custom-fixture"));
        }
    }
}

#[test]
fn agent_rejects_official_data_and_runtime_before_starting_a_host() {
    let home = Home::new();
    let official = home.0.join(".local/share/nuphos");
    let alias = home.0.join("data-alias");
    let cred = official.join("agent/device-credential.json");
    let host = official.join("runtime/host.mjs");
    sentinel(&cred, "official credential fixture");
    sentinel(&host, "official runtime fixture");
    symlink(&official, &alias).unwrap();
    let custom = home.0.join("custom-bundle");
    let own_agent = home.0.join("custom-agent");
    let marker = home.0.join("node-called");
    let bin = home.0.join("bin");
    fs::create_dir(&bin).unwrap();
    fs::create_dir(&custom).unwrap();
    fs::write(custom.join("host.mjs"), "custom bundle fixture").unwrap();
    fs::write(bin.join("node"), "#!/bin/sh\n: > \"$CHECK_MARKER\"\nif [ \"$1\" = --version ]; then printf 'v22.0.0\\n'; else printf '%s|%s' \"$1\" \"$NUPHOS_AGENT_HOME\"; fi\n").unwrap();
    fs::set_permissions(bin.join("node"), fs::Permissions::from_mode(0o700)).unwrap();
    let run = |agent_home: &Path, runtime: &Path| {
        home.cli()
            .env("NUPHOS_AGENT_HOME", agent_home)
            .env("NUPHOS_LOCAL_RUNTIME_DIR", runtime)
            .env("CHECK_MARKER", &marker)
            .args(["agent", "--join", "synthetic-join"])
            .output()
            .unwrap()
    };

    for root in [&official, &alias] {
        let output = run(&root.join("agent"), &custom);
        assert!(!output.status.success());
        assert!(String::from_utf8_lossy(&output.stderr)
            .contains("NUPHOS_AGENT_HOME must not point into a Nuphos installation"));
        let output = run(&own_agent, &root.join("runtime/not-installed"));
        assert!(!output.status.success());
        assert!(String::from_utf8_lossy(&output.stderr)
            .contains("NUPHOS_LOCAL_RUNTIME_DIR must not point into a Nuphos installation"));
    }
    let link_root = home.0.join("bundle-with-leaf-link");
    fs::create_dir(&link_root).unwrap();
    symlink(&host, link_root.join("host.mjs")).unwrap();
    let output = run(&own_agent, &link_root);
    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stderr)
        .contains("NUPHOS_LOCAL_RUNTIME_DIR must not point into a Nuphos installation"));
    assert!(!marker.exists());
    untouched(&cred, "official credential fixture");
    untouched(&host, "official runtime fixture");
    let output = run(&own_agent, &custom);
    assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
    assert_eq!(
        String::from_utf8_lossy(&output.stdout),
        format!("{}|{}", custom.join("host.mjs").display(), own_agent.display())
    );
}
