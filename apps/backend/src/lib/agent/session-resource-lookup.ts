import { ObjectId } from 'mongodb'

import { canPrincipalsUseAllowList } from '@/lib/byos/access'
import { findGithubInstallation, findGitlabBinding, findLinearWorkspace } from '@/lib/byos/account'
import { GitlabApiError, apiRequest as gitlabApi } from '@/lib/byos/gitlab'
import { linearGraphql } from '@/lib/byos/linear'
import { withLinearAccessToken } from '@/lib/byos/linear-tokens'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { resolveLinkedGitHubPull } from '@/mexerica/github/linked-pull'
import {
  nativeLinearResourceAllowed,
  resolveNativeLinearResource,
} from '@/mexerica/linear/native-resources'
import { effectiveCredentialAccess } from '@/routes/agent/credential-access'

import { resourceLinks, agentConversations } from './db'
import { mergedAtOf } from './merged-at'

import type { AgentConversation } from './db'
import type { SessionResource, sessionResourceInput } from './session-resources'
import type { z } from 'zod'

/** What a provider says about a resource now, before it is linked. */
export type ResolvedResource = Omit<SessionResource, 'id' | 'key' | 'linkedAt'>

export async function resourceCredentialAllowed(
  conversation: AgentConversation,
  resource: Pick<SessionResource, 'provider' | 'integrationId'>,
  actorId = conversation.userId,
) {
  if (!conversation.teamId || !(await getTeamMembership(conversation.userId, conversation.teamId)))
    return false
  if (
    resource.provider === 'linear' &&
    (await nativeLinearResourceAllowed(conversation, resource, actorId))
  )
    return true
  const access = await effectiveCredentialAccess(conversation)
  const selected = {
    github: access?.githubInstallationIds,
    gitlab: access?.gitlabBindingIds,
    linear: access?.linearWorkspaceIds,
  }[resource.provider]

  if (!selected?.includes(resource.integrationId)) return false
  const binding = await findResourceBinding(new ObjectId(conversation.teamId), resource)

  return Boolean(
    binding &&
    canPrincipalsUseAllowList(binding.access?.memberAllowList, [actorId, conversation.userId]),
  )
}

export async function* linkedConversations(key: string) {
  const seen = new Set<string>()

  for await (const parent of agentConversations().find({ 'linkedResources.key': key })) {
    seen.add(parent.sessionId)
    yield parent
  }
  for await (const row of resourceLinks().find({ 'resource.key': key })) {
    if (seen.has(row.sessionId)) continue
    const parent = await agentConversations().findOne({
      _id: row.conversationId,
      teamId: row.teamId,
      sessionId: row.sessionId,
    })

    if (parent) yield { ...parent, linkedResources: [row.resource] }
  }
}

/**
 * The conversations linking `key` that may still read it. A webhook writes
 * fresh state only to these, so a member taken off the integration's list
 * stops receiving it.
 */
export async function allowedResourceLinks(key: string) {
  const links: { id: ObjectId; resource: SessionResource }[] = []

  for await (const conversation of linkedConversations(key)) {
    const resource = conversation.linkedResources?.find((entry) => entry.key === key)

    if (conversation._id && resource && (await resourceCredentialAllowed(conversation, resource)))
      links.push({ id: conversation._id, resource })
  }

  return links
}

export async function allowedResourceRecipients(key: string): Promise<ObjectId[]> {
  return (await allowedResourceLinks(key)).map((link) => link.id)
}

function findResourceBinding(
  team: ObjectId,
  { provider, integrationId }: Pick<SessionResource, 'provider' | 'integrationId'>,
) {
  if (provider === 'github') return findGithubInstallation(team, Number(integrationId))
  const id = new ObjectId(integrationId)

  return provider === 'gitlab' ? findGitlabBinding(team, id) : findLinearWorkspace(team, id)
}

function inputIntegrationId(input: z.infer<typeof sessionResourceInput>) {
  if (input.provider === 'github') return String(input.installationId)

  return input.provider === 'gitlab' ? input.bindingId : input.workspaceId
}

export async function resolveResource(
  conversation: AgentConversation,
  actorId: string,
  input: z.infer<typeof sessionResourceInput>,
  /** What a stored link already knows: a known issue skips the pull request lookup. */
  known: Pick<SessionResource, 'kind' | 'pullReview'> = {},
): Promise<ResolvedResource> {
  const integrationId = inputIntegrationId(input)

  if (input.provider === 'linear') {
    const native = await resolveNativeLinearResource(conversation, actorId, input, known)

    if (native) return native
  }
  if (
    !(await resourceCredentialAllowed(
      conversation,
      { provider: input.provider, integrationId },
      actorId,
    ))
  ) {
    throw new AppError(
      403,
      'credential_not_selected',
      'Select an accessible integration for this conversation first',
    )
  }
  if (input.provider === 'github') return resolveLinkedGitHubPull(input, integrationId, known)
  const team = new ObjectId(conversation.teamId!)

  if (input.provider === 'gitlab') return resolveMergeRequest(team, input)
  const binding = await findLinearWorkspace(team, new ObjectId(input.workspaceId))

  if (!binding) throw new AppError(404, 'not_found', 'Linear workspace was disconnected')
  const result = await withLinearAccessToken(team, binding, (token) =>
    linearGraphql<{
      issue: {
        id: string
        identifier: string
        title: string
        url: string
        state: { name: string; type: string }
      } | null
    }>(token, 'query($id:String!){issue(id:$id){id identifier title url state{name type}}}', {
      id: input.issueId,
    }),
  )
  const issue = result.issue

  if (!issue?.url.startsWith('https://linear.app/'))
    throw new AppError(404, 'not_found', 'Linear issue not found')

  return {
    provider: 'linear',
    integrationId,
    resourceId: issue.id,
    title: `${issue.identifier} ${issue.title}`.slice(0, 300),
    url: issue.url,
    state: issue.state.name,
    stateType: issue.state.type,
  }
}

type GitlabInput = Extract<z.infer<typeof sessionResourceInput>, { provider: 'gitlab' }>

/** A GitLab merge request, in the pull-request words the tags already use. */
async function resolveMergeRequest(team: ObjectId, input: GitlabInput): Promise<ResolvedResource> {
  const binding = await findGitlabBinding(team, new ObjectId(input.bindingId))

  if (!binding) throw new AppError(404, 'not_found', 'GitLab binding was disconnected')
  const mr = await gitlabApi<{
    iid: number
    project_id: number
    title: string
    state: 'opened' | 'closed' | 'merged' | 'locked'
    draft?: boolean
    merged_at?: string | null
    web_url: string
    references?: { full?: string }
  }>(
    team,
    binding,
    `/projects/${encodeURIComponent(input.project)}/merge_requests/${String(input.iid)}`,
  ).catch((error: unknown) => {
    if (error instanceof GitlabApiError && error.status === 404)
      throw new AppError(404, 'not_found', 'GitLab merge request not found')
    throw new AppError(502, 'resource_lookup_failed', 'GitLab merge request lookup failed')
  })

  if (!mr.web_url.startsWith(`${binding.hostUrl}/`))
    throw new AppError(404, 'not_found', 'GitLab merge request not found')
  const mergedAt = mergedAtOf(mr.merged_at)
  const stateWords = { opened: 'open', merged: 'merged', closed: 'closed', locked: 'closed' }

  return {
    provider: 'gitlab',
    integrationId: input.bindingId,
    resourceId: `${String(mr.project_id)}/${String(mr.iid)}`,
    repository: mr.references?.full?.replace(/!\d+$/, ''),
    number: mr.iid,
    title: mr.title.slice(0, 300),
    state: stateWords[mr.state],
    url: mr.web_url,
    draft: Boolean(mr.draft),
    ...(mergedAt ? { mergedAt } : {}),
  }
}
