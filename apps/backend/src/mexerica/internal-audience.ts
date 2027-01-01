// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { discordAgentThreads } from '@/lib/discord/store'
import { larkAgentThreads } from '@/lib/lark/agent-bot-store'
import { LIVE_SLACK_THREAD, slackAgentThreads } from '@/lib/slack/agent-bot/collections'
import { whatsappAgents } from '@/lib/whatsapp/store'

import { isBerga } from './berga/marker'
import { isPublicBot } from './public-bots'

import type { AgentConversation } from '@/lib/agent/db/shared'

// A routing row can mirror a response even without a flag on the session.
// Fetch only IDs, never messages or titles. A failed read is not permission.
export async function externalLinks(ids: string[]) {
  const filter = { sessionId: { $in: ids } }
  const sources = await Promise.all([
    slackAgentThreads().distinct('sessionId', { ...filter, ...LIVE_SLACK_THREAD }),
    discordAgentThreads().distinct('sessionId', filter),
    larkAgentThreads().distinct('sessionId', filter),
    whatsappAgents().distinct('sessionId', filter),
  ])

  return new Set(sources.flat())
}

export function internal(
  room: AgentConversation,
  teamId: string,
  links: Set<string>,
  mode: 'app' | 'cron' = 'app',
) {
  return (
    Boolean(room.sessionId) &&
    room.teamId === teamId &&
    !room.archivedAt &&
    !room.external &&
    !(isBot(room) ? isPublicBot(room) : room.public) &&
    !room.webhookId &&
    !room.guestAgentIds?.length &&
    !links.has(room.sessionId) &&
    (!room.metadata?.source ||
      room.metadata.source === 'app' ||
      (!room.kind && !isBot(room) && isBerga(room)) ||
      (mode === 'cron' && !room.kind && room.metadata.source === 'agent.trigger'))
  )
}

export function privateAppTask(
  task: AgentConversation,
  owner: { userId: string; teamId: string; sessionId: string },
  links: Set<string>,
  includeBerga = false,
) {
  return (
    task.sessionId === owner.sessionId &&
    task.userId === owner.userId &&
    internal(task, owner.teamId, links) &&
    (task.metadata?.source === 'app' || (includeBerga && isBerga(task))) &&
    generalAccessOf(task) === 'none' &&
    !task.participantIds?.length &&
    !task.kind &&
    !isBot(task) &&
    task.botTopicOf === undefined &&
    !task.parentSessionId &&
    !task.delegation &&
    !task.originChannelIds?.length
  )
}
