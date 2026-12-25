// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { plainText } from '@/lib/push/turn-outcome'

import { agentConversations, agentMessages } from './db/shared'
import { parseMessageMetadata } from './message-metadata'
import { withCurrentAgentNames } from './sender-names'

import type { AgentConversation } from './db/shared'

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
  // A system wake-up (a channel's new messages) is not something anyone said.
  'metadata.sender.type': { $ne: 'system' },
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

  return preview(message, conversation, viewerId)
}

/**
 * `lastMessage` for a page of stored chats, in their order, with one read for all of them.
 * A row that cannot be read has none.
 */
export async function lastMessagesOf(
  conversations: Chat[],
  viewerId: string,
): Promise<(LastMessage | null | undefined)[]> {
  let newest: Map<string, StoredMessage | undefined>

  try {
    newest = await newestMessages(conversations)
  } catch {
    // One malformed message fails the read of the whole page: alone, it costs only its own row.
    return Promise.all(
      conversations.map((conversation) => lastMessage(conversation, viewerId).catch(() => null)),
    )
  }

  return Promise.all(
    conversations.map((conversation) =>
      preview(newest.get(conversation.sessionId), conversation, viewerId).catch(() => null),
    ),
  )
}

/** Each chat's newest shown message, by session: a session belongs to one conversation. */
async function newestMessages(
  conversations: Chat[],
): Promise<Map<string, StoredMessage | undefined>> {
  if (conversations.length === 0) return new Map()
  const rows = await agentConversations()
    .aggregate<{ sessionId: string; newest: StoredMessage[] }>([
      { $match: { sessionId: { $in: conversations.map(({ sessionId }) => sessionId) } } },
      { $project: { _id: 0, sessionId: 1, userId: 1 } },
      {
        $lookup: {
          from: agentMessages().collectionName,
          let: { sessionId: '$sessionId', userId: '$userId' },
          pipeline: [
            {
              $match: {
                // Both, as `lastMessage` does: the session alone could show another user's messages.
                $expr: {
                  $and: [{ $eq: ['$userId', '$$userId'] }, { $eq: ['$sessionId', '$$sessionId'] }],
                },
                ...SHOWN,
              },
            },
            { $sort: { index: -1 } },
            { $limit: 1 },
            { $project: PREVIEW_FIELDS },
          ],
          as: 'newest',
        },
      },
    ])
    .toArray()

  return new Map(rows.map((row) => [row.sessionId, row.newest[0]]))
}

async function preview(
  message: StoredMessage | undefined,
  conversation: Chat,
  viewerId: string,
): Promise<LastMessage | undefined> {
  if (!message) return undefined
  const parts = message.parts ?? []
  // An agent's reply ends with its answer, so the last text says the most.
  const text = parts
    .flatMap((part) =>
      part.type === 'text' && typeof part.text === 'string' && part.text.trim() ? [part.text] : [],
    )
    .at(-1)
  const files = parts.some((part) => FILE_PARTS.has(part.type as string))

  if (!text && !files) return undefined
  const metadata = parseMessageMetadata(message.metadata)
  const mine = metadata?.sender.id === viewerId
  // Only a group chat's row names its sender, so only it looks the name up.
  const sender =
    conversation.kind === 'channel' && metadata && !mine
      ? (await withCurrentAgentNames([{ metadata }], conversation.teamId))[0]?.metadata.sender
      : undefined
  const from = sender && shortName(sender.type, sender.displayName)

  return {
    text: plainText(text?.slice(0, PREVIEW_CHARS) ?? ''),
    ...(from ? { from } : {}),
    ...(mine ? { mine: true as const } : {}),
  }
}

/** A person by their first name, as iMessage does; an agent's title is its only name. */
function shortName(type: string, displayName: string): string {
  return type === 'user' ? (displayName.trim().split(/\s+/)[0] ?? displayName) : displayName
}
