// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Server-side team binding token resolution for GitHub & Linear write proxies (MEP-900).
import { getConversationBySessionId } from '@/lib/agent/db'
import { canPrincipalsUseAllowList, isPrivateAccess } from '@/lib/byos/access'
import { findGithubInstallation, findLinearWorkspace } from '@/lib/byos/account'
import { canMintCredentials } from '@/lib/byos/credential-role'
import { getInstallationToken, listInstallationRepositories } from '@/lib/byos/github'
import { getAccessTokenWithExpiry, LinearReconnectRequired } from '@/lib/byos/linear'
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { isTokenRevoked } from '@/lib/internal-token/revocation'
import { parseObjectId } from '@/lib/objectid'
import {
  personalCredentialSubjectFor,
  personalGithubToken,
  personalLinearToken,
} from '@/lib/personal-credentials'

import type { AgentRef } from '@/lib/agents/identity'
import type { PreviewMcpClaims } from '@/lib/claude-code-preview/mcp-token'
import type { BindingAccess } from '@/models'

export type DirectConnectorCredentialAccess = {
  linearWorkspaceIds: string[]
  githubInstallationIds?: string[]
}

export type GetDirectConnectorCredentialAccess = (
  agent: AgentRef,
  teamId: string,
) => Promise<DirectConnectorCredentialAccess>

type VerifiedBindingCaller = {
  claims: PreviewMcpClaims
  role: string
  effectiveAccess: DirectConnectorCredentialAccess
}

async function authenticateBindingProxyCaller(
  authorization: string,
  getCredentialAccess: GetDirectConnectorCredentialAccess,
  expectedTeamId?: string,
): Promise<VerifiedBindingCaller> {
  const token = authorization.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : null
  const claims = token ? verifyPreviewMcpToken(token) : null

  if (!claims || (await isTokenRevoked(claims))) {
    throw new AppError(403, 'forbidden', 'Only an agent conversation can use this proxy')
  }
  if (expectedTeamId && claims.tid !== expectedTeamId) {
    throw new AppError(403, 'forbidden', 'This conversation token is not valid for this team')
  }
  const membership = await getTeamMembership(claims.sub, claims.tid)

  if (!membership) {
    throw new AppError(403, 'forbidden', 'You are not a member of this team')
  }
  const conversation = await getConversationBySessionId(claims.sid)

  if (conversation?.userId !== claims.own || conversation.teamId !== claims.tid) {
    throw new AppError(403, 'forbidden', 'Conversation not found or does not match caller')
  }
  const agent: AgentRef = {
    userId: claims.sub,
    sessionId: claims.sid,
    conversationOwnerUserId: claims.own,
    ...(claims.lim ? { credentialLimit: claims.lim } : {}),
  }
  const effectiveAccess = await getCredentialAccess(agent, claims.tid)

  return { claims, role: membership.role, effectiveAccess }
}

function assertBindingAccess(
  claims: PreviewMcpClaims,
  role: string,
  access: BindingAccess | undefined,
  code: string,
): void {
  if (role === 'VIEWER' && !isPrivateAccess(access)) {
    throw new AppError(403, code, 'Viewers cannot use this team connector')
  }
  if (!canPrincipalsUseAllowList(access?.memberAllowList, [claims.sub, claims.own])) {
    throw new AppError(403, code, 'This connector is restricted to specific team members')
  }
}

async function resolveOptionalPersonalToken(params: {
  provider: 'linear' | 'github'
  authorization: string
  identity?: 'personal' | 'team'
  lookup: (userId: string) => Promise<{ token: string } | null>
}): Promise<string | null> {
  if (params.identity === 'team') return null
  const subject = await personalCredentialSubjectFor(
    params.provider,
    params.authorization,
    params.identity,
  )

  if (!subject) {
    if (params.identity === 'personal') {
      throw new AppError(
        403,
        'personal_identity_forbidden',
        `Personal ${params.provider} identity is not permitted for this conversation turn`,
      )
    }

    return null
  }
  const personal = await params.lookup(subject.userId)

  if (!personal && params.identity === 'personal') {
    throw new AppError(
      404,
      'personal_credential_not_connected',
      `This member has not connected personal ${params.provider} for this team connector`,
    )
  }

  return personal?.token ?? null
}

export async function resolveTeamLinearProxyToken(params: {
  authorization: string
  bindingId: string
  getCredentialAccess: GetDirectConnectorCredentialAccess
  identity?: 'personal' | 'team'
  expectedTeamId?: string
}): Promise<{ claims: PreviewMcpClaims; token: string }> {
  const { claims, role, effectiveAccess } = await authenticateBindingProxyCaller(
    params.authorization,
    params.getCredentialAccess,
    params.expectedTeamId,
  )

  if (!(await canMintCredentials(claims.tid, [claims.sub, claims.own]))) {
    throw new AppError(
      403,
      'forbidden',
      'Linear workspace proxy requires editor or administrator role',
    )
  }
  if (!effectiveAccess.linearWorkspaceIds.includes(params.bindingId)) {
    throw new AppError(
      403,
      'linear_workspace_agent_access_denied',
      'This Linear workspace is not enabled for this agent session',
    )
  }
  const teamId = parseObjectId(claims.tid, 'teamId')
  const binding = await findLinearWorkspace(teamId, parseObjectId(params.bindingId, 'bindingId'))

  if (!binding) throw new AppError(404, 'linear_workspace_not_found', 'Linear workspace not found')
  assertBindingAccess(claims, role, binding.access, 'linear_access_denied')
  const personal = await resolveOptionalPersonalToken({
    provider: 'linear',
    authorization: params.authorization,
    identity: params.identity,
    lookup: (userId) => personalLinearToken(userId, binding.workspaceId),
  })

  if (personal) return { claims, token: personal }
  try {
    const { token } = await getAccessTokenWithExpiry(teamId, binding)

    return { claims, token }
  } catch (error) {
    if (error instanceof LinearReconnectRequired) {
      throw new AppError(
        409,
        'linear_reconnect_required',
        'Linear authorization expired or was revoked. Reconnect the Linear workspace to continue.',
      )
    }
    throw error
  }
}

export async function resolveTeamGithubProxyToken(params: {
  authorization: string
  installationId: number
  owner: string
  repo: string
  getCredentialAccess: GetDirectConnectorCredentialAccess
  identity?: 'personal' | 'team'
  expectedTeamId?: string
}): Promise<{ claims: PreviewMcpClaims; token: string }> {
  const { claims, role, effectiveAccess } = await authenticateBindingProxyCaller(
    params.authorization,
    params.getCredentialAccess,
    params.expectedTeamId,
  )

  if (!(await canMintCredentials(claims.tid, [claims.sub, claims.own]))) {
    throw new AppError(403, 'forbidden', 'GitHub writes require editor or administrator role')
  }
  const key = String(params.installationId)
  const selectedIds = effectiveAccess.githubInstallationIds

  if (selectedIds !== undefined && !selectedIds.includes(key)) {
    throw new AppError(
      403,
      'github_installation_agent_access_denied',
      'This GitHub installation is not enabled for this agent session',
    )
  }
  const teamId = parseObjectId(claims.tid, 'teamId')
  const binding = await findGithubInstallation(teamId, params.installationId)

  if (!binding) {
    throw new AppError(404, 'github_installation_not_found', 'GitHub installation not found')
  }
  assertBindingAccess(claims, role, binding.access, 'github_access_denied')
  const repos = await listInstallationRepositories(params.installationId)
  const targetRepo = `${params.owner}/${params.repo}`.toLowerCase()

  if (!repos.some((entry) => entry.fullName.toLowerCase() === targetRepo)) {
    throw new AppError(
      403,
      'github_repo_not_in_installation',
      `Repository ${params.owner}/${params.repo} does not belong to GitHub installation ${key}`,
    )
  }
  const personal = await resolveOptionalPersonalToken({
    provider: 'github',
    authorization: params.authorization,
    identity: params.identity,
    lookup: (userId) => personalGithubToken(userId, params.installationId),
  })

  if (personal) return { claims, token: personal }
  const { token } = await getInstallationToken(params.installationId)

  return { claims, token }
}
