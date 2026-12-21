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
3. Find the main process id and run:

```sh
bun run measure:idle -- --pid <main pid>            # 5 minutes, readable output
bun run measure:idle -- --pid <main pid> --json     # same, as JSON
bun run measure:idle -- --match mexerica            # pick roots by exact process name instead
```

`--window <seconds>` and `--interval <seconds>` change the window and the sampling step.

The script only reads `/proc` (Linux) or `ps` (macOS). It never signals, restarts or
reconfigures the measured app, and it leaves its own process tree out of the count. It samples on
fixed deadlines (0, 5, 10 … 300 s) so a slow read does not shift the window.

What is measured:

- The roots are fixed at the first sample: the `--pid` processes, all of which must exist, or the
  processes whose name is exactly the `--match` value. A later instance with the same name is not
  added.
- A process is followed by its pid plus its start time, so a reused pid is never mistaken for it,
  and a child stays measured after its parent exits.
- Memory is the readable PSS of the set at each sample. CPU is reported as a range: the lower end
  is what the samples saw; the upper end adds the CPU of children reaped by a measured process,
  which covers short-lived children that no sample caught.

How to read the result:

| Exit | Status         | Meaning                                                                                            |
| ---- | -------------- | -------------------------------------------------------------------------------------------------- |
| 0    | `pass`         | Memory and the upper end of CPU are within budget, and nothing weakened the run.                   |
| 1    | `fail`         | The average memory or the lower end of CPU is over budget: proven even if parts could not be read. |
| 2    | `inconclusive` | Not over budget, but a pass cannot be proven. `reasons` says why (see below).                      |
| 3    | `error`        | Bad arguments, a root not running, or the system could not be read. Nothing was measured.          |

A run is inconclusive when the memory of some process could not be read at any sample, a root
exited or was replaced, the window was cut short, a sample ran late by more than one interval,
a process left with no measured parent to account for its CPU, or the upper end of CPU is over
budget. On macOS there is no PSS and no reaped-children CPU: RSS over budget is inconclusive (RSS
counts shared pages more than once), and CPU can fail but never pass.

The arithmetic is tested on a synthetic process table: `node --test scripts/measure-idle.test.mjs`.
It is not a CI gate.

## Measurements

Observations, not proof of the budget. They describe one scenario only: Linux arm64 cloud VM,
2 vCPU, 8 GB RAM, no swap, Xvfb display; Desktop from a `vite build` of `main`, new profile, not
signed in, no backend or local runtime. Nothing here says anything about 2 GB, macOS, Windows or a
full installation.

| Date       | Script                        | Memory (PSS avg / peak) | CPU (% of one core)      | Result |
| ---------- | ----------------------------- | ----------------------- | ------------------------ | ------ |
| 2026-12-21 | first version                 | 355.7 / 363.7 MiB       | 0.06 (processes sampled) | fail   |
| 2026-12-21 | first version, rerun          | 346.3 / 355.6 MiB       | 0.04 (processes sampled) | fail   |
| 2026-12-21 | current version, new instance | 401.5 / 416.8 MiB       | 0.13 to 0.13             | fail   |

The first version counted only the CPU of processes a sample caught, checked readable memory only
at the last sample and followed processes by pid alone. Its CPU figures are a lower bound, and its
memory figures are observations rather than a verdict. The third run used the current version on a
fresh instance: every sample was readable, the root stayed, no sample ran late and no process left,
so its CPU range is closed and its memory figure is complete for the set. Six Electron processes
were in the set in every run; the crash handler was not a descendant of the main process and is not in the count.

Not measured yet: a signed-in session with the local runtime and engine registered, the backend in
the same machine, macOS, Windows, and a 2 GB machine.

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
