// Whose request a turn is, for the Chrome of the Bot's owner. In a group chat the Bot runs as its
// owner whoever wrote, so the turn alone does not say who asked: its messages do.
import { ObjectId } from 'mongodb'

import { conversationParticipantIds } from '@/lib/agent/db/participants'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { SCHEDULED_WORK_SENDER } from '@/lib/agent/message-system-sender'
import { speaksInOf } from '@/lib/agent/pending-message-types'
import { db } from '@/lib/db'
import { wokenBy } from '@/mexerica/own-request/woken-by'
import { isPauseNote, pauseOfNote } from '@/mexerica/turn-pause/actor'

import { traceOpening } from './request-trace'
import { openedBy } from './turn-people'

import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

/** Kept per turn: a request known not to be the owner's, and where its chats' new posts start. */
export type ChromeAsk = {
  turnKey: string
  at: Date
  /** When the person asked for it, also when the turn only goes on with that. */
  since?: Date
  /** The conversations it was handed on from. */
  through?: string[]
  /** No request of the person is behind it: a schedule, an automation or an outside event. */
  apart?: true
  others?: true
  chats?: AskChat[]
  /** Who asked, its chats apart; absent when someone is not known (turn-people.ts). */
  people?: string[]
}

/** `began`: a chat the turn speaks in though no post there opened it, and its next post then. */
type AskChat = { id: string; from: number; began?: number }

type Asker = { userId: string; conversationOwnerUserId?: string; sessionId: string }
type Input = { id?: string; metadata?: unknown } & Partial<
  Pick<PendingUserMessage, 'actorUserId' | 'answers' | 'speaksIn'>
>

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

/**
 * Every new post in the chat is the owner's or their own Bot's, and the owner is among them. A chat
 * the turn only speaks in needs no post: there, one counts once written or read during the turn.
 */
async function askedInChat({ id, from, began }: AskChat, ownerId: string, sessionId: string) {
  const [chat, posts] = await Promise.all([
    agentConversations().findOne({ sessionId: id }),
    agentMessages()
      .find({ sessionId: id, index: { $gte: from } }, { projection: { metadata: 1, index: 1 } })
      .toArray(),
  ])

  if (!chat) return false
  const read = chat.agentReadIndex?.[sessionId] ?? -1
  let asked =
    began !== undefined ||
    (chat.userId === ownerId &&
      chat.generalAccess === 'none' &&
      !chat.external &&
      conversationParticipantIds(chat).length === 1)

  for (const post of posts) {
    if (began !== undefined && post.index < began && post.index > read) continue
    const metadata = parseMessageMetadata(post.metadata)

    if (!metadata) continue
    // What this Bot itself wrote there opened no turn of its own.
    if (metadata.askedByOthers && metadata.sender.id !== sessionId) return false
    if (writtenByOwner(metadata, ownerId) || metadata.askedBy === ownerId) asked = true
    else if (metadata.sender.type === 'user' || metadata.askedBy) return false
    else if (metadata.sender.type === 'system' && OUTSIDE_SENDER.test(metadata.sender.id))
      return false
    else if (metadata.sender.type === 'agent' && !(await fromOwnAgent(metadata, ownerId)))
      return false
  }

  return asked
}

export async function askIsOwners(ask: ChromeAsk, ownerId: string, sessionId: string) {
  if (ask.others) return false
  for (const chat of ask.chats ?? [])
    if (!(await askedInChat(chat, ownerId, sessionId))) return false

  return true
}

/** What nobody asked for now may follow any kept request, so each of them has to be the owner's. */
async function allAreOwners(asks: readonly ChromeAsk[], ownerId: string, sessionId: string) {
  for (const ask of asks) if (!(await askIsOwners(ask, ownerId, sessionId))) return false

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

  // With no turn of ours the Bot woke by itself, for something asked in any of the last ones.
  if (!active) return allAreOwners(asks, userId, sessionId)
  const ask = asks.findLast(({ turnKey }) => turnKey === active)

  // A running turn nobody recorded has no known author.
  return ask ? askIsOwners(ask, userId, sessionId) : false
}

/** For what a conversation hands over: kept with it, since later turns there say nothing of it. */
export async function askMark(turn: Asker): Promise<{ askedByOthers?: true }> {
  return (await askedByOwner(turn)) ? {} : { askedByOthers: true }
}

/** The same for what a Bot, or the Task that speaks for it, posts in a chat. */
export async function postMark(sessionId: string, asGuest: boolean) {
  const writer = asGuest
    ? null
    : await agentConversations().findOne({ sessionId }, { projection: { userId: 1 } })

  // A guest turn is for whoever wrote in the chat, never for the Bot's owner.
  return writer ? askMark({ userId: writer.userId, sessionId }) : { askedByOthers: true as const }
}

/** The same for the turn another conversation was in when it sent a message. */
async function sentForOwner(sessionId: string, sentAt: string, ownerId: string) {
  const asks = (await askRecord(sessionId))?.mexericaChromeAsks ?? []
  const ask = asks.findLast(({ at }) => at.getTime() <= Date.parse(sentAt))

  return ask ? askIsOwners(ask, ownerId, sessionId) : asks.length === 0
}

/**
 * Whose request a message is. `last`: it goes on with the last turn, as an answer to the Bot's
 * question does. `earlier`: a notice of the product, which may follow anything asked before.
 */
async function askerOf(
  metadata: MessageMetadata,
  ownerId: string,
  id = '',
): Promise<'owner' | 'others' | 'last' | 'earlier'> {
  const { sender, askedBy, askedByOthers, sourceSessionId, sentAt } = metadata

  if (sender.type === 'user') return writtenByOwner(metadata, ownerId) ? 'owner' : 'others'
  if (askedByOthers) return 'others'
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

  if (sender.id === ANSWER_SENDER) return 'last'
  if (isPauseNote({ source: metadata.source, metadata }) && pauseOfNote(id)?.kind === 'continue')
    return 'last'

  return askedBy ? 'owner' : 'earlier'
}

/** The chats a turn speaks in that did not open it: who writes there joins the turn. */
async function spokenIn(ids: readonly string[], sessionId: string): Promise<AskChat[]> {
  return Promise.all(
    [...new Set(ids)].map(async (id) => {
      const [chat, newest] = await Promise.all([
        agentConversations().findOne({ sessionId: id }, { projection: { agentReadIndex: 1 } }),
        agentMessages().findOne(
          { sessionId: id },
          { projection: { index: 1 }, sort: { index: -1 } },
        ),
      ])

      return {
        id,
        from: (chat?.agentReadIndex?.[sessionId] ?? -1) + 1,
        began: (newest?.index ?? -1) + 1,
      }
    }),
  )
}

/** Records who asked, once everything that opens the turn is known and before the Bot reads it. */
export async function stampChromeAsk(
  turn: {
    sessionId: string
    teamId: string
    turnKey: string
    userId: string
    resumed?: boolean
    channelIds?: readonly string[]
  },
  messages: readonly Input[],
): Promise<void> {
  const { sessionId, teamId, turnKey, userId } = turn
  const chats: NonNullable<ChromeAsk['chats']> = []
  let others = false
  let last = Boolean(turn.resumed)
  let earlier = false
  const spoken = [...(turn.channelIds ?? [])]

  for (const message of messages) {
    const { id: messageId, metadata: raw, actorUserId } = message

    if (actorUserId && actorUserId !== userId) others = true
    const speaksIn = speaksInOf(message)

    if (speaksIn) spoken.push(speaksIn)
    const metadata = parseMessageMetadata(raw)

    if (!metadata) continue
    const id = wokenBy({ source: metadata.source, metadata })

    // A notice that does not say where its posts start shows nobody asking.
    if (id) chats.push({ id, from: metadata.postsFrom ?? Number.MAX_SAFE_INTEGER })
    else {
      const asker = await askerOf(metadata, userId, messageId)

      if (asker === 'others') others = true
      if (asker === 'last') last = true
      if (asker === 'earlier') earlier = true
    }
  }
  chats.push(
    ...(await spokenIn(
      spoken.filter((id) => !chats.some((chat) => chat.id === id)),
      sessionId,
    )),
  )
  const asks = (await askRecord(sessionId))?.mexericaChromeAsks ?? []

  if (last || earlier) {
    if (earlier && !(await allAreOwners(asks, userId, sessionId))) others = true
    if (asks.at(-1)?.others) others = true
    chats.push(...(asks.at(-1)?.chats ?? []))
  }
  const people = await openedBy(sessionId, messages, { resumed: Boolean(turn.resumed), before: asks })
  const ask: ChromeAsk = {
    turnKey,
    at: new Date(),
    ...(people ? { people } : {}),
    ...(await traceOpening(sessionId, messages, userId)),
    ...(others ? { others } : {}),
    ...(chats.length ? { chats } : {}),
  }

  await agentConversations().updateOne(
    { sessionId, teamId, 'claudeCodePreviewContext.activeTurnKey': turnKey },
    { $push: { mexericaChromeAsks: { $each: [ask], $slice: -KEPT_ASKS } } },
  )
}
