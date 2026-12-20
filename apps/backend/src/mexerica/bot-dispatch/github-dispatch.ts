import { logEvent } from '@/lib/observability'

import { postGithubConfirmationOnce, resolveGithubDeps } from './github-dispatch-deps'
import { parseGithubDispatchEvent } from './github-parse'
import { BotDispatchTransientError } from './idempotency'
import { resolveBotByHandle } from './parser'
import { buildExternalWebhookPrompt, dispatchTurnToBot } from './session'

import type { GithubDispatchDeps } from './github-dispatch-deps'
import type { ParsedGithubDispatchEvent } from './github-parse'
import type { AgentConversation } from '@/lib/agent/db'

export { parseGithubDispatchEvent } from './github-parse'
export type { GithubPermissionVerdict } from './github-api'
export type { GithubDispatchDeps } from './github-dispatch-deps'
export type { ParsedGithubDispatchEvent } from './github-parse'

export type GithubDispatchedEntry = {
  teamId: string
  botId: string
  sessionId: string
  handle: string
}

export type GithubDispatchResult = {
  dispatched: GithubDispatchedEntry[]
  handledSessionIds: ReadonlySet<string>
  skipAllResourceWakes?: boolean
  skippedReason?:
    | 'not_actionable'
    | 'own_comment'
    | 'missing_delivery_id'
    | 'no_team'
    | 'ambiguous_team'
    | 'unauthorized_sender'
}

const EMPTY_SESSIONS: ReadonlySet<string> = new Set()
const BLOCK_FALLBACK_REASONS = new Set(['actor_denied', 'credential_denied', 'ambiguous_session'])

async function recordBlockedSessions(
  outcome: Awaited<ReturnType<typeof dispatchTurnToBot>>,
  ctx: { teamId: string; bot: AgentConversation; resourceKey: string; deps: GithubDispatchDeps },
  handledSessionIds: Set<string>,
): Promise<void> {
  if (outcome.handledSessionId) handledSessionIds.add(outcome.handledSessionId)
  for (const id of outcome.blockedSessionIds ?? []) handledSessionIds.add(id)
  if (!outcome.reason || !BLOCK_FALLBACK_REASONS.has(outcome.reason)) return
  const blocked = await ctx.deps.findBotResourceSessionIds(ctx.teamId, ctx.bot, ctx.resourceKey)

  for (const id of blocked) handledSessionIds.add(id)
}

function buildGithubExternalActor(parsed: ParsedGithubDispatchEvent) {
  return parsed.senderId
    ? {
        provider: 'github' as const,
        providerUserId: parsed.senderId,
        login: parsed.senderLogin,
        installationId: parsed.installationId,
        repository: parsed.repository,
      }
    : undefined
}

async function dispatchSingleGithubTarget(args: {
  teamId: string
  parsed: ParsedGithubDispatchEvent
  deliveryId: string
  deps: GithubDispatchDeps
  target: ParsedGithubDispatchEvent['targets'][number]
  bot: AgentConversation
  verifiedActorUserId: string | null
  externalActor: ReturnType<typeof buildGithubExternalActor>
  dispatched: GithubDispatchedEntry[]
  handledSessionIds: Set<string>
}): Promise<void> {
  const { teamId, parsed, deliveryId, deps, target, bot, verifiedActorUserId, externalActor } = args
  const promptText = buildExternalWebhookPrompt({
    provider: 'github',
    eventLabel: `${parsed.event}.${parsed.action}`,
    trigger: target,
    resourceTitle: parsed.resource.title,
    resourceUrl: parsed.resource.url,
    authorLabel: parsed.senderLogin,
    externalTag: 'github-webhook-data',
    externalDetails: parsed.externalDetails,
  })
  const outcome = await dispatchTurnToBot({
    provider: 'github',
    deliveryId,
    resourceKey: parsed.resource.key,
    resource: parsed.resource,
    bot,
    verifiedActorUserId,
    ...(externalActor ? { externalActor } : {}),
    sessionTitle: parsed.sessionTitle,
    promptText,
    deps: deps.turnDeps,
  })

  await recordBlockedSessions(
    outcome,
    { teamId, bot, resourceKey: parsed.resource.key, deps },
    args.handledSessionIds,
  )
  if (outcome.dispatched && outcome.sessionId) {
    args.dispatched.push({
      teamId,
      botId: bot.sessionId,
      sessionId: outcome.sessionId,
      handle: target.handle,
    })
  }
  if (!outcome.commentNeeded || !outcome.sessionId) return
  const key = {
    provider: 'github' as const,
    deliveryId,
    resourceKey: parsed.resource.key,
    botId: bot.sessionId,
  }

  await postGithubConfirmationOnce(deps, parsed, key, bot.title, outcome.sessionId)
}

async function dispatchGithubTeamTargets(
  teamId: string,
  parsed: ParsedGithubDispatchEvent,
  deliveryId: string,
  deps: GithubDispatchDeps,
): Promise<{ dispatched: GithubDispatchedEntry[]; handledSessionIds: Set<string> }> {
  const verifiedActorUserId = parsed.senderId
    ? await deps.resolveVerifiedActor(parsed.senderId, teamId)
    : null
  const externalActor = buildGithubExternalActor(parsed)
  const bots = await deps.listTeamBots(teamId)
  const dispatched: GithubDispatchedEntry[] = []
  const handledSessionIds = new Set<string>()
  let firstTransientError: BotDispatchTransientError | null = null

  for (const target of parsed.targets) {
    const resolution = resolveBotByHandle(bots, target.handle)

    if (resolution.status !== 'matched') {
      const level = resolution.status === 'ambiguous' ? 'warn' : 'info'

      logEvent(level, 'mexerica.bot_dispatch.github.bot_unresolved', {
        team_id: teamId,
        handle: target.handle,
        status: resolution.status,
      })
      continue
    }
    try {
      await dispatchSingleGithubTarget({
        teamId,
        parsed,
        deliveryId,
        deps,
        target,
        bot: resolution.bot,
        verifiedActorUserId,
        externalActor,
        dispatched,
        handledSessionIds,
      })
    } catch (error) {
      if (error instanceof BotDispatchTransientError) {
        firstTransientError ??= error
        continue
      }
      throw error
    }
  }
  if (firstTransientError) {
    throw new BotDispatchTransientError(firstTransientError.message, { handledSessionIds })
  }

  return { dispatched, handledSessionIds }
}

const skipResult = (
  skippedReason: NonNullable<GithubDispatchResult['skippedReason']>,
  skipAllResourceWakes = false,
): GithubDispatchResult => ({
  dispatched: [],
  handledSessionIds: EMPTY_SESSIONS,
  ...(skipAllResourceWakes ? { skipAllResourceWakes: true } : {}),
  skippedReason,
})

export async function dispatchGithubBotWebhook(
  event: string,
  payload: unknown,
  deliveryId: string,
  deps?: Partial<GithubDispatchDeps>,
): Promise<GithubDispatchResult> {
  const resolved = resolveGithubDeps(deps)
  const parsed = parseGithubDispatchEvent(event, payload, resolved.appSlug)

  if (!parsed) return skipResult('not_actionable')
  if (!deliveryId || deliveryId.length > 200) {
    logEvent('warn', 'mexerica.bot_dispatch.github.missing_delivery_id', {
      event: parsed.event,
      repository: parsed.repository,
    })

    return skipResult('missing_delivery_id')
  }
  if (await resolved.isOwnComment(parsed.commentId)) return skipResult('own_comment')

  const teamIds = await resolved.findTeamsForInstallation(parsed.installationId)

  if (teamIds.length === 0) return skipResult('no_team')
  if (teamIds.length > 1) {
    logEvent('warn', 'mexerica.bot_dispatch.github.ambiguous_installation_teams', {
      installation_id: parsed.installationId,
      repository: parsed.repository,
      team_count: teamIds.length,
    })

    return skipResult('ambiguous_team', true)
  }
  const verdict = await resolved.checkWritePermission(
    parsed.installationId,
    parsed.repository,
    parsed.senderLogin,
  )

  if (verdict !== 'allowed') {
    logEvent('warn', 'mexerica.bot_dispatch.github.unauthorized_sender', {
      installation_id: parsed.installationId,
      repository: parsed.repository,
      sender_login: parsed.senderLogin,
    })

    return skipResult('unauthorized_sender', true)
  }
  const [teamId] = teamIds

  return teamId
    ? await dispatchGithubTeamTargets(teamId, parsed, deliveryId, resolved)
    : skipResult('no_team')
}
