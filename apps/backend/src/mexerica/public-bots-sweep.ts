import { guestOf } from '@/lib/agent/db/bot-guests'
import { agentConversations } from '@/lib/agent/db/shared'
import { logError, logEvent } from '@/lib/observability'

import { publicBotsEnabled } from './public-bots'
import { endBy, offState } from './public-bots-state'

import type { AgentConversation } from '@/lib/agent/db/shared'

const FIRST_SWEEP_MS = 30_000
const SWEEP_EVERY_MS = 5 * 60_000
const NOTE_RETRY_MS = 2_000

/**
 * The earliest time public Bots were off without a pause, this process's start at the latest.
 * A restart, or a sweep that failed before, keeps the earlier time.
 */
export async function publicBotsOffSince(started: Date): Promise<Date> {
  const kept = await offState().findOneAndUpdate(
    { _id: 'off' },
    { $setOnInsert: { since: started } },
    { upsert: true, returnDocument: 'after' },
  )

  // Off again before a release was finished: guests stay shut until a new one.
  await offState().updateOne(
    { _id: 'off', releasedAt: { $exists: true } },
    { $unset: { releasedAt: '' } },
  )
  if (kept?.since && kept.since <= started) return kept.since
  await offState().updateOne({ _id: 'off', since: { $gt: started } }, { $set: { since: started } })

  return (await offState().findOne({ _id: 'off' }))?.since ?? started
}

const GUARDED = ['guestSpans', 'participantIds', 'agentSessionIds', 'guestAgentIds'] as const

/** A filter matching the chat only while these fields are still as read. */
const unchanged = (chat: Pick<AgentConversation, (typeof GUARDED)[number]>) =>
  Object.fromEntries(
    GUARDED.map((field) => [
      field,
      chat[field] === undefined ? { $exists: false } : { $not: { $ne: chat[field] } },
    ]),
  )

type Pass = {
  /** Every span its owner may read ends here; one a server still on opened later ends where it began. */
  cutAt?: Date
  /** Public Bots off: a Bot a teammate brought into a chat without its owner leaves it. */
  drop?: boolean
  /** Released: each guest still in a chat with no open span opens one from this time. */
  reopenFrom?: Date
}

/**
 * One change to every chat with guest spans. Off, a guest whose owner is in the chat stays, and
 * leaves on a later sweep once they are gone. What the Bot itself reads is held to the same spans,
 * so nothing posted while they were off reaches it later. Returns how many Bots left.
 */
async function cutGuestSpans({ cutAt, drop = false, reopenFrom }: Pass): Promise<number> {
  const chats = await agentConversations()
    .find(
      { kind: 'channel', 'guestSpans.0': { $exists: true } },
      {
        projection: {
          sessionId: 1,
          userId: 1,
          participantIds: 1,
          agentSessionIds: 1,
          guestAgentIds: 1,
          guestSpans: 1,
          leadAgentSessionId: 1,
        },
      },
    )
    .toArray()
  const ids = drop ? [...new Set(chats.flatMap((chat) => chat.guestAgentIds ?? []))] : []
  const owners = new Map(
    (
      await agentConversations()
        .find({ sessionId: { $in: ids } }, { projection: { sessionId: 1, userId: 1 } })
        .toArray()
    ).map((bot) => [bot.sessionId, bot.userId]),
  )
  let dropped = 0
  let changed = 0

  for (const chat of chats) {
    const leaving = (drop ? (chat.guestAgentIds ?? []) : []).filter((id) => {
      const owner = owners.get(id)

      return !owner || guestOf(chat, id, owner)
    })
    const cut = (chat.guestSpans ?? []).map((span) =>
      cutAt ? { ...span, to: endBy(span, cutAt) } : span,
    )
    const reopened = reopenFrom
      ? (chat.guestAgentIds ?? [])
          .filter(
            (id) =>
              chat.agentSessionIds?.includes(id) &&
              !cut.some((span) => span.agentSessionId === id && !span.to),
          )
          .map((agentSessionId) => ({ agentSessionId, from: reopenFrom }))
      : []
    const spans = [...cut, ...reopened]
    const lead = chat.leadAgentSessionId && leaving.includes(chat.leadAgentSessionId)
    const moved =
      reopened.length > 0 ||
      cut.some((span, at) => span.to?.getTime() !== chat.guestSpans?.[at]?.to?.getTime())

    if (!moved && !leaving.length) continue

    // Only over the chat as read: one changed meanwhile waits for the next pass.
    const written = await agentConversations().updateOne(
      { sessionId: chat.sessionId, ...unchanged(chat) },
      {
        $set: { guestSpans: spans },
        ...(leaving.length
          ? {
              $pull: {
                agentSessionIds: { $in: leaving },
                guestAgentIds: { $in: leaving },
              },
            }
          : {}),
        ...(lead ? { $unset: { leadAgentSessionId: '' } } : {}),
      },
    )

    if (!written.matchedCount) changed++
    else dropped += leaving.length
  }
  // Back on, public Bots stay shut until every chat is cut.
  if (changed) throw new Error(`${changed} chats changed during the public Bots sweep`)

  return dropped
}

/**
 * With public Bots off since `offSince`, ends every span its owner may read there and takes
 * guests out of chats without their owner. Turned on again later, nothing posted while they were
 * off reaches the Bot or its owner.
 */
export async function dropGuestBotsWhileOff(offSince: Date): Promise<number> {
  if (publicBotsEnabled()) return 0

  return cutGuestSpans({ cutAt: offSince, drop: true })
}

/**
 * One pass: off, sweeps from the time they went off. On, ends every span at that time first, then
 * releases guests by noting when, opens their spans from that time, and only then forgets it,
 * unless another server moved it meanwhile. Nothing posted before the release is ever readable.
 */
export async function sweepPublicBots(started: Date): Promise<number> {
  if (!publicBotsEnabled()) return dropGuestBotsWhileOff(await publicBotsOffSince(started))
  const state = await offState().findOne({ _id: 'off' })

  if (!state) return 0
  const { since } = state
  let released = state.releasedAt

  if (!released) {
    await cutGuestSpans({ cutAt: since })
    // Strictly after every post the cut could have missed.
    released = new Date(Date.now() + 1)
    const noted = await offState().updateOne(
      { _id: 'off', since, releasedAt: { $exists: false } },
      { $set: { releasedAt: released } },
    )

    if (!noted.matchedCount) return 0
  }
  await cutGuestSpans({ reopenFrom: released })
  await offState().deleteOne({ _id: 'off', since, releasedAt: released })

  return 0
}

/**
 * Off, notes at once when public Bots went off, retrying until it is kept. Then sweeps shortly
 * after this server starts and again every few minutes, so a failed pass, an owner who left a
 * chat later, or a guest another server still running with public Bots on let in is caught on
 * the next one.
 */
export function startPublicBotsSweep() {
  const started = new Date()
  const note = () => {
    if (publicBotsEnabled()) return
    publicBotsOffSince(started).catch((error: unknown) => {
      logError('mexerica.public_bots.off_note_failed', error)
      setTimeout(note, NOTE_RETRY_MS).unref()
    })
  }
  let running = false
  const sweep = async () => {
    if (running) return
    running = true
    try {
      const dropped = await sweepPublicBots(started)

      if (dropped) logEvent('info', 'mexerica.public_bots.guests_dropped', { dropped })
    } catch (error) {
      logError('mexerica.public_bots.sweep_failed', error)
    } finally {
      running = false
    }
  }

  note()
  const first = setTimeout(() => void sweep(), FIRST_SWEEP_MS)
  const timer = setInterval(() => void sweep(), SWEEP_EVERY_MS)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
