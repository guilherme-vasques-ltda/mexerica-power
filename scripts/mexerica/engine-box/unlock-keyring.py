#!/usr/bin/python3 -IS
import errno
import os
import pwd
import signal
import stat
import subprocess
import sys
import time

DIRECTORY = "/run/mexerica-box-unlock"
UNIT = "mexerica-box-secrets.service"
DAEMON = "/usr/bin/gnome-keyring-daemon"
ACCOUNT = "mexerica-engine"
SYSTEMCTL = "/usr/bin/systemctl"
ENV = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LC_ALL": "C"}


class Denied(Exception):
    pass


def require(condition):
    if not condition:
        raise Denied()


def run(*command):
    return subprocess.run(command, env=ENV, check=True, stdin=subprocess.DEVNULL,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=2).stdout.strip()


def private(info, kind, mode):
    return (kind(info.st_mode) and stat.S_IMODE(info.st_mode) == mode
            and info.st_uid == 0 and info.st_gid == 0)


def reader(path, uid):
    value = run(SYSTEMCTL, "show", "--property=MainPID", "--value", UNIT)
    if not value.isdigit() or int(value) <= 1:
        return False
    pid = int(value)
    holders = {int(item) for item in run("/usr/bin/fuser", path).split()}
    holders.discard(os.getpid())
    if not holders or holders == {1}:
        return False
    require(holders == {pid})
    process = f"/proc/{pid}"
    if os.stat(process).st_uid != uid or os.readlink(process + "/exe") != DAEMON:
        return False
    return run(SYSTEMCTL, "show", "--property=MainPID", "--value", UNIT) == value


def open_writer(directory, identity, deadline):
    while time.monotonic() < deadline:
        try:
            fd = os.open("input", os.O_WRONLY | os.O_NONBLOCK | os.O_NOFOLLOW, dir_fd=directory)
        except OSError as error:
            if error.errno != errno.ENXIO:
                raise
            time.sleep(0.04)
            continue
        if not os.path.samestat(os.fstat(fd), identity):
            os.close(fd)
            raise Denied()
        return fd
    raise Denied()


def unlock():
    require(os.geteuid() == 0 and len(sys.argv) == 1 and not os.isatty(0))
    require(stat.S_ISFIFO(os.fstat(0).st_mode) or stat.S_ISSOCK(os.fstat(0).st_mode))
    uid = pwd.getpwnam(ACCOUNT).pw_uid
    require(uid > 0)
    os.umask(0o077)
    os.mkdir(DIRECTORY, mode=0o700)
    directory = os.open(DIRECTORY, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    identity = None
    started = False
    try:
        require(private(os.fstat(directory), stat.S_ISDIR, 0o700))
        os.mkfifo("input", mode=0o600, dir_fd=directory)
        identity = os.stat("input", dir_fd=directory, follow_symlinks=False)
        require(private(identity, stat.S_ISFIFO, 0o600) and identity.st_nlink == 1)
        require(run(SYSTEMCTL, "show", "--property=ActiveState", "--value", UNIT)
                in (b"inactive", b"failed"))
        deadline = time.monotonic() + 8
        run(SYSTEMCTL, "--no-block", "start", UNIT)
        started = True
        fd = open_writer(directory, identity, deadline)
        try:
            while not reader(DIRECTORY + "/input", uid):
                require(time.monotonic() < deadline)
                time.sleep(0.04)
            data = bytearray(4097)
            try:
                size = sys.stdin.buffer.readinto(data)
                require(0 < size <= 4096 and time.monotonic() < deadline)
                require(reader(DIRECTORY + "/input", uid))
                require(os.path.samestat(os.stat("input", dir_fd=directory, follow_symlinks=False), identity))
                require(os.write(fd, memoryview(data)[:size]) == size)
            finally:
                data[:] = bytes(len(data))
        finally:
            os.close(fd)
    except BaseException:
        if started:
            run(SYSTEMCTL, "--no-block", "stop", UNIT)
        raise
    finally:
        try:
            if identity is not None and os.path.samestat(
                os.stat("input", dir_fd=directory, follow_symlinks=False), identity
            ):
                os.unlink("input", dir_fd=directory)
        except FileNotFoundError:
            pass
        finally:
            os.close(directory)
        try:
            os.rmdir(DIRECTORY)
        except FileNotFoundError:
            pass


def expired(*_):
    raise Denied()


if __name__ == "__main__":
    signal.signal(signal.SIGALRM, expired)
    signal.signal(signal.SIGTERM, expired)
    signal.alarm(10)
    try:
        unlock()
    except (Denied, KeyError, OSError, ValueError, subprocess.SubprocessError):
        sys.exit(1)
