// Where the bot's transcription tool reads a file from (MEP-191 T8): a file posted in this
// conversation, read as the chat reads it, or a file of the bot's own storage, as its own tools read
// it. Nothing here keeps a copy; the bytes go straight on to the provider.
import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { resolveChannelFiles } from '@/lib/agent/channel-attachments'
import { AppError } from '@/lib/errors'
import { storageContext } from '@/mexerica/bot-storage/context'
import { botSpace, fileInSpace, providerFor } from '@/mexerica/bot-storage/files'

import type { StorageBot } from '@/mexerica/bot-storage/bots'

export type MediaFile = {
  size: number
  contentType: string | null
  open(): Promise<ReadableStream<Uint8Array>>
}

const missing = (message: string) => new AppError(404, 'transcription_media_not_found', message)

/** A ready file of a transfer group posted in this conversation, by name when it holds several. */
export async function attachmentMedia(
  at: { sessionId: string; teamId: string },
  groupId: string,
  fileName: string | undefined,
  fetcher: typeof fetch = fetch,
): Promise<MediaFile> {
  const chat = await getConversationBySessionId(at.sessionId)

  if (chat?.teamId !== at.teamId) throw missing('No such attachment in this conversation')
  const group = await resolveChannelFiles(chat, groupId).catch(() => {
    throw missing('No such attachment in this conversation')
  })
  const ready = group.files.filter((file) => file.status === 'ready' && file.downloadUrl)
  const found =
    fileName === undefined
      ? ready.length === 1
        ? ready[0]
        : undefined
      : ready.find((file) => file.fileName === fileName)

  if (!found?.downloadUrl) {
    throw missing(
      fileName === undefined ? 'Name the file: the attachment holds several' : 'No such file',
    )
  }
  const url = found.downloadUrl

  return {
    size: found.size ?? 0,
    contentType: found.contentType,
    open: async () => {
      const response = await fetcher(url, { redirect: 'error' })

      if (!response.ok || !response.body) throw missing('The attachment is no longer available')

      return response.body
    },
  }
}

/** A ready file of the bot's own storage. */
export async function storedMedia(bot: StorageBot, fileId: string): Promise<MediaFile> {
  if (!config.mexericaBotStorage.enabled) throw missing('Bot storage is off')
  const file = await fileInSpace(await botSpace(bot), fileId).catch(() => {
    throw missing('No such file in your storage')
  })

  if (file.state !== 'ready' || file.trashedAt) throw missing('This file is not available')
  const provider = await providerFor(storageContext(), file.location)

  return {
    size: file.size,
    contentType: file.contentType,
    open: async () => {
      const stored = await provider.read(file.objectKey)

      if (!stored) throw missing('This file is not available')

      return stored.body
    },
  }
}
