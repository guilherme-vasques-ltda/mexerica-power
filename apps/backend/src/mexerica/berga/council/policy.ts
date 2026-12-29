import { config } from '@/config'
import { isBot } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { mexeriquinhaRole } from '@/lib/agent/mexeriquinhas'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import { mexericaAiAllowed } from '../../ai-gateway-account'
import { NOT_PROJECT_BOT } from '../../projects/bot-marker'
import { sameBoundary } from '../../reserved-bots/boundary'
import { BERGA_SOURCE, NOT_BERGA } from '../marker'
import { routePolicies } from '../routing-policy'

import type { CouncilParticipant, CouncilScope } from './types'
import type { AgentConversation } from '@/lib/agent/db/shared'

export const councilNotFound = () =>
  new AppError(404, 'council_not_found', 'Council request not found.')
export const councilChanged = () =>
  new AppError(409, 'council_changed', 'This Council request has changed.')
export const actionUnavailable = () =>
  new AppError(
    409,
    'council_action_unavailable',
    'This action is unavailable for the current request.',
  )
export const councilDisabled = () => new AppError(409, 'council_disabled', 'Council is turned off.')
export const secondOpinionUnavailable = () =>
  new AppError(409, 'council_second_opinion_unavailable', 'Two eligible Agents are needed.')
export const isolationUnavailable = () =>
  new AppError(409, 'council_isolation_unavailable', 'An isolated Council analysis is unavailable.')

export async function councilOrigin(scope: CouncilScope, originSessionId?: string) {
  if (!(await getTeamMembership(scope.userId, scope.teamId))) return null

  return agentConversations().findOne(
    {
      ...scope,
      ...(originSessionId ? { sessionId: originSessionId } : {}),
      'metadata.source': BERGA_SOURCE,
      kind: { $ne: 'channel' },
      external: { $exists: false },
      parentSessionId: { $exists: false },
      archivedAt: { $exists: false },
      generalAccess: 'none',
      'participantIds.0': { $exists: false },
      'agentSessionIds.0': { $exists: false },
    },
    { projection: { sessionId: 1 } },
  )
}

export async function councilRoute(scope: CouncilScope, routeId?: string) {
  const settings = config.mexericaAiGateway
  const route = routeId ? settings.routes.find((item) => item.id === routeId) : settings.routes[0]

  if (
    !settings.enabled ||
    !route ||
    !(await mexericaAiAllowed(settings.allowedUsers)(scope.userId))
  )
    return null

  return { id: route.id, model: route.id }
}

async function ownBots(scope: CouncilScope, originSessionId: string, ids?: string[]) {
  const bots = await agentConversations()
    .find({
      ...scope,
      avatar: { $exists: true },
      kind: { $ne: 'channel' },
      external: { $exists: false },
      archivedAt: { $exists: false },
      reservedFromBots: { $ne: true },
      botOnboarding: { $nin: ['active', 'pending'] },
      ...NOT_PROJECT_BOT,
      ...NOT_BERGA,
      ...(ids ? { sessionId: { $in: ids } } : {}),
    })
    .project<AgentConversation>({ sessionId: 1, title: 1, avatar: 1, kind: 1, visualOnlyAvatar: 1 })
    .sort({ lastActiveAt: -1, sessionId: 1 })
    .limit(100)
    .toArray()
  const eligible = await Promise.all(
    bots
      .filter(isBot)
      .map(async (bot) => ((await sameBoundary(originSessionId, bot.sessionId)) ? bot : null)),
  )

  return eligible.filter((bot) => bot !== null)
}

export async function councilRoster(
  scope: CouncilScope,
  originSessionId: string,
  model: string,
  locale?: string,
): Promise<CouncilParticipant[]> {
  const bots = await ownBots(scope, originSessionId)
  const policies = await routePolicies()
    .find(
      { ...scope, botId: { $in: bots.map((bot) => bot.sessionId) } },
      { projection: { botId: 1, summary: 1 } },
    )
    .toArray()
  const summaries = new Map(policies.map(({ botId, summary }) => [botId, summary]))
  const pt = locale?.toLowerCase().startsWith('pt')

  return bots.map((bot) => {
    const role = bot.visualOnlyAvatar ? undefined : mexeriquinhaRole(bot.avatar)
    const summary = summaries.get(bot.sessionId) || (pt ? role?.pt : role?.en) || ''

    return { botId: bot.sessionId, name: bot.title, summary, model }
  })
}

export async function participantsStillEligible(
  scope: CouncilScope,
  originSessionId: string,
  participants: CouncilParticipant[],
) {
  const ids = participants.map(({ botId }) => botId)

  return ids.length === 2 && (await ownBots(scope, originSessionId, ids)).length === 2
}
