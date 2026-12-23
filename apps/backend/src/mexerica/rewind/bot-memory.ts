// MEP-1787: a Bot has one memory, its own conversation, for its owner's 1:1 chat and for every group
// it is in. Rewinding the 1:1 takes out of it only the turns that were about that chat; what
// teammates said in a group stays. When the two cannot be told apart, nothing is rewound.
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { AppError } from '@/lib/errors'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { ClientSession } from 'mongodb'

type Bot = Pick<AgentConversation, 'sessionId' | 'userId'>
type Anchor = { index: number; createdAt: Date }

/** What opened a turn, if anything did, and what the Bot answered. */
type Turn = { messages: AgentMessage[]; autonomous: boolean }

export const mixed = () =>
  new AppError(
    409,
    'rewind_mixed',
    'After this reply the Bot worked in this chat and in another one at the same time',
  )

export const insideReply = () =>
  new AppError(409, 'rewind_inside_reply', 'The Bot went on answering after this reply')

/** The Bot's turns, newest first, back to the one that was running at `since`. */
async function* turnsSince(bot: Bot, since: Date, session: ClientSession): AsyncGenerator<Turn> {
  let messages: AgentMessage[] = []

  for await (const message of agentMessages()
    .find({ sessionId: bot.sessionId, userId: bot.userId }, { session })
    .sort({ index: -1 })) {
    // A message before the ones that opened this turn: it belongs to the turn before.
    if (message.role === 'assistant' && messages[0]?.role === 'user') {
      yield { messages, autonomous: false }
      if (messages[0].createdAt <= since) return
      messages = []
    }
    messages.unshift(message)
    if (message.turnOrigin === 'autonomous') {
      yield { messages, autonomous: true }
      messages = []
    }
  }
  if (messages.length > 0) yield { messages, autonomous: false }
}

const ID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g

/** Whether the turn names a chat other than this one, even a group the Bot has left since. */
async function namesAnotherChat(said: string, chatId: string, session: ClientSession) {
  const named = new Set(said.match(ID))

  named.delete(chatId)

  return (
    (await agentConversations().findOne(
      { sessionId: { $in: [...named] }, kind: 'channel' },
      { projection: { _id: 1 }, session },
    )) !== null
  )
}

/** Whether someone other than the owner spoke in the turn, as in the Bot's own conversation. */
function heardSomeoneElse(turn: Turn, ownerId: string): boolean {
  const said = turn.messages.flatMap(({ metadata, parts }) => [
    metadata,
    ...parts.map((part) => (part as { data?: { metadata?: unknown } }).data?.metadata),
  ])

  return said.some((metadata) => {
    const sender = parseMessageMetadata(metadata)?.sender
    const person = sender?.type === 'user' ? sender.id : sender?.onBehalfOf?.id

    return person !== undefined && person !== ownerId
  })
}

/** The Bot's questions answered in the chat after `anchor`. */
const answeredAfter = async (chat: Bot, anchor: Anchor, session: ClientSession) =>
  (await agentMessages().distinct(
    'metadata.requestId',
    { sessionId: chat.sessionId, userId: chat.userId, index: { $gt: anchor.index } },
    { session },
  )) as string[]

/** Whether the turn was given the answer to one of `requests`, not merely asked it. */
function tookAnswer(turn: Turn, requests: string[]): boolean {
  const given = JSON.stringify(
    turn.messages.map(({ role, parts }) =>
      role === 'user'
        ? parts
        : parts.filter((part) => (part as { type?: string }).type === 'data-steering'),
    ),
  )

  return requests.some((id) => given.includes(id))
}

/**
 * The messages of the Bot's memory that came from this chat after `anchor`, one of the Bot's posts
 * there. Every wake, steer, read and post names its chat by id, so a turn is of the chats it names.
 * An answer to the Bot's question names only the question, which the chat keeps with the answer.
 */
export async function turnsOfChatAfter(
  bot: Bot,
  chat: Bot,
  anchor: Anchor,
  session: ClientSession,
): Promise<string[]> {
  const requests = await answeredAfter(chat, anchor, session)
  const ids: string[] = []
  let firstStart: Date | undefined

  for await (const turn of turnsSince(bot, anchor.createdAt, session)) {
    const said = JSON.stringify(turn.messages)
    const answered = tookAnswer(turn, requests)

    if (!answered && !said.includes(chat.sessionId)) continue
    const startedAt = turn.messages[0]!.createdAt

    // The turn that wrote the reply stays whole.
    if (startedAt <= anchor.createdAt) {
      if (answered) throw insideReply()
      break
    }
    // Nothing opened it, so nothing says whether it began before the reply.
    if (turn.autonomous || heardSomeoneElse(turn, bot.userId)) throw mixed()
    if (await namesAnotherChat(said, chat.sessionId, session)) throw mixed()
    ids.push(...turn.messages.map(({ messageId }) => messageId))
    firstStart = startedAt
  }

  await assertReplyEnded(bot, chat, anchor, firstStart, session)

  return ids
}

/** A turn that stays must not have posted, or been told, anything the rewind takes off the chat. */
async function assertReplyEnded(
  bot: Bot,
  chat: Bot,
  anchor: Anchor,
  nextTurn: Date | undefined,
  session: ClientSession,
) {
  const after = { sessionId: chat.sessionId, userId: chat.userId, index: { $gt: anchor.index } }
  const posted = await agentMessages().findOne(
    {
      ...after,
      'metadata.sender.id': bot.sessionId,
      ...(nextTurn ? { createdAt: { $lt: nextTurn } } : {}),
    },
    { projection: { _id: 1 }, session },
  )

  if (posted) throw insideReply()
  const told = await agentMessages().findOne(
    {
      sessionId: bot.sessionId,
      userId: bot.userId,
      createdAt: nextTurn ? { $lt: nextTurn } : { $exists: true },
      'parts.type': 'data-steering',
      'parts.data.metadata.channelPost.id': {
        $in: await agentMessages().distinct('messageId', after, { session }),
      },
    },
    { projection: { _id: 1 }, session },
  )

  if (told) throw insideReply()
}
