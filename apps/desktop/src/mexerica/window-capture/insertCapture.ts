import { api } from '../../api'
import { pastedTextChip } from '../../components/agent/panel/composerPastedText'
import { insertChipIntoEditor } from '../../components/agent/panel/composerSerialize'

import { redactCapturedText, windowTextChipLabel } from './captureText'

import type { WindowCaptureInsert } from './composerTarget'

export type SaveCaptureImage = typeof api.savePastedAttachments

export async function saveWindowCaptureImage(
  bytes: Uint8Array | number[],
  save: SaveCaptureImage = api.savePastedAttachments,
): Promise<string[]> {
  const normalized = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)

  if (normalized.length === 0) return []
  const buffer = normalized.buffer.slice(
    normalized.byteOffset,
    normalized.byteOffset + normalized.byteLength,
  ) as ArrayBuffer

  return save({
    paths: [],
    files: [{ name: `janela-${String(Date.now())}.png`, type: 'image/png', bytes: buffer }],
  })
}

export async function insertWindowCapture(
  input: WindowCaptureInsert,
  deps: {
    editor: HTMLDivElement | null
    addFiles: (paths: string[]) => void
    syncEmpty: () => void
    saveImage?: SaveCaptureImage
  },
): Promise<void> {
  if (input.bytes && input.bytes.length > 0) {
    const paths = await saveWindowCaptureImage(input.bytes, deps.saveImage)

    if (paths.length > 0) deps.addFiles(paths)
  }
  const text = input.text ? redactCapturedText(input.text).trim() : ''

  if (!text || !deps.editor) return
  const count = input.count && input.count > 0 ? input.count : 1

  insertChipIntoEditor(deps.editor, pastedTextChip(text, windowTextChipLabel(count)))
  deps.syncEmpty()
}
