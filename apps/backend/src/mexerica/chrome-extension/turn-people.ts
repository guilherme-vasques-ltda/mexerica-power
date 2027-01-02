// Everyone whose words a turn follows, for what only certain people may use (MEP-3041). `askedByOwner`
// says whether they are all one person; this says who they are. Null when anyone is not known: a
// writer from outside, an event, or work whose start is no longer on record.
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { SCHEDULED_WORK_SENDER } from '@/lib/agent/message-system-sender'
import { reminders } from '@/lib/agent/reminders'
import { TRIGGER_SENDER_PREFIX } from '@/lib/agent/trigger-missed-runs'
import { wokenBy } from '@/mexerica/own-request/woken-by'

import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { ChromeAsk } from './asker'

type Chat = NonNullable<ChromeAsk['chats']>[number]
/** `last`: it goes on with what was asked before. */
type Said = string[] | 'last' | null

/** Work passed on through more conversations than this has no known start. */
const MAX_THROUGH = 20

const all = (lists: (string[] | null)[]): string[] | null =>
  lists.some((list) => list === null) ? null : [...new Set(lists.flatMap((list) => list ?? []))]

const recordOf = (sessionId: string) =>
  agentConversations().findOne(
    { sessionId },
    { projection: { userId: 1, agentReadIndex: 1, mexericaChromeAsks: 1 } },
  )

/** The people of the turn a conversation was in at a moment, and the person it acts as. */
async function ofMoment(
  sessionId: string,
  at: number,
  through: readonly string[],
): Promise<string[] | null> {
  if (through.length >= MAX_THROUGH || through.includes(sessionId)) return null
  const conversation = await recordOf(sessionId)
  const ask = conversation?.mexericaChromeAsks?.findLast((one) => one.at.getTime() <= at)

  if (!conversation || !ask?.people) return null
  const chats = await Promise.all(
    (ask.chats ?? []).map((chat) => inChat(chat, sessionId, [...through, sessionId], at)),
  )

  return all([[conversation.userId], ask.people, ...chats])
}

async function ofScheduled(id: string, through: readonly string[]): Promise<string[] | null> {
  const reminder = ObjectId.isValid(id)
    ? await reminders().findOne({ _id: new ObjectId(id) })
    : null

  if (!reminder || reminder.agentWritten) return null

  return reminder.createdBy === 'conversation'
    ? ofMoment(reminder.sessionId, reminder.createdAt.getTime(), through)
    : reminder.askedByOthers
      ? null
      : [reminder.userId]
}

async function ofMessage(metadata: MessageMetadata, through: readonly string[]): Promise<Said> {
  const { sender, source, sourceSessionId, askedBy, askedByOthers, askedFrom, sentAt } = metadata

  // An Agent's access names the person it acts for, not who asked it.
  if (metadata.unattested || metadata.guest || metadata.agentWritten) return null
  if (sender.type === 'user')
    return source === 'nuphos' || source === 'agent.thread' ? [sender.id] : null
  if (sender.type === 'agent') {
    if (sender.onBehalfOf) return null
    const people = await ofMoment(
      askedFrom?.sessionId ?? sourceSessionId ?? sender.id,
      Date.parse(askedFrom?.at ?? sentAt),
      through,
    )

    // It says someone else asked, and its start names only one person: that someone is not known.
    return askedByOthers && people && people.length < 2 ? null : people
  }
  if (askedByOthers) return null
  if (sender.id.startsWith(SCHEDULED_WORK_SENDER))
    return ofScheduled(sender.id.slice(SCHEDULED_WORK_SENDER.length), through)
  if (sender.id.startsWith(TRIGGER_SENDER_PREFIX)) return askedBy ? [askedBy] : null

  // GitHub, webhooks and meetings bring the words of whoever wrote there.
  return /^(github$|mexerica-webhook:|meeting:)/.test(sender.id) ? null : 'last'
}

/** Who wrote in a chat since the turn began there, up to a moment for a turn that is over. */
async function inChat(
  { id, from, began }: Chat,
  sessionId: string,
  through: readonly string[],
  until = Number.POSITIVE_INFINITY,
): Promise<string[] | null> {
  const [chat, posts] = await Promise.all([
    recordOf(id),
    agentMessages()
      .find(
        { sessionId: id, index: { $gte: from } },
        { projection: { metadata: 1, index: 1, role: 1 } },
      )
      .toArray(),
  ])

  if (!chat) return null
  const read = chat.agentReadIndex?.[sessionId] ?? -1
  const said = await Promise.all(
    posts.map(async (post) => {
      if (began !== undefined && post.index < began && post.index > read) return []
      const metadata = parseMessageMetadata(post.metadata)

      if (!metadata) return post.role === 'user' ? null : []
      if (Date.parse(metadata.sentAt) > until || metadata.sender.id === sessionId) return []
      const people = await ofMessage(metadata, through)

      // A notice of the product in a chat asks for nothing.
      return people === 'last' ? [] : people
    }),
  )

  return all(said)
}

/** For the turn these messages open; what its chats bring is read when it matters. */
export async function openedBy(
  sessionId: string,
  messages: readonly { metadata?: unknown; actorUserId?: string }[],
  { resumed, before }: { resumed: boolean; before: readonly ChromeAsk[] },
): Promise<string[] | null> {
  const lists: (string[] | null)[] = []
  let last = resumed

  for (const { metadata: raw, actorUserId } of messages) {
    const metadata = parseMessageMetadata(raw)

    if (actorUserId) lists.push([actorUserId])
    if (!metadata) return null
    if (wokenBy({ source: metadata.source, metadata })) continue
    const said = await ofMessage(metadata, [sessionId])

    if (said === 'last') last = true
    else lists.push(said)
    if (said === 'last' && metadata.askedBy) lists.push([metadata.askedBy])
  }
  // It may follow any request still kept, so everyone behind them counts.
  if (last) {
    if (before.length === 0) return null
    for (const ask of before) {
      lists.push(ask.people ?? null)
      for (const chat of ask.chats ?? []) lists.push(await inChat(chat, sessionId, [sessionId]))
    }
  }

  return all(lists)
}

/** Everyone behind the running turn, the person it acts as among them; `joining` is about to write. */
export async function turnPeople(
  turn: { userId: string; sessionId: string },
  joining?: MessageMetadata,
): Promise<string[] | null> {
  const conversation = await agentConversations().findOne(
    { sessionId: turn.sessionId },
    {
      projection: {
        userId: 1,
        mexericaChromeAsks: 1,
        'claudeCodePreviewContext.activeTurnKey': 1,
        'claudeCodePreviewContext.handedOffTurnKey': 1,
      },
    },
  )
  const context = conversation?.claudeCodePreviewContext
  const key = context?.activeTurnKey ?? context?.handedOffTurnKey
  const ask = key && conversation?.mexericaChromeAsks?.findLast(({ turnKey }) => turnKey === key)

  if (!conversation || !ask || !ask.people) return null
  const chats = await Promise.all(
    (ask.chats ?? []).map((chat) => inChat(chat, turn.sessionId, [turn.sessionId])),
  )
  // A chat's notice brings posts that are read with the chats.
  const more =
    joining && !wokenBy({ source: joining.source, metadata: joining })
      ? await ofMessage(joining, [turn.sessionId])
      : []

  return all([
    [conversation.userId, turn.userId],
    ask.people,
    ...chats,
    more === 'last' ? (joining?.askedBy ? [joining.askedBy] : []) : more,
  ])
}
