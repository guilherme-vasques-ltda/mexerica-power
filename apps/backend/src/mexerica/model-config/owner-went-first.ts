import { agentConversations } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'

import { waitsForModel } from './waits-for-model'

import type { AgentConversation } from '@/lib/agent/db'

/** The owner wrote before the introduction ran: the setup goes on from that message, without one. */
export async function ownerWentFirst(bot: AgentConversation): Promise<void> {
  if (bot.botOnboarding !== 'pending') return
  try {
    // An Agent made before its AI was connected gets its model here.
    await waitsForModel(bot)
    await agentConversations().updateOne(
      { sessionId: bot.sessionId, userId: bot.userId, botOnboarding: 'pending' },
      { $set: { botOnboarding: 'active' } },
    )
  } catch (error) {
    // The message still reaches the Bot; only its setup stays waiting.
    logError('agent.bot_onboarding.owner_first_failed', error, { session_id: bot.sessionId })
  }
}
