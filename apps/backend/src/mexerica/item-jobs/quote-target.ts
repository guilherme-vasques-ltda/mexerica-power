// A quote may use only the internal project inherited by the actual destination conversation.
import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { externalLinks, internal } from '@/mexerica/internal-audience'
import { projectWorkOf } from '@/mexerica/projects/bot-marker'
import { othersTalkTo } from '@/mexerica/projects/conversation'
import { canCreateDeliverable } from '@/mexerica/projects/deliverables/access'
import { mongoProjectStore } from '@/mexerica/projects/store'
import { isAgentCaller } from '@/mexerica/trigger-guard'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { TriggerActor } from '@/lib/agent/trigger-access'

type Destination = { userId: string; teamId?: string; targetSessionId?: string }

export function parseRequireQuote(value: unknown): boolean | undefined {
  if (value === undefined || typeof value === 'boolean') return value
  throw new AppError(400, 'invalid_request', 'requireQuote must be true or false')
}

function internalRoom(room: AgentConversation, teamId: string, links: Set<string>) {
  const delegated =
    room.projectBotId && room.parentSessionId && room.metadata?.source === 'agent.thread'

  return (
    internal(
      delegated ? { ...room, metadata: { ...room.metadata, source: 'app' } } : room,
      teamId,
      links,
    ) &&
    !room.botTopicOf &&
    !room.originChannelIds?.length &&
    room.kind !== 'channel' &&
    room.agentRuntime !== 'mexerica-engine'
  )
}

export async function quoteProjectOf({ userId, teamId, targetSessionId }: Destination) {
  if (!config.mexericaProjectDeliverables || !teamId || !targetSessionId) return undefined
  const room = await getConversationBySessionId(targetSessionId)

  if (room?.userId !== userId || room.teamId !== teamId) return undefined
  const { projectWork } = projectWorkOf(room)

  if (!projectWork || room.mexericaProjectId !== projectWork.projectId) return undefined
  const [project, membership, links] = await Promise.all([
    mongoProjectStore.get(teamId, projectWork.projectId),
    getTeamMembership(userId, teamId),
    externalLinks([targetSessionId]),
  ])

  if (
    !project ||
    !membership ||
    !canCreateDeliverable(project, userId, membership.role) ||
    !internalRoom(room, teamId, links) ||
    (project.visibility !== 'team' &&
      (othersTalkTo(room) || (!isBot(room) && generalAccessOf(room) !== 'none')))
  )
    return undefined

  return projectWork
}

export async function assertQuoteTarget(
  destination: Destination,
  actor: TriggerActor,
  itemJobs?: boolean,
) {
  const invalid = () =>
    new AppError(
      400,
      'invalid_item_quote',
      'Choose one job per item in a project that can save internal deliverables.',
    )

  if (
    isAgentCaller(actor) ||
    (typeof actor === 'string' ? actor : actor.userId) !== destination.userId
  )
    throw new AppError(
      403,
      'item_needs_owner',
      'Only the owner can require a quote per order, in the app.',
    )
  if (!itemJobs || !(await quoteProjectOf(destination))) throw invalid()
}

export async function quoteCapability(destination: Destination, actor: TriggerActor) {
  if (
    isAgentCaller(actor) ||
    (typeof actor === 'string' ? actor : actor.userId) !== destination.userId
  )
    return {}

  return (await quoteProjectOf(destination).catch(() => undefined))
    ? { quoteEditable: true as const }
    : {}
}
