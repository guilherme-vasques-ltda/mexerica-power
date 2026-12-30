// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { app, BrowserWindow, dialog } from 'electron'

import { runBotDeletion } from '../../shared/mexerica/bot-deletion.ts'
import {
  botDownloadLink,
  botPageLink,
  openUploadSlot,
  readStorageCapabilities,
  readStorageQuota,
  runBotStorage,
} from '../../src/mexerica/files/client.ts'
import { safeId } from '../../src/mexerica/files/contract.ts'
import { runStoragePlace } from '../../src/mexerica/files/places.ts'
import { stillCurrent } from '../account-request.ts'
import { agentAccount, callJson } from '../agent/http.ts'

import { readDownload, saveDownload } from './bot-download.ts'
import { uploadBotFile } from './bot-upload.ts'
import { driveHandler } from './drive.ts'
import { finishPage, stagePage } from './page-attachments.ts'
import { reportPdf } from './report-pdf.ts'

import type { BotDeletionOp } from '../../shared/mexerica/bot-deletion.ts'
import type { StorageRequest } from '../../src/mexerica/files/client.ts'
import type { BotStorageOp } from '../../src/mexerica/files/contract.ts'
import type { StoragePlaceOp } from '../../src/mexerica/files/places.ts'
import type { IpcMainInvokeEvent } from 'electron'

const request: StorageRequest = (method, path, body) => callJson(method, path, body)

/** A name the save dialog can offer: one segment, without separators or control characters. */
export function savedName(name: string): string {
  const clean = Array.from(name, (char) =>
    /[/\\:*?"<>|]/u.test(char) || char.charCodeAt(0) < 0x20 ? '_' : char,
  )
    .join('')
    .trim()
    .replace(/^\.+/u, '')

  return clean.slice(0, 200) || 'file'
}

/**
 * Asks where to save one file, then fetches its bytes from the short-lived signed link, all as
 * the account signed in when the download was asked for.
 */
async function download(
  event: IpcMainInvokeEvent,
  teamId: string | undefined,
  sessionId: string,
  fileId: string,
  name: string,
): Promise<boolean> {
  safeId(fileId)
  const account = await agentAccount()
  const parent = BrowserWindow.fromWebContents(event.sender)
  const chosen = await dialog.showSaveDialog(parent ?? (undefined as never), {
    defaultPath: savedName(typeof name === 'string' ? name : ''),
  })

  if (chosen.canceled || !chosen.filePath) return false
  stillCurrent(account)
  const asAccount: StorageRequest = (method, path, body) =>
    callJson(method, path, body, undefined, account)
  const url = await botDownloadLink(asAccount, account.api, teamId, sessionId, fileId)

  await saveDownload(account, url, chosen.filePath)

  return true
}

/**
 * Asks which file to send, then streams it into \`folder\` of the Bot's space as the account signed
 * in when the upload was asked for; null when the person closed the picker.
 */
async function upload(
  event: IpcMainInvokeEvent,
  teamId: string | undefined,
  sessionId: string,
  folder: string,
): Promise<string | null> {
  safeId(sessionId)
  if (typeof folder !== 'string') throw new Error('Invalid folder')
  const account = await agentAccount()
  const parent = BrowserWindow.fromWebContents(event.sender)
  const chosen = await dialog.showOpenDialog(parent ?? (undefined as never), {
    properties: ['openFile'],
  })
  const path = chosen.filePaths[0]

  if (chosen.canceled || !path) return null
  stillCurrent(account)
  const asAccount: StorageRequest = (method, route, body) =>
    callJson(method, route, body, undefined, account)

  return uploadBotFile(
    account,
    (file) => openUploadSlot(asAccount, account.api, teamId, sessionId, file),
    folder,
    path,
  )
}

/** The most bytes of one media read into the app to be shown; a larger one is only downloaded. */
export const MEDIA_SHOWN_MAX = 64 * 1024 * 1024
/** A media read never hangs: the app reads only a few at once and the others wait for it. */
const LINK_TIMEOUT_MS = 30_000
const MEDIA_READ_TIMEOUT_MS = 2 * 60_000

/** One file's bytes, to show a WhatsApp media inside the app; null when too large to show. */
async function readBytes(teamId: string | undefined, sessionId: string, fileId: string) {
  safeId(fileId)
  const account = await agentAccount()
  const asAccount: StorageRequest = (method, path, body) =>
    callJson(method, path, body, LINK_TIMEOUT_MS, account)
  const url = await botDownloadLink(asAccount, account.api, teamId, sessionId, fileId)

  return readDownload(account, url, MEDIA_SHOWN_MAX, MEDIA_READ_TIMEOUT_MS)
}

/** The bot files' IPC channels, spread into the app's (channels-app.ts). */
export const botStorageChannels = {
  'mexerica:stagePage': (
    e: IpcMainInvokeEvent,
    id: string,
    html: Uint8Array,
    png?: ArrayBuffer | ArrayBuffer[],
  ) => stagePage(e.sender, app.getPath('userData'), id, html, png),
  'mexerica:finishPage': (e: IpcMainInvokeEvent, id: string, keep: boolean) =>
    finishPage(e.sender, id, keep),
  'mexerica:drive': driveHandler(savedName),
  'mexerica:reportPdf': reportPdf,
  'mexerica:storageCapabilities': () => readStorageCapabilities(request),
  'mexerica:storageQuota': async () =>
    readStorageQuota(request, await readStorageCapabilities(request)),
  'mexerica:botStorage': (
    _e: unknown,
    teamId: string | undefined,
    sessionId: string,
    op: BotStorageOp,
  ) => runBotStorage(request, teamId, sessionId, op),
  'mexerica:storagePlace': (_e: unknown, teamId: string, op: StoragePlaceOp) =>
    runStoragePlace(request, teamId, op),
  'mexerica:botDeletion': (_e: unknown, teamId: string, op: BotDeletionOp) =>
    runBotDeletion(request, teamId, op),
  'mexerica:botStorageDownload': (
    e: IpcMainInvokeEvent,
    teamId: string | undefined,
    sessionId: string,
    fileId: string,
    name: string,
  ) => download(e, teamId, sessionId, fileId, name),
  'mexerica:botStorageUpload': (
    e: IpcMainInvokeEvent,
    teamId: string | undefined,
    sessionId: string,
    folder: string,
  ) => upload(e, teamId, sessionId, folder),
  'mexerica:botPageLink': async (
    _e: unknown,
    teamId: string | undefined,
    sessionId: string,
    artifactId: string,
    version: number,
    fileId?: string,
  ) => {
    const account = await agentAccount()
    const asAccount: StorageRequest = (method, path, body) =>
      callJson(method, path, body, LINK_TIMEOUT_MS, account)

    return botPageLink(asAccount, account.api, teamId, sessionId, artifactId, version, fileId)
  },
  'mexerica:botStorageBytes': (
    _e: unknown,
    teamId: string | undefined,
    sessionId: string,
    fileId: string,
  ) => readBytes(teamId, sessionId, fileId),
}
