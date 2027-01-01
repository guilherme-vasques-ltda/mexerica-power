import { startBotOnboarding } from '@/lib/agent/bot-onboarding'
import { getConversationBySessionId } from '@/lib/agent/db'
import { agentConversations } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'

/** Starts the introduction that waited for a model, in the owner's own chat with the Bot. */
export async function introduceOnceChosen(sessionId: string, userId: string): Promise<void> {
  try {
    const bot = await getConversationBySessionId(sessionId)

    if (bot?.botOnboarding !== 'pending' || !bot.teamId || bot.userId !== userId) return
    const { teamId } = bot
    const chat = await agentConversations().findOne(
      {
        kind: 'channel',
        userId,
        teamId,
        agentSessionIds: [sessionId],
        archivedAt: { $exists: false },
      },
      { projection: { sessionId: 1, messageCount: 1 }, sort: { createdAt: 1 } },
    )

    // A chat already under way needs no introduction.
    if (chat && !chat.messageCount && !bot.messageCount)
      await startBotOnboarding(userId, teamId, sessionId, chat.sessionId)
  } catch (error) {
    // The choice is saved either way; an introduction that could not start is only logged.
    logError('agent.bot_onboarding.after_model_failed', error, { session_id: sessionId })
  }
}
