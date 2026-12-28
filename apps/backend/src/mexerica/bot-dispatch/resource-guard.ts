import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/read-state'
import { canPush } from '@/lib/agent/github-pull-autobind'
import { resourceCredentialAllowed } from '@/lib/agent/session-resource-lookup'
import { getTeamMembership } from '@/lib/identity'

import { anyAccountBlocked } from '../account-standing'
import { canActorDispatchBot, resolveVerifiedActorUserId } from './auth'
import { hasAcceptedDeliveryForSession } from './idempotency'

import type { AgentConversation } from '@/lib/agent/db'
import type { ResourceTurn } from '@/lib/agent/resource-webhook'
import type { SessionResource } from '@/lib/agent/session-resources'

export {
  buildResourceTurnJob,
  canonicalGithubDeliveryMessageId,
  claimResourceBatchEvents,
  enqueueGuardedResourceTurn,
  formatFencedResourceBatch,
  githubResourceMessageId,
  isBotResourceBatch,
  recordResourceBatchReceipts,
  resolvePushActor,
} from './resource-batch-guard'

export type ResourceWakeOptions = {
  /** Skip every linked-session wakeup for this delivery (e.g. ambiguous team or denied sender). */
  skipAll?: boolean
  /** Specific sessions already handled or explicitly denied by bot-dispatch for this delivery. */
  skipSessionIds?: ReadonlySet<string>
}

export type ResourceWakeContext = {
  event: string
  deliveryId: string
  ci: boolean
  payload: unknown
  installationId?: number
  actor?: { login: string; repository: string }
  options?: ResourceWakeOptions
}

export type ResourceTurnMeta = {
  deliveryId?: string
  actorUserId?: string
  githubActorLogin?: string
  githubSenderId?: string
  repoFullName?: string
  installationId?: number
  botSessionId?: string
  automated?: true
}

export type ResourceWakeDecision =
  { allow: false } | ({ allow: true } & Omit<ResourceTurnMeta, 'deliveryId'>)

type GithubPayloadShape = {
  sender?: { id?: unknown; type?: unknown; login?: unknown }
  repository?: { full_name?: unknown }
  installation?: { id?: unknown }
}

function asPayload(payload: unknown): GithubPayloadShape | null {
  return payload && typeof payload === 'object' ? payload : null
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null
}

function positiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null
}

function extractHumanSender(payload: unknown): { id: number; login: string | null } | null {
  const sender = asPayload(payload)?.sender

  if (!sender || typeof sender !== 'object' || sender.type === 'Bot') return null
  const id = positiveInt(sender.id)

  return id ? { id, login: nonEmptyString(sender.login) } : null
}

function extractHumanGithubActor(
  payload: unknown,
  resource: SessionResource,
  ctx: Pick<ResourceWakeContext, 'actor' | 'installationId'>,
): { senderId: string; login: string; repoFullName: string; installationId: number } | null {
  const sender = extractHumanSender(payload)
  const body = asPayload(payload)

  if (!sender || !body) return null
  const login = ctx.actor?.login ?? sender.login
  const repoFullName =
    ctx.actor?.repository ?? nonEmptyString(body.repository?.full_name) ?? resource.repository
  const installationId =
    ctx.installationId ??
    positiveInt(body.installation?.id) ??
    positiveInt(Number(resource.integrationId))

  if (!login || !repoFullName || !installationId) return null

  return { senderId: String(sender.id), login, repoFullName, installationId }
}

function isAutomatedGithubResourceEvent(event: string, payload: unknown, ci: boolean): boolean {
  return ci || (event === 'pull_request_review' && asPayload(payload)?.sender?.type === 'Bot')
}

/**
 * Walk the full same-owner/same-team parent chain (matching `credentialSource`)
 * to find any ancestor Bot. Stops at the first Bot; a `webhookDispatched`
 * conversation with no loaded Bot ancestor still fails closed as Bot-scoped.
 */
export async function resolveBotAncestor(
  conversation: AgentConversation,
): Promise<AgentConversation | null> {
  if (isBot(conversation)) return conversation
  const seen = new Set<string>([conversation.sessionId])
  let current: AgentConversation = conversation

  while (current.parentSessionId && !seen.has(current.parentSessionId)) {
    const parent = await getConversationBySessionId(current.parentSessionId)

    if (!parent) break
    if (parent.userId !== conversation.userId) break
    if (conversation.teamId && parent.teamId && parent.teamId !== conversation.teamId) break
    if (parent.kind === 'channel') break
    seen.add(parent.sessionId)
    if (isBot(parent)) return parent
    current = parent
  }

  return conversation.webhookDispatched ? conversation : null
}

function buildNonBotDecision(ctx: ResourceWakeContext): ResourceWakeDecision {
  if (ctx.ci || !ctx.actor) return { allow: true }

  return {
    allow: true,
    githubActorLogin: ctx.actor.login,
    repoFullName: ctx.actor.repository,
    ...(ctx.installationId ? { installationId: ctx.installationId } : {}),
  }
}

/**
 * Enforce identical deduplication and Bot/actor/integration authorization on
 * `routeResourceWebhook` (including full ancestor chains and human PR actions).
 */
export async function authorizeGithubResourceWake(
  conversation: AgentConversation,
  resource: SessionResource,
  ctx: ResourceWakeContext,
): Promise<ResourceWakeDecision> {
  if (ctx.options?.skipAll || ctx.options?.skipSessionIds?.has(conversation.sessionId)) {
    return { allow: false }
  }
  const bot = await resolveBotAncestor(conversation)

  if (!bot) return buildNonBotDecision(ctx)
  if (await hasAcceptedDeliveryForSession('github', ctx.deliveryId, conversation.sessionId)) {
    return { allow: false }
  }
  if (isAutomatedGithubResourceEvent(ctx.event, ctx.payload, ctx.ci)) {
    return { allow: true, botSessionId: bot.sessionId, automated: true }
  }
  const actor = conversation.teamId ? extractHumanGithubActor(ctx.payload, resource, ctx) : null

  if (!actor || !conversation.teamId) return { allow: false }
  const verifiedActorUserId = await resolveVerifiedActorUserId({
    provider: 'github',
    providerUserId: actor.senderId,
    teamId: conversation.teamId,
  })

  if (!verifiedActorUserId || !canActorDispatchBot({ bot, verifiedActorUserId })) {
    return { allow: false }
  }
  if (!(await resourceCredentialAllowed(conversation, resource, verifiedActorUserId))) {
    return { allow: false }
  }

  return {
    allow: true,
    botSessionId: bot.sessionId,
    actorUserId: verifiedActorUserId,
    githubActorLogin: actor.login,
    githubSenderId: actor.senderId,
    repoFullName: actor.repoFullName,
    installationId: actor.installationId,
  }
}

async function revalidateGithubPushPermission(
  resource: SessionResource,
  data: ResourceTurn,
): Promise<boolean> {
  if (!data.githubActorLogin) return false
  const repoFullName = data.repoFullName ?? resource.repository
  const installationId = positiveInt(data.installationId ?? Number(resource.integrationId))

  if (!repoFullName || !installationId) return false

  return await canPush(installationId, repoFullName, data.githubActorLogin)
}

async function revalidateVerifiedGithubSender(
  teamId: string,
  actorUserId: string,
  githubSenderId: string | undefined,
): Promise<boolean> {
  if (!githubSenderId) return true
  const verified = await resolveVerifiedActorUserId({
    provider: 'github',
    providerUserId: githubSenderId,
    teamId,
  })

  return verified === actorUserId
}

async function revalidateHumanBotActor(
  bot: AgentConversation,
  conversation: AgentConversation & { teamId: string },
  resource: SessionResource,
  data: ResourceTurn & { actorUserId: string },
): Promise<boolean> {
  if (!(await getTeamMembership(data.actorUserId, conversation.teamId))) return false
  // On its own: a queued wake without its sender's id skips the identity check below.
  if (await anyAccountBlocked([data.actorUserId])) return false
  if (
    !(await revalidateVerifiedGithubSender(
      conversation.teamId,
      data.actorUserId,
      data.githubSenderId,
    ))
  ) {
    return false
  }
  if (!canActorDispatchBot({ bot, verifiedActorUserId: data.actorUserId })) return false
  if (!(await resourceCredentialAllowed(conversation, resource, data.actorUserId))) return false

  return await revalidateGithubPushPermission(resource, data)
}

/**
 * Worker-side revalidation for queued resource turns: verifies Bot ancestor
 * continuity, team membership, GitHub actor binding, Bot access, allowlist,
 * and current `canPush` repository permission before executing.
 */
export async function revalidateResourceTurnActor(
  conversation: AgentConversation,
  resource: SessionResource,
  data: ResourceTurn,
): Promise<boolean> {
  const bot = await resolveBotAncestor(conversation)

  if (!bot && !data.botSessionId && !data.actorUserId) {
    return !data.automated && data.githubActorLogin
      ? await revalidateGithubPushPermission(resource, data)
      : true
  }
  if (!bot || !data.botSessionId || bot.sessionId !== data.botSessionId) return false
  if (data.automated === true) return true
  if (!conversation.teamId || !data.actorUserId) return false

  return await revalidateHumanBotActor(
    bot,
    conversation as AgentConversation & { teamId: string },
    resource,
    data as ResourceTurn & { actorUserId: string },
  )
}
