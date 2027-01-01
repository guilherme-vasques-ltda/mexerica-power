// The photos and logos a screen may show as `foto:<id>`: images in this Agent's files, or attached
// in this very conversation. Attachments are read through the same calls the chat and the
// conversation already use, so nothing here widens who reads what.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { resolveChannelFiles } from '@/lib/agent/channel-attachments'
import { getConversationBySessionId } from '@/lib/agent/db'
import { isBotChat } from '@/lib/agent/db/archive'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { readBoundedBody } from '@/lib/agent/inbound-files'
import { resolveDownloads } from '@/lib/file-transfer/service'
import { storageContext } from '@/mexerica/bot-storage/context'
import { botSpace, providerFor } from '@/mexerica/bot-storage/files'
import { storageFiles } from '@/mexerica/bot-storage/store'
import { unwrapUploadPart } from '@/mexerica/computer-wait/rules'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { StorageBot } from '@/mexerica/bot-storage/bots'
import type { BotStorageContext } from '@/mexerica/bot-storage/files'

export type Photo = {
  id: string
  nome: string
  origem: 'conversa' | 'arquivos'
  read: () => Promise<Buffer | null>
}

/** No photo past this can fit a screen's 8 MB message once it is base64. */
export const MAX_PHOTO_BYTES = 6 * 1024 * 1024
const TYPES = ['image/png', 'image/jpeg', 'image/webp']
const MESSAGES = 20
const FILES = 50

/** PNG, JPEG or WebP by their first bytes, whatever the name or declared type says. */
export function imageType(bytes: Buffer): string | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return 'image/png'
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg'

  return bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP'
    ? 'image/webp'
    : null
}

const bounded = async (response: Response) => {
  const bytes = await readBoundedBody(response, MAX_PHOTO_BYTES)

  return bytes && Buffer.from(bytes)
}

/** The chat whose post woke the turn, else the Agent's own conversation. */
export async function conversationOf(ctx: PreviewToolContext) {
  if (ctx.turnOrigin !== 'trigger') return getConversationBySessionId(ctx.sessionId)
  const bot = await agentConversations().findOne({
    sessionId: ctx.sessionId,
    teamId: ctx.teamId,
    userId: ctx.userId,
  })
  const chat = bot?.claudeCodePreviewContext?.notebookSource?.channelId

  return chat ? getConversationBySessionId(chat) : null
}

async function attached(ctx: PreviewToolContext): Promise<Photo[]> {
  const conversation = await conversationOf(ctx)

  if (conversation?.teamId !== ctx.teamId || conversation.userId !== ctx.userId) return []
  const posts = await agentMessages()
    .find(
      {
        sessionId: conversation.sessionId,
        userId: ctx.userId,
        $or: [{ 'parts.type': 'transfer-upload' }, { 'parts.data.type': 'transfer-upload' }],
      },
      { projection: { parts: 1 } },
    )
    .sort({ index: -1 })
    .limit(MESSAGES)
    .toArray()
  const groups = posts.flatMap(({ parts }) =>
    (parts ?? []).flatMap((part) => {
      const groupId = unwrapUploadPart(part)?.groupId

      return typeof groupId === 'string' ? [groupId] : []
    }),
  )
  const scope = {
    teamId: new ObjectId(ctx.teamId),
    userId: ctx.userId,
    sessionId: conversation.sessionId,
  }
  const found = await Promise.all(
    [...new Set(groups)].map((groupId) =>
      (isBotChat(conversation)
        ? resolveChannelFiles(conversation, groupId)
        : resolveDownloads(scope, groupId)
      ).then(
        (group) => group.files,
        // Expired, or not this conversation's: it is simply not there.
        () => [],
      ),
    ),
  )

  return found.flat().flatMap((file): Photo[] => {
    const url = file.downloadUrl

    return url && TYPES.includes(file.contentType ?? '')
      ? [
          {
            id: file.id,
            nome: file.fileName,
            origem: 'conversa',
            read: async () => bounded(await fetch(url, { redirect: 'error' })),
          },
        ]
      : []
  })
}

async function kept(bot: StorageBot, context: BotStorageContext): Promise<Photo[]> {
  const space = await botSpace(bot)
  const files = await storageFiles()
    .find({
      spaceId: space._id,
      state: 'ready',
      trashedAt: { $exists: false },
      safetyHeld: { $ne: true },
      contentType: { $in: TYPES },
    })
    .sort({ createdAt: -1 })
    .limit(FILES)
    .toArray()

  return files.map((file) => ({
    id: file._id,
    nome: file.name,
    origem: 'arquivos',
    read: async () => {
      const stored = await (await providerFor(context, file.location)).read(file.objectKey)

      return stored && bounded(new Response(stored.body))
    },
  }))
}

export async function screenPhotos(
  ctx: PreviewToolContext,
  bot: StorageBot,
  files: () => BotStorageContext | null = () =>
    config.mexericaBotStorage.enabled ? storageContext() : null,
): Promise<Photo[]> {
  const context = files()
  const [fromChat, fromFiles] = await Promise.all([
    attached(ctx),
    context ? kept(bot, context) : [],
  ])

  return [...fromChat, ...fromFiles]
}
