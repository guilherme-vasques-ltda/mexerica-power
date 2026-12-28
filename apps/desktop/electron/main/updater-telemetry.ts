import { app } from 'electron'

import { captureMainException } from '../analytics.ts'
import { describeUpdateFailure } from '../mexerica/update-failure.ts'
import { logUpdateFailure } from '../mexerica/update-log.ts'

import {
  classifyUpdaterError,
  createUpdaterErrorDedupe,
  updaterTelemetryError,
} from './updater-error.ts'

import type { AppUpdater } from 'electron-updater'

/** Logs each error electron-updater reports, and sends each kind once. */
export function reportUpdaterErrors(updater: AppUpdater) {
  const shouldCaptureError = createUpdaterErrorDedupe()

  updater.on('error', (err) => {
    const category = classifyUpdaterError(err.message)

    logUpdateFailure('check', describeUpdateFailure(err, 'check'))
    if (!shouldCaptureError(category)) return
    captureMainException(updaterTelemetryError(err), {
      kind: 'auto_updater_error',
      updater_error_category: category,
      current_version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      $exception_fingerprint: `desktop_updater:${category}`,
    })
  })
}
