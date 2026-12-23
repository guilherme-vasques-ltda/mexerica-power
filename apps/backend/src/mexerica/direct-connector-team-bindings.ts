// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Server-side team binding token resolution for GitHub & Linear write proxies (MEP-900).
import { getConversationBySessionId } from '@/lib/agent/db'
import { canPrincipalsUseAllowList, isPrivateAccess } from '@/lib/byos/access'
import { findGithubInstallation, findLinearWorkspace } from '@/lib/byos/account'
import { canMintCredentials } from '@/lib/byos/credential-role'
import { getInstallation, listInstallationRepositories } from '@/lib/byos/github'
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

import { intersectGithubDownscopedPermissions } from './direct-connector-write-helpers'
import { assertInGithubScope, githubScopeOf, tokenInScope } from './projects/github-scope'

import type { AgentRef } from '@/lib/agents/identity'
import type { PreviewMcpClaims } from '@/lib/claude-code-preview/mcp-token'
import type { BindingAccess } from '@/models'
import type { GithubScope } from './projects/github-scope'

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
        `Personal ${params.provider} identity is not permitted`,
      )
    }

    return null
  }
  const personal = await params.lookup(subject.userId)

  if (!personal && params.identity === 'personal') {
    throw new AppError(
      404,
      'personal_credential_not_connected',
      `Personal ${params.provider} is not connected`,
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
    throw new AppError(403, 'forbidden', 'Linear workspace proxy requires editor or admin role')
  }
  if (!effectiveAccess.linearWorkspaceIds.includes(params.bindingId)) {
    throw new AppError(403, 'linear_workspace_agent_access_denied', 'Linear workspace not enabled')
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
    return { claims, token: (await getAccessTokenWithExpiry(teamId, binding)).token }
  } catch (error) {
    if (error instanceof LinearReconnectRequired) {
      throw new AppError(
        409,
        'linear_reconnect_required',
        'Reconnect the Linear workspace to continue.',
      )
    }
    throw error
  }
}

async function resolveSelectedGithubBinding(params: {
  claims: PreviewMcpClaims
  effectiveAccess: DirectConnectorCredentialAccess
  installationId: number
  repo?: { owner: string; repo: string }
}) {
  const key = String(params.installationId)
  const selectedIds = params.effectiveAccess.githubInstallationIds

  if (selectedIds !== undefined && !selectedIds.includes(key)) {
    throw new AppError(
      403,
      'github_installation_agent_access_denied',
      'GitHub installation not enabled',
    )
  }
  const binding = await findGithubInstallation(
    parseObjectId(params.claims.tid, 'teamId'),
    params.installationId,
  )

  if (!binding)
    throw new AppError(404, 'github_installation_not_found', 'GitHub installation not found')
  if (params.repo) {
    const repos = await listInstallationRepositories(params.installationId)
    const targetRepo = `${params.repo.owner}/${params.repo.repo}`.toLowerCase()

    if (!repos.some((entry) => entry.fullName.toLowerCase() === targetRepo)) {
      throw new AppError(
        403,
        'github_repo_not_in_installation',
        `Repository ${params.repo.owner}/${params.repo.repo} is not in installation ${key}`,
      )
    }
  }

  return binding
}

type TeamGithubBaseParams = {
  authorization: string
  installationId: number
  repo?: { owner: string; repo: string }
  getCredentialAccess: GetDirectConnectorCredentialAccess
  identity?: 'personal' | 'team'
  expectedTeamId?: string
}

async function resolveGithubProxyTokenBase(
  params: TeamGithubBaseParams,
): Promise<{ claims: PreviewMcpClaims; personal: string | null; scope: GithubScope | null }> {
  const { claims, role, effectiveAccess } = await authenticateBindingProxyCaller(
    params.authorization,
    params.getCredentialAccess,
    params.expectedTeamId,
  )

  if (!(await canMintCredentials(claims.tid, [claims.sub, claims.own]))) {
    throw new AppError(403, 'forbidden', 'GitHub proxy requires editor or administrator role')
  }
  const binding = await resolveSelectedGithubBinding({
    claims,
    effectiveAccess,
    installationId: params.installationId,
    repo: params.repo,
  })

  assertBindingAccess(claims, role, binding.access, 'github_access_denied')
  const scope = await githubScopeOf(claims.sid)

  if (params.repo) assertInGithubScope(scope, `${params.repo.owner}/${params.repo.repo}`)
  // A search or listing names no repository to check, so in a project it runs with the project's
  // own token: a member's token would answer with everything that member reaches.
  if (scope && !params.repo) return { claims, personal: null, scope }
  const personal = await resolveOptionalPersonalToken({
    provider: 'github',
    authorization: params.authorization,
    identity: params.identity,
    lookup: (userId) => personalGithubToken(userId, params.installationId),
  })

  return { claims, personal, scope }
}

export async function resolveTeamGithubProxyToken(
  params: Omit<TeamGithubBaseParams, 'repo'> & { owner: string; repo: string },
): Promise<{ claims: PreviewMcpClaims; token: string }> {
  const { claims, personal, scope } = await resolveGithubProxyTokenBase({
    ...params,
    repo: { owner: params.owner, repo: params.repo },
  })

  if (personal) return { claims, token: personal }

  return { claims, token: await tokenInScope(scope, params.installationId) }
}

export async function resolveTeamGithubReadProxyToken(
  params: TeamGithubBaseParams,
): Promise<string> {
  const { personal, scope } = await resolveGithubProxyTokenBase(params)

  if (personal) return personal
  const live = await getInstallation(params.installationId)
  const readPerms = intersectGithubDownscopedPermissions(live.permissions, { readOnly: true })

  if (Object.keys(readPerms).length === 0) {
    throw new AppError(
      403,
      'github_installation_insufficient_permissions',
      'This GitHub installation has no readable permissions granted for proxy reads',
    )
  }

  return tokenInScope(scope, params.installationId, readPerms)
}
