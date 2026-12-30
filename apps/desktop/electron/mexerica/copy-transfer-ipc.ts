import { join } from 'node:path'

import * as electron from 'electron'

import { COPY_TRANSFER_CHANNEL } from '../../shared/mexerica/copy-transfer.ts'
import { signedIn } from '../account-request.ts'
import { AtlasHttpError } from '../agent/http.ts'
import { resolveDownloads } from '../fileTransfer/download.ts'
import { owner } from '../main/local-ipc-owner.ts'
import { loadNativeGestures } from '../main/sidebar-gestures.ts'
import { onPageGone } from '../page-owner.ts'

import { holdClipboard, holdClipboardCount } from './copy-transfer-clipboard.ts'
import { copiedFileFormats, removeStaleCopies } from './copy-transfer-files.ts'
import { supportsTransferClipboard } from './copy-transfer-support.ts'
import { createTransferClipboard } from './copy-transfer.ts'

import type { CopyTransferResult, CopyTransferSource } from '../../shared/mexerica/copy-transfer.ts'
import type { IpcMainInvokeEvent } from 'electron'

const directory = () => join(electron.app.getPath('userData'), 'copied-transfer-files')
const copy = createTransferClipboard(
  directory,
  (path) =>
    electron.clipboard.write([
      new electron.ClipboardItem(copiedFileFormats(path, process.platform)),
    ]),
  () =>
    // Reading the content on macOS opens a permission request that blocks the app.
    process.platform === 'darwin'
      ? holdClipboardCount(loadNativeGestures().clipboardChangeCount)
      : holdClipboard(electron.clipboard),
)

const id = (value: unknown): value is string =>
  typeof value === 'string' && /^[\da-z_-]{1,128}$/i.test(value)

function isSource(value: unknown): value is CopyTransferSource {
  const source = value as Partial<CopyTransferSource> | null

  return Boolean(
    source &&
    id(source.teamId) &&
    id(source.groupId) &&
    id(source.fileId) &&
    (source.channelId === undefined || id(source.channelId)),
  )
}

async function accessFor(source: CopyTransferSource) {
  const account = await signedIn()

  return {
    signal: account.signal,
    resolve: async () => {
      let status: number | undefined

      try {
        return await resolveDownloads(source.teamId, undefined, source.groupId, source.channelId, {
          account,
          noRedirect: true,
          onHttpError: (code) => {
            status = code
          },
        })
      } catch (error) {
        if (error instanceof AtlasHttpError) status = error.status
        if (status !== undefined && [401, 403, 404, 410].includes(status)) return null
        throw error
      }
    },
  }
}

export const copyTransferChannels = {
  [COPY_TRANSFER_CHANNEL]: async (
    event: IpcMainInvokeEvent,
    source: unknown,
  ): Promise<CopyTransferResult> => {
    if (!supportsTransferClipboard() || !isSource(source)) return 'failed'
    const contents = owner(event)
    const page = new AbortController()
    const off = onPageGone(contents, () => page.abort())

    try {
      return await copy(
        source,
        () => accessFor(source),
        page.signal,
        () => electron.BrowserWindow.fromWebContents(contents)?.isFocused() === true,
      )
    } finally {
      off()
    }
  },
}

export function cleanExpiredClipboardFiles(): void {
  void removeStaleCopies(directory()).catch(() => {})
}
