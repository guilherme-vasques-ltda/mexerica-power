// The automatic restart into a downloaded update (auto-update.ts) as the app
// wires it: the preference on this computer, and a check once a minute.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { app, powerMonitor } from 'electron'

import {
  AUTO_INSTALL_CHECK_MS,
  DEFAULT_AUTO_INSTALL,
  idleThreshold,
  parseAutoInstall,
  shouldAutoInstall,
} from './auto-update.ts'
import { meetingUnsaved } from './mexerica/unsaved-meetings.ts'
import { flushWindowSession } from './window-session.ts'
import { restartActivityBlocked, restartActivityRevision } from '../mexerica/restart-activity.ts'
import { restartGate } from '../mexerica/restart-gate.ts'
import {
  knownRestartWindows,
  restartWindowIdle,
  windowsReadyForRestart,
} from '../mexerica/restart-windows.ts'
import {
  desktopWorkReadyForRestart,
  terminalsHoldRestart,
  workStreamsHoldRestart,
} from '../mexerica/restart-work.ts'

import type { AutoInstallPreferences } from './auto-update.ts'
import type { IdleRestartGate } from '../mexerica/restart-gate.ts'

const preferencesFile = () => join(app.getPath('userData'), 'auto-update.json')

let preferences: AutoInstallPreferences | null = null
let timer: ReturnType<typeof setInterval> | null = null

export function readAutoInstall(): AutoInstallPreferences {
  if (!preferences) {
    try {
      preferences = parseAutoInstall(JSON.parse(readFileSync(preferencesFile(), 'utf8')))
    } catch {
      preferences = { ...DEFAULT_AUTO_INSTALL }
    }
  }

  return preferences
}

export function writeAutoInstall(value: unknown): AutoInstallPreferences {
  const next = parseAutoInstall(value)

  writeFileSync(preferencesFile(), JSON.stringify(next))
  preferences = next

  return next
}

/** `install` is the restart the Restart button does, so it restores the windows and
 *  reports a failed install the same way. */
export function startAutoInstall(update: {
  ready: () => { version: string; failedBefore: boolean } | null
  install: (version: string, gate: IdleRestartGate) => Promise<boolean>
}): void {
  if (timer) return
  const idleSeconds = idleThreshold(process.env)
  const attempted = new Set<string>()
  let checking = false
  const check = async () => {
    const ready = update.ready()

    if (checking || !ready || attempted.has(ready.version)) return
    const gate = restartGate({
      revision: restartActivityRevision,
      quiet: () =>
        shouldAutoInstall(
          {
            enabled: readAutoInstall().enabled,
            ready: update.ready()?.version === ready.version,
            failedBefore: ready.failedBefore,
            busy:
              meetingUnsaved() ||
              terminalsHoldRestart() ||
              workStreamsHoldRestart() ||
              restartActivityBlocked() ||
              !knownRestartWindows() ||
              !restartWindowIdle(idleSeconds) ||
              !['idle', 'locked'].includes(powerMonitor.getSystemIdleState(idleSeconds)),
            idleSeconds: powerMonitor.getSystemIdleTime(),
          },
          idleSeconds,
        ),
      check: async () =>
        (await windowsReadyForRestart()) &&
        (await desktopWorkReadyForRestart()) &&
        (await flushWindowSession()),
    })

    checking = true
    try {
      if ((await gate.verify()) && (await update.install(ready.version, gate)))
        attempted.add(ready.version)
    } catch {
      // It could not be prepared: left to the Restart button, which says why.
      attempted.add(ready.version)
    } finally {
      checking = false
    }
  }

  timer = setInterval(() => void check().catch(() => undefined), AUTO_INSTALL_CHECK_MS)
  timer.unref()
}

export function stopAutoInstall() {
  if (timer) clearInterval(timer)
  timer = null
}
