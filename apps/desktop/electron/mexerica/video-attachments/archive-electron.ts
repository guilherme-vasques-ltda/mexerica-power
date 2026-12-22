import { join } from 'node:path'

import { app, safeStorage } from 'electron'

import { videoArchive } from './archive.ts'

function cipher() {
  if (
    !safeStorage.isEncryptionAvailable() ||
    (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
  )
    return null

  return {
    seal: (data: string) => safeStorage.encryptString(data),
    open: (data: Buffer) => safeStorage.decryptString(data),
  }
}

export const selectedVideoStorageAvailable = () => cipher() !== null

let archive: ReturnType<typeof videoArchive> | undefined

export function selectedVideoArchive() {
  archive ??= videoArchive(join(app.getPath('userData'), 'selected-video-v1'), cipher)

  return archive
}
