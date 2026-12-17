import { getGithubAppSlug } from '@/lib/byos/github-app-auth'
import { logError, logEvent } from '@/lib/observability'

import { resolveVerifiedActorUserId } from './auth'
import {
  checkGithubWritePermission,
  findTeamsForGithubInstallation,
  postGithubConfirmationComment,
} from './github-api'
import { parseGithubDispatchEvent } from './github-parse'
import { isOwnDispatchedComment, markBotDispatchConfirmed } from './idempotency'
import { formatConfirmationComment, resolveBotByHandle } from './parser'
import { buildExternalWebhookPrompt, dispatchTurnToBot, listTeamBots } from './session'

import type { GithubPermissionVerdict } from './github-api'
import type { ParsedGithubDispatchEvent } from './github-parse'
import type { BotTurnDeps } from './session'
import type { AgentConversation } from '@/lib/agent/db'

export { parseGithubDispatchEvent } from './github-parse'
export type { GithubPermissionVerdict } from './github-api'
export type { ParsedGithubDispatchEvent } from './github-parse'

export type GithubDispatchDeps = {
  appSlug?: string
  findTeamsForInstallation: (installationId: number) => Promise<string[]>
  checkWritePermission: (
    installationId: number,
    repository: string,
    login: string,
  ) => Promise<GithubPermissionVerdict>
  isOwnComment: (commentId: string | undefined) => Promise<boolean>
  resolveVerifiedActor: (providerUserId: string, teamId: string) => Promise<string | null>
  listTeamBots: (teamId: string) => Promise<AgentConversation[]>
  postComment: (
    installationId: number,
    repository: string,
    issueNumber: number,
    body: string,
  ) => Promise<string | undefined>
  markConfirmed: (
    key: { provider: 'github'; deliveryId: string; resourceKey: string; botId: string },
    commentId?: string,
  ) => Promise<void>
  turnDeps?: Partial<BotTurnDeps>
}

export type GithubDispatchedEntry = {
  teamId: string
  botId: string
  sessionId: string
  handle: string
}

export type GithubDispatchResult = {
  dispatched: GithubDispatchedEntry[]
  handledSessionIds: ReadonlySet<string>
  skippedReason?:
    | 'not_actionable'
    | 'own_comment'
    | 'missing_delivery_id'
    | 'no_team'
    | 'ambiguous_team'
    | 'unauthorized_sender'
}

const EMPTY_SESSIONS: ReadonlySet<string> = new Set()

function defaultGithubDeps(): GithubDispatchDeps {
  return {
    appSlug: getGithubAppSlug(),
    findTeamsForInstallation: findTeamsForGithubInstallation,
    checkWritePermission: checkGithubWritePermission,
    isOwnComment: (id) => isOwnDispatchedComment('github', id),
    resolveVerifiedActor: (providerUserId, teamId) =>
      resolveVerifiedActorUserId({ provider: 'github', providerUserId, teamId }),
    listTeamBots,
    postComment: postGithubConfirmationComment,
    markConfirmed: markBotDispatchConfirmed,
  }
}

function resolveGithubDeps(deps?: Partial<GithubDispatchDeps>): GithubDispatchDeps {
  const base = defaultGithubDeps()

  return {
    ...base,
    ...deps,
    markConfirmed: deps?.markConfirmed ?? deps?.turnDeps?.markConfirmed ?? base.markConfirmed,
  }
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
  const bots = await deps.listTeamBots(teamId)
  const dispatched: GithubDispatchedEntry[] = []
  const handledSessionIds = new Set<string>()

  for (const target of parsed.targets) {
    const resolution = resolveBotByHandle(bots, target.handle)

    if (resolution.status !== 'matched') {
      logEvent(
        resolution.status === 'ambiguous' ? 'warn' : 'info',
        'mexerica.bot_dispatch.github.bot_unresolved',
        { team_id: teamId, handle: target.handle, status: resolution.status },
      )
      continue
    }
    const bot = resolution.bot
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
      requireVerifiedActor: false,
      sessionTitle: parsed.sessionTitle,
      promptText,
      deps: deps.turnDeps,
    })

    if (outcome.handledSessionId) handledSessionIds.add(outcome.handledSessionId)
    if (outcome.dispatched && outcome.sessionId) {
      dispatched.push({
        teamId,
        botId: bot.sessionId,
        sessionId: outcome.sessionId,
        handle: target.handle,
      })
    }
    if (!outcome.commentNeeded || !outcome.sessionId) continue
    const commentBody = formatConfirmationComment(bot.title, outcome.sessionId)

    await deps
      .postComment(parsed.installationId, parsed.repository, parsed.issueNumber, commentBody)
      .then((commentId) =>
        deps.markConfirmed(
          {
            provider: 'github',
            deliveryId,
            resourceKey: parsed.resource.key,
            botId: bot.sessionId,
          },
          commentId,
        ),
      )
      .catch((error: unknown) => {
        logError('mexerica.bot_dispatch.github.comment_failed', error, {
          installation_id: parsed.installationId,
          repository: parsed.repository,
          issue_number: parsed.issueNumber,
          session_id: outcome.sessionId,
        })
      })
  }

  return { dispatched, handledSessionIds }
}

function skipResult(
  skippedReason: NonNullable<GithubDispatchResult['skippedReason']>,
): GithubDispatchResult {
  return { dispatched: [], handledSessionIds: EMPTY_SESSIONS, skippedReason }
}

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

    return skipResult('ambiguous_team')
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

    return skipResult('unauthorized_sender')
  }

  const [teamId] = teamIds

  if (!teamId) return skipResult('no_team')

  return await dispatchGithubTeamTargets(teamId, parsed, deliveryId, resolved)
}
