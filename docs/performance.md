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
confirm them for Mexerica. The first measurement below is over the memory target.

## How to measure

1. Start the app with a new profile: no dev server, no DevTools, no build running, no other
   instance of the app.
2. Wait until the first window is drawn, then leave it alone.
3. Find the main process id and run:

```sh
bun run measure:idle -- --pid <main pid>            # 5 minutes, readable output
bun run measure:idle -- --pid <main pid> --json     # same, as JSON
bun run measure:idle -- --match '^mexerica$'        # pick roots by process name instead
```

`--window <seconds>` and `--interval <seconds>` change the window and the sampling step.

The script only reads `/proc` (Linux) or `ps` (macOS). It never signals, restarts or
reconfigures the measured app, and it leaves its own process tree out of the count. The set
measured is the root plus every descendant alive at the first sample, and anything they start
later. A process that appears or exits during the window is counted for the time it was seen.

Exit codes: `0` pass, `1` fail, `2` inconclusive or bad arguments. The run is inconclusive when
the memory of some process could not be read, or on macOS when the RSS total is over the
budget: macOS has no PSS, and RSS counts shared pages more than once, so an RSS pass proves a
PSS pass but an RSS miss proves nothing.

The arithmetic is tested on a synthetic process table: `node --test scripts/measure-idle.test.mjs`.
It is not a CI gate.

## Measurements

| Date       | Environment                                                                                          | Scope                                                                 | Memory (PSS avg / peak) | CPU   | Result |
| ---------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------- | ----- | ------ |
| 2026-12-21 | Linux arm64 cloud VM, 2 vCPU, 8 GB RAM, no swap, Xvfb display; Desktop from a `vite build` of `main` | Desktop only, new profile, not signed in, no backend or local runtime | 355.7 / 363.7 MiB       | 0.06% | fail   |
| 2026-12-21 | Same instance, second run right after the first                                                      | Same                                                                  | 346.3 / 355.6 MiB       | 0.04% | fail   |

Six Electron processes were measured in both runs. The crash handler was not a descendant of
the main process and is not in the count.

Not measured yet: a signed-in session with the local runtime and engine registered, the
backend in the same machine, macOS, Windows, and a 2 GB machine. Do not read these numbers as
the footprint on 2 GB.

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
