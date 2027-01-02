// Which request of the person a turn follows: when it was made, and the conversations it came
// through. A stop in the person's Chrome ends what was asked before it in one conversation, and that
// reaches the helper jobs and the Bots the work was handed to. What a schedule, an automation or an
// outside event started follows no request, so no stop of a session reaches it.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { SCHEDULED_WORK_SENDER } from '@/lib/agent/message-system-sender'
import { db } from '@/lib/db'
import { wokenBy } from '@/mexerica/own-request/woken-by'

import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { ChromeAsk } from './asker'

/** `at` is 0 when nothing says when the person asked, so any stop on its way counts as later. */
export type Trace = { at: number; through: string[] }
/** `apart`: no request of the person is behind it. `last`: it goes on with what was asked before. */
type Found = Trace | 'apart' | 'last'
type Asks = { asks: ChromeAsk[]; active?: string }
type Post = { index: number; metadata: MessageMetadata }

/** Automations, GitHub, webhooks and meetings. */
const APART_SENDER = /^(trigger:|github$|mexerica-webhook:|meeting:)/

const joined = (traces: readonly Trace[]): Trace => ({
  at: Math.max(0, ...traces.map(({ at }) => at)),
  through: [...new Set(traces.flatMap(({ through }) => through))],
})

/** One tracing: every conversation and post is read once, however many Bots passed the work on. */
function tracer(ownerId: string) {
  const conversations = new Map<string, Asks>()
  const chats = new Map<string, { from: number; posts: Post[] }>()
  const found = new Map<string, Trace | null>()

  async function asksOf(sessionId: string): Promise<Asks> {
    const known = conversations.get(sessionId)

    if (known) return known
    const conversation = await agentConversations().findOne(
      { sessionId },
      { projection: { mexericaChromeAsks: 1, 'claudeCodePreviewContext.activeTurnKey': 1 } },
    )
    const asks = {
      asks: conversation?.mexericaChromeAsks ?? [],
      active: conversation?.claudeCodePreviewContext?.activeTurnKey,
    }

    conversations.set(sessionId, asks)

    return asks
  }

  async function postsOf(id: string, from: number): Promise<Post[]> {
    let chat = chats.get(id)

    if (!chat || chat.from > from) {
      const rows = await agentMessages()
        .find({ sessionId: id, index: { $gte: from } }, { projection: { metadata: 1, index: 1 } })
        .toArray()

      chat = {
        from,
        posts: rows.flatMap(({ index, metadata: raw }) => {
          const metadata = parseMessageMetadata(raw)

          return metadata ? [{ index, metadata }] : []
        }),
      }
      chats.set(id, chat)
    }

    return chat.posts.filter(({ index }) => index >= from)
  }

  /** Null with no request of the person. `until`: a later post says nothing of what came before. */
  async function ofAsk(sessionId: string, ask: ChromeAsk, until: number): Promise<Trace | null> {
    const key = JSON.stringify([sessionId, ask.turnKey, until])
    const known = found.get(key)

    if (known !== undefined) return known
    // Two Bots that answered each other in the same instant come back here.
    found.set(key, null)
    const traces: Trace[] = ask.apart
      ? []
      : [{ at: ask.since?.getTime() ?? 0, through: ask.through ?? [] }]

    // In a chat the turn only speaks in, what was there before it opened did not ask for it.
    for (const { id, from, began } of ask.chats ?? [])
      for (const { metadata } of await postsOf(id, began ?? from)) {
        if (Date.parse(metadata.sentAt) > until) continue
        const trace = await ofMessage(metadata)

        if (typeof trace === 'object') traces.push({ at: 0, through: [id] }, trace)
      }
    const trace = traces.length ? joined(traces) : null

    found.set(key, trace)

    return trace
  }

  /** What a conversation was doing at a moment, for what it left for later or handed on. */
  async function ofMoment(sessionId: string, at: number): Promise<Trace | 'apart'> {
    const here = { at: 0, through: [sessionId] }
    const { asks } = await asksOf(sessionId)
    const ask = asks.findLast((entry) => entry.at.getTime() <= at)

    if (!ask) return here
    const trace = await ofAsk(sessionId, ask, at)

    return trace ? joined([here, trace]) : 'apart'
  }

  /** What a Bot leaves for itself is part of its request; what the person schedules is not. */
  async function ofScheduled(id: string): Promise<Found> {
    const reminder = ObjectId.isValid(id)
      ? await db()
          .collection<{ sessionId: string; createdBy?: string; createdAt: Date }>('agent_reminders')
          .findOne({ _id: new ObjectId(id) })
      : null

    if (!reminder) return 'last'
    if (reminder.createdBy !== 'conversation') return 'apart'

    return ofMoment(reminder.sessionId, reminder.createdAt.getTime())
  }

  async function ofMessage(metadata: MessageMetadata): Promise<Found> {
    const { sender, unattested, cliTokenId, sourceSessionId, sentAt, askedFrom } = metadata
    const at = Date.parse(sentAt)

    if (sender.type === 'user')
      return sender.id === ownerId && !unattested && !cliTokenId ? { at, through: [] } : 'last'
    // Sent in the name of a Bot that did not ask for it: what that Bot was doing says nothing.
    if (askedFrom) {
      const trace = await ofMoment(askedFrom.sessionId, Date.parse(askedFrom.at))

      return trace === 'apart' || !sourceSessionId
        ? trace
        : joined([trace, { at: 0, through: [sourceSessionId] }])
    }
    if (sender.type === 'agent') return ofMoment(sourceSessionId ?? sender.id, at)
    if (sender.id.startsWith(SCHEDULED_WORK_SENDER))
      return ofScheduled(sender.id.slice(SCHEDULED_WORK_SENDER.length))

    return APART_SENDER.test(sender.id) ? 'apart' : 'last'
  }

  /** The newest request kept, past any automation that ran after it. */
  async function ofLast(sessionId: string): Promise<Trace | null> {
    const { asks } = await asksOf(sessionId)

    if (!asks.length) return { at: 0, through: [] }
    for (const ask of asks.toReversed()) {
      const trace = await ofAsk(sessionId, ask, Date.now())

      if (trace) return trace
    }

    return null
  }

  return { asksOf, ofAsk, ofLast, ofMessage }
}

/** For the turn these messages open. A notice of the product follows what was asked before. */
export async function traceOpening(
  sessionId: string,
  messages: readonly { metadata?: unknown }[],
  ownerId: string,
): Promise<Pick<ChromeAsk, 'since' | 'through' | 'apart'>> {
  const { ofLast, ofMessage } = tracer(ownerId)
  const found: Found[] = messages.length ? [] : ['last']

  for (const { metadata: raw } of messages) {
    const metadata = parseMessageMetadata(raw)

    if (!metadata) found.push('last')
    // The posts of a chat that woke the Bot are read when it matters: more may come in meanwhile.
    else if (wokenBy({ source: metadata.source, metadata })) found.push('apart')
    else found.push(await ofMessage(metadata))
  }
  const traces = found.filter((one) => typeof one === 'object')

  if (found.includes('last') && !traces.some(({ at }) => at)) {
    const last = await ofLast(sessionId)

    if (last) traces.push(last)
  }
  if (!traces.length) return { apart: true }
  const { at, through } = joined(traces)

  return { ...(at ? { since: new Date(at) } : {}), ...(through.length ? { through } : {}) }
}

/** The request this conversation is working on now, or null when it follows none. */
export async function traceWork(sessionId: string, ownerId: string): Promise<Trace | null> {
  const here = { at: 0, through: [sessionId] }

  try {
    db()
  } catch {
    // No database yet: no turn runs either.
    return here
  }
  const { asksOf, ofAsk, ofLast } = tracer(ownerId)
  const { asks, active } = await asksOf(sessionId)
  const ask = active && asks.findLast(({ turnKey }) => turnKey === active)

  if (active && !ask) return here
  const trace = ask ? await ofAsk(sessionId, ask, Date.now()) : await ofLast(sessionId)

  return trace && joined([here, trace])
}

/** The person wrote into the turn going on: from here on it follows that, whatever opened it. */
export async function followSteer(
  sessionId: string,
  turnKey: string | undefined,
  typedInApp = false,
): Promise<void> {
  if (!turnKey) return
  await agentConversations().updateOne(
    { sessionId, 'mexericaChromeAsks.turnKey': turnKey },
    {
      $set: { 'mexericaChromeAsks.$.since': new Date() },
      $unset: { 'mexericaChromeAsks.$.apart': '' },
    },
  )
  if (typedInApp && config.mexericaBotQuestions.enabled)
    await agentConversations().updateOne(
      {
        sessionId,
        'claudeCodePreviewContext.activeTurnKey': turnKey,
        mexericaBotPass: { $exists: true },
      },
      { $set: { 'mexericaBotPass.passes': 0 } },
    )
}
