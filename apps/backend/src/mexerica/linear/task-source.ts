import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { canUseBinding } from '@/lib/byos/access'
import { findLinearWorkspace } from '@/lib/byos/account-integrations'
import { AppError } from '@/lib/errors'

import { withLinearAccount } from './access'
import { LinearApiError, linearQuery } from './api'
import { reconnect } from './connections'
import { resolveAccountRef } from './grants'
import { issueIdentifier } from './task-contract'
import {
  TASK_ISSUE_QUERY,
  TASK_STARTED_STATES_QUERY,
  TASK_START_ISSUE_MUTATION,
} from './task-queries'

import type { LinearAccessAccount } from './access'
import type { LinearAuth, LinearFetch } from './api'
import type { Owner } from './connections'
import type { DraftScope, TaskPreviewInput } from './task-contract'

const uuid = z.string().uuid()
const issueSchema = z.object({
  id: uuid,
  identifier: issueIdentifier,
  url: z.string(),
  title: z.string().optional(),
  description: z.string().nullable().optional(),
  team: z.object({ id: uuid }),
  state: z.object({ id: uuid, name: z.string(), type: z.string() }),
  assignee: z.object({ id: uuid }).nullable(),
})
const sourceSchema = z.object({
  viewer: z.object({ id: uuid }),
  organization: z.object({ id: uuid }),
  issue: issueSchema.nullable(),
})

export type TaskIssue = z.infer<typeof issueSchema>
type TaskAccount = LinearAccessAccount & { viewerId: string }
export type TaskSource = { scope: DraftScope; issue: TaskIssue; account: TaskAccount }

export const issueDenied = () =>
  new AppError(
    404,
    'linear_task_issue_unavailable',
    'This issue is not available in your Linear account',
  )

export const sourceChanged = () =>
  new AppError(
    409,
    'linear_task_source_changed',
    'The Linear account or issue changed; review the draft again',
  )

async function personalTaskAccount(owner: Owner, id: string): Promise<TaskAccount> {
  const ref = await resolveAccountRef(owner, id)

  if (ref.source === 'key') {
    const row = ref.row

    if (row.status !== 'active') throw reconnect()

    return {
      id: ref.id,
      source: 'key',
      viewerId: row.linearUser,
      name: row.name,
      linearUser: row.linearName || null,
      organizationId: row.organizationId,
      organization: null,
      handle: { source: 'key', userId: owner.userId, connectionId: row._id, envelope: row.token },
    }
  }
  if (ref.source !== 'oauth') throw issueDenied()
  const row = ref.credential

  if (row.reconnectRequiredAt || !row.encryptedAccessToken) throw reconnect()

  return {
    id: ref.id,
    source: 'oauth',
    viewerId: row.providerUserId,
    name: row.workspaceName ?? 'Linear',
    linearUser: row.login || null,
    organizationId: row.workspaceId ?? null,
    organization: null,
    handle: { source: 'oauth', userId: owner.userId, credentialId: row._id },
  }
}

function issueLink(url: string, identifier: string) {
  const link = URL.parse(url)
  const path = /^\/([A-Za-z0-9-]+\/)?issue\/([A-Za-z0-9]+-\d+)(?:\/.*)?$/u.exec(
    link?.pathname ?? '',
  )

  if (
    !link ||
    link.origin !== 'https://linear.app' ||
    !path ||
    path[2]?.toLowerCase() !== identifier.toLowerCase()
  )
    throw issueDenied()

  return `${link.origin}/${path[1] ?? ''}issue/${identifier}`
}

type SourceRequest = TaskPreviewInput | DraftScope

async function readIssue(
  auth: LinearAuth,
  account: TaskAccount,
  input: SourceRequest,
  orgId: string,
  fetch?: LinearFetch,
  details = false,
): Promise<TaskSource> {
  const id = 'issueId' in input ? input.issueId : input.identifier
  const raw = await linearQuery(auth, TASK_ISSUE_QUERY, { id, details }, { fetch })
  const data = sourceSchema.safeParse(raw)

  if (!data.success || !data.data.issue) throw issueDenied()
  const { viewer, organization, issue } = data.data

  if (viewer.id !== account.viewerId) throw sourceChanged()
  if (
    organization.id !== orgId ||
    (account.organizationId !== null && account.organizationId !== organization.id)
  )
    throw issueDenied()
  if (
    'issueId' in input
      ? issue.id !== input.issueId ||
        issue.team.id !== input.issueTeamId ||
        organization.id !== input.orgId ||
        viewer.id !== input.viewerId
      : issue.identifier.toLowerCase() !== input.identifier.toLowerCase()
  )
    throw sourceChanged()

  return {
    account,
    issue: { ...issue, url: issueLink(issue.url, issue.identifier) },
    scope: {
      accountId: account.id,
      bindingId: input.bindingId,
      orgId: organization.id,
      viewerId: viewer.id,
      issueId: issue.id,
      issueTeamId: issue.team.id,
    },
  }
}

async function openSource<T>(
  owner: Owner,
  input: SourceRequest,
  fetch: LinearFetch | undefined,
  work: (source: TaskSource, auth: LinearAuth) => Promise<T>,
  details = false,
): Promise<T> {
  const binding = await findLinearWorkspace(
    new ObjectId(owner.teamId),
    new ObjectId(input.bindingId),
  )

  if (!binding || !canUseBinding(binding.access, owner.userId, owner.teamRole)) throw issueDenied()
  const account = await personalTaskAccount(owner, input.accountId)

  if (account.organizationId && account.organizationId !== binding.workspaceId) throw issueDenied()

  return withLinearAccount(account, async (token) => {
    const auth = { token, kind: account.source === 'key' ? 'key' : 'oauth' } as const
    const source = await readIssue(auth, account, input, binding.workspaceId, fetch, details).catch(
      (error: unknown) => {
        if (error instanceof LinearApiError && error.status === 401) throw reconnect()
        if (
          error instanceof LinearApiError &&
          (error.notFound || [403, 404].includes(error.status))
        )
          throw issueDenied()
        throw error
      },
    )

    return work(source, auth)
  })
}

export async function resolveTaskSource(
  owner: Owner,
  input: SourceRequest,
  fetch?: LinearFetch,
  details = false,
) {
  return openSource(owner, input, fetch, async (source) => source, details)
}

const statesSchema = z.object({
  team: z.object({
    states: z.object({
      nodes: z.array(z.object({ id: uuid, type: z.string(), position: z.number() })).max(100),
    }),
  }),
})
const needsStart = (issue: TaskIssue) =>
  ['backlog', 'unstarted', 'triage'].includes(issue.state.type)

export async function moveTaskIssue(
  owner: Owner,
  scope: DraftScope,
  guard: { authorize: () => Promise<void>; markAttempt: () => Promise<void> },
  fetch?: LinearFetch,
): Promise<'updated' | 'unchanged' | 'unavailable' | 'uncertain'> {
  return openSource(owner, scope, fetch, async ({ issue, account }, auth) => {
    if (['completed', 'canceled'].includes(issue.state.type)) return 'unchanged'
    let stateId: string | undefined

    if (needsStart(issue)) {
      const raw = await linearQuery(
        auth,
        TASK_STARTED_STATES_QUERY,
        { team: scope.issueTeamId },
        { fetch },
      )
      const parsed = statesSchema.safeParse(raw)

      if (!parsed.success) return 'unavailable'
      stateId = parsed.data.team.states.nodes
        .filter((state) => state.type === 'started')
        .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))[0]?.id
    }
    if (!needsStart(issue) && issue.assignee !== null) return 'unchanged'
    await guard.authorize()
    const latest = (await readIssue(auth, account, scope, scope.orgId, fetch)).issue

    if (['completed', 'canceled'].includes(latest.state.type)) return 'unchanged'
    if (needsStart(latest) && !stateId) return 'unavailable'
    const input = {
      ...(needsStart(latest) && stateId ? { stateId } : {}),
      ...(latest.assignee === null ? { assigneeId: scope.viewerId } : {}),
    }

    if (!Object.keys(input).length) return 'unchanged'
    await guard.markAttempt()
    try {
      const result = await linearQuery<{ issueUpdate?: { success?: boolean } }>(
        auth,
        TASK_START_ISSUE_MUTATION,
        { id: scope.issueId, input },
        { fetch },
      )

      return result.issueUpdate?.success === true ? 'updated' : 'unavailable'
    } catch {
      return 'uncertain'
    }
  })
}
