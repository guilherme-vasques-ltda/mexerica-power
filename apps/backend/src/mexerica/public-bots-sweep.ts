import { guestOf } from '@/lib/agent/db/bot-guests'
import { agentConversations } from '@/lib/agent/db/shared'
import { logError, logEvent } from '@/lib/observability'

import { publicBotsEnabled } from './public-bots'

import type { GuestSpan } from '@/lib/agent/db/channels'

const SWEEP_DELAY_MS = 30_000

/** A span its owner may read ends no later than `offSince`, and never before it began. */
const endBy = (span: GuestSpan, offSince: Date): Date =>
  new Date(
    Math.max(span.from.getTime(), Math.min(span.to?.getTime() ?? Infinity, offSince.getTime())),
  )

/**
 * With public Bots off since `offSince` (when this server started with them off), a Bot a
 * teammate brought into a chat without its owner leaves it, and every span its owner may read
 * ends at `offSince`, one closed later included. Turned on again later, nothing posted while
 * they were off reaches the Bot or its owner. Returns how many Bots left a chat.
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
    const spans = (chat.guestSpans ?? []).map((span) =>
      leaving.includes(span.agentSessionId) || (span.to && span.to > offSince)
        ? { ...span, to: endBy(span, offSince) }
        : span,
    )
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

/** Notes when this server started and, with public Bots off, sweeps once shortly after. */
export function startPublicBotsSweep() {
  const offSince = new Date()
  const timer = setTimeout(() => {
    dropGuestBotsWhileOff(offSince)
      .then((dropped) => {
        if (dropped) logEvent('info', 'mexerica.public_bots.guests_dropped', { dropped })
      })
      .catch((error: unknown) => logError('mexerica.public_bots.sweep_failed', error))
  }, SWEEP_DELAY_MS)

  timer.unref()
}
