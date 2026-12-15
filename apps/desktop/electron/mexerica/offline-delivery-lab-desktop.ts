import { join } from 'node:path'

import { app, safeStorage } from 'electron'

import { offlineDeliveryStore } from './offline-delivery-store'

export function secureOfflineDeliveryLab() {
  return offlineDeliveryStore(join(app.getPath('userData'), 'offline-delivery-lab'), () => {
    if (
      !safeStorage.isEncryptionAvailable() ||
      (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
    )
      return null

    return {
      encryptString: (data) => safeStorage.encryptString(data),
      decryptString: (bytes) => safeStorage.decryptString(bytes),
    }
  })
}
