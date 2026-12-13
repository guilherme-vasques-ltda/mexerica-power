import errno
import os
from pathlib import Path
import runpy
import stat
import tempfile
import unittest
from unittest.mock import patch


helper = runpy.run_path(str(Path(__file__).with_name("unlock-keyring.py")))


class UnlockTests(unittest.TestCase):
    def test_existing_directory_is_never_reused(self):
        with tempfile.TemporaryDirectory() as directory:
            with patch.dict(helper["unlock"].__globals__, {"DIRECTORY": directory}), \
                    patch("os.geteuid", return_value=0), \
                    patch("os.isatty", return_value=False), \
                    patch("stat.S_ISFIFO", return_value=True), \
                    patch("pwd.getpwnam") as account, patch("sys.argv", ["unlock"]):
                account.return_value.pw_uid = 1000
                previous = os.umask(0o077)
                try:
                    with self.assertRaises(FileExistsError):
                        helper["unlock"]()
                finally:
                    os.umask(previous)
                self.assertEqual(os.listdir(directory), [])

    def test_no_reader_times_out_without_writing(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "input"
            os.mkfifo(path, 0o600)
            fd = os.open(directory, os.O_DIRECTORY)
            try:
                with patch("os.write") as write:
                    with self.assertRaises(helper["Denied"]):
                        helper["open_writer"](fd, path.lstat(), helper["time"].monotonic() + 0.05)
                    write.assert_not_called()
                path.unlink()
                path.symlink_to("/dev/null")
                with self.assertRaises(OSError) as error:
                    helper["open_writer"](fd, path.lstat(), helper["time"].monotonic() + 1)
                self.assertEqual(error.exception.errno, errno.ELOOP)
            finally:
                os.close(fd)

    def test_only_the_expected_daemon_may_be_the_reader(self):
        def check(holders, owner, executable):
            values = iter([b"31", holders, b"31"])
            with patch.dict(helper["reader"].__globals__, {"run": lambda *_: next(values)}), \
                    patch("os.getpid", return_value=37), patch("os.stat") as lookup, \
                    patch("os.readlink", return_value=executable):
                lookup.return_value.st_uid = owner
                return helper["reader"]("fixture", 101)

        self.assertTrue(check(b"31 37", 101, helper["DAEMON"]))
        self.assertFalse(check(b"31 37", 102, helper["DAEMON"]))
        self.assertFalse(check(b"31 37", 101, "other"))
        for holders in (b"31 37 41", b"41 37"):
            with self.assertRaises(helper["Denied"]):
                check(holders, 101, helper["DAEMON"])

    def test_mismatched_permissions_and_non_fifo_are_refused(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "input"
            path.touch(mode=0o600)
            self.assertFalse(helper["private"](path.lstat(), stat.S_ISFIFO, 0o600))
            path.unlink()
            os.mkfifo(path)
            path.chmod(0o644)
            self.assertFalse(helper["private"](path.lstat(), stat.S_ISFIFO, 0o600))


if __name__ == "__main__":
    unittest.main()
