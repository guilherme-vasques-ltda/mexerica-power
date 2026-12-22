// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { runningOrigin } from './origin'
import { botChatPlanSource } from './source'

import type { BotChatPlanSource, ChatRef } from './source'

/**
 * Records, on the Bot's own post in its owner's private 1:1 chat, which turn wrote it and which
 * messages opened that turn, so the plan can be shown under that one post. Only the verified turn
 * identity counts: the turn key in the tool's own token, equal to the one the server holds for
 * the running turn. Nothing here changes what is posted, where or to whom; a post that cannot be
 * proven this chat's own running turn is left unstamped, and so is never shown a plan.
 */
export async function stampBotReply(
  args: {
    /** The tool's execution context, as the server resolved it, never the tool's arguments. */
    ctx: { sessionId: string; turnKey?: string; callerTurnKey?: string }
    channel: ChatRef
    postId: string
  },
  source: BotChatPlanSource = botChatPlanSource,
): Promise<boolean> {
  const { ctx, channel, postId } = args
  const turnKey = ctx.callerTurnKey

  if (!turnKey || ctx.turnKey !== turnKey) return false
  const origin = await runningOrigin(channel, channel.userId, source)

  if (!origin || origin.bot.sessionId !== ctx.sessionId) return false

  return source.stamp(channel.sessionId, channel.userId, postId, {
    botSessionId: origin.bot.sessionId,
    turnKey,
    openingIds: origin.opening.map((message) => message.messageId),
  })
}
