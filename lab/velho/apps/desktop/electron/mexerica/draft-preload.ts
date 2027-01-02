import { ipcRenderer } from 'electron'

import { RETURN_REMINDER_CHANGED } from '../../shared/mexerica/return-reminder.ts'

import type { AttachmentUpload } from '../../src/mexerica/files/attachment-upload'
import type { OutboxCommand, OutboxLocation } from '../../shared/mexerica/offline-outbox'
import type { ReturnReminderApi } from '../../shared/mexerica/return-reminder.ts'

const reminders: ReturnReminderApi = {
  mexericaReturnReminder: (account, scope, request) =>
    ipcRenderer.invoke('mexerica:returnReminder', account, scope, request),
  onReturnReminderChanged: (cb) => {
    const listener = (_: unknown, account?: string, sessionId?: string, forgotten?: boolean) =>
      cb(account, sessionId, forgotten)

    ipcRenderer.on(RETURN_REMINDER_CHANGED, listener)

    return () => ipcRenderer.removeListener(RETURN_REMINDER_CHANGED, listener)
  },
}

export const draftPreloadApi = {
  ...reminders,
  mexericaKeptChats: (teamId: string) => ipcRenderer.invoke('mexerica:keptChats', teamId),
  mexericaKeptChat: (teamId: string, sessionId: string) =>
    ipcRenderer.invoke('mexerica:keptChat', teamId, sessionId),
  mexericaFlushStorage: () => ipcRenderer.invoke('mexerica:flushStorage'),
  mexericaChatOpened: (teamId: string, sessionId: string) =>
    ipcRenderer.send('mexerica:chatOpened', teamId, sessionId),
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
