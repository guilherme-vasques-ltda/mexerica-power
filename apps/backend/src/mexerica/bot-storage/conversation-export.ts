// A bot's conversations as one readable JSON file (MEP-180 S10). Only what the person may already
// read goes in; an attachment is named, never copied, and no link or inline bytes leave with it.
import { getReadableConversation } from '@/lib/agent/db'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'

import { BotStorageError } from './files'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db'

type Part = {
  type?: unknown
  text?: unknown
  mediaType?: unknown
  filename?: unknown
  name?: unknown
}

const tooLarge = () =>
  new BotStorageError(413, 'storage_export_too_large', 'This export is larger than a file can be')

const textOf = (value: unknown) => (typeof value === 'string' ? value : undefined)

function message(row: AgentMessage) {
  const parts = row.parts as Part[]
  const attachments = parts
    .filter((part) => part?.type === 'file' || part?.type === 'image')
    .map((part) => ({
      name: textOf(part.filename) ?? textOf(part.name),
      mediaType: textOf(part.mediaType),
    }))

  return {
    id: row.messageId,
    role: row.role,
    author: row.metadata?.sender.displayName,
    at: (row.metadata?.sentAt ? new Date(row.metadata.sentAt) : row.createdAt).toISOString(),
    text: parts
      .filter((part) => part?.type === 'text')
      .map((part) => textOf(part.text) ?? '')
      .join('\n'),
    ...(attachments.length ? { attachments } : {}),
  }
}

/** The bot's conversations the person can read: the bot's own, its 1:1 chats and its groups. */
async function readable(bot: AgentConversation, userId: string, only?: string) {
  const rows = await agentConversations()
    .find(
      {
        teamId: bot.teamId,
        $or: [{ sessionId: bot.sessionId }, { agentSessionIds: bot.sessionId }],
        ...(only ? { sessionId: only } : {}),
      },
      { projection: { sessionId: 1 } },
    )
    .sort({ createdAt: 1 })
    .toArray()
  const found: AgentConversation[] = []

  for (const row of rows) {
    const conversation = await getReadableConversation(row.sessionId, userId, bot.teamId)

    if (conversation) found.push(conversation)
  }

  return found
}

/**
 * The history, built up to `maxBytes` and given up past it: nothing is stored when it does not fit.
 * One conversation when `only` names it, else every one of the bot's the person can read.
 */
export async function exportConversations(
  bot: AgentConversation,
  userId: string,
  options: { only?: string; maxBytes: number; at: Date },
) {
  const conversations = await readable(bot, userId, options.only)

  if (options.only && !conversations.length)
    throw new BotStorageError(404, 'not_found', 'Conversation not found')
  const chunks: string[] = []
  let bytes = 0
  const push = (text: string) => {
    bytes += Buffer.byteLength(text)
    if (bytes > options.maxBytes) throw tooLarge()
    chunks.push(text)
  }

  push(
    `{"format":"mexerica-conversations","version":1,"exportedAt":${JSON.stringify(options.at.toISOString())},"bot":${JSON.stringify({ id: bot.sessionId, name: bot.title })},"conversations":[`,
  )
  for (const [n, conversation] of conversations.entries()) {
    push(
      `${n ? ',' : ''}{"id":${JSON.stringify(conversation.sessionId)},"title":${JSON.stringify(conversation.title ?? '')},"messages":[`,
    )
    const cursor = agentMessages()
      .find({ sessionId: conversation.sessionId })
      .sort({ index: 1, messageId: 1 })
    let first = true

    try {
      for await (const row of cursor) {
        push(`${first ? '' : ','}${JSON.stringify(message(row))}`)
        first = false
      }
    } finally {
      await cursor.close()
    }
    push(']}')
  }
  push(']}')

  return { bytes: Buffer.from(chunks.join('')), conversations: conversations.length }
}
