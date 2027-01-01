// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { safeStorage } from 'electron'

import type { Vault } from './store.ts'

/** The password vault of the system. Null on a computer with none. */
export const systemVault = (): Vault =>
  safeStorage.isEncryptionAvailable()
    ? {
        seal: (text) => safeStorage.encryptString(text),
        open: (bytes) => safeStorage.decryptString(bytes),
      }
    : null
