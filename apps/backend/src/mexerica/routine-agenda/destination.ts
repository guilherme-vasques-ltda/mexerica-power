import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { ownerBotChat, privateBotChat } from '@/lib/agent/decision-channel-reply'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { externalLinks, internal } from '@/mexerica/internal-audience'
import { isAgentCaller } from '@/mexerica/trigger-guard'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { TriggerActorContext } from '@/lib/agent/trigger-access'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { ClientSession, Filter } from 'mongodb'

export type AgendaDestination = { targetSessionId: string; botId: string }
type Owner = Pick<TriggerActorContext, 'teamId' | 'userId'>

export const agendaUnavailable = () =>
  new AppError(404, 'agenda_unavailable', 'The weekly agenda is no longer available')

const privateApp = {
  archiveTriggersPendingAt: { $exists: false },
  archivedAt: { $exists: false },
  public: { $ne: true },
  external: { $exists: false },
  externalBotDirectLink: { $exists: false },
  externalBotPrivateRoom: { $ne: true },
  webhookId: { $exists: false },
  botTopicOf: { $exists: false },
  parentSessionId: { $exists: false },
  delegation: { $exists: false },
  'originChannelIds.0': { $exists: false },
  'guestAgentIds.0': { $exists: false },
  'metadata.source': { $in: ['app', null] },
} satisfies Filter<AgentConversation>

export function agendaDestinationFilter(
  { targetSessionId, botId }: AgendaDestination,
  { teamId, userId }: Owner,
): Filter<AgentConversation> {
  return {
    ...privateBotChat(botId, userId),
    ...privateApp,
    sessionId: targetSessionId,
    teamId,
    participantIds: { $not: { $elemMatch: { $ne: userId } } },
  }
}

function agendaBotFilter(botId: string, { teamId, userId }: Owner): Filter<AgentConversation> {
  return {
    ...privateApp,
    sessionId: botId,
    teamId,
    userId,
    avatar: { $exists: true },
    kind: { $ne: 'channel' },
    generalAccess: 'none',
    participantIds: { $not: { $elemMatch: { $ne: userId } } },
  }
}

export function agendaDestinationOf(trigger: AgentTrigger): AgendaDestination | null {
  const { targetSessionId, routineAgendaBotId: botId } = trigger

  return targetSessionId && botId ? { targetSessionId, botId } : null
}

export async function agendaDestination(
  destination: AgendaDestination,
  actor: TriggerActorContext,
) {
  const { teamId, userId } = actor
  const { targetSessionId, botId } = destination

  if (!config.mexericaGateReads.reviewedAgenda || !teamId || isAgentCaller(actor)) return null
  const [member, conversation, bot, canonical, links] = await Promise.all([
    getTeamMembership(userId, teamId),
    agentConversations().findOne(agendaDestinationFilter(destination, actor)),
    agentConversations().findOne(agendaBotFilter(botId, actor)),
    ownerBotChat(botId, userId),
    externalLinks([targetSessionId, botId]),
  ])

  return member &&
    member.role !== 'VIEWER' &&
    conversation &&
    bot &&
    canonical === targetSessionId &&
    internal(conversation, teamId, links) &&
    internal(bot, teamId, links)
    ? { conversation, bot }
    : null
}

export async function fenceAgendaBot(botId: string, owner: Owner, session: ClientSession) {
  const result = await agentConversations().updateOne(
    agendaBotFilter(botId, owner),
    { $set: { triggerBindingFence: randomUUID() } },
    { session },
  )

  if (!result.matchedCount) throw agendaUnavailable()
}

export async function fenceAgendaDestination(trigger: AgentTrigger, session: ClientSession) {
  const destination = agendaDestinationOf(trigger)

  if (!destination || !(await agendaDestination(destination, trigger))) throw agendaUnavailable()

  const fenced = await agentConversations().updateOne(
    { ...agendaDestinationFilter(destination, trigger), routineAgendaOffer: trigger._id },
    { $set: { triggerBindingFence: randomUUID() } },
    { session },
  )

  if (!fenced.matchedCount) throw agendaUnavailable()
  await fenceAgendaBot(destination.botId, trigger, session)
}
