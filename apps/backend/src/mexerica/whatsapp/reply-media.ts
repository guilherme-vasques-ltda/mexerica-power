// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//
// A file the bot sends in one of its WhatsApp chats (MEP-1803): only from its own private storage,
// and only through the bridge on the bot's computer, which downloads it by a short link.
import { botSpace, BotStorageError, fileInSpace } from '@/mexerica/bot-storage/files'
import { objectUrl, signStorageTicket } from '@/mexerica/bot-storage/ticket'
import { fileByteLimit } from '@/mexerica/transcription/bridge-media'

import { Refused } from './refused'

import type { BotStorageContext } from '@/mexerica/bot-storage/files'
import type { BridgeMediaType } from '@/mexerica/transcription/bridge-media'
import type { BridgeClient } from './bridge-client'
import type { WhatsappNumber } from './numbers'

export const SEND_FILE_FEATURE = 'message.fileStaged'
/** Past the bridge's own 5 minutes, for the download and again for the send. */
export const SEND_FILE_TIMEOUT_MS = 6 * 60_000

export type ReplyFile = {
  fileId: string
  type: BridgeMediaType
  name: string
  mimetype: string
  bytes: number
}

/** A file the bot's computer already downloaded and holds for a minute; `drop` forgets it. */
export type StagedFile = { token: string; drop: () => Promise<void> }

const SHOWN: Partial<Record<string, BridgeMediaType>> = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'video/mp4': 'video',
  'audio/ogg': 'audio',
  'audio/mpeg': 'audio',
  'audio/mp4': 'audio',
  'audio/aac': 'audio',
}
const PLAIN_TYPE = /^[\w.+-]+\/[\w.+-]+$/

/** How WhatsApp shows a file: what it plays or previews as such, anything else as a document. */
export function whatsappKind(contentType: string): Pick<ReplyFile, 'type' | 'mimetype'> {
  const given = (contentType.split(';')[0] ?? '').trim().toLowerCase()
  const mimetype = PLAIN_TYPE.test(given) ? given : 'application/octet-stream'

  return { type: SHOWN[mimetype] ?? 'document', mimetype }
}

/** The bot's file as it would be sent, or a refusal that says in plain words why not. */
export function replyMedia(deps: {
  /** Null while the storage is off. */
  context: () => BotStorageContext | null
  bridge: (botId: string) => Promise<Pick<BridgeClient, 'features'> | null>
}) {
  return async (number: WhatsappNumber, fileId: string): Promise<ReplyFile> => {
    const ctx = deps.context()

    if (!ctx) throw new Refused('This server keeps no bot files, so none can be sent.')
    const space = await botSpace({
      teamId: number.teamId,
      sessionId: number.botId,
      userId: number.ownerId,
    })
    const file = await fileInSpace(space, fileId).catch((error: unknown) => {
      if (error instanceof BotStorageError) return null
      throw error
    })

    if (file?.state !== 'ready' || file.trashedAt)
      throw new Refused('No such file in your storage. Use a file id from bot_files_list.')
    const limit = fileByteLimit(ctx)

    if (file.size > limit)
      throw new Refused(
        `This file is too large for WhatsApp here: the limit is ${Math.floor(limit / 1024 / 1024)} MB.`,
      )
    if (file.size < 1) throw new Refused('This file is empty, so it cannot be sent.')
    const bridge = await deps.bridge(number.botId)

    if (!bridge)
      throw new Refused('The computer this WhatsApp runs on is off. Nothing was sent; try later.')
    if (!bridge.features.has(SEND_FILE_FEATURE))
      throw new Refused(
        'WhatsApp on the bot’s computer needs an update before it can send files. Nothing was sent.',
      )

    return {
      fileId: file._id,
      name: file.name,
      bytes: file.size,
      ...whatsappKind(file.contentType),
    }
  }
}

/** The bridge's own fields for a file, with a link that opens only it, for minutes. */
export const fileParams = ({ fileId, ...file }: ReplyFile) => ({
  ...file,
  url: objectUrl(signStorageTicket(fileId, 'get').ticket),
})

/**
 * Has the bot's computer download the file, which may take minutes, and hold it. Nothing goes to
 * WhatsApp yet, so the owner's choices are read again before the send.
 */
export async function stageFile(
  bridge: Pick<BridgeClient, 'request'>,
  number: Pick<WhatsappNumber, 'botId' | 'generation'>,
  file: ReplyFile,
): Promise<StagedFile> {
  const at = { account: number.botId, generation: number.generation }
  const { token } = (await bridge.request(
    'file.fetch',
    { ...at, ...fileParams(file) },
    SEND_FILE_TIMEOUT_MS,
  )) as { token: string }

  return {
    token,
    drop: async () => {
      await bridge.request('media.drop', { ...at, token }).catch(() => undefined)
    },
  }
}
