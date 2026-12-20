// Copyright 2026 Guilherme Vasques Ltda. Licensed under the Apache License, Version 2.0.
use std::ffi::{c_int, c_long, c_ulong, c_ushort, c_void};

#[cfg(target_arch = "x86_64")]
const ABI: [u32; 5] = [0xc000_003e, 0, 1, 60, 231];
#[cfg(target_arch = "aarch64")]
const ABI: [u32; 5] = [0xc000_00b7, 63, 64, 93, 94];

const LOAD_WORD: u16 = 0x20;
const JUMP_EQUAL: u16 = 0x15;
const RETURN: u16 = 0x06;
const KILL_PROCESS: u32 = 0x8000_0000;
const ALLOW: u32 = 0x7fff_0000;
const MAX_CALLS: u8 = 30;
const MAX_ITEMS: u16 = 1000;

#[repr(C)]
struct Limit {
    soft: c_ulong,
    hard: c_ulong,
}

#[repr(C)]
struct Rule {
    code: u16,
    yes: u8,
    no: u8,
    value: u32,
}

#[repr(C)]
struct Program {
    len: c_ushort,
    rules: *const Rule,
}

extern "C" {
    fn syscall(number: c_long, ...) -> c_long;
    fn getppid() -> c_int;
    fn prctl(option: c_int, ...) -> c_int;
    fn setrlimit(resource: c_int, cap: *const Limit) -> c_int;
    fn read(fd: c_int, target: *mut c_void, count: usize) -> isize;
    fn write(fd: c_int, source: *const c_void, count: usize) -> isize;
    fn _exit(code: c_int) -> !;
}

const fn rule(code: u16, yes: u8, no: u8, value: u32) -> Rule {
    Rule {
        code,
        yes,
        no,
        value,
    }
}

const fn ret(value: u32) -> Rule {
    rule(RETURN, 0, 0, value)
}

const FILTER: [Rule; 18] = [
    rule(LOAD_WORD, 0, 0, 4),
    rule(JUMP_EQUAL, 1, 0, ABI[0]),
    ret(KILL_PROCESS),
    rule(LOAD_WORD, 0, 0, 0),
    rule(JUMP_EQUAL, 0, 4, ABI[1]),
    rule(LOAD_WORD, 0, 0, 16),
    rule(JUMP_EQUAL, 0, 1, 0),
    ret(ALLOW),
    ret(KILL_PROCESS),
    rule(JUMP_EQUAL, 0, 4, ABI[2]),
    rule(LOAD_WORD, 0, 0, 16),
    rule(JUMP_EQUAL, 0, 1, 1),
    ret(ALLOW),
    ret(KILL_PROCESS),
    rule(JUMP_EQUAL, 1, 0, ABI[3]),
    rule(JUMP_EQUAL, 0, 1, ABI[4]),
    ret(ALLOW),
    ret(KILL_PROCESS),
];

fn cap(resource: c_int, value: c_ulong) -> bool {
    let limit = Limit {
        soft: value,
        hard: value,
    };
    unsafe { setrlimit(resource, &limit) == 0 }
}

fn confine(parent: c_int) -> bool {
    const PR_SET_PDEATHSIG: c_int = 1;
    const PR_SET_NO_NEW_PRIVS: c_int = 38;
    const PR_SET_SECCOMP: c_int = 22;
    const SECCOMP_MODE_FILTER: c_ulong = 2;
    const SIGKILL: c_ulong = 9;
    const RLIMIT_CPU: c_int = 0;
    const RLIMIT_CORE: c_int = 4;
    const RLIMIT_AS: c_int = 9;
    const SYS_CLOSE_RANGE: c_long = 436;
    let program = Program {
        len: FILTER.len() as c_ushort,
        rules: FILTER.as_ptr(),
    };

    unsafe {
        parent > 1
            && getppid() == parent
            && prctl(
                PR_SET_PDEATHSIG,
                SIGKILL,
                0 as c_ulong,
                0 as c_ulong,
                0 as c_ulong,
            ) == 0
            && getppid() == parent
            && syscall(
                SYS_CLOSE_RANGE,
                2 as c_ulong,
                u32::MAX as c_ulong,
                0 as c_ulong,
            ) == 0
            && cap(RLIMIT_CORE, 0)
            && cap(RLIMIT_CPU, 1)
            && cap(RLIMIT_AS, 64_000_000)
            && prctl(
                PR_SET_NO_NEW_PRIVS,
                1 as c_ulong,
                0 as c_ulong,
                0 as c_ulong,
                0 as c_ulong,
            ) == 0
            && prctl(
                PR_SET_SECCOMP,
                SECCOMP_MODE_FILTER,
                &program as *const Program,
            ) == 0
    }
}

fn expected_parent() -> Option<c_int> {
    if std::env::vars_os().next().is_some() {
        return None;
    }
    let mut args = std::env::args_os();
    args.next()?;
    let parent = args.next()?.to_str()?.parse().ok()?;
    args.next().is_none().then_some(parent)
}

fn receive() -> Option<[u8; 4]> {
    let mut frame = [0; 4];
    let mut pending: &mut [u8] = &mut frame;
    while !pending.is_empty() {
        let n = unsafe { read(0, pending.as_mut_ptr().cast(), pending.len()) };
        if n <= 0 || n as usize > pending.len() {
            return None;
        }
        pending = &mut pending[n as usize..];
    }
    Some(frame)
}

fn send(frame: [u8; 4]) -> Option<()> {
    let n = unsafe { write(1, frame.as_ptr().cast(), frame.len()) };
    (n == frame.len() as isize).then_some(())
}

fn aggregate() -> Option<()> {
    send([0; 4])?;
    let [calls, filter, 0, 0] = receive()? else {
        return None;
    };
    if !(1..=MAX_CALLS).contains(&calls) || filter == 0 {
        return None;
    }
    let mut sum = 0u16;
    for ordinal in 0..calls {
        send([1, ordinal, 0, 0])?;
        let [3, tag, lo, hi] = receive()? else {
            return None;
        };
        let items = u16::from_le_bytes([lo, hi]);
        if tag == 0 || items > MAX_ITEMS {
            return None;
        }
        if tag == filter {
            sum = sum.checked_add(items)?;
        }
    }
    let [lo, hi] = sum.to_le_bytes();
    send([2, 0, lo, hi])
}

pub fn run() -> ! {
    let status = if expected_parent().is_some_and(confine) && aggregate().is_some() {
        0
    } else {
        1
    };
    unsafe { _exit(status) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::process::ExitStatusExt;
    use std::process::{Command, Stdio};

    const PROBE: &str = "MEXERICA_PILOT_FILTER_FIXTURE";

    #[test]
    fn kernel_rejects_opening_a_file_after_confinement() {
        let child = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "linux::tests::file_probe_child"])
            .env_clear()
            .env(PROBE, "1")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .unwrap();
        assert_eq!(child.signal(), Some(31));
    }

    #[test]
    fn file_probe_child() {
        if std::env::var_os(PROBE).is_none() {
            return;
        }
        if !confine(unsafe { getppid() }) {
            unsafe { _exit(2) }
        }
        extern "C" {
            fn open(path: *const std::ffi::c_char, flags: c_int, ...) -> c_int;
        }
        unsafe {
            open(c"/dev/null".as_ptr(), 0);
            _exit(3);
        }
    }
}
