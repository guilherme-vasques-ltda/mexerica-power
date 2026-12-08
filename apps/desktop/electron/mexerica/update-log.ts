// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createRequire } from 'node:module'

import type { UpdateFailure, UpdatePhase } from './update-failure.ts'
import type ElectronLog from 'electron-log/main'

type UpdaterLogger = { error: (...params: unknown[]) => void }

let updaterLog: UpdaterLogger | null = null

// Loaded lazily at run time: electron-log is CommonJS (bundled into the ES module main
// process its require('electron') throws before the app opens) and is only needed on failures.
function getUpdaterLog(): UpdaterLogger {
  if (updaterLog) return updaterLog
  const log = createRequire(import.meta.url)('electron-log/main') as typeof ElectronLog
  const created = log.create({ logId: 'updater' })

  created.transports.file.fileName = 'updater.log'
  created.transports.file.maxSize = 1024 * 1024
  created.transports.console.level = false
  updaterLog = created

  return created
}

/** One line per updater failure in the app's log folder, for diagnosis. */
export function logUpdateFailure(phase: UpdatePhase, failure: UpdateFailure) {
  try {
    getUpdaterLog().error(`[${phase}] ${failure.reason}: ${failure.detail}`)
  } catch {
    // Diagnostic logging must never break the update flow.
  }
}
