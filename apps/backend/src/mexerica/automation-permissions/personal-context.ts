import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { chatRoutes } from '@/config/mexerica-ai-gateway'
import { getConversationBySessionId } from '@/lib/agent/db'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { liveAttachment } from '@/lib/agent/db/shared'
import { displayedPick } from '@/lib/claude-code-preview/session-config-options'
import { getTeamMembership } from '@/lib/identity'
import { users } from '@/lib/identity/shared'

import { mexericaAiAllowed } from '../ai-gateway-account'
import { hiddenAreasOf } from '../area-preferences/store'
import { botOfConversation } from '../bot-storage/bots'
import { latestInstructionVersion } from '../instruction-versions/store'
import { areaOn } from '../personal-areas-tools/gate'
import { projectBotOfSession } from '../projects/bot-wall'
import { liveOwnerReadsAlone } from '../scheduled-gate/reads/destination'

import { scopeCreation, scopeStillExists } from './personal-data'
import { READ_AREAS } from './personal-scope'
import { personalRunSealer } from './personal-sealing'

import type { ScopeChoices } from './personal-data'
import type { ReadGrant } from './personal-store'
import type { PermissionScope } from './store'
import type { AgentConversation } from '@/lib/agent/db'

export const digest = (...values: unknown[]) =>
  createHash('sha256').update(JSON.stringify(values)).digest('hex')

export const activePersonalOwner = ({ userId, teamId }: Omit<PermissionScope, 'triggerId'>) =>
  Promise.all([
    users().findOne(activeAccountFilter(userId), { projection: { _id: 1 } }),
    getTeamMembership(userId, teamId),
  ]).then(([user, member]) => Boolean(user && member))

export const activeAccountFilter = (userId: string) => ({
  _id: new ObjectId(userId),
  deletedAt: { $exists: false as const },
  mexericaBlockedAt: { $exists: false as const },
})

export const ownedPersonalTrigger = ({ triggerId, teamId, userId }: PermissionScope) =>
  agentTriggers().findOne({ _id: new ObjectId(triggerId), userId, teamId, triggerType: 'cron' })

function chosenRoute(conversation: AgentConversation) {
  const attached = liveAttachment(conversation)
  const model = attached
    ? displayedPick(attached, conversation.agentRuntime).model
    : conversation.initialSessionConfig?.model

  if (!config.mexericaAiGateway.enabled || !model?.startsWith('mexerica-ai/')) return
  const routeId = model.slice('mexerica-ai/'.length)

  return chatRoutes(config.mexericaAiGateway.routes).find(({ id }) => id === routeId)
}

/** Independent of the native permission path and stricter than the signal-only scheduled check. */
export async function personalContext(owner: PermissionScope) {
  if (!config.mexericaGateReads.personalRoutineReads || !personalRunSealer.available()) return null
  const trigger = await ownedPersonalTrigger(owner)
  const sessionId = trigger?.targetSessionId

  if (
    !trigger ||
    !sessionId ||
    !trigger.enabled ||
    !trigger.cronExpression ||
    (trigger.expiresAt && trigger.expiresAt.getTime() <= Date.now()) ||
    trigger.precheck ||
    trigger.itemJobs ||
    trigger.stopPoints?.length ||
    (trigger.scheduledGate && trigger.scheduledGate.kind !== 'reads')
  )
    return null
  const { userId, teamId } = owner
  const [destination, botLink, active, alone, project, hidden] = await Promise.all([
    getConversationBySessionId(sessionId),
    botOfConversation(sessionId, teamId),
    activePersonalOwner(owner),
    liveOwnerReadsAlone(userId, teamId, sessionId),
    projectBotOfSession(sessionId),
    hiddenAreasOf(userId),
  ])

  if (!destination || !active || !alone || project || destination.mexericaProjectId) return null

  // A standalone Task is its own assistant. A separate Bot linkage must also be private and local.
  const botId = botLink?.sessionId ?? sessionId
  const bot = botId === sessionId ? destination : await getConversationBySessionId(botId)

  if (
    !bot ||
    bot.mexericaProjectId ||
    bot.userId !== userId ||
    bot.teamId !== teamId ||
    bot.botTemplate?.templateId === 'abracai' ||
    bot.avatar?.endsWith('abracai') ||
    (botId !== sessionId &&
      (!(await liveOwnerReadsAlone(userId, teamId, botId)) || (await projectBotOfSession(botId))))
  )
    return null
  if (destination.agentSessionIds?.some((id) => id !== botId)) return null
  const route = chosenRoute(destination)

  if (
    !route ||
    destination.modelFallback ||
    !(await mexericaAiAllowed(config.mexericaAiGateway.allowedUsers)(userId))
  )
    return null
  const version = await latestInstructionVersion(botId)
  const dataOwner = { ...owner, server: config.auth.publicBaseUrl }
  const areas = READ_AREAS.filter((area) => areaOn(dataOwner, area) && !hidden.includes(area))
  const basis = digest(
    owner.userId,
    owner.teamId,
    owner.triggerId,
    botId,
    sessionId,
    route.id,
    route.route,
    config.mexericaAiGateway.url,
    trigger.personalReadRevision ?? null,
    trigger.messageTemplate,
    trigger.cronExpression,
    trigger.timeZone,
    bot.instructions ?? null,
    version?._id ?? null,
    destination.settingsRevision ?? 0,
    destination.notebookPublicEpoch ?? 0,
    destination.notebookEpochs ?? null,
    bot.notebookPublicEpoch ?? 0,
    bot.notebookEpochs ?? null,
    destination.instructions ?? null,
    destination.agentRuntime,
    destination.runtimeId,
  )

  return { basis, bot, sessionId, destination, trigger, routeId: route.id, areas, dataOwner }
}

export type PersonalContext = NonNullable<Awaited<ReturnType<typeof personalContext>>>

function matchesContext(grant: ReadGrant, context: PersonalContext | null) {
  return Boolean(
    grant.scope &&
    context &&
    grant.basis === context.basis &&
    grant.sessionId === context.sessionId &&
    grant.botId === context.bot.sessionId &&
    context.areas.includes(grant.target),
  )
}

export async function isCurrentGrant(
  grant: ReadGrant,
  context: PersonalContext | null,
  options?: ScopeChoices | null,
) {
  if (!grant.scope || grant.creation === undefined || !context || !matchesContext(grant, context))
    return false

  if (options) return scopeCreation(grant.scope, options) === grant.creation

  return scopeStillExists(context.dataOwner, grant.scope, grant.creation)
}

export async function currentPersonalGrants(
  grants: ReadGrant[],
  context: PersonalContext | null,
  options?: ScopeChoices | null,
) {
  const current = await Promise.all(grants.map((grant) => isCurrentGrant(grant, context, options)))

  return grants.filter((_, index) => current[index])
}

/** Even after the deployment switches reads off, their owners can withdraw or resume ordinary runs. */
export async function hasPersonalReadRoutines(teamId: string, userId: string) {
  return Boolean(
    await agentTriggers().findOne(
      { teamId, userId, personalReads: true },
      {
        projection: { _id: 1 },
      },
    ),
  )
}
