# Desktop worker: macOS read-only addon

The addon does not authorize a workspace or choose which paths are private. The
worker must pass an authorized canonical root and filter every path component
before calling it. `list` returns candidate names, not safe entries: the worker
must filter these names before exposing them or passing them to `kind`, `list`,
or `read`. Nothing here is wired into the app or the model process.

- `read(root, path, maxBytes)` returns a `Buffer` only for a regular single-link
  file whose complete contents fit; the native ceiling is 1 MiB.
- `list(root, path, limit)` returns at most `limit` names and `limit + 1` visited
  entries, excluding `.` and `..`. Names are NFC and in enumeration order. The
  worker can sort and classify them. The native ceiling is 2,048 entries.
- `kind(root, path)` returns `file`, `directory`, or `skip`. All refusals from
  `read` and `list` produce `WORKSPACE_READ_REFUSED` without path or system error.

The macOS build only accepts local APFS on the boot volume and the system's
paired Data volume. It accepts the `/Users` and `/private` firmlink spellings and
the explicit `/System/Volumes/Data` path during the root walk, not mount
transitions below the authorized root. The descriptor chain and snapshots are
checked both before and after the operation, not held as a persistent workspace
identity between calls. `O_NOFOLLOW` is enforced on every open. With Darwin's
regular-file open, type is checked before and immediately after `openat`; a
concurrent replacement may be opened nonblocking before the mismatch is
detected, but it is not read. This is not a filesystem snapshot, sandbox, or
policy for writes.

## Standalone build and tests

From this directory, with local Node headers and a C++17 toolchain:

```sh
headers="$(dirname "$(node -p process.execPath)")/../include/node"
out="$(mktemp -d)"
sh mac-read-build.sh "$headers" "$out/mac-read.node"
sh mac-read-build.sh "$headers" "$out/mac-read-race.node" --mac-race-test
node mac-read.test.mjs "$out/mac-read.node" "$out/mac-read-race.node"
```

Run the APFS tests on a macOS boot volume. For Linux verification only, use
`--linux-test` on the first build and `--linux-race-test` on the second; the
common branch deliberately accepts ASCII only. Also run the mount tests in an
isolated Linux user and mount namespace where supported:

```sh
unshare -Urnm --propagation private \
  node mac-read.test.mjs "$out/mac-read.node" "$out/mac-read-race.node" --mount-test
```

Never package the race-test binary or any Linux test binary. Building or
running these standalone tests does not turn on the reader.
