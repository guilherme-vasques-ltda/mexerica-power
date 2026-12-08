// Whether a public Bot's guest turn may still act (MEP-207): public Bots on and released, the Bot
// still public, its owner still on the team, and the Bot still a guest in the chat.
import { getConversationBySessionId } from '@/lib/agent/db'
import { guestOf } from '@/lib/agent/db/bot-guests'
import { isChannel } from '@/lib/agent/db/channels'
import { getTeamMembership } from '@/lib/identity'

import { isPublicBot } from '../public-bots'
import { guestBotsOpen } from '../public-bots-state'

import type { GuestJob } from './store'
import type { AgentConversation } from '@/lib/agent/db'

export type GuestScene = { bot: AgentConversation; channel: AgentConversation & { teamId: string } }

/** The Bot and the chat as they stand now, or null once anything that allowed the turn is gone. */
export async function guestScene(job: GuestJob): Promise<GuestScene | null> {
  if (!(await guestBotsOpen())) return null
  const [bot, channel] = await Promise.all([
    getConversationBySessionId(job.botId),
    getConversationBySessionId(job.channelId),
  ])

  if (
    !bot ||
    bot.archivedAt ||
    bot.userId !== job.ownerId ||
    bot.teamId !== job.teamId ||
    !isPublicBot(bot) ||
    !channel ||
    !isChannel(channel) ||
    channel.teamId !== job.teamId ||
    !guestOf(channel, bot.sessionId, bot.userId) ||
    !(await getTeamMembership(bot.userId, job.teamId))
  )
    return null

  return { bot, channel: { ...channel, teamId: job.teamId } }
}
