// A bot's conversations as one readable JSON file (MEP-180 S10). Only what the person may already
// read goes in; an attachment is named, never copied, and no link or inline bytes leave with it.
import { getReadableConversation } from '@/lib/agent/db'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { redactSecrets } from '@/lib/secrets/scan'

import { BotStorageError } from './files'

import type { FileHandle } from 'node:fs/promises'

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

/** Whatever a person typed is masked like the backup is: a token pasted in a chat stays out. */
const mask = async (value: unknown) => {
  const text = textOf(value)

  return text === undefined ? undefined : (await redactSecrets(text)).redacted
}

async function message(row: AgentMessage) {
  const parts = row.parts as Part[]
  const attachments = await Promise.all(
    parts
      .filter((part) => part?.type === 'file' || part?.type === 'image')
      .map(async (part) => ({
        name: await mask(textOf(part.filename) ?? part.name),
        mediaType: textOf(part.mediaType),
      })),
  )

  return {
    id: row.messageId,
    role: row.role,
    author: await mask(row.metadata?.sender?.displayName),
    at: (row.metadata?.sentAt ? new Date(row.metadata.sentAt) : row.createdAt).toISOString(),
    text: await mask(
      parts
        .filter((part) => part?.type === 'text')
        .map((part) => textOf(part.text) ?? '')
        .join('\n'),
    ),
    ...(attachments.length ? { attachments } : {}),
  }
}

/** The bot's conversations, its own, its 1:1 chats and its groups, read one at a time. */
function candidates(bot: AgentConversation, only?: string) {
  return agentConversations()
    .find(
      {
        teamId: bot.teamId,
        $or: [{ sessionId: bot.sessionId }, { agentSessionIds: bot.sessionId }],
        ...(only ? { sessionId: only } : {}),
      },
      { projection: { sessionId: 1 } },
    )
    .sort({ createdAt: 1 })
}

/** The same messages the history shows: the conversation's own, kept under its owner. */
const historyOf = (conversation: AgentConversation) => ({
  sessionId: conversation.sessionId,
  userId: conversation.userId,
})

/** Room kept for the closing brackets and the count of what was left out. */
const TAIL = 160
const FLUSH = 64 * 1024

/** Writes in small batches, so no more than one batch is ever held. */
function writer(out: FileHandle) {
  let pending: string[] = []
  let held = 0
  let bytes = 0

  const flush = async () => {
    if (!pending.length) return
    await out.write(pending.join(''))
    pending = []
    held = 0
  }

  return {
    get bytes() {
      return bytes
    },
    async push(text: string) {
      const size = Buffer.byteLength(text)

      bytes += size
      held += size
      pending.push(text)
      if (held >= FLUSH) await flush()
    },
    flush,
  }
}

/**
 * Writes the history into `out` as it is read, up to `maxBytes`: what does not fit is left out and
 * counted, so memory never holds more than a batch. One conversation when `only` names it, else
 * every one of the bot's the person can read.
 */
export async function exportConversations(
  bot: AgentConversation,
  userId: string,
  out: FileHandle,
  options: { only?: string; maxBytes: number; at: Date },
) {
  const file = writer(out)
  const left = { conversations: 0, messages: 0 }
  const fits = (text: string) => file.bytes + Buffer.byteLength(text) + TAIL <= options.maxBytes
  const header = `{"format":"mexerica-conversations","version":1,"exportedAt":${JSON.stringify(options.at.toISOString())},"bot":${JSON.stringify({ id: bot.sessionId, name: await mask(bot.title) })},"conversations":[`

  if (!fits(header)) throw tooLarge()
  await file.push(header)
  let written = 0
  let full = false
  const rows = candidates(bot, options.only)

  try {
    for await (const row of rows) {
      const conversation = await getReadableConversation(row.sessionId, userId, bot.teamId)

      if (!conversation) continue
      if (full) {
        left.conversations++
        continue
      }
      const opener = `${written ? ',' : ''}{"id":${JSON.stringify(conversation.sessionId)},"title":${JSON.stringify((await mask(conversation.title)) ?? '')},"messages":[`

      if (!fits(opener)) {
        full = true
        left.conversations++
        continue
      }
      await file.push(opener)
      written++
      const messages = agentMessages().find(historyOf(conversation)).sort({ index: 1 })
      let first = true

      try {
        for await (const stored of messages) {
          const line = `${first ? '' : ','}${JSON.stringify(await message(stored))}`

          if (!fits(line)) {
            full = true
            left.messages = await agentMessages().countDocuments({
              ...historyOf(conversation),
              index: { $gte: stored.index },
            })
            break
          }
          await file.push(line)
          first = false
        }
      } finally {
        await messages.close()
      }
      await file.push(']}')
    }
  } finally {
    await rows.close()
  }
  if (options.only && !written && !left.conversations)
    throw new BotStorageError(404, 'not_found', 'Conversation not found')
  await file.push(`],"left":${JSON.stringify(left)}}`)
  await file.flush()

  return { size: file.bytes, conversations: written, left }
}
