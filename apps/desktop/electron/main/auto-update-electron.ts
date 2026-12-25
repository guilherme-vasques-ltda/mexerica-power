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
import { taskActivity } from './local-runtime/sleep-prevention-electron.ts'
import { meetingUnsaved } from './mexerica/global-dictation-bridge.ts'

import type { AutoInstallPreferences } from './auto-update.ts'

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
  ready: () => { failedBefore: boolean } | null
  install: () => void
}): void {
  if (timer) return
  const idleSeconds = idleThreshold(process.env)
  /** A window can refuse the restart; asking again waits for the person to come back. */
  let tried = false

  const check = async () => {
    // Asked of the agents each time: a turn the tunnel lost sight of still counts (#5543).
    const working = await taskActivity.refresh()
    // Nobody types in a meeting being recorded, and the restart would end the recording.
    const busy = working || meetingUnsaved()
    const idle = powerMonitor.getSystemIdleTime()
    const ready = update.ready()
    const install = shouldAutoInstall(
      {
        enabled: readAutoInstall().enabled,
        ready: ready !== null,
        failedBefore: ready?.failedBefore ?? false,
        busy,
        idleSeconds: idle,
      },
      idleSeconds,
    )

    if (idle < idleSeconds) tried = false
    if (!install || tried) return
    tried = true
    update.install()
  }

  timer = setInterval(() => void check(), AUTO_INSTALL_CHECK_MS)
  timer.unref()
}
