import log from 'electron-log/main'

import type { UpdateFailure, UpdatePhase } from './update-failure.ts'

const updaterLog = log.create({ logId: 'updater' })

updaterLog.transports.file.fileName = 'updater.log'
updaterLog.transports.file.maxSize = 1024 * 1024
updaterLog.transports.console.level = false

/** One line per updater failure in the app's log folder, for diagnosis. */
export function logUpdateFailure(phase: UpdatePhase, failure: UpdateFailure) {
  updaterLog.error(`[${phase}] ${failure.reason}: ${failure.detail}`)
}
