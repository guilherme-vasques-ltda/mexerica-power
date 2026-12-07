import { guestOf } from '@/lib/agent/db/bot-guests'
import { agentConversations } from '@/lib/agent/db/shared'
import { logError, logEvent } from '@/lib/observability'

import { publicBotsEnabled } from './public-bots'
import { endBy, offState, publicBotsCut } from './public-bots-state'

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

/**
 * Every span a Bot's owner may read ends at `offSince`, one still open or closed later included,
 * and one a server still on opened later ends where it began. With `drop` (public Bots off), a Bot
 * a teammate brought into a chat without its owner leaves it; one whose owner is in the chat
 * stays, and leaves on a later sweep once they are gone. Without it (back on), each guest still in
 * a chat opens a new span from now. What the Bot itself reads is held to the same spans, so nothing
 * posted while they were off reaches it later. Returns how many Bots left.
 */
async function cutGuestSpans(offSince: Date, drop: boolean): Promise<number> {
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
    const cut = (chat.guestSpans ?? []).map((span) => ({ ...span, to: endBy(span, offSince) }))
    const now = new Date()
    const reopened = drop
      ? []
      : (chat.guestAgentIds ?? [])
          .filter((id) => chat.agentSessionIds?.includes(id))
          .map((agentSessionId) => ({ agentSessionId, from: now }))
    const spans = [...cut, ...reopened]
    const lead = chat.leadAgentSessionId && leaving.includes(chat.leadAgentSessionId)
    const moved =
      reopened.length > 0 ||
      cut.some((span, at) => span.to.getTime() !== chat.guestSpans?.[at]?.to?.getTime())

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

  return cutGuestSpans(offSince, true)
}

/**
 * One pass: off, sweeps from the time they went off. On, ends every span at that time first, and
 * only then forgets it, unless another server moved it meanwhile.
 */
export async function sweepPublicBots(started: Date): Promise<number> {
  if (publicBotsEnabled()) {
    const since = await publicBotsCut()

    if (since) {
      await cutGuestSpans(since, false)
      await offState().deleteOne({ _id: 'off', since })
    }

    return 0
  }

  return dropGuestBotsWhileOff(await publicBotsOffSince(started))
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
