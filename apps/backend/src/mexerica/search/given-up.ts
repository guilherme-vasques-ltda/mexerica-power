// Files given up because the reader stopped, not because they have no text (MEP-1847).
import { FILE_TYPES } from './file-reader'
import { attachmentTexts } from './store'

/** From 2 on, a reader that stops is tried again; before, its file was given up at once. */
export const PDF_EXTRACTOR_VERSION = 2

/**
 * Files an earlier version gave up wait once more; one over the size limit was never tried. So does
 * a .zip it kept with names only, no line of text under any: those stay if it cannot be read now.
 */
export async function requeueGivenUp(): Promise<void> {
  const now = new Date()

  await attachmentTexts().updateMany(
    {
      extractorVersion: { $lt: PDF_EXTRACTOR_VERSION },
      $or: [
        { state: 'unreadable', attempts: { $gt: 0 } },
        {
          state: 'read',
          mimeType: FILE_TYPES.zip,
          truncated: true,
          extractedText: { $not: /\n/u },
        },
      ],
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
