// A new Bot introduces itself as its first turn. Its owner may already have written: what they asked
// comes first, so an introduction that has said nothing yet stops, and the Bot goes on from the
// message, still in setup, as when the owner writes before the introduction starts
// (owner-went-first.ts).
import { agentMessages } from '@/lib/agent/db/shared'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { logError } from '@/lib/observability'

import type { AgentConversation } from '@/lib/agent/db'

/** The message that starts a new Bot's introduction. */
export const introductionId = (botId: string) => `bot-onboarding:${botId}`

/** Whether the turn under way is the Bot's introduction, with nothing of it in the chat yet. */
async function introducesInSilence(bot: AgentConversation, chatId: string): Promise<boolean> {
  if (bot.botOnboarding !== 'active') return false
  const [run, started, said] = await Promise.all([
    activeRunForSession(bot.userId, bot.sessionId),
    agentMessages().findOne(
      { sessionId: bot.sessionId, role: 'user' },
      { projection: { messageId: 1 }, sort: { index: -1 } },
    ),
    agentMessages().findOne(
      { sessionId: chatId, 'metadata.sender.id': bot.sessionId },
      { projection: { _id: 1 } },
    ),
  ])

  return run !== null && started?.messageId === introductionId(bot.sessionId) && !said
}

/** Stops a silent introduction for its owner's message, which then takes the next turn. */
export async function answerFirst(
  bot: AgentConversation,
  chatId: string,
  stop: (userId: string, sessionId: string) => Promise<boolean>,
): Promise<boolean> {
  try {
    return (
      (await introducesInSilence(bot, chatId)) && (await stop(bot.userId, bot.sessionId))
    )
  } catch (error) {
    // The message still reaches the Bot, once the introduction lets it.
    logError('agent.bot_onboarding.answer_first_failed', error, { session_id: bot.sessionId })

    return false
  }
}
