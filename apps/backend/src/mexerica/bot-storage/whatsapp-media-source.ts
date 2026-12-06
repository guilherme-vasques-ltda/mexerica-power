// Where the transcription reads a WhatsApp media the bot storage keeps: the saved file. The
// bridge hands each media out once, and with the storage on it is the storage that takes it.
import { AppError } from '@/lib/errors'
import { inboxMessages } from '@/mexerica/whatsapp/inbox-docs'
import { SAVING_MS, storedView } from '@/mexerica/whatsapp/stored-media'

import { providerFor } from './files'
import { storageFiles } from './store'

import type { BotStorageContext } from './files'
import type { StoredMediaSource } from '@/mexerica/transcription/media-upload'
import type { TranscriptTarget } from '@/mexerica/whatsapp/inbox-transcript'

/**
 * The saved file of a received media, read as a stream when sent; `wait` while it is being saved,
 * and `not_saved` when it was not, or has been removed since. A message the storage never marked
 * in SAVING_MS after it was queued counts as not saved, so nothing waits for ever.
 */
export async function storedMediaSource(
  ctx: BotStorageContext,
  target: TranscriptTarget,
  since: Date,
  now = new Date(),
): Promise<StoredMediaSource> {
  const message = target.messageId
    ? await inboxMessages().findOne({ _id: target.messageId }, { projection: { stored: 1 } })
    : null

  if (!message?.stored) {
    return now.getTime() - since.getTime() > SAVING_MS ? { kind: 'not_saved' } : { kind: 'wait' }
  }
  const view = storedView(message.stored, now)

  if (view.state === 'saving') return { kind: 'wait' }
  const file =
    view.state === 'saved' && view.fileId
      ? await storageFiles().findOne({
          _id: view.fileId,
          state: 'ready',
          trashedAt: { $exists: false },
        })
      : null

  if (!file) return { kind: 'not_saved' }
  const provider = await providerFor(ctx, file.location)

  const messageId = target.messageId

  return {
    kind: 'file',
    still: async () =>
      (await inboxMessages().countDocuments(
        { _id: messageId, 'stored.state': 'saved', 'stored.fileId': file._id },
        { limit: 1 },
      )) > 0,
    file: {
      size: file.size,
      contentType: file.contentType,
      open: async () => {
        const read = await provider.read(file.objectKey)

        if (!read) {
          throw new AppError(502, 'transcription_media_not_saved', 'The saved media is gone')
        }

        return read.body
      },
    },
  }
}
