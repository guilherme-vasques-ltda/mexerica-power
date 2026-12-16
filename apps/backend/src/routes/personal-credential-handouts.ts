// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { credentialSource, getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/read-state'
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { AppError } from '@/lib/errors'
import { getNuphosUserById, getTeamMembership } from '@/lib/identity'
import { isTokenRevoked } from '@/lib/internal-token/revocation'
import {
  teamCredentialFor,
  personalGoogleTokenOf,
  personalOwnToken,
} from '@/lib/personal-credentials'
import {
  composioToolProvider,
  composioUserId,
  executeComposioTool,
} from '@/lib/personal-credentials/composio'
import { NAMES } from '@/lib/personal-credentials/exchange'
import { isGoogleProvider, teamGoogleClient } from '@/lib/personal-credentials/google'
import { isTeamScoped } from '@/lib/personal-credentials/team-scoped'
import { zv } from '@/lib/validate'
import { pluginsBrandText } from '@/mexerica/brand'
import { assertOlderRecordCurrent } from '@/mexerica/composio-google-migrated'
import { enforcePersonalConnectionPolicy } from '@/mexerica/connection-policy-store'
import { legacyGmailAccount } from '@/mexerica/gmail-accounts'
import { genericGmailAccount, gmailGenericEnabled } from '@/mexerica/gmail-generic'
import { gmailAccountId, legacyGmailId, requireGmailAccount } from '@/mexerica/gmail-policy'
import { directGoogleOAuthEnabled, requireDirectGoogleOAuth } from '@/mexerica/google-direct-oauth'
import { mailDispatchError, sanitizeMailResult } from '@/mexerica/mail-sanitize'
import { effectiveCredentialAccess } from '@/routes/agent/credential-access'

import type { MailSource } from '@/mexerica/mail-sanitize'
import type { PersonalCredentialProvider } from '@/models'

// The handouts of a member's own grants to an agent conversation. They check the
// conversation token themselves and import no auth middleware, so mounting them in
// the agent-session router does not load personal-credentials.ts with the real one.

// Mounted under /teams/:teamId for conversation tokens: the agent's handout of a
// member's own grant. It is always the session owner's own, and a teammate's
// message in that session gets none: a shared session may run on someone else's
// runtime, so the grant never leaves its owner's sessions. Every one follows the
// conversation's selection (personalCredentialIds) as connectors do; Google grants are
// also issued by this team's OAuth client (or Composio), GitHub and Linear need
// no team binding.
export const personalCredentialTokenRoutes = new Hono()

/** The conversation token's claims, when its owner is asking and selected `provider`. */
async function ownerClaims(
  authorization: string,
  provider: PersonalCredentialProvider,
  requested?: string,
) {
  const what = `Your own ${NAMES[provider]} credential`
  const claims = authorization.startsWith('Bearer ')
    ? verifyPreviewMcpToken(authorization.slice('Bearer '.length))
    : null

  if (!claims || (await isTokenRevoked(claims))) {
    throw new AppError(403, 'forbidden', 'Only an agent conversation can use this handout')
  }
  // An exchanged token vends only the credentials it names; a member's own grants are not among them.
  if (claims.lim) {
    throw new AppError(403, 'forbidden', 'This token is limited to other credentials')
  }
  if (claims.hum && claims.sub !== claims.own) {
    throw new AppError(
      403,
      'personal_credential_owner_only',
      `${what} is only available in conversations you own`,
    )
  }
  const conversation = await getConversationBySessionId(claims.sid)
  const source = conversation && (await credentialSource(conversation))
  const access = conversation && (await effectiveCredentialAccess(conversation))
  const ids = access?.personalCredentialIds
  const allowed = !ids || ids.includes(provider)

  if (provider === 'gmail' && conversation?.userId === claims.own) {
    const grant = source?.mexericaGmailGrant
    const legacy = grant ? undefined : await legacyGmailAccount(claims.own, claims.tid)

    if (grant || legacy) {
      if (
        conversation.archivedAt ||
        source?.archivedAt ||
        source?.userId !== claims.own ||
        conversation.teamId !== claims.tid ||
        source.teamId !== claims.tid ||
        !(await getTeamMembership(claims.own, claims.tid))
      ) {
        throw new AppError(403, 'forbidden', 'Gmail requires a conversation in your team')
      }

      const legacyId = legacyGmailId(legacy, isBot(source) ? source?.createdAt : undefined)

      return {
        ...claims,
        botId: source.sessionId,
        connectionId: gmailGenericEnabled()
          ? await genericGmailAccount(
              { teamId: claims.tid, botId: source.sessionId, userId: claims.own },
              gmailAccountId(grant, allowed, legacyId),
              requested,
            )
          : requireGmailAccount(grant, allowed, legacyId, requested),
      }
    }
  }

  // As for connectors, a conversation with no list keeps its reach.
  if (conversation?.userId !== claims.own || !allowed) {
    throw new AppError(
      403,
      'personal_credential_not_selected',
      `${what} is not selected for this conversation`,
    )
  }

  return { ...claims, botId: source?.sessionId ?? claims.sid, connectionId: requested }
}

const notConnected = (name: string) =>
  new AppError(
    404,
    'personal_credential_not_connected',
    `This member has not connected ${name}, or must reconnect it. Ask for it with request_user_decision \`credentials\`: the card lets them connect it.`,
  )

const handedOut = (personal: { token: string; expiresAt: Date | null; login: string }) => ({
  token: personal.token,
  expiresAt: personal.expiresAt?.toISOString() ?? null,
  login: personal.login,
})

personalCredentialTokenRoutes.get('/:provider/token', async (c) => {
  const provider = c.req.param('provider')
  const authorization = c.req.header('Authorization') ?? ''

  if (provider === 'github' || provider === 'linear') {
    const claims = await ownerClaims(authorization, provider)
    const personal = await personalOwnToken(claims.own, provider, c.req.query('connectionId'))

    if (!personal) throw notConnected(NAMES[provider])
    // In the shape each skill's setup script already reads for the team handout.
    if (provider === 'linear')
      return c.json({ ...handedOut(personal), accessToken: personal.token })
    const owner = await getNuphosUserById(claims.own)

    return c.json({
      ...handedOut(personal),
      accountLogin: personal.login,
      actor: { kind: 'personal', login: personal.login },
      commitCoAuthor: owner ? { name: owner.name, email: owner.email } : null,
    })
  }
  if (!isTeamScoped(provider)) {
    throw new AppError(404, 'not_found', 'Unknown Personal Credential provider')
  }
  const claims = await ownerClaims(authorization, provider, c.req.query('connectionId'))
  // The conversation token is only valid under its own /teams/:teamId.
  const teamId = claims.tid

  const directOAuth = directGoogleOAuthEnabled()

  // Microsoft accounts have no Google OAuth client to check.
  if (
    isGoogleProvider(provider) &&
    directOAuth &&
    !config.byos.composio.apiKey &&
    !(await teamGoogleClient(teamId))
  ) {
    throw new AppError(
      409,
      'google_oauth_client_not_configured',
      'This team has not added a Google OAuth client. An administrator can add one in Team settings.',
    )
  }
  const credential = await teamCredentialFor(claims.own, provider, teamId, claims.connectionId)

  if (!credential && isGoogleProvider(provider)) requireDirectGoogleOAuth()

  if (credential?.composioAccountId) {
    throw new AppError(
      409,
      'personal_credential_via_composio',
      'This member connected through Composio: run its tools with POST /teams/:teamId/composio/execute',
    )
  }
  if (credential) await enforcePersonalConnectionPolicy(claims, credential)
  const personal = credential && (await personalGoogleTokenOf(credential))

  if (!personal) throw notConnected(NAMES[provider])

  return c.json(handedOut(personal))
})

// Mounted under /teams/:teamId for conversation tokens: runs one Gmail or
// Google Drive tool through the session owner's own Composio connection in
// this team. The Composio API key never leaves the backend.
export const composioRoutes = new Hono()

const executeSchema = z
  .object({
    tool: z.string().max(100),
    arguments: z.record(z.string(), z.unknown()).default({}),
    // Which of the member's connected accounts to run as; optional only while there is one.
    connectionId: z.string().max(40).optional(),
  })
  .strict()

composioRoutes.post('/execute', zv('json', executeSchema), async (c) => {
  const { tool, arguments: args, connectionId } = c.req.valid('json')
  const provider = composioToolProvider(tool)

  if (!provider) {
    throw new AppError(
      400,
      'tool_not_allowed',
      'Only Gmail, Google Drive, Google Calendar, Outlook, OneDrive and Microsoft Teams tools on the supported list, other than permanent deletion, can run here',
    )
  }
  const claims = await ownerClaims(c.req.header('Authorization') ?? '', provider, connectionId)
  const credential = await teamCredentialFor(
    claims.own,
    provider,
    claims.tid,
    claims.connectionId,
    true,
  )

  if (!credential?.composioAccountId) {
    throw notConnected(NAMES[provider])
  }
  await enforcePersonalConnectionPolicy(claims, credential)
  await assertOlderRecordCurrent(credential)

  const source: MailSource = { channel: 'personal', toolkit: provider, action: tool }
  const raw = await executeComposioTool({
    tool,
    connectedAccountId: credential.composioAccountId,
    composioUserId: composioUserId(claims.tid, claims.own),
    arguments: args,
  }).catch((error: unknown) => {
    throw mailDispatchError(source, error)
  })
  const result = sanitizeMailResult(source, raw)

  return c.json({
    ...result,
    error: typeof result.error === 'string' ? pluginsBrandText(result.error) : result.error,
  })
})
