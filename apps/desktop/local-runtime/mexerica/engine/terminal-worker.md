# Mexerica Engine terminal artifact

`terminal-prepare.mjs` exports `prepareTerminal(directory)`. This opt-in build
reuses the editor's digest-verified archive and license collection and standalone
compiler. It checks both SHA-256 pins from `terminal-inventory.ts` before writing
`terminal-worker.mjs` and `TERMINAL-THIRD-PARTY-NOTICES.txt`. Only the build fetches
dependencies. Ordinary builds never stage or offer this worker. The Linux x64
test build requires both `MEXERICA_WORKSPACE_TEST_BUILD=1` and
`MEXERICA_TERMINAL_TEST_BUILD=1` during compilation and packaging. A development
or test server must separately enable the workspace and terminal test switches.
Selecting read-only access or editing never grants a terminal.

From `apps/desktop`, using an explicit, dedicated distribution directory:

```sh
node local-runtime/mexerica/engine/terminal-prepare.mjs /absolute/output/directory
MEXERICA_TEST_TERMINAL_RESOURCES=/absolute/output/directory \
  unshare -rn node --test local-runtime/mexerica/engine/terminal-package.test.mjs
```

The second command uses a Linux network namespace. It validates the prepared
artifact and runs both real Pi tools with simulated host replies, without a shell.
Without `MEXERICA_TEST_TERMINAL_RESOURCES`, the test builds its own distribution
and needs access to the pinned build sources.

## Private process IPC (one call per process)

The host must verify the installed artifact against the inventory, then feed the
**same verified bytes** on stdin to the trusted Node runtime with exactly
`node --permission --input-type=module -`, JSON IPC, and environment
`{ PI_OFFLINE: '1' }` (also `ELECTRON_RUN_AS_NODE=1` on Electron). No inherited variables, preload, loader or permission
grants. Do not launch from the project directory in production; the host sets a
neutral working directory. Standard output and error are not part of the protocol.

1. There is no ready message. The host sends
   `{type:"plan",shell:"bash"|"powershell",command:string,timeout?:number}`.
   The command is kept verbatim or refused, not trimmed or truncated. It must be
   nonblank, valid Unicode, NUL-free, and at most 1,000 UTF-16 code units (the
   command-card limit). An optional timeout is in seconds, positive, finite and
   at most `2147483.647`; the host is responsible for enforcing a tighter bound.
2. On valid input, Pi's injected operation sends exactly one
   `{type:"authorize-and-execute",shell,command,timeout?}`. This **asks** for
   approval and execution; it is not an approval or proof of execution.
3. The host sends `{type:"refused"}` or
   `{type:"executed",output:string,exitCode:number,truncated:boolean}`.
   `output` is combined stdout/stderr as valid Unicode, bounded by the host to
   128 KiB of UTF-8 text before serialization, with no path to a log or other
   fields. Set `truncated` if capture omitted data. The integer exit code may
   represent signed or unsigned 32-bit system codes. Cancellation, failed
   authorization, or a termination without an exit code use refusal.
4. The worker sends `{type:"result",text:string,exitCode:number,truncated:boolean}`
   or `{type:"refused"}`, then disconnects and exits. The real Pi factories
   format the result, including nonzero exit status and truncation (last 2,000
   lines or 50 KiB plus Pi's status text). They never save full output to disk.
   `truncated` also reflects truncation by the host. A closed channel cannot
   deliver a result. The host must handle missing, out-of-order, invalid or
   extra messages, timeout, and unexpected child exit as failures, without
   automatically retrying any execution whose outcome is unknown.

The package retains the Pi 1.8.0 Bash and PowerShell factories but removes their
local operations, shell configuration and PATH discovery (including Git Bash),
session prompt guidelines, terminal UI, and output files. There is no project
configuration lookup, resource loader, download, or system shell in the worker.
No project path, environment, loader option, executor option, or approval token
is accepted on IPC.

## Host responsibilities

The host owns the exact effect, not the planner. Verify the worker's plan against
the original request and bind the exact shell, command, timeout and resolved
working directory to the person, conversation, turn, and device. Never resolve
a real folder from model input. Select a trusted absolute shell executable
without Git or PATH discovery, disable startup profiles, and construct the
executor's environment from an allowlist without app secrets or session data.
Do not rewrite the approved command or quietly select a different shell.

This artifact does not approve or execute anything. Before activation the host
must implement a human card for each invocation in the applicable modes, show
the whole command, target device, and resolved folder, warn that the command
runs with the executor's access and that Git commands may run repository hooks,
enforce unattended refusal and the approval deadline, and implement idempotency,
revocation, and process-tree cancellation. A planner disconnect or restart must
not let a previous approval replay. Effective policy and integration tests,
including permission mode in the packaged runtime, belong to that host work.

The current opt-in path allows one command at a time, not an interactive
terminal. The local Linux execution requires namespaces, a private bounded
temporary directory and the system Bash executable. The namespace has no
external network. Local Git operations can run; remote operations are not
supported. This isolates process lifetime, not the user's files or filesystem
sockets. The experimental app shows local status and withholds raw output from
the model. Full-access policy is tested separately, not enabled by this trial.
The installed-resource gate with `--terminal` exercises commands in a disposable
project under the packaged Electron executable with local approval fixtures.
