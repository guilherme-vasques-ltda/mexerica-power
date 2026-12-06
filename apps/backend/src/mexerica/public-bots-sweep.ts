import { guestOf } from '@/lib/agent/db/bot-guests'
import { removeChannelAgent } from '@/lib/agent/db/bot-membership'
import { agentConversations } from '@/lib/agent/db/shared'
import { logError, logEvent } from '@/lib/observability'

import { publicBotsEnabled } from './public-bots'

const SWEEP_DELAY_MS = 30_000

/**
 * With public Bots off, a Bot a teammate brought into a chat without its owner leaves it, and
 * the span its owner may read closes there. Turned on again later, nothing posted while they
 * were off reaches the Bot or its owner. Returns how many Bots left a chat.
 */
export async function dropGuestBotsWhileOff(): Promise<number> {
  if (publicBotsEnabled()) return 0
  const chats = await agentConversations()
    .find(
      { kind: 'channel', 'guestAgentIds.0': { $exists: true } },
      {
        projection: {
          sessionId: 1,
          userId: 1,
          participantIds: 1,
          guestAgentIds: 1,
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
    for (const id of chat.guestAgentIds ?? []) {
      const owner = owners.get(id)

      if (owner && !guestOf(chat, id, owner)) continue
      await removeChannelAgent(chat.sessionId, id)
      if (chat.leadAgentSessionId === id)
        await agentConversations().updateOne(
          { sessionId: chat.sessionId, leadAgentSessionId: id },
          { $unset: { leadAgentSessionId: '' } },
        )
      dropped += 1
    }
  }

  return dropped
}

/** Runs the sweep once, shortly after the server starts. */
export function startPublicBotsSweep() {
  const timer = setTimeout(() => {
    dropGuestBotsWhileOff()
      .then((dropped) => {
        if (dropped) logEvent('info', 'mexerica.public_bots.guests_dropped', { dropped })
      })
      .catch((error: unknown) => logError('mexerica.public_bots.sweep_failed', error))
  }, SWEEP_DELAY_MS)

  timer.unref()
}
