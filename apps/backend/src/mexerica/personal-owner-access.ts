// The Gmail review (MEP-805) checks a conversation owner's access again later, from the binding it
// saved, without a bearer token: the check itself is the one /composio/execute runs.
import { credentialSource, getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/read-state'
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { isMicrosoftProvider } from '@/lib/personal-credentials/microsoft'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { isTokenRevoked } from '@/lib/internal-token/revocation'
import { NAMES } from '@/lib/personal-credentials/exchange'
import { effectiveCredentialAccess } from '@/routes/agent/credential-access'

import { legacyGmailAccount } from './gmail-accounts'
import { genericGmailAccount, gmailGenericEnabled } from './gmail-generic'
import { gmailAccountId, legacyGmailId, requireGmailAccount } from './gmail-policy'
import { requireGmailAvailable } from './gmail-suspension'

import type { GmailOperation } from './gmail-suspension'
import type { PreviewMcpClaims } from '@/lib/claude-code-preview/mcp-token'
import type { PersonalCredentialProvider } from '@/models'

/** The conversation's credential selection, shared with the native Linear access check. */
export { effectiveCredentialAccess }

/** What the access check reads from a verified conversation token. */
export type OwnerAccessClaims = Pick<PreviewMcpClaims, 'sub' | 'own' | 'sid' | 'tid'> & {
  hum?: boolean
}

/**
 * Whether the conversation's owner, acting in it, may use their own `provider`
 * credential there now, and which of their accounts: the conversation's selection
 * (personalCredentialIds) and, for Gmail, the Bot's grant decide.
 */
export async function ownerAccess<C extends OwnerAccessClaims>(
  claims: C,
  provider: PersonalCredentialProvider,
  requested?: string,
  operations: readonly GmailOperation[] = ['read'],
) {
  const what = `Your own ${NAMES[provider]} credential`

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

  if (
    isMicrosoftProvider(provider) &&
    (!conversation ||
      conversation.archivedAt ||
      conversation.teamId !== claims.tid ||
      !source ||
      source.archivedAt ||
      source.userId !== claims.own ||
      source.teamId !== claims.tid ||
      !(await getTeamMembership(claims.own, claims.tid)))
  )
    throw new AppError(403, 'forbidden', 'Microsoft requires a conversation in your team')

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

      const connectionId = gmailGenericEnabled()
        ? await genericGmailAccount(
            { teamId: claims.tid, botId: source.sessionId, userId: claims.own },
            gmailAccountId(grant, allowed, legacyId),
            requested,
          )
        : requireGmailAccount(grant, allowed, legacyId, requested)

      await requireGmailAvailable(
        {
          teamId: claims.tid,
          userId: claims.own,
          botId: source.sessionId,
          accountId: connectionId,
        },
        operations,
      )

      return { ...claims, botId: source.sessionId, connectionId }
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

  const botId = source?.sessionId ?? claims.sid

  if (provider === 'gmail') {
    await requireGmailAvailable(
      {
        teamId: claims.tid,
        userId: claims.own,
        botId,
        accountId: requested,
      },
      operations,
    )
  }

  return { ...claims, botId, connectionId: requested }
}

/** The conversation token's claims, when its owner is asking and selected `provider`. */
export async function ownerClaims(
  authorization: string,
  provider: PersonalCredentialProvider,
  requested?: string,
  operations?: readonly GmailOperation[],
) {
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

  return ownerAccess(claims, provider, requested, operations)
}
