import { Hono } from 'hono'

import { agentSubjectId } from '@/lib/agents/identity'
import { apiKeyFromBinding, RESEND_API_BASE_URL } from '@/lib/byos/resend'
import {
  getAccessTokenWithExpiry as getSentryAccessTokenWithExpiry,
  SENTRY_API_BASE_URL,
} from '@/lib/byos/sentry'
import { parseObjectId } from '@/lib/objectid'
import {
  requireResendIntegration,
  requireResendMemberAccess,
  requireSentryAccount,
  requireSentryMemberAccess,
} from '@/middleware/auth'
import { requireSelectedBinding } from '@/routes/agent-sessions/shared'

import type { AgentResendVars, AgentSentryVars } from '@/routes/agent-sessions/shared'

// Resend is the only provider whose raw credential is handed out ONLY here and
// never from the team-scoped route. Sending mail is irreversible, so a binding
// being bound to the team is not enough — it must also be enabled for this
// specific conversation. See requireSelectedResendAgentCredential below and the
// resendIntegrationIds: [] default in agent.ts.
export const resendScoped = new Hono<{ Variables: AgentResendVars }>()

resendScoped.use('*', requireResendIntegration())
resendScoped.use('*', requireResendMemberAccess())
resendScoped.use('*', requireSelectedBinding('resendIntegrationId', 'Resend integration'))

resendScoped.get('/credentials', (c) => {
  const agent = c.get('agent')
  const binding = c.get('resendBinding')
  const apiKey = apiKeyFromBinding(binding)

  c.header('X-Atlas-Agent', agentSubjectId(agent))
  // A reusable bearer token over GET must never be cached by intermediaries.
  c.header('Cache-Control', 'no-store, private')
  c.header('Pragma', 'no-cache')

  return c.json({
    bindingId: c.get('resendIntegrationId'),
    label: binding.label,
    permission: binding.permission,
    apiKey,
    apiBaseUrl: RESEND_API_BASE_URL,
    authType: 'resend_bearer',
  })
})

export const sentryScoped = new Hono<{ Variables: AgentSentryVars }>()

sentryScoped.use('*', requireSentryAccount())
sentryScoped.use('*', requireSentryMemberAccess())
sentryScoped.use('*', requireSelectedBinding('sentryAccountId', 'Sentry account'))

sentryScoped.get('/credentials', async (c) => {
  const agent = c.get('agent')
  const teamId = parseObjectId(c.get('teamId'), 'teamId')
  const binding = c.get('sentryBinding')
  const { token, expiresAt } = await getSentryAccessTokenWithExpiry(teamId, binding)

  c.header('X-Atlas-Agent', agentSubjectId(agent))
  if (expiresAt) c.header('X-Credentials-Expires-At', expiresAt.toISOString())
  // A reusable bearer token over GET must never be cached by intermediaries.
  c.header('Cache-Control', 'no-store, private')
  c.header('Pragma', 'no-cache')

  return c.json({
    bindingId: c.get('sentryAccountId'),
    userId: binding.userId,
    userName: binding.userName,
    userEmail: binding.userEmail,
    apiBaseUrl: SENTRY_API_BASE_URL,
    scope: binding.scope,
    accessToken: token,
    expiresAt: expiresAt?.toISOString() ?? null,
    authType: 'oauth_bearer',
  })
})
