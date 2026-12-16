import { linearGraphql, withLinearAccessToken } from '@/lib/byos/linear'
import { logError, logEvent } from '@/lib/observability'
import { teamByosBindings } from '@/models'

import { parseLinearDispatchEvent } from './linear-parse'
import { formatConfirmationComment, isLinearBotOrLoop, resolveBotByHandle } from './parser'
import { buildExternalWebhookPrompt, dispatchTurnToBot, listTeamBots } from './session'

import type { ParsedLinearDispatchEvent } from './linear-parse'
import type { BotTurnDeps, SessionResourceDraft } from './session'
import type { AgentConversation } from '@/lib/agent/db'
import type { LinearWorkspaceBinding } from '@/models'
import type { ObjectId } from 'mongodb'

export { parseLinearDispatchEvent } from './linear-parse'
export type { ParsedLinearDispatchEvent } from './linear-parse'

type LinearTeamMatch = {
  teamId: ObjectId
  binding: LinearWorkspaceBinding
}

type LinearIssueSnapshot = {
  identifier?: string
  title?: string
  url?: string
  stateName?: string
  stateType?: string
}

const ISSUE_LOOKUP_QUERY =
  'query MexericaBotDispatchIssue($id: String!) { issue(id: $id) { id identifier title url state { name type } } }'
const COMMENT_CREATE_MUTATION =
  'mutation MexericaBotDispatchComment($issueId: String!, $body: String!) { commentCreate(input: { issueId: $issueId, body: $body }) { success } }'

async function findLinearTeamsByOrganization(organizationId: string): Promise<LinearTeamMatch[]> {
  const rows = await teamByosBindings()
    .find(
      { 'linearWorkspaces.workspaceId': organizationId },
      { projection: { _id: 1, linearWorkspaces: 1 } },
    )
    .toArray()
  const matches: LinearTeamMatch[] = []

  for (const row of rows) {
    const binding = row.linearWorkspaces.find((w) => w.workspaceId === organizationId)

    if (binding) matches.push({ teamId: row._id, binding })
  }

  return matches
}

async function fetchLinearIssueSnapshot(
  teamId: ObjectId,
  binding: LinearWorkspaceBinding,
  issueId: string,
): Promise<LinearIssueSnapshot | null> {
  const result = await withLinearAccessToken(teamId, binding, (token) =>
    linearGraphql<{
      issue: {
        id: string
        identifier: string
        title: string
        url: string
        state?: { name: string; type: string } | null
      } | null
    }>(token, ISSUE_LOOKUP_QUERY, { id: issueId }),
  )

  if (!result.issue) return null

  return {
    identifier: result.issue.identifier,
    title: result.issue.title,
    url: result.issue.url,
    stateName: result.issue.state?.name,
    stateType: result.issue.state?.type,
  }
}

async function postLinearConfirmationComment(
  teamId: ObjectId,
  binding: LinearWorkspaceBinding,
  issueId: string,
  body: string,
): Promise<void> {
  await withLinearAccessToken(teamId, binding, (token) =>
    linearGraphql<{ commentCreate: { success: boolean } }>(token, COMMENT_CREATE_MUTATION, {
      issueId,
      body,
    }),
  )
}

function resolveLinearIssueUrl(
  binding: LinearWorkspaceBinding,
  rawUrl: string | undefined,
  slugRef: string,
): string {
  if (rawUrl?.startsWith('https://linear.app/')) return rawUrl
  if (binding.organizationUrlKey) {
    return `https://linear.app/${binding.organizationUrlKey}/issue/${slugRef}`
  }

  return `https://linear.app/issue/${slugRef}`
}

function mergeLinearMeta(parsed: ParsedLinearDispatchEvent, fetched: LinearIssueSnapshot | null) {
  const identifier = parsed.issueIdentifier ?? fetched?.identifier
  const rawTitle = parsed.issueTitle ?? fetched?.title ?? parsed.issueId

  return {
    identifier,
    title: (identifier ? `${identifier} ${rawTitle}` : rawTitle).slice(0, 300),
    rawUrl: parsed.issueUrl ?? fetched?.url,
    state: parsed.issueStateName ?? fetched?.stateName ?? 'Open',
    stateType: parsed.issueStateType ?? fetched?.stateType,
  }
}

function buildLinearResource(
  binding: LinearWorkspaceBinding,
  parsed: ParsedLinearDispatchEvent,
  fetched: LinearIssueSnapshot | null,
): SessionResourceDraft {
  const integrationId = binding.id.toHexString()
  const meta = mergeLinearMeta(parsed, fetched)
  const url = resolveLinearIssueUrl(binding, meta.rawUrl, meta.identifier ?? parsed.issueId)

  return {
    key: `linear/${integrationId}/${parsed.issueId}`,
    provider: 'linear',
    integrationId,
    resourceId: parsed.issueId,
    title: meta.title,
    url,
    state: meta.state,
    ...(meta.stateType ? { stateType: meta.stateType } : {}),
  }
}

export type LinearDispatchDeps = {
  findTeamsByOrganization: (organizationId: string) => Promise<LinearTeamMatch[]>
  fetchIssueSnapshot: (
    teamId: ObjectId,
    binding: LinearWorkspaceBinding,
    issueId: string,
  ) => Promise<LinearIssueSnapshot | null>
  listTeamBots: (teamId: string) => Promise<AgentConversation[]>
  postComment: (
    teamId: ObjectId,
    binding: LinearWorkspaceBinding,
    issueId: string,
    body: string,
  ) => Promise<void>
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
  skippedReason?: 'not_actionable' | 'no_team'
}

async function dispatchLinearTeamTargets(
  match: LinearTeamMatch,
  parsed: ParsedLinearDispatchEvent,
  deps: Pick<
    LinearDispatchDeps,
    'fetchIssueSnapshot' | 'listTeamBots' | 'postComment' | 'turnDeps'
  >,
): Promise<LinearDispatchedEntry[]> {
  const { teamId, binding } = match
  const teamIdHex = teamId.toHexString()

  if (isLinearBotOrLoop({ ...parsed.actorCheck, bindingAccountId: binding.accountId })) {
    logEvent('info', 'mexerica.bot_dispatch.linear.loop_ignored', {
      team_id: teamIdHex,
      issue_id: parsed.issueId,
    })

    return []
  }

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
      sessionTitle: resource.title,
      promptText,
      deps: deps.turnDeps,
    })

    if (!outcome.dispatched || !outcome.sessionId) continue
    dispatched.push({
      teamId: teamIdHex,
      botId: bot.sessionId,
      sessionId: outcome.sessionId,
      handle: target.handle,
    })
    const commentBody = formatConfirmationComment(bot.title, outcome.sessionId)

    await deps.postComment(teamId, binding, parsed.issueId, commentBody).catch((error: unknown) => {
      logError('mexerica.bot_dispatch.linear.comment_failed', error, {
        team_id: teamIdHex,
        issue_id: parsed.issueId,
        session_id: outcome.sessionId,
      })
    })
  }

  return dispatched
}

export async function dispatchLinearBotWebhook(
  payload: unknown,
  deliveryHeader = '',
  deps?: Partial<LinearDispatchDeps>,
): Promise<LinearDispatchResult> {
  const parsed = parseLinearDispatchEvent(payload, deliveryHeader)

  if (!parsed) return { dispatched: [], skippedReason: 'not_actionable' }

  const findTeams = deps?.findTeamsByOrganization ?? findLinearTeamsByOrganization
  const teams = await findTeams(parsed.organizationId)

  if (!teams.length) return { dispatched: [], skippedReason: 'no_team' }

  const teamDeps = {
    fetchIssueSnapshot: deps?.fetchIssueSnapshot ?? fetchLinearIssueSnapshot,
    listTeamBots: deps?.listTeamBots ?? listTeamBots,
    postComment: deps?.postComment ?? postLinearConfirmationComment,
    turnDeps: deps?.turnDeps,
  }
  const dispatched: LinearDispatchedEntry[] = []

  for (const match of teams) {
    dispatched.push(...(await dispatchLinearTeamTargets(match, parsed, teamDeps)))
  }

  return { dispatched }
}
