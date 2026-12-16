import { canPush } from '@/lib/agent/github-pull-autobind'
import { getInstallationToken } from '@/lib/byos/github'
import { getGithubAppSlug } from '@/lib/byos/github-app-auth'
import { GITHUB_API, githubFetch } from '@/lib/byos/github-http'
import { logError, logEvent } from '@/lib/observability'
import { teamByosBindings } from '@/models'

import { parseGithubDispatchEvent } from './github-parse'
import { formatConfirmationComment, resolveBotByHandle } from './parser'
import { buildExternalWebhookPrompt, dispatchTurnToBot, listTeamBots } from './session'

import type { ParsedGithubDispatchEvent } from './github-parse'
import type { BotTurnDeps } from './session'
import type { AgentConversation } from '@/lib/agent/db'

export { parseGithubDispatchEvent } from './github-parse'
export type { ParsedGithubDispatchEvent } from './github-parse'

async function findTeamsForInstallation(installationId: number): Promise<string[]> {
  const rows = await teamByosBindings()
    .find({ 'githubInstallations.installationId': installationId }, { projection: { _id: 1 } })
    .toArray()

  return rows.map((row) => row._id.toHexString())
}

async function postGithubConfirmationComment(
  installationId: number,
  repository: string,
  issueNumber: number,
  body: string,
): Promise<void> {
  const { token } = await getInstallationToken(installationId)
  const response = await githubFetch(
    `${GITHUB_API}/repos/${repository}/issues/${String(issueNumber)}/comments`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ body }),
    },
  )

  if (!response.ok) {
    throw new Error(`GitHub comment POST returned ${String(response.status)}`)
  }
}

export type GithubDispatchDeps = {
  appSlug?: string
  findTeamsForInstallation: (installationId: number) => Promise<string[]>
  canPush: (installationId: number, repository: string, login: string) => Promise<boolean>
  listTeamBots: (teamId: string) => Promise<AgentConversation[]>
  postComment: (
    installationId: number,
    repository: string,
    issueNumber: number,
    body: string,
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
  skippedReason?: 'not_actionable' | 'missing_delivery_id' | 'no_team' | 'unauthorized_sender'
}

async function dispatchGithubTeamTargets(
  teamId: string,
  parsed: ParsedGithubDispatchEvent,
  deliveryId: string,
  deps: Pick<GithubDispatchDeps, 'listTeamBots' | 'postComment' | 'turnDeps'>,
): Promise<GithubDispatchedEntry[]> {
  const bots = await deps.listTeamBots(teamId)
  const dispatched: GithubDispatchedEntry[] = []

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
      sessionTitle: parsed.sessionTitle,
      promptText,
      deps: deps.turnDeps,
    })

    if (!outcome.dispatched || !outcome.sessionId) continue
    dispatched.push({
      teamId,
      botId: bot.sessionId,
      sessionId: outcome.sessionId,
      handle: target.handle,
    })
    const commentBody = formatConfirmationComment(bot.title, outcome.sessionId)

    await deps
      .postComment(parsed.installationId, parsed.repository, parsed.issueNumber, commentBody)
      .catch((error: unknown) => {
        logError('mexerica.bot_dispatch.github.comment_failed', error, {
          installation_id: parsed.installationId,
          repository: parsed.repository,
          issue_number: parsed.issueNumber,
          session_id: outcome.sessionId,
        })
      })
  }

  return dispatched
}

async function verifyGithubSenderCanPush(
  parsed: ParsedGithubDispatchEvent,
  checkPush: GithubDispatchDeps['canPush'],
): Promise<boolean> {
  const allowed = await checkPush(
    parsed.installationId,
    parsed.repository,
    parsed.senderLogin,
  ).catch((error: unknown) => {
    logError('mexerica.bot_dispatch.github.permission_check_error', error, {
      installation_id: parsed.installationId,
      repository: parsed.repository,
    })

    return false
  })

  if (!allowed) {
    logEvent('warn', 'mexerica.bot_dispatch.github.unauthorized_sender', {
      installation_id: parsed.installationId,
      repository: parsed.repository,
      sender_login: parsed.senderLogin,
    })
  }

  return allowed
}

function resolveGithubDeps(deps?: Partial<GithubDispatchDeps>): GithubDispatchDeps {
  return {
    appSlug: deps?.appSlug ?? getGithubAppSlug(),
    findTeamsForInstallation: deps?.findTeamsForInstallation ?? findTeamsForInstallation,
    canPush: deps?.canPush ?? canPush,
    listTeamBots: deps?.listTeamBots ?? listTeamBots,
    postComment: deps?.postComment ?? postGithubConfirmationComment,
    turnDeps: deps?.turnDeps,
  }
}

export async function dispatchGithubBotWebhook(
  event: string,
  payload: unknown,
  deliveryId: string,
  deps?: Partial<GithubDispatchDeps>,
): Promise<GithubDispatchResult> {
  const resolved = resolveGithubDeps(deps)
  const parsed = parseGithubDispatchEvent(event, payload, resolved.appSlug)

  if (!parsed) return { dispatched: [], skippedReason: 'not_actionable' }
  if (!deliveryId || deliveryId.length > 200) {
    logEvent('warn', 'mexerica.bot_dispatch.github.missing_delivery_id', {
      event: parsed.event,
      repository: parsed.repository,
    })

    return { dispatched: [], skippedReason: 'missing_delivery_id' }
  }

  const teamIds = await resolved.findTeamsForInstallation(parsed.installationId)

  if (!teamIds.length) return { dispatched: [], skippedReason: 'no_team' }
  if (!(await verifyGithubSenderCanPush(parsed, resolved.canPush))) {
    return { dispatched: [], skippedReason: 'unauthorized_sender' }
  }

  const dispatched: GithubDispatchedEntry[] = []

  for (const teamId of teamIds) {
    dispatched.push(...(await dispatchGithubTeamTargets(teamId, parsed, deliveryId, resolved)))
  }

  return { dispatched }
}
