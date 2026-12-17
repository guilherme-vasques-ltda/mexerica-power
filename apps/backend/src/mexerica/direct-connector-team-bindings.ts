// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Server-side team binding token resolution for GitHub & Linear write proxies (MEP-900).
import { credentialSource, getConversationBySessionId } from '@/lib/agent/db'
import { canPrincipalsUseAllowList, isPrivateAccess } from '@/lib/byos/access'
import { findGithubInstallation, findLinearWorkspace } from '@/lib/byos/account'
import { getInstallationToken } from '@/lib/byos/github'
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

import type { PreviewMcpClaims } from '@/lib/claude-code-preview/mcp-token'
import type { BindingAccess } from '@/models'

type VerifiedBindingCaller = {
  claims: PreviewMcpClaims
  role: string
  credentialAccess: Record<string, unknown> | undefined
}

async function authenticateBindingProxyCaller(
  authorization: string,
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
  const source = await credentialSource(conversation)

  return {
    claims,
    role: membership.role,
    credentialAccess: source.credentialAccess as Record<string, unknown> | undefined,
  }
}

function assertSelected(params: {
  access: Record<string, unknown> | undefined
  limit: Readonly<Record<string, readonly string[]>> | undefined
  accessKey: 'linearWorkspaceIds' | 'githubInstallationIds'
  limitKey: 'linear' | 'github'
  bindingKey: string
  label: string
}): void {
  const { access, limit, accessKey, limitKey, bindingKey, label } = params

  if (limit) {
    const allowed = limit[limitKey]

    if (!allowed?.includes(bindingKey)) {
      throw new AppError(403, 'connector_not_selected', `${label} is not allowed by this token`)
    }
  }
  if (!access || access.allCredentials === true) return
  const selected = access[accessKey]

  if (Array.isArray(selected) && !selected.includes(bindingKey)) {
    throw new AppError(
      403,
      'connector_not_selected',
      `${label} is not selected for this conversation`,
    )
  }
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

export async function resolveTeamLinearProxyToken(params: {
  authorization: string
  bindingId: string
  identity?: 'personal' | 'team'
  expectedTeamId?: string
}): Promise<{ claims: PreviewMcpClaims; token: string }> {
  const { claims, role, credentialAccess } = await authenticateBindingProxyCaller(
    params.authorization,
    params.expectedTeamId,
  )

  assertSelected({
    access: credentialAccess,
    limit: claims.lim,
    accessKey: 'linearWorkspaceIds',
    limitKey: 'linear',
    bindingKey: params.bindingId,
    label: 'Linear workspace',
  })
  const teamId = parseObjectId(claims.tid, 'teamId')
  const binding = await findLinearWorkspace(teamId, parseObjectId(params.bindingId, 'bindingId'))

  if (!binding) throw new AppError(404, 'linear_workspace_not_found', 'Linear workspace not found')
  assertBindingAccess(claims, role, binding.access, 'linear_access_denied')
  const subject = await personalCredentialSubjectFor(
    'linear',
    params.authorization,
    params.identity,
  )
  const personal = subject ? await personalLinearToken(subject.userId, binding.workspaceId) : null

  if (personal) return { claims, token: personal.token }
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
  identity?: 'personal' | 'team'
  expectedTeamId?: string
}): Promise<{ claims: PreviewMcpClaims; token: string }> {
  const { claims, role, credentialAccess } = await authenticateBindingProxyCaller(
    params.authorization,
    params.expectedTeamId,
  )

  if (role !== 'ADMINISTRATOR' && role !== 'EDITOR') {
    throw new AppError(403, 'forbidden', 'GitHub writes require editor or administrator role')
  }
  const key = String(params.installationId)

  assertSelected({
    access: credentialAccess,
    limit: claims.lim,
    accessKey: 'githubInstallationIds',
    limitKey: 'github',
    bindingKey: key,
    label: 'GitHub installation',
  })
  const teamId = parseObjectId(claims.tid, 'teamId')
  const binding = await findGithubInstallation(teamId, params.installationId)

  if (!binding) {
    throw new AppError(404, 'github_installation_not_found', 'GitHub installation not found')
  }
  assertBindingAccess(claims, role, binding.access, 'github_access_denied')
  const subject = await personalCredentialSubjectFor(
    'github',
    params.authorization,
    params.identity,
  )
  const personal = subject ? await personalGithubToken(subject.userId, params.installationId) : null

  if (personal) return { claims, token: personal.token }
  const { token } = await getInstallationToken(params.installationId)

  return { claims, token }
}
