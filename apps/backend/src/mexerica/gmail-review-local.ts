// The local half of a Gmail review's check (MEP-805): the proposing token is still
// unrevoked and unexpired, the conversation is live and its owner still a member,
// the owner may use this Gmail account here, and the Bot's choice allows it. Read
// fresh each time; an answer that is a refusal means the state changed.
import { getConversationBySessionId } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { isTokenRevoked } from '@/lib/internal-token/revocation'
import { teamCredentialFor } from '@/lib/personal-credentials'
import { composioUserId } from '@/lib/personal-credentials/composio'

import { digestOf } from './approval-edit'
import { ReviewChanged, ReviewUnavailable } from './gmail-review-composio'
import { assertOlderRecordCurrent } from './composio-google-migrated'
import {
  enforcePersonalConnectionPolicy,
  mongoConnectionPolicyStore,
} from './connection-policy-store'
import { ownerAccess } from './personal-owner-access'

import type { LocalState } from './gmail-review-snapshot'
import type { OriginBinding } from './gmail-review-store'

/** The origin token may still act: not revoked (read past every cache) and not expired. */
export async function originStillValid(origin: OriginBinding, nowMs = Date.now()) {
  if (origin.exp * 1000 <= nowMs) throw new ReviewChanged('origin_expired')
  let revoked: boolean

  try {
    revoked = await isTokenRevoked(
      { jti: origin.jti, sid: origin.sid, iat: origin.iat, own: origin.own },
      true,
    )
  } catch {
    throw new ReviewUnavailable('revocation_unavailable')
  }
  if (revoked) throw new ReviewChanged('origin_revoked')
}

async function readLocalState(
  origin: OriginBinding,
  selection: string | null,
): Promise<LocalState> {
  await originStillValid(origin)
  const conversation = await getConversationBySessionId(origin.sid)

  if (
    !conversation ||
    conversation.archivedAt ||
    conversation.userId !== origin.own ||
    conversation.teamId !== origin.tid ||
    !(await getTeamMembership(origin.own, origin.tid))
  ) {
    throw new ReviewChanged('conversation_changed')
  }
  const access = await ownerAccess(origin, 'gmail', selection ?? undefined)
  const credential = await teamCredentialFor(
    origin.own,
    'gmail',
    origin.tid,
    access.connectionId,
    true,
  )

  if (!credential?.composioAccountId) throw new ReviewChanged('not_connected')
  await enforcePersonalConnectionPolicy({ tid: origin.tid, botId: access.botId }, credential)
  await assertOlderRecordCurrent(credential)
  const credentialId = credential._id.toHexString()
  const policy = await mongoConnectionPolicyStore.read({
    teamId: origin.tid,
    botId: access.botId,
    connection: `personal:${credentialId}`,
  })

  return {
    botId: access.botId,
    credentialId,
    credentialFingerprint: digestOf([
      credentialId,
      credential.provider,
      credential.teamId ?? null,
      credential.providerUserId,
      credential.composioAccountId,
      credential.login,
      credential.reconnectRequiredAt?.toISOString() ?? null,
      credential.updatedAt.toISOString(),
    ]),
    login: credential.login,
    composioAccountId: credential.composioAccountId,
    composioUserId: composioUserId(origin.tid, origin.own),
    policyRevision: policy?.revision ?? null,
  }
}

/**
 * The local state, or ReviewChanged when the server refused (the owner, the
 * conversation, the grant, the selection or the choice changed) and
 * ReviewUnavailable when it could not tell.
 */
export async function liveLocalState(
  origin: OriginBinding,
  selection: string | null,
): Promise<LocalState> {
  try {
    return await readLocalState(origin, selection)
  } catch (error) {
    if (error instanceof ReviewChanged || error instanceof ReviewUnavailable) throw error
    if (error instanceof AppError && error.status < 500) throw new ReviewChanged(error.code)
    throw new ReviewUnavailable('local_unavailable')
  }
}
