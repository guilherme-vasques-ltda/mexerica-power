# Mexerica Engine reader artifact

The reader is separate from `core.mjs` and is not loaded or staged by default.
To build and verify it explicitly from `apps/desktop`, with the pinned build
tools installed:

```sh
node local-runtime/mexerica/engine/prepare-reader.mjs /absolute/output/directory
node --test local-runtime/mexerica/engine/reader.test.mjs
```

Only the build fetches sources. It verifies their SHA-256 digests before
extraction and verifies both `reader.mjs` and its notices before writing either
file. Use `--fingerprint` instead of an output directory to review candidate
digests without writing a distributable artifact.

`reader.mjs` exports `createReader({ cwd, read, ls, find })`, which requires
`PI_OFFLINE=1` and returns the three Pi AgentTools. The operation bags implement
Pi 1.8.0 `ReadOperations`, `LsOperations`, and `FindOperations`:

- `read`: `access`, `readFile`, optional `createReadStream` and `detectImageMimeType`.
- `ls`: `exists`, `stat`, `readdir`.
- `find`: `exists`, `glob(pattern, cwd, { ignore, limit })`.

The build uses the upstream factories directly, without Pi's resource loader or
terminal UI. It removes local filesystem fallbacks (including `read`'s path
probes before `access`), `find`'s subprocess/download branch, home-directory
lookup (paths starting with `~/` are refused), and image conversion/resizing.
Supported inline image formats are JPEG, PNG, GIF and WebP.
The artifact has no `grep` factory: provide a separate `execute` implementation.
The caller must validate and confine paths and implement the operation policies
(including `.gitignore` and path/byte limits); `cwd` is not a sandbox.

## Desktop inspection build

The release builder does not include the workspace package by default. The
server issues no workspace selection and the Desktop host has no folder
resolver by default. Neither a path in session metadata nor a model argument
can opt a user in. An inspection grant is a separate, read-only turn. It
never exposes chat, connectors or shell tools and neither streams the result
to chat nor saves the inspection history for another turn.

For a packaging test, stage the archives named by `searchTarget(platform,
arch)` in `search-binaries.ts` and the license named by `pcre2License` in
`search-prepare.mjs` in a private build input directory. Use the URLs and
digests from those definitions. No executable is resolved through `PATH`.
From `apps/desktop`, build the normal engine, then call
`packageWorkspace(resources, platform, Arch[arch], inputs)` from
`workspace-package.mjs` with the Electron Builder architecture enum and
absolute directories. Only the verified worker, binaries and notices belong
in the package; input archives stay outside the application. Verify the
installed files again after signing. Do not replace an expected hash with
the digest of an unverified local binary.

Run `node --test local-runtime/mexerica/engine/{reader,search-prepare,workspace-session}.test.mjs`
with `MEXERICA_SEARCH_TEST_ARCHIVES` pointing at the input directory and
`MEXERICA_TEST_WORKSPACE_RESOURCES` pointing at the parent of the prepared
`mexerica-engine` and `mexerica-workspace` directories. Build tests fetch
the pinned sources. The prepared session test needs only loopback. The opt-in
Linux package build runs `verify-installed.mjs` on its staged output and
rejects skips. For acceptance, repeat the following command on the actual
installed resources after signing; the build-only run cannot certify an install:

```sh
node local-runtime/mexerica/engine/verify-installed.mjs /absolute/installed/resources /absolute/search-inputs
```

The worker runs the bounded text operations with `PI_OFFLINE=1`. It uses
the Pi factories over a virtual view, not the default file implementations.
Literal grep and constrained glob traversal do not execute the bundled
search binaries. The current descriptor backend requires Linux, procfs and
a supported local filesystem on the root mount. It refuses other targets
and mount crossings. Packaging tests for other architectures do not certify
runtime support. No workspace capability is offered on remote installations.
