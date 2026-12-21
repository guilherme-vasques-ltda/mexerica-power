# Idle footprint budget

"Light" is a number here, not an impression. When Mexerica Desktop sits idle, the whole
set of its processes should stay under this budget:

| What   | Budget         | How it is counted                                                       |
| ------ | -------------- | ----------------------------------------------------------------------- |
| Memory | 300 MiB        | Sum of PSS (shared pages split between the processes that share them)   |
| CPU    | 5% of one core | CPU time used inside the window divided by the window's wall-clock time |
| Window | 5 minutes      | One sample every 5 seconds                                              |

The values live in [`scripts/measure-idle.budget.json`](../scripts/measure-idle.budget.json).
They are a provisional target taken from an external reference design; the owner still has to
confirm them for Mexerica.

## How to measure

1. Start the app with a new profile: no dev server, no DevTools, no build running, no other
   instance of the app.
2. Wait until the first window is drawn, then leave it alone.
3. Measure the cgroup the app runs in (Linux, cgroup v2), or find the main process id:

```sh
bun run measure:idle -- --cgroup /sys/fs/cgroup/<dir> # every process in the cgroup, exact CPU
bun run measure:idle -- --pid <main pid>            # 5 minutes, readable output
bun run measure:idle -- --pid <main pid> --json     # same, as JSON
bun run measure:idle -- --match mexerica            # pick roots by exact process name instead
```

`--window <seconds>` and `--interval <seconds>` change the window and the sampling step.

The script only reads `/proc` and `/sys/fs/cgroup` (Linux) or `ps` (macOS). It never signals, restarts or
reconfigures the measured app, and it leaves its own process tree out of the count. It samples on
fixed deadlines (0, 5, 10 … 300 s) so a slow read does not shift the window.

What is measured with `--cgroup`:

- The set is every process in the cgroup and its child cgroups at each sample. The script refuses
  to run from inside the cgroup it measures (exit 3), so start the app in its own cgroup (for
  example a systemd scope or a container) and run the script from outside it.
- Memory is the readable PSS of those processes at each sample.
- CPU is the cgroup's own counter (`cpu.stat` `usage_usec`) between the first and the last
  sample. It includes processes that started and ended between samples, so CPU can pass.

What is measured with `--pid` or `--match`:

- The roots are fixed at the first sample: the `--pid` processes, all of which must exist, or the
  processes whose name is exactly the `--match` value. A later instance with the same name is not
  added.
- A process is followed by its pid plus its start time, so a reused pid is never mistaken for it,
  and a child stays measured after its parent exits.
- Memory is the readable PSS of the set at each sample. CPU is a lower bound: the CPU time the
  samples saw. Reading process tables cannot prove that every descendant's CPU was counted (a child
  born and reaped between samples, or a grandchild moved out of the tree, leaves no trace), so CPU
  can fail the budget but never pass it.

How to read the result. The JSON has an overall `status`, plus `memoryStatus` and `cpuStatus`:

| Exit | `status`       | Meaning                                                                                   |
| ---- | -------------- | ----------------------------------------------------------------------------------------- |
| 0    | `pass`         | Memory and CPU both pass. Only possible with `--cgroup`.                                  |
| 1    | `fail`         | Average memory or CPU is over budget: proven even if parts could not be read.             |
| 2    | `inconclusive` | Nothing proven over budget, but memory or CPU could not be proven under it.               |
| 3    | `error`        | Bad arguments, a root not running, or the system could not be read. Nothing was measured. |

`memoryStatus` is `pass` only on a clean window: every tracked process readable at every sample,
the roots alive (a zombie counts as exited) and unreplaced, the window neither short nor overrun,
and no sample more than a second late (or a fifth of the interval, if smaller). Otherwise it is
`inconclusive`, unless the readable part is already over budget. On macOS there is no PSS: RSS under
the budget passes memory (RSS only overcounts), RSS over it is inconclusive.

`cpuPercentOfCore` is the CPU used in the window as a percentage of one core, and `cpuCoverage`
says what it covers: `cgroup` (every process, ended ones included) or `sampled-processes` (a
lower bound). `cpuStatus` is `pass` only with `cgroup` coverage on a clean window; with
`sampled-processes` it is `fail` or `inconclusive`. With `--json`, errors are JSON too.

The arithmetic is tested on a synthetic process table: `node --test scripts/measure-idle.test.mjs`.
It is not a CI gate.

## Measurements

Observations, not proof of the budget. The first table describes one scenario only: Linux arm64 cloud VM,
2 vCPU, 8 GB RAM, no swap, Xvfb display; Desktop from a `vite build` of `main`, new profile, not
signed in, no backend or local runtime. Nothing here says anything about 2 GB, macOS, Windows or a
full installation.

| Date       | Script                       | Memory (PSS avg / peak) | CPU (% of one core)      | Result |
| ---------- | ---------------------------- | ----------------------- | ------------------------ | ------ |
| 2026-12-21 | first version                | 355.7 / 363.7 MiB       | 0.06 (processes sampled) | fail   |
| 2026-12-21 | first version, rerun         | 346.3 / 355.6 MiB       | 0.04 (processes sampled) | fail   |
| 2026-12-21 | second version, new instance | 401.5 / 416.8 MiB       | 0.13 (processes sampled) | fail   |

All CPU figures are lower bounds for the processes the samples caught, not the CPU of the whole
tree. The first version checked readable memory only at the last sample and followed processes by
pid alone, so its memory figures are observations. The third run (61 samples, latest 0.05 s late,
every sampled process readable, root alive throughout) shows memory over the budget for the
processes in the set. Six Electron processes were in the set in every run; the crash handler was
not a descendant of the main process and is not in the count.

### Full local set, signed in

Another scenario: Linux x86_64 cloud VM, 2 vCPU, 8 GB RAM, no swap, Xvfb display. Desktop from the same build, signed in to a local test backend with a
test account, local runtime connected, no AI provider connected, no Bot, the home screen left
alone. Backend from source with Bun, MongoDB and RustFS from the dev Compose file (Docker), all on
the same machine. Each part ran in its own cgroup and was measured with `--cgroup` over the same
300 s window (61 samples, latest 0.04 s late, no gaps).

| Part                                 | Memory (avg / peak)             | CPU (% of one core, cgroup) | Memory | CPU  |
| ------------------------------------ | ------------------------------- | --------------------------- | ------ | ---- |
| Desktop (6 Electron + crash handler) | 428.1 / 433.3 MiB PSS           | 4.21                        | fail   | pass |
| Backend (Bun)                        | 457.5 / 475.1 MiB PSS           | 3.24                        | fail   | pass |
| MongoDB container                    | 249.4 / 402.8 MiB cgroup charge | 12.04                       | n/a    | fail |
| RustFS container                     | 72.3 / 73.5 MiB cgroup charge   | 1.29                        | n/a    | pass |

The container processes belong to another user, so their PSS cannot be read; their memory is the
cgroup's `memory.current`, which also counts page cache and is not comparable with PSS. Most of
the MongoDB CPU comes from the Compose health check, which starts `mongosh` every 5 seconds. An
earlier window with Desktop and backend in one cgroup gave 1026.8 / 1052.6 MiB PSS and 7.15% of a
core, consistent with the sum above.

Not measured yet: a session with an AI provider connected, macOS, Windows, and a 2 GB machine.

## What sleeps when idle

What the code does today, as of this page:

- **Agent browser tabs**: an agent tab that is not on screen, not awaited and not busy is
  closed after 15 minutes without activity (`MEXERICA_BROWSER_IDLE_TTL_MS`, `0` turns it
  off), checked once a minute. See `apps/desktop/electron/mexerica/browser-idle-policy.ts`.
- **Embedded engine turns**: each turn runs in its own worker process, which is stopped when
  the turn ends, and fails after 5 minutes without any event from it. See
  `apps/desktop/electron/main/mexerica/engine/turn.ts`.

Not verified yet, to be checked before adding rules here: whether opening lists and settings
starts the engine or the local runtime, and when the local runtime's agent host stops after it
goes idle. A component that does not stop when it should gets its own issue, not a change in
this budget.
