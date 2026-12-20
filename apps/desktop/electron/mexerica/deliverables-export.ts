// Saving a project's deliverables as a ZIP (MEP-1298): the same native save dialog the app uses
// for text exports and downloads, writing the ZIP bytes the page built.
import { writeFile } from 'node:fs/promises'

import { BrowserWindow, dialog } from 'electron'

import type { IpcMainInvokeEvent } from 'electron'

const MAX_ZIP_BYTES = 60 * 1024 * 1024

/** The filename offered in the save dialog: one safe segment ending in `.zip`. */
function stripTrailingDotsAndSpaces(value: string): string {
  let end = value.length

  while (end > 0 && (value[end - 1] === '.' || value[end - 1] === ' ')) end -= 1

  return value.slice(0, end)
}

export function suggestedZipName(value: unknown): string {
  const raw = typeof value === 'string' ? value : ''
  const clean = stripTrailingDotsAndSpaces(
    raw
      .replace(/[<>:"/\\|?*\p{Cc}]/gu, '')
      .trim()
      .slice(0, 120),
  )

  if (!clean) return 'deliverables.zip'

  return clean.toLowerCase().endsWith('.zip') ? clean : `${clean}.zip`
}

export const deliverablesExportChannels = {
  'mexerica:saveDeliverablesZip': async (
    event: IpcMainInvokeEvent,
    defaultPath: unknown,
    bytes: unknown,
  ): Promise<{ saved: boolean; path?: string }> => {
    if (!(bytes instanceof Uint8Array) || bytes.length === 0 || bytes.length > MAX_ZIP_BYTES)
      throw new Error('Invalid ZIP')
    const parent = BrowserWindow.fromWebContents(event.sender)
    const options = {
      defaultPath: suggestedZipName(defaultPath),
      filters: [{ name: 'ZIP', extensions: ['zip'] }],
    }
    const chosen =
      parent && !parent.isDestroyed()
        ? await dialog.showSaveDialog(parent, options)
        : await dialog.showSaveDialog(options)

    if (chosen.canceled || !chosen.filePath) return { saved: false }
    await writeFile(chosen.filePath, bytes)

    return { saved: true, path: chosen.filePath }
  },
} as const
