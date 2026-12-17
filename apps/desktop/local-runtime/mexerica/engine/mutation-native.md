# Linux x64 mutation helper

`stageMutation(directory)` compiles the N-API helper with the system C compiler and
the build Node's headers, then checks both the helper and the worker against
`workspace-mutation-package.ts` before staging either. The current fingerprint
was built on Ubuntu 24.04 with GCC 13.3 and Node 24.22.3 headers. The build
uses `/usr/bin/gcc-13` and removes only the non-loadable compiler version
label (`.comment`) with `objcopy` before hashing the final file. A different
compiler output is refused, not accepted by regenerating the hash at runtime.
The worker requires Linux x64 with `openat2`, `renameat2` and seccomp; an
unsupported kernel or filesystem does not get a non-atomic fallback.

The host verifies both files before launching the worker and passes the helper
by open descriptor. The worker verifies the descriptor again before `dlopen`,
drops `addons` immediately, and then seals executable memory mappings with
seccomp. Use `--jitless`: the seal also covers systems where the Node
permission API accepts `drop('addons')` without disabling subsequent loads.
The installed resources must be outside the selected workspace.

The Linux test gate must select the **installed** worker and helper from
`MEXERICA_TEST_EDIT_RESOURCES`. Run `mutation-worker.test.mjs` once with Node and
once with the packaged Electron executable in `ELECTRON_RUN_AS_NODE=1` mode.
Use a network-isolated private user/mount namespace with bind mounts enabled
and set `MEXERICA_TEST_MUTATION_MOUNTS=1`. Require all 20 cases on each run,
including zero skips. Tests use the local C compiler for the syscall
synchronization shim; neither the shim nor its environment variables are
used by the product. The shim simulates a filesystem returning `EINVAL`
without changing the installed artifacts.
