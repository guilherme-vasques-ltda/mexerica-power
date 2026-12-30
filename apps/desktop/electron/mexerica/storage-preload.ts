import { ipcRenderer } from 'electron'

import type { BotDeletionOp } from '../../shared/mexerica/bot-deletion'
import type { BotDataOp } from './bot-data/contract'
import type { DriveOperation } from '../../src/mexerica/drive/contract'
import type { BotStorageOp } from '../../src/mexerica/files/contract'
import type { StoragePlaceOp } from '../../src/mexerica/files/places'
import type { PagesOp } from '../../shared/mexerica/pages'

export const storagePreloadApi = {
  mexericaStagePage: (id: string, html: Uint8Array, png?: ArrayBuffer | ArrayBuffer[]) =>
    ipcRenderer.invoke('mexerica:stagePage', id, html, png),
  mexericaFinishPage: (id: string, keep: boolean) =>
    ipcRenderer.invoke('mexerica:finishPage', id, keep),
  mexericaReportPdf: (html: string) => ipcRenderer.invoke('mexerica:reportPdf', html),
  mexericaDrive: (teamId: string, op: DriveOperation) =>
    ipcRenderer.invoke('mexerica:drive', teamId, op),
  mexericaBotData: (op: BotDataOp) => ipcRenderer.invoke('mexerica:botData', op),
  mexericaStorageCapabilities: () => ipcRenderer.invoke('mexerica:storageCapabilities'),
  mexericaStorageQuota: () => ipcRenderer.invoke('mexerica:storageQuota'),
  mexericaBotStorage: (teamId: string | undefined, sessionId: string, op: BotStorageOp) =>
    ipcRenderer.invoke('mexerica:botStorage', teamId, sessionId, op),
  mexericaStoragePlace: (teamId: string, op: StoragePlaceOp) =>
    ipcRenderer.invoke('mexerica:storagePlace', teamId, op),
  mexericaBotDeletion: (teamId: string, op: BotDeletionOp) =>
    ipcRenderer.invoke('mexerica:botDeletion', teamId, op),
  mexericaBotStorageDownload: (...args: [string | undefined, string, string, string]) =>
    ipcRenderer.invoke('mexerica:botStorageDownload', ...args),
  mexericaBotStorageUpload: (teamId: string | undefined, sessionId: string, folder: string) =>
    ipcRenderer.invoke('mexerica:botStorageUpload', teamId, sessionId, folder),
  mexericaBotPageLink: (...args: [string | undefined, string, string, number, string?]) =>
    ipcRenderer.invoke('mexerica:botPageLink', ...args),
  mexericaPages: (op: PagesOp) => ipcRenderer.invoke('mexerica:pages', op),
  mexericaBotStorageBytes: (...args: [string | undefined, string, string]) =>
    ipcRenderer.invoke('mexerica:botStorageBytes', ...args),
}
