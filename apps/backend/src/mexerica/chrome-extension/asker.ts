// Whose request a turn is, for the Chrome of the Bot's owner. In a group chat the Bot runs as its
// owner whoever wrote, so the turn alone does not say who asked: its messages do.
import { ObjectId } from 'mongodb'

import { wokenBy } from '@/lib/agent/channel-unanswered'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { conversationParticipantIds } from '@/lib/agent/db/participants'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { SCHEDULED_WORK_SENDER } from '@/lib/agent/message-system-sender'
import { db } from '@/lib/db'

import type { MessageMetadata } from '@/lib/agent/message-metadata'

/** Kept per turn: a request known not to be the owner's, and where its chats' new posts start. */
export type ChromeAsk = {
  turnKey: string
  at: Date
  others?: true
  chats?: { id: string; from: number }[]
}

type Asker = { userId: string; conversationOwnerUserId?: string; sessionId: string }
type Input = { metadata?: unknown; actorUserId?: string }

/** Enough turns for work handed over in one of them to find it when it starts. */
const KEPT_ASKS = 20

/** Words of whoever opened the pull request, issue or call: never known to be the owner's. */
const OUTSIDE_SENDER = /^(github$|mexerica-webhook:|meeting:)/
/** The answer to a Bot's question: it goes on with what was asked before. */
const ANSWER_SENDER = 'nuphos:decision'

const writtenByOwner = ({ sender, unattested }: MessageMetadata, ownerId: string) =>
  sender.type === 'user' && sender.id === ownerId && !unattested

async function fromOwnAgent({ sender, sourceSessionId }: MessageMetadata, ownerId: string) {
  if (sender.onBehalfOf) return sender.onBehalfOf.id === ownerId
  const agent = await agentConversations().findOne(
    { sessionId: sourceSessionId ?? sender.id },
    { projection: { userId: 1 } },
  )

  return agent?.userId === ownerId
}

/** Every new post in the chat is the owner's or their own Bot's, and the owner is among them. */
async function askedInChat({ id, from }: { id: string; from: number }, ownerId: string) {
  const [chat, posts] = await Promise.all([
    agentConversations().findOne({ sessionId: id }),
    agentMessages()
      .find({ sessionId: id, index: { $gte: from } }, { projection: { metadata: 1 } })
      .toArray(),
  ])

  if (!chat) return false
  let asked =
    chat.userId === ownerId &&
    chat.generalAccess === 'none' &&
    !chat.external &&
    conversationParticipantIds(chat).length === 1

  for (const post of posts) {
    const metadata = parseMessageMetadata(post.metadata)

    if (!metadata) continue
    if (writtenByOwner(metadata, ownerId) || metadata.askedBy === ownerId) asked = true
    else if (metadata.sender.type === 'user' || metadata.askedBy) return false
    else if (metadata.sender.type === 'agent' && !(await fromOwnAgent(metadata, ownerId)))
      return false
  }

  return asked
}

async function askIsOwners(ask: ChromeAsk, ownerId: string) {
  if (ask.others) return false
  for (const chat of ask.chats ?? []) if (!(await askedInChat(chat, ownerId))) return false

  return true
}

const askRecord = (sessionId: string) =>
  agentConversations().findOne(
    { sessionId },
    { projection: { mexericaChromeAsks: 1, 'claudeCodePreviewContext.activeTurnKey': 1 } },
  )

/**
 * Whether only the owner asked for what this conversation is doing. Chats are read as they are now,
 * so a teammate's post that joins a running turn counts too.
 */
export async function askedByOwner(turn: Asker): Promise<boolean> {
  const { userId, conversationOwnerUserId, sessionId } = turn

  if (conversationOwnerUserId && conversationOwnerUserId !== userId) return false

  try {
    agentConversations()
  } catch {
    // No database yet: no turn runs either.
    return true
  }
  const conversation = await askRecord(sessionId)
  const active = conversation?.claudeCodePreviewContext?.activeTurnKey
  const asks = conversation?.mexericaChromeAsks ?? []
  const ask = active ? asks.findLast(({ turnKey }) => turnKey === active) : asks.at(-1)

  // A running turn nobody recorded has no known author; with no turn at all, nobody else asked.
  return ask ? askIsOwners(ask, userId) : !active
}

/** The same for the turn another conversation was in when it sent a message. */
async function sentForOwner(sessionId: string, sentAt: string, ownerId: string) {
  const asks = (await askRecord(sessionId))?.mexericaChromeAsks ?? []
  const ask = asks.findLast(({ at }) => at.getTime() <= Date.parse(sentAt))

  return ask ? askIsOwners(ask, ownerId) : asks.length === 0
}

/** Whose request a message is. `earlier`: the product's own follow-up to what was asked before. */
async function askerOf(
  metadata: MessageMetadata,
  ownerId: string,
): Promise<'owner' | 'others' | 'earlier'> {
  const { sender, askedBy, sourceSessionId, sentAt } = metadata

  if (sender.type === 'user') return writtenByOwner(metadata, ownerId) ? 'owner' : 'others'
  if (sender.type === 'agent') {
    if (!(await fromOwnAgent(metadata, ownerId))) return 'others'

    return !sourceSessionId || (await sentForOwner(sourceSessionId, sentAt, ownerId))
      ? 'owner'
      : 'others'
  }
  if (askedBy ? askedBy !== ownerId : OUTSIDE_SENDER.test(sender.id)) return 'others'
  if (sender.id.startsWith(SCHEDULED_WORK_SENDER)) {
    const id = sender.id.slice(SCHEDULED_WORK_SENDER.length)
    const reminder = ObjectId.isValid(id)
      ? await db()
          .collection<{ askedByOthers?: true }>('agent_reminders')
          .findOne({ _id: new ObjectId(id) })
      : null

    return !reminder || reminder.askedByOthers ? 'others' : 'owner'
  }

  return askedBy && sender.id !== ANSWER_SENDER ? 'owner' : 'earlier'
}

/** Records who asked, once everything that opens the turn is known and before the Bot reads it. */
export async function stampChromeAsk(
  turn: { sessionId: string; teamId: string; turnKey: string; userId: string; resumed?: boolean },
  messages: readonly Input[],
): Promise<void> {
  const { sessionId, teamId, turnKey, userId } = turn
  const chats: NonNullable<ChromeAsk['chats']> = []
  let others = false
  let earlier = Boolean(turn.resumed)

  for (const { metadata: raw, actorUserId } of messages) {
    if (actorUserId && actorUserId !== userId) others = true
    const metadata = parseMessageMetadata(raw)

    if (!metadata) continue
    const id = wokenBy({ source: metadata.source, metadata })

    // A notice that does not say where its posts start shows nobody asking.
    if (id) chats.push({ id, from: metadata.postsFrom ?? Number.MAX_SAFE_INTEGER })
    else {
      const asker = await askerOf(metadata, userId)

      if (asker === 'others') others = true
      if (asker === 'earlier') earlier = true
    }
  }
  if (earlier) {
    const last = (await askRecord(sessionId))?.mexericaChromeAsks?.at(-1)

    if (last?.others) others = true
    chats.push(...(last?.chats ?? []))
  }
  const ask: ChromeAsk = {
    turnKey,
    at: new Date(),
    ...(others ? { others } : {}),
    ...(chats.length ? { chats } : {}),
  }

  await agentConversations().updateOne(
    { sessionId, teamId, 'claudeCodePreviewContext.activeTurnKey': turnKey },
    { $push: { mexericaChromeAsks: { $each: [ask], $slice: -KEPT_ASKS } } },
  )
}
