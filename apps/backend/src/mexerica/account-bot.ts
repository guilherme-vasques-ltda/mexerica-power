// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Which conversations may be given a person's own account: their live Bots, never a project's Bot,
// which gets none of the person's connections (MEP-1974).
import { agentConversations } from '@/lib/agent/db/shared'
import { isLiveBotOf } from '@/lib/agent/db/read-state'

import { isProjectBot } from './projects/bot-marker'

/** What `takesAccountsOf` reads; a query that leaves a field out would let a project's Bot in. */
export const ACCOUNT_BOT = {
  sessionId: 1,
  userId: 1,
  teamId: 1,
  kind: 1,
  avatar: 1,
  archivedAt: 1,
  projectBotOf: 1,
} as const

/** Whether `userId` may give one of their own accounts in `teamId` to this Bot. */
export const takesAccountsOf = (
  bot: (Parameters<typeof isLiveBotOf>[0] & { projectBotOf?: string }) | null,
  userId: string,
  teamId: string,
) => isLiveBotOf(bot, userId, teamId) && !isProjectBot(bot)

/** Whether `botId` is one of the owner's Bots that may be given their account. */
export const ownAccountBot = async (
  { teamId, userId }: { teamId: string; userId: string },
  botId: string,
) =>
  takesAccountsOf(
    await agentConversations().findOne(
      { sessionId: botId, userId, teamId },
      { projection: ACCOUNT_BOT },
    ),
    userId,
    teamId,
  )
