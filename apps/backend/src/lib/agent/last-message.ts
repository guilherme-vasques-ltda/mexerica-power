// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { plainText } from '@/lib/push/turn-outcome'
import { perTranscript } from '@/mexerica/chat-list/per-transcript'
import { newestMessagesOf } from '@/mexerica/chat-list/newest-messages'
import { CONFIRMATION_DEADLINE_SENDER } from '@/mexerica/workflows/confirmation/model'

import { agentMessages } from './db/shared'
import { parseMessageMetadata } from './message-metadata'
import { withCurrentAgentNames } from './sender-names'

import type { AgentConversation } from './db/shared'
import type { MessageMetadata } from './message-metadata'

/**
 * A chat's newest message, for its list row's preview. `text` is plain text,
 * as a notification shows it, so no client renders markdown syntax; it is
 * empty when the message only carries files.
 * `from` names who sent it in a group chat, unless it was the viewer;
 * `mine` says the viewer sent it.
 */
export type LastMessage = { text: string; from?: string; mine?: true }

const PREVIEW_CHARS = 300
const FILE_PARTS = new Set(['file', 'transfer-upload', 'transfer-download'])

type Part = { type?: unknown; text?: unknown }
type StoredMessage = { parts?: Part[]; metadata?: unknown }
type Chat = Pick<AgentConversation, 'sessionId' | 'userId' | 'teamId'> & { kind?: string }

/** The messages a preview may show; the newest of them is the one it does. */
const SHOWN = {
  // Skip a turn's tool-only messages, so the preview holds while an agent works.
  'parts.type': { $in: ['text', ...FILE_PARTS] },
  // Skip system wake-ups, but show a confirmation deadline meant for the reader.
  $or: [
    { 'metadata.sender.type': { $ne: 'system' } },
    { 'metadata.sender.id': CONFIRMATION_DEADLINE_SENDER },
  ],
}

/** Only short text and file markers leave the database: a turn's tool output can be large. */
const PREVIEW_FIELDS = {
  _id: 0,
  metadata: 1,
  parts: {
    $map: {
      input: {
        $filter: {
          input: '$parts',
          cond: { $in: ['$$this.type', ['text', ...FILE_PARTS]] },
        },
      },
      in: {
        type: '$$this.type',
        text: { $substrCP: [{ $ifNull: ['$$this.text', ''] }, 0, PREVIEW_CHARS] },
      },
    },
  },
}

export async function lastMessage(
  conversation: Chat,
  viewerId: string,
): Promise<LastMessage | undefined> {
  const [message] = await agentMessages()
    .find({ sessionId: conversation.sessionId, userId: conversation.userId, ...SHOWN })
    .sort({ index: -1 })
    .limit(1)
    .project<StoredMessage>(PREVIEW_FIELDS)
    .toArray()

  return (await previews([{ conversation, ...summary(message) }], viewerId))[0]
}

/**
 * `lastMessage` for a page of one team's stored chats, in their order, with one read for all of
 * their messages and one for the names. A row that cannot be read has none.
 */
export async function lastMessagesOf(
  conversations: Chat[],
  viewerId: string,
): Promise<(LastMessage | null | undefined)[]> {
  try {
    const newest = await recentPreviews(conversations)

    return await previews(
      conversations.map((conversation) => ({
        conversation,
        ...newest.get(conversation.sessionId),
      })),
      viewerId,
    )
  } catch {
    // One malformed message fails the read of the whole page: alone, it costs only its own row.
    return Promise.all(
      conversations.map((conversation) => lastMessage(conversation, viewerId).catch(() => null)),
    )
  }
}

const recentPreviews = perTranscript(async (rows) => {
  const messages = await newestMessagesOf<StoredMessage>(rows, {
    shown: SHOWN,
    limit: 1,
    fields: PREVIEW_FIELDS,
  })

  return new Map(Array.from(messages, ([id, page]) => [id, summary(page[0])]))
})

type Newest = { conversation: Chat; text?: string; metadata?: MessageMetadata }

async function previews(parsed: Newest[], viewerId: string): Promise<(LastMessage | undefined)[]> {
  // Only a group chat's row names its sender, so only those names are looked up.
  const named = await withCurrentAgentNames(
    parsed.filter(({ conversation }) => conversation.kind === 'channel'),
    parsed[0]?.conversation.teamId,
  )
  const bySession = new Map(named.map((row) => [row.conversation.sessionId, row]))

  return parsed.map((row) => preview(bySession.get(row.conversation.sessionId) ?? row, viewerId))
}

function summary(message?: StoredMessage): Omit<Newest, 'conversation'> {
  if (!message) return {}
  const parts = message.parts ?? []
  // An agent's reply ends with its answer, so the last text says the most.
  const text = parts
    .flatMap((part) =>
      part.type === 'text' && typeof part.text === 'string' && part.text.trim() ? [part.text] : [],
    )
    .at(-1)
  const files = parts.some((part) => FILE_PARTS.has(part.type as string))

  if (!text && !files) return {}
  const meta = parseMessageMetadata(message.metadata)

  return {
    text: plainText(text?.slice(0, PREVIEW_CHARS) ?? ''),
    ...(meta && {
      metadata: {
        version: meta.version,
        sender: meta.sender,
        source: meta.source,
        sentAt: meta.sentAt,
      },
    }),
  }
}

function preview(
  { conversation, text, metadata }: Newest,
  viewerId: string,
): LastMessage | undefined {
  if (text === undefined) return undefined
  const mine = metadata?.sender.id === viewerId
  const sender = conversation.kind === 'channel' && !mine ? metadata?.sender : undefined
  const from = sender && shortName(sender.type, sender.displayName)

  return {
    text,
    ...(from ? { from } : {}),
    ...(mine ? { mine: true as const } : {}),
  }
}

/** A person by their first name, as iMessage does; an agent's title is its only name. */
function shortName(type: string, displayName: string): string {
  return type === 'user' ? (displayName.trim().split(/\s+/)[0] ?? displayName) : displayName
}
