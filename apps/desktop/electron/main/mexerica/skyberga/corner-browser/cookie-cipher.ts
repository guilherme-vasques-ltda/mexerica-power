import { safeStorage } from 'electron'
import type { CookieSeal } from './cookie-vault.ts'
import type { SafeStorage } from 'electron'

export function secureCookieCipher(
  storage: SafeStorage = safeStorage,
  platform = process.platform,
): CookieSeal {
  async function available() {
    if (!(await storage.isAsyncEncryptionAvailable())) return false
    if (platform !== 'linux') return true
    const backend = storage.getSelectedStorageBackend()

    return backend !== 'basic_text' && backend !== 'unknown'
  }

  return {
    async seal(value) {
      try {
        return (await available()) ? await storage.encryptStringAsync(value) : null
      } catch {
        return null
      }
    },
    async open(value) {
      try {
        if (!(await available())) return null

        return (await storage.decryptStringAsync(value)).result
      } catch {
        return null
      }
    },
  }
}
