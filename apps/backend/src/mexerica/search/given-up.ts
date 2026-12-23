// Files given up because the reader stopped, not because they have no text (MEP-1847).
import { attachmentTexts } from './store'

/** From 2 on, a reader that stops is tried again; before, its file was given up at once. */
export const PDF_EXTRACTOR_VERSION = 2

/** Files an earlier version gave up wait once more; one over the size limit was never tried. */
export async function requeueGivenUp(): Promise<void> {
  const now = new Date()

  await attachmentTexts().updateMany(
    {
      state: 'unreadable',
      attempts: { $gt: 0 },
      extractorVersion: { $lt: PDF_EXTRACTOR_VERSION },
    },
    {
      $set: {
        state: 'pending',
        attempts: 0,
        retryAt: now,
        updatedAt: now,
        extractorVersion: PDF_EXTRACTOR_VERSION,
      },
    },
  )
}
