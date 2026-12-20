// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { api } from '../../api'

export { createObjectUrlTracker } from './objectUrlTracker'
export type { ObjectUrlTracker } from './objectUrlTracker'

/** Saves an annotated image as a new unique file in pasted-attachments without touching the original. */
export async function saveAnnotatedAttachment(
  file: File,
): Promise<{ filePath: string; previewUrl: string }> {
  const bytes = await file.arrayBuffer()
  const saved = await api.savePastedAttachments({
    paths: [],
    files: [{ name: file.name, type: file.type, bytes }],
  })
  const filePath = saved[0]

  if (!filePath) throw new Error('Could not save annotated image')

  try {
    const thumb = await api.readImageAttachment?.(filePath)

    if (thumb?.url) return { filePath, previewUrl: thumb.url }
  } catch {
    // Fall back to an ObjectURL if thumbnail generation fails.
  }

  return { filePath, previewUrl: URL.createObjectURL(file) }
}
