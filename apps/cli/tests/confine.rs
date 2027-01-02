//! A program held to its folders opens nothing outside them, whatever path leads there.
#![cfg(target_os = "linux")]

use std::os::unix::fs::symlink;
use std::path::Path;
use std::process::Command;

fn held(folder: &Path, script: &str) -> bool {
    Command::new(env!("CARGO_BIN_EXE_mexerica"))
        .arg("confine")
        .arg("--write")
        .arg(folder)
        .args(["--", "/bin/sh", "-c", script])
        .current_dir(folder)
        .output()
        .unwrap()
        .status
        .success()
}

#[test]
fn a_held_program_stays_in_its_folder() {
    let root = tempfile::tempdir().unwrap();
    let (own, other) = (root.path().join("own"), root.path().join("other"));
    for dir in [&own, &other] {
        std::fs::create_dir(dir).unwrap();
        std::fs::write(dir.join("file"), "kept").unwrap();
    }
    symlink(&other, own.join("link")).unwrap();

    assert!(held(&own, "cat file && echo new > made && mv made moved && rm moved && cat /etc/passwd > /dev/null"));
    for path in ["../other", "link", other.to_str().unwrap()] {
        for script in [
            format!("cat {path}/file"),
            format!("ls {path}"),
            format!("echo changed > {path}/file"),
            format!("echo new > {path}/made"),
            format!("rm {path}/file"),
            format!("ln {path}/file taken"),
            format!("mv file {path}/file"),
            format!("/bin/sh -c 'cat {path}/file'"),
        ] {
            assert!(!held(&own, &script), "{script}");
        }
    }
    assert_eq!(std::fs::read_to_string(other.join("file")).unwrap(), "kept");
    assert_eq!(std::fs::read_to_string(own.join("file")).unwrap(), "kept");
}

#[test]
fn a_held_program_reads_no_other_program_s_environment() {
    let root = tempfile::tempdir().unwrap();
    let mut other = Command::new("/bin/sleep").arg("30").env("KEPT", "secret").spawn().unwrap();
    let read = held(root.path(), &format!("cat /proc/{}/environ", other.id()));
    other.kill().unwrap();
    other.wait().unwrap();

    assert!(!read);
}

#[test]
fn it_does_not_start_without_every_folder() {
    let root = tempfile::tempdir().unwrap();

    for folder in [".", "/no/such/folder"] {
        let started = Command::new(env!("CARGO_BIN_EXE_mexerica"))
            .args(["confine", "--write", folder, "--", "/bin/true"])
            .current_dir(root.path())
            .output()
            .unwrap();
        assert!(!started.status.success(), "{folder}");
    }
}
