// Which request of the person a turn follows: when it was made, and the conversations it came
// through. A stop in the person's Chrome ends what was asked before it in one conversation, and that
// reaches the helper jobs and the Bots the work was handed to. What a schedule, an automation or an
// outside event started follows no request, so no stop of a session reaches it.
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { SCHEDULED_WORK_SENDER } from '@/lib/agent/message-system-sender'
import { db } from '@/lib/db'
import { wokenBy } from '@/mexerica/own-request/woken-by'

import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { ChromeAsk } from './asker'

/** `at` is 0 when nothing says when the person asked, so any stop on its way counts as later. */
export type Trace = { at: number; through: string[] }
/** `apart`: no request of the person is behind it. `last`: it goes on with the turn before it. */
type Found = Trace | 'apart' | 'last'

/** Work handed on more times than this has no known time. */
const HANDED_ON = 5
/** Automations, GitHub, webhooks and meetings. */
const APART_SENDER = /^(trigger:|github$|mexerica-webhook:|meeting:)/

const asksOf = (sessionId: string) =>
  agentConversations().findOne(
    { sessionId },
    { projection: { mexericaChromeAsks: 1, 'claudeCodePreviewContext.activeTurnKey': 1 } },
  )

const joined = (traces: readonly Trace[]): Trace => ({
  at: Math.max(0, ...traces.map(({ at }) => at)),
  through: [...new Set(traces.flatMap(({ through }) => through))],
})

/** What a conversation was doing at a moment, for what it left to be done later or by another. */
async function traceMoment(sessionId: string, ownerId: string, at: number, depth: number) {
  const here = { at: 0, through: [sessionId] }

  if (depth > HANDED_ON) return here
  const asks = (await asksOf(sessionId))?.mexericaChromeAsks ?? []
  const trace = await traceAsk(
    asks.findLast((ask) => ask.at.getTime() <= at),
    ownerId,
    at,
    depth,
  )

  return trace ? joined([here, trace]) : 'apart'
}

/** What a Bot leaves for itself is part of the request it was on; what the person schedules is not. */
async function traceScheduled(id: string, ownerId: string, depth: number): Promise<Found> {
  const reminder = ObjectId.isValid(id)
    ? await db()
        .collection<{ sessionId: string; createdBy?: string; createdAt: Date }>('agent_reminders')
        .findOne({ _id: new ObjectId(id) })
    : null

  if (!reminder) return 'last'
  if (reminder.createdBy !== 'conversation') return 'apart'

  return traceMoment(reminder.sessionId, ownerId, reminder.createdAt.getTime(), depth + 1)
}

async function traceMessage(
  { sender, unattested, sourceSessionId, sentAt }: MessageMetadata,
  ownerId: string,
  depth: number,
): Promise<Found> {
  const at = Date.parse(sentAt)

  if (sender.type === 'user')
    return sender.id === ownerId && !unattested ? { at, through: [] } : 'last'
  if (sender.type === 'agent')
    return traceMoment(sourceSessionId ?? sender.id, ownerId, at, depth + 1)
  if (sender.id.startsWith(SCHEDULED_WORK_SENDER))
    return traceScheduled(sender.id.slice(SCHEDULED_WORK_SENDER.length), ownerId, depth)

  return APART_SENDER.test(sender.id) ? 'apart' : 'last'
}

/** Null with no request of the person. `until`: a later post says nothing of what came before it. */
async function traceAsk(
  ask: ChromeAsk | undefined,
  ownerId: string,
  until: number,
  depth: number,
): Promise<Trace | null> {
  const traces: Trace[] = ask?.apart
    ? []
    : [{ at: ask?.since?.getTime() ?? 0, through: ask?.through ?? [] }]

  // In a chat the turn only speaks in, what was there before it opened did not ask for it.
  for (const { id, from, began } of ask?.chats ?? []) {
    const posts = await agentMessages()
      .find({ sessionId: id, index: { $gte: began ?? from } }, { projection: { metadata: 1 } })
      .toArray()

    for (const post of posts) {
      const metadata = parseMessageMetadata(post.metadata)

      if (!metadata || Date.parse(metadata.sentAt) > until) continue
      const trace = await traceMessage(metadata, ownerId, depth)

      if (typeof trace === 'object') traces.push({ at: 0, through: [id] }, trace)
    }
  }

  return traces.length ? joined(traces) : null
}

/** For the turn these messages open. A notice of the product follows the last turn kept. */
export async function traceOpening(
  messages: readonly { metadata?: unknown }[],
  ownerId: string,
  last: ChromeAsk | undefined,
): Promise<Pick<ChromeAsk, 'since' | 'through' | 'apart'>> {
  const found: Found[] = messages.length ? [] : ['last']

  for (const { metadata: raw } of messages) {
    const metadata = parseMessageMetadata(raw)

    if (!metadata) found.push('last')
    // The posts of a chat that woke the Bot are read when it matters: more may come in meanwhile.
    else if (wokenBy({ source: metadata.source, metadata })) found.push('apart')
    else found.push(await traceMessage(metadata, ownerId, 0))
  }
  const traces = found.filter((one) => typeof one === 'object')

  if (!traces.some(({ at }) => at) && found.includes('last') && !last?.apart)
    traces.push({ at: last?.since?.getTime() ?? 0, through: last?.through ?? [] })
  if (!traces.length) return { apart: true }
  const { at, through } = joined(traces)

  return { ...(at ? { since: new Date(at) } : {}), ...(through.length ? { through } : {}) }
}

/** The request this conversation is working on now, or null when it follows none. */
export async function traceWork(sessionId: string, ownerId: string): Promise<Trace | null> {
  try {
    db()
  } catch {
    // No database yet: no turn runs either.
    return { at: 0, through: [sessionId] }
  }
  const conversation = await asksOf(sessionId)
  const active = conversation?.claudeCodePreviewContext?.activeTurnKey
  const asks = conversation?.mexericaChromeAsks ?? []
  const ask = active ? asks.findLast(({ turnKey }) => turnKey === active) : asks.at(-1)
  const trace = await traceAsk(ask, ownerId, Date.now(), 0)

  return trace && joined([{ at: 0, through: [sessionId] }, trace])
}

/** The person wrote into the turn going on: from here on it follows that, whatever opened it. */
export async function followSteer(sessionId: string, turnKey: string | undefined): Promise<void> {
  if (!turnKey) return
  await agentConversations().updateOne(
    { sessionId, 'mexericaChromeAsks.turnKey': turnKey },
    {
      $set: { 'mexericaChromeAsks.$.since': new Date() },
      $unset: { 'mexericaChromeAsks.$.apart': '' },
    },
  )
}
