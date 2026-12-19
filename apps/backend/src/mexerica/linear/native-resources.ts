// Native Linear session resources: resolve an issue by organization and issue UUID, and
// allow a stored link without storing a credential. The origin lookup keeps its old
// workspace path when this returns null.
import { AppError } from '@/lib/errors'

import { usableLinearAccounts, withLinearAccount } from './access'
import { linearQuery } from './api'
import { linearEnabled } from './availability'
import { RESOLVE_ISSUE_QUERY } from './queries'
import { linearItemLinks } from './store'

import type { LinearAccessAccount } from './access'
import type { LinearFetch } from './api'
import type { LinkedIssue } from './links'
import type { ResolvedResource } from '@/lib/agent/session-resource-lookup'
import type { AgentConversation } from '@/lib/agent/db'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

function conversationContext(conversation: AgentConversation, actorId: string): PreviewToolContext {
  const preview = conversation.claudeCodePreviewContext

  return {
    userId: actorId,
    conversationOwnerUserId: conversation.userId,
    teamId: conversation.teamId!,
    sessionId: conversation.sessionId,
    turnKey: preview?.activeTurnKey ?? 'resource-link',
    turnOrigin: preview?.activeTurnOrigin ?? 'user',
    ...(preview?.activeTurnHuman === true ? { turnHuman: true } : {}),
    locale: 'en',
  }
}

async function accountsForConversation(
  conversation: AgentConversation,
  actorId: string,
  verb: 'read',
): Promise<LinearAccessAccount[]> {
  if (!linearEnabled() || !conversation.teamId) return []
  const chat = {
    sessionId: conversation.sessionId,
    userId: conversation.userId,
    teamId: conversation.teamId,
    kind: conversation.kind,
    avatar: conversation.avatar,
    archivedAt: conversation.archivedAt,
    group: conversation.group,
    external: conversation.external,
    externalBotPrivateRoom: conversation.externalBotPrivateRoom,
    externalBotDirectLink: conversation.externalBotDirectLink,
    participantIds: conversation.participantIds,
    agentSessionIds: conversation.agentSessionIds,
  }

  return usableLinearAccounts(conversationContext(conversation, actorId), verb, {
    conversation: async () => chat as never,
    directChat: {
      conversation: async () => chat as never,
      humanTurn: async () => true,
      member: async () => true,
    },
  })
}

/** The origin's resource lookup hook for native Linear links; null keeps its old workspace path. */
export async function resolveNativeLinearResource(
  conversation: AgentConversation,
  actorId: string,
  input: { provider: string; workspaceId: string; issueId: string },
  known: { resourceId?: string; kind?: unknown } = {},
  options: { fetch?: LinearFetch } = {},
): Promise<ResolvedResource | null> {
  if (!linearEnabled() || input.provider !== 'linear' || !conversation.teamId) return null
  const link = await linearItemLinks().findOne({
    teamId: conversation.teamId,
    kind: 'conversation',
    orgId: input.workspaceId,
    ...(known.resourceId ? { issueId: known.resourceId } : {}),
  })

  if (!link && /^[a-f\d]{24}$/iu.test(input.workspaceId)) return null
  const accounts = await accountsForConversation(conversation, actorId, 'read')
  const account =
    accounts.find((entry) => entry.organizationId === input.workspaceId) ??
    accounts.find((entry) => entry.id === link?.account)

  if (!account)
    throw new AppError(
      403,
      'credential_not_selected',
      'Select an accessible integration for this conversation first',
    )
  const identifier = input.issueId.trim()
  const data = await withLinearAccount(account, (token) =>
    linearQuery<{ issue: LinkedIssue | null }>(
      account.source === 'key' ? { kind: 'key', token } : { kind: 'oauth', token },
      RESOLVE_ISSUE_QUERY,
      { id: identifier },
      { fetch: options.fetch },
    ),
  )

  if (!data.issue?.url.startsWith('https://linear.app/'))
    throw new AppError(404, 'not_found', 'Linear issue not found')

  return {
    provider: 'linear',
    integrationId: input.workspaceId,
    resourceId: data.issue.id,
    title: `${data.issue.identifier} ${data.issue.title}`.slice(0, 300),
    url: data.issue.url,
    state: data.issue.state?.name ?? '',
    ...(data.issue.state?.type ? { stateType: data.issue.state.type } : {}),
  }
}

export async function nativeLinearResourceAllowed(
  conversation: AgentConversation,
  resource: { provider: string; integrationId: string; resourceId?: string },
  actorId = conversation.userId,
): Promise<boolean> {
  if (!linearEnabled() || resource.provider !== 'linear' || !conversation.teamId) return false
  const link = await linearItemLinks().findOne({
    teamId: conversation.teamId,
    kind: 'conversation',
    orgId: resource.integrationId,
    sessionId: conversation.sessionId,
    ...(resource.resourceId ? { issueId: resource.resourceId } : {}),
  })

  if (!link) return false
  const accounts = await accountsForConversation(conversation, actorId, 'read')

  return accounts.some(
    (account) => account.id === link.account || account.organizationId === resource.integrationId,
  )
}
