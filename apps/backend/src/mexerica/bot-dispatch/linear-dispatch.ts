import { canPrincipalsUseAllowList } from '@/lib/byos/access'
import { logError, logEvent } from '@/lib/observability'

import { resolveVerifiedActorUserId } from './auth'
import {
  claimBotDispatchConfirmation,
  isOwnDispatchedComment,
  markBotDispatchConfirmed,
  releaseBotDispatchConfirmation,
  runConfirmationOnce,
} from './idempotency'
import {
  buildLinearResource,
  fetchLinearIssueSnapshot,
  findLinearConfirmationComment,
  findLinearTeamsByOrganization,
  postLinearConfirmationComment,
} from './linear-api'
import { parseLinearDispatchEvent } from './linear-parse'
import { resolveBotByHandle } from './parser'
import { buildExternalWebhookPrompt, dispatchTurnToBot, listTeamBots } from './session'

import type { BotDispatchDeliveryKey } from './idempotency'
import type { LinearTeamMatch } from './linear-api'
import type { ParsedLinearDispatchEvent } from './linear-parse'
import type { BotTurnDeps } from './session'
import type { AgentConversation } from '@/lib/agent/db'
import type { LinearWorkspaceBinding } from '@/models'
import type { ObjectId } from 'mongodb'

export { parseLinearDispatchEvent } from './linear-parse'
export type { ParsedLinearDispatchEvent } from './linear-parse'

export type LinearDispatchDeps = Pick<
  BotTurnDeps,
  'claimConfirmation' | 'markConfirmed' | 'releaseConfirmation'
> & {
  findTeamsByOrganization: typeof findLinearTeamsByOrganization
  isOwnComment: (commentId: string | undefined) => Promise<boolean>
  resolveVerifiedActor: (
    providerUserId: string,
    teamId: string,
    workspaceId: string,
  ) => Promise<string | null>
  fetchIssueSnapshot: typeof fetchLinearIssueSnapshot
  listTeamBots: (teamId: string) => Promise<AgentConversation[]>
  findExistingComment: typeof findLinearConfirmationComment
  postComment: typeof postLinearConfirmationComment
  turnDeps?: Partial<BotTurnDeps>
}

export type LinearDispatchedEntry = {
  teamId: string
  botId: string
  sessionId: string
  handle: string
}

export type LinearDispatchResult = {
  dispatched: LinearDispatchedEntry[]
  blockedSessionIds?: ReadonlySet<string>
  skippedReason?:
    | 'not_actionable'
    | 'own_comment'
    | 'no_team'
    | 'ambiguous_team'
    | 'unverified_actor'
    | 'unauthorized_actor'
}

function defaultLinearDeps(): LinearDispatchDeps {
  return {
    findTeamsByOrganization: (orgId) => findLinearTeamsByOrganization(orgId),
    isOwnComment: (id) => isOwnDispatchedComment('linear', id),
    resolveVerifiedActor: (providerUserId, teamId, workspaceId) =>
      resolveVerifiedActorUserId({ provider: 'linear', providerUserId, teamId, workspaceId }),
    fetchIssueSnapshot: (teamId, binding, issueId) =>
      fetchLinearIssueSnapshot(teamId, binding, issueId),
    listTeamBots: (teamId) => listTeamBots(teamId),
    findExistingComment: (teamId, binding, issueId, marker, opts) =>
      findLinearConfirmationComment(teamId, binding, issueId, marker, opts),
    postComment: (teamId, binding, issueId, body) =>
      postLinearConfirmationComment(teamId, binding, issueId, body),
    claimConfirmation: (key) => claimBotDispatchConfirmation(key),
    markConfirmed: (key, leaseToken, commentId) =>
      markBotDispatchConfirmed(key, leaseToken, commentId),
    releaseConfirmation: (key, leaseToken) => releaseBotDispatchConfirmation(key, leaseToken),
  }
}

function resolveLinearDeps(deps?: Partial<LinearDispatchDeps>): LinearDispatchDeps {
  const base = defaultLinearDeps()
  const turn = deps?.turnDeps

  return {
    ...base,
    ...deps,
    claimConfirmation: deps?.claimConfirmation ?? turn?.claimConfirmation ?? base.claimConfirmation,
    markConfirmed: deps?.markConfirmed ?? turn?.markConfirmed ?? base.markConfirmed,
    releaseConfirmation:
      deps?.releaseConfirmation ?? turn?.releaseConfirmation ?? base.releaseConfirmation,
  }
}

async function postLinearConfirmationOnce(args: {
  deps: LinearDispatchDeps
  teamId: ObjectId
  teamIdHex: string
  binding: LinearWorkspaceBinding
  issueId: string
  deliveryKey: BotDispatchDeliveryKey
  botTitle: string
  sessionId: string
}): Promise<void> {
  const { deps, teamId, teamIdHex, binding, issueId, deliveryKey, botTitle, sessionId } = args

  await runConfirmationOnce({
    deliveryKey,
    botTitle,
    sessionId,
    claimConfirmation: deps.claimConfirmation,
    markConfirmed: deps.markConfirmed,
    releaseConfirmation: deps.releaseConfirmation,
    findExisting: (marker, since) =>
      deps.findExistingComment(teamId, binding, issueId, marker, { since }),
    postNew: (body) => deps.postComment(teamId, binding, issueId, body),
    logEventName: 'mexerica.bot_dispatch.linear.comment_failed',
    logFields: { team_id: teamIdHex, issue_id: issueId },
  })
}

async function dispatchLinearTeamTargets(
  match: LinearTeamMatch,
  parsed: ParsedLinearDispatchEvent,
  verifiedActorUserId: string,
  deps: LinearDispatchDeps,
): Promise<{ dispatched: LinearDispatchedEntry[]; blockedSessionIds: Set<string> }> {
  const { teamId, binding } = match
  const teamIdHex = teamId.toHexString()
  const needsSnapshot = !parsed.issueTitle || !parsed.issueUrl?.startsWith('https://linear.app/')
  const snapshot = needsSnapshot
    ? await deps.fetchIssueSnapshot(teamId, binding, parsed.issueId).catch((error: unknown) => {
        logError('mexerica.bot_dispatch.linear.issue_lookup_failed', error, {
          team_id: teamIdHex,
          issue_id: parsed.issueId,
        })

        return null
      })
    : null
  const resource = buildLinearResource(binding, parsed, snapshot)
  const bots = await deps.listTeamBots(teamIdHex)
  const dispatched: LinearDispatchedEntry[] = []
  const blockedSessionIds = new Set<string>()

  for (const target of parsed.targets) {
    const resolution = resolveBotByHandle(bots, target.handle)

    if (resolution.status !== 'matched') {
      logEvent(
        resolution.status === 'ambiguous' ? 'warn' : 'info',
        'mexerica.bot_dispatch.linear.bot_unresolved',
        { team_id: teamIdHex, handle: target.handle, status: resolution.status },
      )
      continue
    }
    const bot = resolution.bot
    const promptText = buildExternalWebhookPrompt({
      provider: 'linear',
      eventLabel: `${parsed.type}.${parsed.action}`,
      trigger: target,
      resourceTitle: resource.title,
      resourceUrl: resource.url,
      authorLabel: parsed.authorLabel,
      externalTag: 'linear-webhook-data',
      externalDetails: parsed.externalDetails,
    })
    const outcome = await dispatchTurnToBot({
      provider: 'linear',
      deliveryId: parsed.deliveryId,
      resourceKey: resource.key,
      resource,
      bot,
      verifiedActorUserId,
      externalActor: {
        provider: 'linear',
        providerUserId: parsed.actorId,
        organizationId: parsed.organizationId,
      },
      sessionTitle: resource.title,
      promptText,
      deps: deps.turnDeps,
    })

    if (outcome.blockedSessionIds) {
      for (const sessionId of outcome.blockedSessionIds) blockedSessionIds.add(sessionId)
    }
    if (outcome.dispatched && outcome.sessionId) {
      dispatched.push({
        teamId: teamIdHex,
        botId: bot.sessionId,
        sessionId: outcome.sessionId,
        handle: target.handle,
      })
    }
    if (!outcome.commentNeeded || !outcome.sessionId) continue
    await postLinearConfirmationOnce({
      deps,
      teamId,
      teamIdHex,
      binding,
      issueId: parsed.issueId,
      deliveryKey: {
        provider: 'linear',
        deliveryId: parsed.deliveryId,
        resourceKey: resource.key,
        botId: bot.sessionId,
      },
      botTitle: bot.title,
      sessionId: outcome.sessionId,
    })
  }

  return { dispatched, blockedSessionIds }
}

export async function dispatchLinearBotWebhook(
  payload: unknown,
  deliveryHeader = '',
  deps?: Partial<LinearDispatchDeps>,
): Promise<LinearDispatchResult> {
  const resolved = resolveLinearDeps(deps)
  const parsed = parseLinearDispatchEvent(payload, deliveryHeader)

  if (!parsed) return { dispatched: [], skippedReason: 'not_actionable' }
  if (await resolved.isOwnComment(parsed.commentId)) {
    return { dispatched: [], skippedReason: 'own_comment' }
  }

  const teams = await resolved.findTeamsByOrganization(parsed.organizationId)

  if (teams.length === 0) return { dispatched: [], skippedReason: 'no_team' }
  if (teams.length > 1) {
    logEvent('warn', 'mexerica.bot_dispatch.linear.ambiguous_organization_teams', {
      organization_id: parsed.organizationId,
      linear_team_id: parsed.linearTeamId,
      team_count: teams.length,
    })

    return { dispatched: [], skippedReason: 'ambiguous_team' }
  }

  const [match] = teams

  if (!match) return { dispatched: [], skippedReason: 'no_team' }
  const teamIdHex = match.teamId.toHexString()
  const verifiedActorUserId = await resolved.resolveVerifiedActor(
    parsed.actorId,
    teamIdHex,
    parsed.organizationId,
  )

  if (!verifiedActorUserId) {
    logEvent('warn', 'mexerica.bot_dispatch.linear.unverified_actor', {
      team_id: teamIdHex,
      organization_id: parsed.organizationId,
      linear_actor_id: parsed.actorId,
    })

    return { dispatched: [], skippedReason: 'unverified_actor' }
  }
  if (!canPrincipalsUseAllowList(match.binding.access?.memberAllowList, [verifiedActorUserId])) {
    logEvent('warn', 'mexerica.bot_dispatch.linear.unauthorized_actor', {
      team_id: teamIdHex,
      organization_id: parsed.organizationId,
      user_id: verifiedActorUserId,
    })

    return { dispatched: [], skippedReason: 'unauthorized_actor' }
  }

  const { dispatched, blockedSessionIds } = await dispatchLinearTeamTargets(
    match,
    parsed,
    verifiedActorUserId,
    resolved,
  )

  return {
    dispatched,
    ...(blockedSessionIds.size > 0 ? { blockedSessionIds } : {}),
  }
}
