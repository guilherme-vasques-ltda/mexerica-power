# Windows workspace reader (standalone)

This addon is not staged or loaded by the Desktop build. Build in a Visual
Studio Developer Command Prompt for the target architecture, with MSVC and a
Windows SDK. Use trusted Node headers, the Windows `node.lib` for the target
architecture, and an output directory outside the repository. No package
manager or network is invoked by the build script.

```text
node win-read-build.mjs <absolute cl.exe> <absolute Node headers directory> <absolute node.lib> <absolute output directory>
```

The binary uses Node-API 8; the MSVC build resolves its Node-API imports from
the executable loading it (Node or Electron running as Node). To run the
standalone tests, set `MEXERICA_WIN_READ_ADDON` to the absolute path of the
resulting `win-read.node`, then run `node --test win-read.test.mjs` on Windows.
The test temporary directory must be on a local fixed NTFS drive.

- `read(root, path, maxBytes)` returns a `Buffer`, or throws if the complete
  file is larger than the limit. The native ceiling is 1 MiB.
- `list(root, path, limit)` returns `{ names, visited }` without opening the
  children. It counts examined entries even when a name or its attributes are
  refused, excluding `.` and `..`. It returns at most `limit` names and counts
  at most `limit + 1` entries. The native ceiling is 2,048 for `limit`.
- `kind(root, path)` returns `file`, `directory`, or `skip` on refusal.
  `read` and `list` report only `WORKSPACE_READ_REFUSED`.

`root` is an authorized drive-letter path, with either slash convention.
`path` uses `/` separators and `.` means the root directory. Each argument
is limited to 1,024 UTF-8 bytes and 20 components; names are limited to 255
UTF-8 bytes. Paths must use the actual on-disk spelling, not a short name,
alternate spelling, alternate stream, or device name. Roots on network,
substituted, removable, or non-NTFS drives are not supported.

The native code opens one component at a time relative to its pinned parent
handle, without following reparse points. It compares the canonical volume
and name, rejects non-disk objects, reparse points and multiply linked files,
and revalidates the pinned chain and reopened identities before and after
operating. Its handles do not share write or delete access. The checks are
per call, not a snapshot across calls.

The caller must authorize and filter the root and each requested path in JS
before calling the addon. `list` returns candidate names, not permission to
use them: filter private components before calling `kind` or descending, and
do not surface candidates without that policy check. The addon never runs a
command or loads data from the workspace as code.
