// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The saved requests on this computer. Signing out keeps them: they cannot be fetched again.
import { join } from 'node:path'

import * as electron from 'electron'

import { savedStore } from './store.ts'

import type { SkybergaSavedStore } from './store.ts'

// The vault is looked up when used: a computer or a test without one still starts.
let opened: SkybergaSavedStore | undefined

export function savedFiles(): SkybergaSavedStore {
  opened ??= savedStore(join(electron.app.getPath('userData'), 'skyberga-saved-v1'), () =>
    electron.safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' ||
      electron.safeStorage.getSelectedStorageBackend() !== 'basic_text')
      ? {
          seal: (value) => electron.safeStorage.encryptString(value),
          open: (bytes) => electron.safeStorage.decryptString(bytes),
        }
      : null,
  )

  return opened
}
