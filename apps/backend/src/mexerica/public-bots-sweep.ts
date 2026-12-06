import { guestOf } from '@/lib/agent/db/bot-guests'
import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'
import { logError, logEvent } from '@/lib/observability'

import { publicBotsEnabled } from './public-bots'

import type { GuestSpan } from '@/lib/agent/db/channels'

const FIRST_SWEEP_MS = 30_000
const SWEEP_EVERY_MS = 5 * 60_000

/** When this server first ran with public Bots off, kept across restarts until they are on again. */
const offState = () => db().collection<{ _id: 'off'; since: Date }>('mexerica_public_bots_state')

/** A span its owner may read ends no later than `offSince`, and never before it began. */
const endBy = (span: GuestSpan, offSince: Date): Date =>
  new Date(
    Math.max(span.from.getTime(), Math.min(span.to?.getTime() ?? Infinity, offSince.getTime())),
  )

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
  await offState().updateOne({ _id: 'off' }, { $set: { since: started } })

  return started
}

/**
 * With public Bots off since `offSince`, every span a Bot's owner may read ends at `offSince`,
 * one still open or closed later included, and a Bot a teammate brought into a chat without its
 * owner leaves it. One whose owner is in the chat stays, and leaves on a later sweep once they
 * are gone. Turned on again later, nothing posted while they were off reaches its owner.
 * Returns how many Bots left a chat.
 */
export async function dropGuestBotsWhileOff(offSince: Date): Promise<number> {
  if (publicBotsEnabled()) return 0
  const chats = await agentConversations()
    .find(
      { kind: 'channel', 'guestSpans.0': { $exists: true } },
      {
        projection: {
          sessionId: 1,
          userId: 1,
          participantIds: 1,
          guestAgentIds: 1,
          guestSpans: 1,
          leadAgentSessionId: 1,
        },
      },
    )
    .toArray()
  const ids = [...new Set(chats.flatMap((chat) => chat.guestAgentIds ?? []))]
  const owners = new Map(
    (
      await agentConversations()
        .find({ sessionId: { $in: ids } }, { projection: { sessionId: 1, userId: 1 } })
        .toArray()
    ).map((bot) => [bot.sessionId, bot.userId]),
  )
  let dropped = 0

  for (const chat of chats) {
    const leaving = (chat.guestAgentIds ?? []).filter((id) => {
      const owner = owners.get(id)

      return !owner || guestOf(chat, id, owner)
    })
    const spans = (chat.guestSpans ?? []).map((span) => ({ ...span, to: endBy(span, offSince) }))
    const lead = chat.leadAgentSessionId && leaving.includes(chat.leadAgentSessionId)

    await agentConversations().updateOne(
      { sessionId: chat.sessionId },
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
    dropped += leaving.length
  }

  return dropped
}

/** One pass: off, sweeps from the time they went off; on, forgets that time. */
export async function sweepPublicBots(started: Date): Promise<number> {
  if (publicBotsEnabled()) {
    await offState().deleteOne({ _id: 'off' })

    return 0
  }

  return dropGuestBotsWhileOff(await publicBotsOffSince(started))
}

/**
 * Sweeps shortly after this server starts and again every few minutes, so a failed pass, an
 * owner who left a chat later, or a guest another server still running with public Bots on let
 * in is caught on the next one.
 */
export function startPublicBotsSweep() {
  const started = new Date()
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
  const first = setTimeout(() => void sweep(), FIRST_SWEEP_MS)
  const timer = setInterval(() => void sweep(), SWEEP_EVERY_MS)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
