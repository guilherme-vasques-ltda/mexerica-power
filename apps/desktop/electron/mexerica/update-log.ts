// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { UpdateFailure, UpdatePhase } from './update-failure.ts'

type UpdaterLogger = { error: (...params: unknown[]) => void }

let loggerPromise: Promise<UpdaterLogger> | null = null

function getUpdaterLog(): Promise<UpdaterLogger> {
  loggerPromise ??= import('electron-log/main')
    .then((mod) => {
      const log = mod.default
      const updaterLog = log.create({ logId: 'updater' })

      updaterLog.transports.file.fileName = 'updater.log'
      updaterLog.transports.file.maxSize = 1024 * 1024
      updaterLog.transports.console.level = false

      return updaterLog
    })
    .catch((err: unknown) => {
      loggerPromise = null
      throw err
    })

  return loggerPromise
}

/** One line per updater failure in the app's log folder, for diagnosis. */
export function logUpdateFailure(phase: UpdatePhase, failure: UpdateFailure) {
  void getUpdaterLog()
    .then((updaterLog) => {
      updaterLog.error(`[${phase}] ${failure.reason}: ${failure.detail}`)
    })
    .catch(() => {
      // Diagnostic logging must never break the update flow.
    })
}
