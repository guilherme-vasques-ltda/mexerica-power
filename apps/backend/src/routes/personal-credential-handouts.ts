// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { teamCredentialFor } from '@/lib/personal-credentials'
import {
  composioToolProvider,
  composioUserId,
  executeComposioTool,
} from '@/lib/personal-credentials/composio'
import { markGoogleRead } from '@/mexerica/chrome-extension/web-lock'
import { microsoftDispatch } from '@/mexerica/microsoft-dispatch'
import { isMicrosoftProvider } from '@/lib/personal-credentials/microsoft'
import { NAMES } from '@/lib/personal-credentials/exchange'
import { isTeamScoped } from '@/lib/personal-credentials/team-scoped'
import { zv } from '@/lib/validate'
import { notesAnswer } from '@/mexerica/berga/answered'
import { pluginsBrandText } from '@/mexerica/brand'
import { assertOlderRecordCurrent } from '@/mexerica/composio-google-migrated'
import { enforcePersonalConnectionPolicy } from '@/mexerica/connection-policy-store'
import { countConnectorCall } from '@/mexerica/connector-usage/count'
import {
  classifyComposioToolProvenance,
  enforceComposioToolProvenanceWithFields,
  resolveProvenanceForClaims,
} from '@/mexerica/connector-provenance'
import { createDirectConnectorWriteRoutes } from '@/mexerica/direct-connector-write-routes'
import {
  assertGmailReplySource,
  composioThreadRead,
  gmailReplyTarget,
} from '@/mexerica/gmail-reply-source'
import { createGmailReviewProposalRoutes } from '@/mexerica/gmail-review-proposal-routes'
import { requireDirectGoogleOAuth } from '@/mexerica/google-direct-oauth'
import { mailDispatchError, sanitizeMailResult } from '@/mexerica/mail-sanitize'
import { assertDestinations } from '@/mexerica/destinations/guard'
import { serviceWarning } from '@/mexerica/outside-check/service-reply'
import { ownerClaims } from '@/mexerica/personal-owner-access'
import { personalCredentials } from '@/models'
import { getAgentCredentialAccess } from '@/routes/agent-sessions/shared'

import type { MailSource } from '@/mexerica/mail-sanitize'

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

personalCredentialTokenRoutes.use('*', notesAnswer)

const notConnected = (name: string) =>
  new AppError(
    404,
    'personal_credential_not_connected',
    `This member has not connected ${name}, or must reconnect it. Ask for it with request_user_decision \`credentials\`: the card lets them connect it.`,
  )

const blockRawWriteTokenHandout = (providerName: string): never => {
  throw new AppError(
    403,
    'provenance_stamp_required',
    `Raw ${providerName} bearer tokens with write scope are never handed out to conversation runtimes; use the server-side proxy endpoints so provenance is enforced on the server for every turn.`,
  )
}

personalCredentialTokenRoutes.route(
  '/',
  createDirectConnectorWriteRoutes({ getCredentialAccess: getAgentCredentialAccess }),
)

personalCredentialTokenRoutes.get('/:provider/token', async (c) => {
  const provider = c.req.param('provider')
  const authorization = c.req.header('Authorization') ?? ''

  if (provider === 'github' || provider === 'linear') {
    const claims = await ownerClaims(authorization, provider)
    const doc = await personalCredentials().findOne({ userId: claims.own, provider })

    if (!doc) throw notConnected(NAMES[provider])
    blockRawWriteTokenHandout(NAMES[provider])
  }
  if (!isTeamScoped(provider)) {
    throw new AppError(404, 'not_found', 'Unknown Personal Credential provider')
  }
  const claims = await ownerClaims(authorization, provider, c.req.query('connectionId'))
  const credential = await teamCredentialFor(claims.own, provider, claims.tid, claims.connectionId)

  if (!credential) throw notConnected(NAMES[provider])
  if (credential.composioAccountId) {
    throw new AppError(
      409,
      'personal_credential_via_composio',
      `${NAMES[provider]} is connected through Composio: run tools through POST /teams/:teamId/composio/execute instead of asking for a raw token.`,
    )
  }
  if (provider === 'gmail' || provider === 'google-drive' || provider === 'google-calendar') {
    requireDirectGoogleOAuth()
  }
  blockRawWriteTokenHandout(NAMES[provider])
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
    connectionId: z.string().min(1).max(40).optional(),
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
  const readOnly = classifyComposioToolProvenance(tool) === 'read_only'
  const claims = await ownerClaims(
    c.req.header('Authorization') ?? '',
    provider,
    connectionId,
    readOnly ? ['read'] : ['read', 'send'],
  )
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

  if (!readOnly) await assertDestinations(claims, tool, args)
  const cUserId = composioUserId(claims.tid, claims.own)
  const provenance = readOnly ? null : await resolveProvenanceForClaims(claims)
  const enforced = provenance
    ? enforceComposioToolProvenanceWithFields(tool, args, provenance)
    : { arguments: args, requireSchema: false, stampedFields: [] as readonly string[] }
  const reply =
    provenance && provenance.kind !== 'owner_direct' ? gmailReplyTarget(tool, args) : null
  const connectedAccountId = credential.composioAccountId

  const microsoft = isMicrosoftProvider(provider)
    ? microsoftDispatch(
        c.req.header('Authorization') ?? '',
        provider,
        claims,
        credential._id.toHexString(),
        connectedAccountId,
      )
    : undefined
  const source: MailSource = { channel: 'personal', toolkit: provider, action: tool }

  // Before the call: the refusal of a reply already tells the addresses read.
  await markGoogleRead(claims.sid, provider)
  const raw = await countConnectorCall(
    { userId: claims.own, origin: 'plugins', connector: provider },
    () =>
      executeComposioTool({
        tool,
        connectedAccountId,
        composioUserId: cUserId,
        arguments: enforced.arguments,
        requireSchema: enforced.requireSchema,
        requiredDeclaredFields: enforced.stampedFields,
        beforeDispatch: reply
          ? () =>
              assertGmailReplySource({
                target: reply,
                showAddresses: true,
                readThread: composioThreadRead((name, input) =>
                  executeComposioTool({
                    tool: name,
                    connectedAccountId,
                    composioUserId: cUserId,
                    arguments: input,
                  }),
                ),
              })
          : microsoft?.check,
      }),
    (answer) => answer.successful,
  ).catch((error: unknown) => {
    throw mailDispatchError(source, error)
  })

  if (raw.successful) await microsoft?.succeeded()
  const result = sanitizeMailResult(source, raw)

  return c.json({
    ...result,
    error: typeof result.error === 'string' ? pluginsBrandText(result.error) : result.error,
    ...(readOnly ? await serviceWarning(result.data, claims, tool) : {}),
  })
})

// A new Gmail message the owner reviews, edits and sends from the conversation panel (MEP-805).
composioRoutes.route('/gmail-reviews', createGmailReviewProposalRoutes())
