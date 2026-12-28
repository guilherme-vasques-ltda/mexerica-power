// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'

import { agentSubjectId } from '@/lib/agents/identity'
import {
  getAccessTokenWithExpiry as getAsanaAccessTokenWithExpiry,
  ASANA_API_BASE_URL,
} from '@/lib/byos/asana'
import { getAccessTokenWithExpiry as getJiraAccessTokenWithExpiry } from '@/lib/byos/jira'
import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { linearEnabled } from '@/mexerica/linear/availability'
import {
  requireLinearWorkspace,
  requireLinearMemberAccess,
  requireJiraSite,
  requireJiraMemberAccess,
  requireAsanaAccount,
  requireAsanaMemberAccess,
} from '@/middleware/auth'
import { requireSelectedBinding } from '@/routes/agent-sessions/shared'

import type { AgentAsanaVars, AgentJiraVars, AgentLinearVars } from '@/routes/agent-sessions/shared'

export const linearScoped = new Hono<{ Variables: AgentLinearVars }>()

linearScoped.use('*', requireLinearWorkspace())
linearScoped.use('*', requireLinearMemberAccess())
linearScoped.use('*', requireSelectedBinding('linearWorkspaceId', 'Linear workspace'))

linearScoped.get('/credentials', () => {
  throw new AppError(
    403,
    'provenance_stamp_required',
    linearEnabled()
      ? 'Raw Linear bearer tokens with write scope are never handed out to conversation runtimes.'
      : 'Raw Linear bearer tokens with write scope are never handed out to conversation runtimes; use POST /teams/:teamId/personal-credentials/linear/graphql instead.',
  )
})

export const jiraScoped = new Hono<{ Variables: AgentJiraVars }>()

jiraScoped.use('*', requireJiraSite())
jiraScoped.use('*', requireJiraMemberAccess())
jiraScoped.use('*', requireSelectedBinding('jiraSiteId', 'Jira site'))

jiraScoped.get('/credentials', async (c) => {
  const agent = c.get('agent')
  const teamId = parseObjectId(c.get('teamId'), 'teamId')
  const binding = c.get('jiraBinding')
  const { token, expiresAt } = await getJiraAccessTokenWithExpiry(teamId, binding)

  c.header('X-Atlas-Agent', agentSubjectId(agent))
  if (expiresAt) c.header('X-Credentials-Expires-At', expiresAt.toISOString())
  // A reusable bearer token over GET must never be cached by intermediaries.
  c.header('Cache-Control', 'no-store, private')
  c.header('Pragma', 'no-cache')

  return c.json({
    bindingId: c.get('jiraSiteId'),
    cloudId: binding.cloudId,
    siteName: binding.siteName,
    siteUrl: binding.siteUrl,
    scope: binding.scope,
    accessToken: token,
    expiresAt: expiresAt?.toISOString() ?? null,
    authType: 'oauth_bearer',
  })
})

export const asanaScoped = new Hono<{ Variables: AgentAsanaVars }>()

asanaScoped.use('*', requireAsanaAccount())
asanaScoped.use('*', requireAsanaMemberAccess())
asanaScoped.use('*', requireSelectedBinding('asanaAccountId', 'Asana account'))

asanaScoped.get('/credentials', async (c) => {
  const agent = c.get('agent')
  const teamId = parseObjectId(c.get('teamId'), 'teamId')
  const binding = c.get('asanaBinding')
  const { token, expiresAt } = await getAsanaAccessTokenWithExpiry(teamId, binding)

  c.header('X-Atlas-Agent', agentSubjectId(agent))
  if (expiresAt) c.header('X-Credentials-Expires-At', expiresAt.toISOString())
  // A reusable bearer token over GET must never be cached by intermediaries.
  c.header('Cache-Control', 'no-store, private')
  c.header('Pragma', 'no-cache')

  return c.json({
    bindingId: c.get('asanaAccountId'),
    accountGid: binding.accountGid,
    accountName: binding.accountName,
    accountEmail: binding.accountEmail,
    apiBaseUrl: ASANA_API_BASE_URL,
    scope: binding.scope,
    accessToken: token,
    expiresAt: expiresAt?.toISOString() ?? null,
    authType: 'oauth_bearer',
  })
})
