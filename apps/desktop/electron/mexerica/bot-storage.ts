import { createWriteStream } from 'node:fs'
import { rename, rm } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { BrowserWindow, dialog } from 'electron'

import {
  botDownloadLink,
  readStorageCapabilities,
  readStorageQuota,
  runBotStorage,
} from '../../src/mexerica/files/client.ts'
import { safeId } from '../../src/mexerica/files/contract.ts'
import { callJson } from '../agent/http.ts'

import type { StorageRequest } from '../../src/mexerica/files/client.ts'
import type { BotStorageOp } from '../../src/mexerica/files/contract.ts'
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

/** Asks where to save one file, then fetches its bytes from the short-lived signed link. */
async function download(
  event: IpcMainInvokeEvent,
  teamId: string | undefined,
  sessionId: string,
  fileId: string,
  name: string,
): Promise<boolean> {
  safeId(fileId)
  const parent = BrowserWindow.fromWebContents(event.sender)
  const chosen = await dialog.showSaveDialog(parent ?? (undefined as never), {
    defaultPath: savedName(typeof name === 'string' ? name : ''),
  })

  if (chosen.canceled || !chosen.filePath) return false
  const url = await botDownloadLink(request, teamId, sessionId, fileId)
  const response = await fetch(url, { signal: AbortSignal.timeout(10 * 60_000) })

  if (!response.ok || !response.body) throw new Error('Could not download the file')
  const temporary = `${chosen.filePath}.${crypto.randomUUID()}.partial`

  try {
    await pipeline(
      Readable.fromWeb(response.body as never),
      createWriteStream(temporary, { flags: 'wx', mode: 0o600 }),
    )
    await rename(temporary, chosen.filePath)

    return true
  } finally {
    await rm(temporary, { force: true })
  }
}

/** The bot files' IPC channels, spread into the app's (channels-app.ts). */
export const botStorageChannels = {
  'mexerica:storageCapabilities': () => readStorageCapabilities(request),
  'mexerica:storageQuota': async () =>
    readStorageQuota(request, await readStorageCapabilities(request)),
  'mexerica:botStorage': (
    _e: unknown,
    teamId: string | undefined,
    sessionId: string,
    op: BotStorageOp,
  ) => runBotStorage(request, teamId, sessionId, op),
  'mexerica:botStorageDownload': (
    e: IpcMainInvokeEvent,
    teamId: string | undefined,
    sessionId: string,
    fileId: string,
    name: string,
  ) => download(e, teamId, sessionId, fileId, name),
}
