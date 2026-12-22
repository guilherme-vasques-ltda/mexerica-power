import { ipcRenderer } from 'electron'

import type { AttachmentUpload } from '../../src/mexerica/files/attachment-upload'
import type { OutboxCommand, OutboxLocation } from '../../src/mexerica/files/offline-outbox'

export const draftPreloadApi = {
  mexericaAttachmentScope: (userId: string) =>
    ipcRenderer.invoke('mexerica:attachmentScope', userId),
  mexericaOfflineOutbox: (location: OutboxLocation, command: OutboxCommand, scope: string) =>
    ipcRenderer.invoke('mexerica:offlineOutbox', location, command, scope),
  onMexericaOutboxDelivered: (cb: (payload: unknown) => void) => {
    const listener = (_: unknown, payload: unknown) => cb(payload)

    ipcRenderer.on('mexerica:outboxDelivered', listener)

    return () => {
      ipcRenderer.removeListener('mexerica:outboxDelivered', listener)
    }
  },
  mexericaUploadAttachment: (request: AttachmentUpload) =>
    ipcRenderer.invoke('mexerica:uploadAttachment', request),
  mexericaCancelAttachment: (id: string) => ipcRenderer.invoke('mexerica:cancelAttachment', id),
  onMexericaAttachmentProgress: (cb: (payload: unknown) => void) => {
    const listener = (_: unknown, payload: unknown) => cb(payload)

    ipcRenderer.on('mexerica:attachmentProgress', listener)

    return () => {
      ipcRenderer.removeListener('mexerica:attachmentProgress', listener)
    }
  },
}
