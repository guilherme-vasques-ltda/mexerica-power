// The state a Gmail review is checked against (MEP-805): who proposed it, which
// account sends it, under which choice, through which exact tool. Pure. The same
// tuple is built when the proposal is made and again after a decision wins; any
// difference means the account or the action changed, and nothing is sent.
import { GMAIL_SEND_KIND, digestOf } from './approval-edit'

import type { MailContent, SendTarget } from './approval-edit'
import type { GmailReview, OriginBinding, RecipientSource } from './gmail-review-types'

// Keep pending proposals from the previous server valid when no evidence was recorded.
export const proposalDigestOf = (mail: MailContent, stamp?: string, source?: RecipientSource) =>
  digestOf([
    GMAIL_SEND_KIND,
    'proposal',
    mail,
    ...(stamp ? [stamp] : []),
    ...(source ? [source] : []),
  ])

/** The claimed document and the one shown must still match the signed-off proposal. */
export function sameProposal(prior: GmailReview, review: GmailReview): boolean {
  if (prior.snapshotHash !== review.snapshotHash || prior.proposalDigest !== review.proposalDigest)
    return false

  return [prior, review].every(
    ({ content, provenanceStamp, recipientSource }) =>
      content &&
      proposalDigestOf(content, provenanceStamp, recipientSource) === review.proposalDigest,
  )
}

/** What the server read locally: conversation, grant, credential and the Bot's choice. */
export type LocalState = {
  botId: string
  credentialId: string
  /** Fingerprint of the credential fields that identify the account; it has no revision. */
  credentialFingerprint: string
  /** The address saved when the account was connected. */
  login: string
  composioAccountId: string
  composioUserId: string
  /** The Bot's choice for this connection, or null when it has none. */
  policyRevision: number | null
}

/** What Composio reports now about the account and the send tool. */
export type RemoteState = {
  accountStatus: string
  accountUserId: string | null
  accountToolkit: string | null
  /** The address the account's own profile reports. */
  verifiedLogin: string
  tool: {
    slug: string
    toolkit: string
    version: string
    schemaHash: string
    plainTextFlag: boolean
  }
}

export type ReviewSnapshot = {
  v: 1
  origin: Pick<OriginBinding, 'tid' | 'own' | 'sid' | 'sub' | 'hum' | 'jti'>
  botId: string
  credential: { id: string; fingerprint: string; login: string }
  policyRevision: number | null
  composio: {
    connectedAccountId: string
    userId: string
    status: string
    accountUserId: string | null
    toolkit: string | null
  }
  identity: string
  tool: RemoteState['tool']
}

export function buildSnapshot(
  origin: OriginBinding,
  local: LocalState,
  remote: RemoteState,
): ReviewSnapshot {
  return {
    v: 1,
    origin: {
      tid: origin.tid,
      own: origin.own,
      sid: origin.sid,
      sub: origin.sub,
      hum: origin.hum,
      jti: origin.jti,
    },
    botId: local.botId,
    credential: {
      id: local.credentialId,
      fingerprint: local.credentialFingerprint,
      login: local.login.toLowerCase(),
    },
    policyRevision: local.policyRevision,
    composio: {
      connectedAccountId: local.composioAccountId,
      userId: local.composioUserId,
      status: remote.accountStatus,
      accountUserId: remote.accountUserId,
      toolkit: remote.accountToolkit,
    },
    identity: remote.verifiedLogin.toLowerCase(),
    tool: { ...remote.tool },
  }
}

export const snapshotHashOf = (snapshot: ReviewSnapshot) => digestOf(['snapshot', snapshot])

/** The request target the proposal was checked against. */
export const sendTargetOf = (snapshot: ReviewSnapshot): SendTarget => ({
  connectedAccountId: snapshot.composio.connectedAccountId,
  composioUserId: snapshot.composio.userId,
  version: snapshot.tool.version,
  plainTextFlag: snapshot.tool.plainTextFlag,
})

/** Why a proposal cannot be made: the account or the tool is not one this review can vouch for. */
export function unusableReason(snapshot: ReviewSnapshot): string | null {
  if (snapshot.composio.status !== 'ACTIVE') return 'account_inactive'
  if (snapshot.composio.toolkit !== null && snapshot.composio.toolkit !== 'gmail') {
    return 'account_toolkit'
  }
  if (
    snapshot.composio.accountUserId !== null &&
    snapshot.composio.accountUserId !== snapshot.composio.userId
  ) {
    return 'account_owner'
  }
  if (snapshot.identity !== snapshot.credential.login) return 'identity_mismatch'

  return null
}
