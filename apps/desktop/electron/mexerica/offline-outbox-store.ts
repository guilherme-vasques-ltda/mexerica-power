// Where this device keeps the messages that wait to go: sealed by the system's own key store.
import { join } from 'node:path'

import { app, safeStorage } from 'electron'

import { offlineOutbox } from './offline-outbox'

import type { OfflineOutbox } from './offline-outbox'

export const outboxRoot = () => join(app.getPath('userData'), 'offline-outbox-v1')

let opened: OfflineOutbox | undefined

export function outboxStore() {
  if (
    !safeStorage.isEncryptionAvailable() ||
    (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
  )
    throw new Error('Secure local storage is unavailable')

  opened ??= offlineOutbox(outboxRoot(), {
    seal: (value) => safeStorage.encryptString(value),
    open: (bytes) => safeStorage.decryptString(bytes),
  })

  return opened
}
