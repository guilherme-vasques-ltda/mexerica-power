// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The saved requests on this computer. Signing out keeps them: they cannot be fetched again.
import { join } from 'node:path'

import { app, safeStorage } from 'electron'

import { savedStore } from './store.ts'

import type { SkybergaSavedStore } from './store.ts'

let opened: SkybergaSavedStore | undefined

export function savedFiles(): SkybergaSavedStore {
  opened ??= savedStore(join(app.getPath('userData'), 'skyberga-saved-v1'), () =>
    safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
      ? {
          seal: (value) => safeStorage.encryptString(value),
          open: (bytes) => safeStorage.decryptString(bytes),
        }
      : null,
  )

  return opened
}
