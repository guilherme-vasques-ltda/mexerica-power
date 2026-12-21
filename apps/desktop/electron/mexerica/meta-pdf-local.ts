import { randomUUID } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { basename } from 'node:path'

import { BrowserWindow, dialog } from 'electron'

import { checkAccount, metaPdfError } from '../main/mexerica/engine/meta-pdf/connection.ts'
import { metaPdfPageCount } from '../main/mexerica/engine/meta-pdf/document.ts'
import { responsesAttachmentLimits } from '../main/mexerica/engine/responses-attachment-bytes.ts'

import { sameFile, verifiedBytes } from './responses-attachment-local-bytes.ts'

import type { MetaPdfAccount } from '../main/mexerica/engine/meta-pdf/connection.ts'
import type { MetaPdfFile } from '../main/mexerica/engine/meta-pdf/document.ts'
import type { WebContents } from 'electron'

export async function pickMetaPdf(
  sender: WebContents,
  context: MetaPdfAccount,
): Promise<MetaPdfFile> {
  checkAccount(context)
  const window = BrowserWindow.fromWebContents(sender)

  if (!window) throw metaPdfError('unavailable')
  const pick = await dialog.showOpenDialog(window, {
    properties: ['openFile', 'dontAddToRecent'],
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  })

  checkAccount(context)
  const [path] = pick.filePaths

  if (pick.canceled || !path || pick.filePaths.length !== 1) throw metaPdfError('cancelled')
  const stat = lstatSync(path, { bigint: true })

  if (!stat.isFile() || stat.size < 1n || stat.size > BigInt(responsesAttachmentLimits.bytes))
    throw metaPdfError('invalid_media')
  const check = () => {
    checkAccount(context)
    if (!sameFile(stat, lstatSync(path, { bigint: true }))) throw metaPdfError('invalid_media')
  }
  const original = await verifiedBytes(path, stat, check)
  let pages: number

  try {
    pages = await metaPdfPageCount(original)
    check()
  } finally {
    original.fill(0)
  }
  let opened: Buffer | undefined

  return {
    id: randomUUID(),
    version: randomUUID(),
    name: basename(path),
    range: { kind: 'pdf', pageCount: pages, firstPage: 1, lastPage: pages },
    size: Number(stat.size),
    check,
    open: (signal) =>
      new ReadableStream({
        async start(controller) {
          const guard = () => {
            signal.throwIfAborted()
            check()
          }
          const bytes = await verifiedBytes(path, stat, guard)

          if (signal.aborted) {
            bytes.fill(0)
            signal.throwIfAborted()
          }
          opened = bytes
          controller.enqueue(bytes)
          controller.close()
        },
      }),
    release: () => {
      opened?.fill(0)
      opened = undefined
    },
  }
}
