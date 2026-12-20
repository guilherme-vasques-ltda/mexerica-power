import { linearGraphql, withLinearAccessToken } from '@/lib/byos/linear'
import { teamByosBindings } from '@/models'

import { BotDispatchTransientError } from './idempotency'

import type { ParsedLinearDispatchEvent } from './linear-parse'
import type { SessionResourceDraft } from './session'
import type { LinearWorkspaceBinding } from '@/models'
import type { ObjectId } from 'mongodb'

export type LinearTeamMatch = {
  teamId: ObjectId
  binding: LinearWorkspaceBinding
}

export type LinearIssueSnapshot = {
  identifier?: string
  title?: string
  url?: string
  stateName?: string
  stateType?: string
}

const ISSUE_LOOKUP_QUERY =
  'query MexericaBotDispatchIssue($id: String!) { issue(id: $id) { id identifier title url state { name type } } }'
const COMMENT_CREATE_MUTATION =
  'mutation MexericaBotDispatchComment($issueId: String!, $body: String!) { commentCreate(input: { issueId: $issueId, body: $body }) { success comment { id } } }'
const ISSUE_COMMENTS_QUERY =
  'query MexericaBotDispatchComments($id: String!, $before: String) { viewer { id } issue(id: $id) { comments(last: 100, before: $before) { nodes { id body createdAt user { id } botActor { id } } pageInfo { hasPreviousPage startCursor } } } }'
const LINEAR_RECONCILE_MAX_PAGES = 10
const TRANSIENT_LINEAR_ERROR = /\b(429|500|502|503|504)\b|rate limit|timeout|network|fetch/i

export async function findLinearTeamsByOrganization(
  organizationId: string,
): Promise<LinearTeamMatch[]> {
  const rows = await teamByosBindings()
    .find(
      { 'linearWorkspaces.workspaceId': organizationId },
      { projection: { _id: 1, linearWorkspaces: 1 } },
    )
    .toArray()
  const matches: LinearTeamMatch[] = []

  for (const row of rows) {
    const workspaces = row.linearWorkspaces as LinearWorkspaceBinding[] | undefined
    const binding = workspaces?.find((w) => w.workspaceId === organizationId)

    if (binding) matches.push({ teamId: row._id, binding })
  }

  return matches
}

export async function fetchLinearIssueSnapshot(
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

export type LinearCommentCreateResponse = {
  commentCreate?: { success?: boolean; comment?: { id?: string } | null }
}

export function parseLinearCommentCreateResult(result: LinearCommentCreateResponse): string {
  if (result.commentCreate?.success !== true || !result.commentCreate.comment?.id) {
    throw new BotDispatchTransientError('Linear commentCreate did not confirm comment creation')
  }

  return result.commentCreate.comment.id
}

export async function postLinearConfirmationComment(
  teamId: ObjectId,
  binding: LinearWorkspaceBinding,
  issueId: string,
  body: string,
): Promise<string | undefined> {
  try {
    const result = await withLinearAccessToken(teamId, binding, (token) =>
      linearGraphql<LinearCommentCreateResponse>(token, COMMENT_CREATE_MUTATION, { issueId, body }),
    )

    return parseLinearCommentCreateResult(result)
  } catch (error) {
    if (error instanceof BotDispatchTransientError) throw error
    const message = error instanceof Error ? error.message : String(error)

    if (TRANSIENT_LINEAR_ERROR.test(message)) {
      throw new BotDispatchTransientError(message)
    }
    throw error
  }
}

type LinearCommentNode = {
  id?: string
  body?: string | null
  createdAt?: string | null
  user?: { id?: string | null } | null
  botActor?: { id?: string | null } | null
}

type LinearCommentsPage = {
  viewer?: { id?: string | null } | null
  issue?: {
    comments?: {
      nodes?: LinearCommentNode[]
      pageInfo?: { hasPreviousPage?: boolean; startCursor?: string | null } | null
    } | null
  } | null
}

function isExpectedLinearAuthor(node: LinearCommentNode, expectedAuthorId: string): boolean {
  return node.user?.id === expectedAuthorId || node.botActor?.id === expectedAuthorId
}

function isPageOlderThanSince(nodes: LinearCommentNode[], sinceMs: number | undefined): boolean {
  if (sinceMs === undefined) return false
  const oldestRaw = nodes[0]?.createdAt
  const oldestMs = typeof oldestRaw === 'string' ? Date.parse(oldestRaw) : Number.NaN

  return !Number.isNaN(oldestMs) && oldestMs < sinceMs
}

async function fetchLinearCommentsPage(
  teamId: ObjectId,
  binding: LinearWorkspaceBinding,
  issueId: string,
  before: string | undefined,
): Promise<{
  expectedAuthorId: string
  nodes: LinearCommentNode[]
  hasPreviousPage: boolean
  startCursor: string | null
}> {
  let result: LinearCommentsPage

  try {
    result = await withLinearAccessToken(teamId, binding, (token) =>
      linearGraphql<LinearCommentsPage>(token, ISSUE_COMMENTS_QUERY, {
        id: issueId,
        ...(before ? { before } : {}),
      }),
    )
  } catch (error) {
    if (error instanceof BotDispatchTransientError) throw error
    throw new BotDispatchTransientError(
      error instanceof Error ? error.message : 'Linear confirmation reconciliation failed',
    )
  }
  const expectedAuthorId = result.viewer?.id ?? binding.accountId

  if (!expectedAuthorId) {
    throw new BotDispatchTransientError(
      'Linear viewer identity is required to verify confirmation comment authorship',
    )
  }
  const comments = result.issue?.comments

  if (!comments || !Array.isArray(comments.nodes)) {
    throw new BotDispatchTransientError('Linear comment reconciliation returned no comments data')
  }
  if (typeof comments.pageInfo?.hasPreviousPage !== 'boolean') {
    throw new BotDispatchTransientError(
      'Linear comment reconciliation missing valid pageInfo.hasPreviousPage',
    )
  }

  return {
    expectedAuthorId,
    nodes: comments.nodes,
    hasPreviousPage: comments.pageInfo.hasPreviousPage,
    startCursor: comments.pageInfo.startCursor ?? null,
  }
}

/**
 * Reconcile an ambiguous prior confirmation attempt by paginating backwards
 * through issue comments (`last: 100`, `before: startCursor`) and verifying
 * authorship against the authenticated Linear viewer/binding account.
 * Fails closed (`BotDispatchTransientError`) on any lookup error or incomplete
 * pagination so a retry never posts a duplicate comment.
 */
export async function findLinearConfirmationComment(
  teamId: ObjectId,
  binding: LinearWorkspaceBinding,
  issueId: string,
  marker: string,
  options?: { since?: Date },
): Promise<string | undefined> {
  const sinceMs = options?.since?.getTime()
  let before: string | undefined

  for (let page = 1; page <= LINEAR_RECONCILE_MAX_PAGES; page += 1) {
    const data = await fetchLinearCommentsPage(teamId, binding, issueId, before)
    const match = data.nodes.find(
      (node) =>
        isExpectedLinearAuthor(node, data.expectedAuthorId) &&
        typeof node.body === 'string' &&
        node.body.includes(marker),
    )

    if (typeof match?.id === 'string' && match.id) return match.id
    if (isPageOlderThanSince(data.nodes, sinceMs) || !data.hasPreviousPage) return undefined
    if (!data.startCursor) {
      throw new BotDispatchTransientError(
        'Linear confirmation comment pagination missing startCursor',
      )
    }
    before = data.startCursor
  }

  throw new BotDispatchTransientError(
    'Linear confirmation comment reconciliation exceeded maximum page limit',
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

function resolveLinearMeta(parsed: ParsedLinearDispatchEvent, fetched: LinearIssueSnapshot | null) {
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

export function buildLinearResource(
  binding: LinearWorkspaceBinding,
  parsed: ParsedLinearDispatchEvent,
  fetched: LinearIssueSnapshot | null,
): SessionResourceDraft {
  const integrationId = binding.id.toHexString()
  const meta = resolveLinearMeta(parsed, fetched)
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
