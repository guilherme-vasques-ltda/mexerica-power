// Copyright 2026 Guilherme Vasques Ltda. Licensed under the Apache License, Version 2.0.
#![cfg(all(
    target_os = "linux",
    any(target_arch = "x86_64", target_arch = "aarch64")
))]

use std::io::{Read, Write};
use std::os::fd::AsRawFd;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};

#[repr(C)]
struct Poll {
    fd: i32,
    events: i16,
    returned: i16,
}

extern "C" {
    fn poll(fds: *mut Poll, count: usize, timeout_ms: i32) -> i32;
}

struct Worker {
    child: Child,
    input: ChildStdin,
    output: ChildStdout,
}

impl Worker {
    fn start() -> Self {
        let mut child = Command::new(env!("CARGO_BIN_EXE_mexerica-batch-read-pilot"))
            .arg(std::process::id().to_string())
            .env_clear()
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let input = child.stdin.take().unwrap();
        let output = child.stdout.take().unwrap();
        let mut worker = Self {
            child,
            input,
            output,
        };
        assert_eq!(worker.read(), [0, 0, 0, 0]);
        let status =
            std::fs::read_to_string(format!("/proc/{}/status", worker.child.id())).unwrap();
        assert!(status.lines().any(|s| s == "NoNewPrivs:\t1"));
        assert!(status.lines().any(|s| s == "Seccomp:\t2"));
        let limits =
            std::fs::read_to_string(format!("/proc/{}/limits", worker.child.id())).unwrap();
        let address = limits
            .lines()
            .find_map(|line| line.strip_prefix("Max address space"))
            .unwrap();
        assert_eq!(
            address.split_whitespace().take(2).collect::<Vec<_>>(),
            ["64000000", "64000000"]
        );
        assert_eq!(
            std::fs::read_dir(format!("/proc/{}/fd", worker.child.id()))
                .unwrap()
                .count(),
            2
        );
        worker
    }

    fn read(&mut self) -> [u8; 4] {
        self.wait_output();
        let mut frame = [0; 4];
        assert_eq!(self.output.read(&mut frame).unwrap(), 4);
        frame
    }

    fn wait_output(&self) {
        let mut fd = Poll {
            fd: self.output.as_raw_fd(),
            events: 1,
            returned: 0,
        };
        assert_eq!(unsafe { poll(&mut fd, 1, 2000) }, 1);
    }

    fn write(&mut self, frame: [u8; 4]) {
        self.input.write_all(&frame).unwrap();
    }

    fn expect_closed(&mut self, success: bool) {
        self.wait_output();
        assert_eq!(self.output.read(&mut [0]).unwrap(), 0);
        assert_eq!(self.child.wait().unwrap().success(), success);
    }
}

impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct Scope {
    team: u8,
    actor: u8,
    session: u8,
    turn: u8,
}

const SCOPE: Scope = Scope {
    team: 1,
    actor: 2,
    session: 3,
    turn: 4,
};

enum Query {
    Count(Scope, u8),
    Unlisted,
}

fn fixture_read(current: Scope, query: &Query) -> [u8; 4] {
    match query {
        Query::Count(scope, index) if *scope == current && *index < 15 => {
            let category = if index % 2 == 0 { 2 } else { 3 };
            [3, category, 10, 0]
        }
        _ => [4, 0, 0, 0],
    }
}

#[test]
fn aggregates_fifteen_scoped_fixture_reads_without_outputting_intermediates() {
    let plan = (0..15)
        .map(|index| Query::Count(SCOPE, index))
        .collect::<Vec<_>>();
    let mut worker = Worker::start();
    worker.write([15, 2, 0, 0]);
    for n in 0..15 {
        assert_eq!(worker.read(), [1, n, 0, 0]);
        worker.write(fixture_read(SCOPE, &plan[n as usize]));
    }
    assert_eq!(worker.read(), [2, 0, 80, 0]);
    worker.expect_closed(true);
}

#[test]
fn denial_stops_without_running_the_rest_or_returning_a_partial_summary() {
    for (current, query) in [
        (Scope { team: 9, ..SCOPE }, Query::Count(SCOPE, 1)),
        (Scope { actor: 9, ..SCOPE }, Query::Count(SCOPE, 1)),
        (
            Scope {
                session: 9,
                ..SCOPE
            },
            Query::Count(SCOPE, 1),
        ),
        (Scope { turn: 9, ..SCOPE }, Query::Count(SCOPE, 1)),
        (SCOPE, Query::Unlisted),
    ] {
        let mut worker = Worker::start();
        worker.write([3, 2, 0, 0]);
        assert_eq!(worker.read(), [1, 0, 0, 0]);
        worker.write(fixture_read(SCOPE, &Query::Count(SCOPE, 0)));
        assert_eq!(worker.read(), [1, 1, 0, 0]);
        assert_eq!(fixture_read(current, &query), [4, 0, 0, 0]);
        worker.write(fixture_read(current, &query));
        worker.expect_closed(false);
    }
}

#[test]
fn refuses_oversized_plan_or_projection_before_continuing() {
    let mut worker = Worker::start();
    worker.write([31, 2, 0, 0]);
    worker.expect_closed(false);

    let mut worker = Worker::start();
    worker.write([1, 2, 0, 0]);
    assert_eq!(worker.read(), [1, 0, 0, 0]);
    worker.write([3, 2, 233, 3]);
    worker.expect_closed(false);
}

#[test]
fn refuses_a_missing_parent_binding_or_an_inherited_environment() {
    for (parent, inherited) in [(1, false), (std::process::id(), true)] {
        let mut command = Command::new(env!("CARGO_BIN_EXE_mexerica-batch-read-pilot"));
        command.arg(parent.to_string()).env_clear();
        if inherited {
            command.env("PILOT_FIXTURE", "fictitious");
        }
        let result = command.output().unwrap();
        assert!(!result.status.success());
        assert!(result.stdout.is_empty());
        assert!(result.stderr.is_empty());
    }
}

#[test]
fn supervisor_can_cancel_a_worker_waiting_for_a_read() {
    let mut worker = Worker::start();
    worker.write([2, 2, 0, 0]);
    assert_eq!(worker.read(), [1, 0, 0, 0]);
    worker.child.kill().unwrap();
    worker.expect_closed(false);
}
