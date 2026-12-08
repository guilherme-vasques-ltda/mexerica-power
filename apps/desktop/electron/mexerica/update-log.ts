import { createRequire } from 'node:module'

import type { UpdateFailure, UpdatePhase } from './update-failure.ts'
import type ElectronLog from 'electron-log/main'

// Loaded at run time: electron-log is CommonJS, and bundled into the ES module main
// process its require('electron') throws before the app opens.
const log = createRequire(import.meta.url)('electron-log/main') as typeof ElectronLog

const updaterLog = log.create({ logId: 'updater' })

updaterLog.transports.file.fileName = 'updater.log'
updaterLog.transports.file.maxSize = 1024 * 1024
updaterLog.transports.console.level = false

/** One line per updater failure in the app's log folder, for diagnosis. */
export function logUpdateFailure(phase: UpdatePhase, failure: UpdateFailure) {
  updaterLog.error(`[${phase}] ${failure.reason}: ${failure.detail}`)
}
