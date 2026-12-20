// Saving a project's deliverables as a ZIP (MEP-1298): the same native save dialog the app uses
// for downloads. Only the dialog picks the path; main checks the bytes are one ZIP within the limit.
import { writeFile } from 'node:fs/promises'

import { BrowserWindow, dialog } from 'electron'

import {
  ZIP_LIMITS,
  safeFileName,
} from '../../src/mexerica/projects-area/deliverables/exportZip.ts'

import type { IpcMainInvokeEvent } from 'electron'

const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04]

/** The filename offered in the save dialog: one safe segment ending in `.zip`. */
export const suggestedZipName = (value: unknown): string =>
  safeFileName(typeof value === 'string' ? value : '', '.zip', 'deliverables')

function zipBytes(value: unknown): Uint8Array {
  if (
    !(value instanceof Uint8Array) ||
    value.length > ZIP_LIMITS.maxBytes ||
    !ZIP_SIGNATURE.every((byte, index) => value[index] === byte)
  )
    throw new Error('Invalid ZIP')

  return value
}

export const deliverablesExportChannels = {
  'mexerica:saveDeliverablesZip': async (
    event: IpcMainInvokeEvent,
    defaultPath: unknown,
    bytes: unknown,
  ): Promise<{ saved: boolean; path?: string }> => {
    const zip = zipBytes(bytes)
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
    await writeFile(chosen.filePath, zip)

    return { saved: true, path: chosen.filePath }
  },
} as const
