// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The shapes of a Gmail review (MEP-805), as the store keeps them.
import type { GMAIL_SEND_KIND, MailContent } from './approval-edit'
import type { ReadFrom } from './destinations/store'
import type { ReviewSnapshot } from './gmail-review-snapshot'
import type { EncryptedSecret } from '@/lib/byos/secrets/shared'

export type ReviewStatus =
  | 'pending'
  | 'executing'
  | 'sent'
  | 'rejected'
  | 'stale'
  | 'expired'
  | 'failed_before_send'
  | 'unknown'

export type ReviewScope = { teamId: string; ownerId: string; sessionId: string }

/** The verified conversation token that proposed the message; never the bearer itself. */
export type OriginBinding = {
  sub: string
  own: string
  sid: string
  tid: string
  hum: boolean
  jti: string
  iat: number
  exp: number
  ori: string
}

export type RecipientSource = { message: boolean; outside?: ReadFrom }

export type GmailReview = ReviewScope & {
  _id: string
  kind: typeof GMAIL_SEND_KIND
  requestId: string
  /** Fingerprint of the creation request, to tell a replay from a reused id. */
  requestHash: string
  status: ReviewStatus
  revision: string
  proposalDigest: string
  /** The account and tool state the proposal was checked against, with no message text. */
  snapshot: ReviewSnapshot
  snapshotHash: string
  origin: OriginBinding
  /** The verified sender address. */
  from: string
  /** The account selection the agent asked for, checked again on approval. */
  selection: string | null
  /** Only while pending, and only in memory: stored as `sealed`. */
  content?: MailContent
  recipientSource?: RecipientSource
  /** The content as stored: address, subject and text in one envelope. */
  sealed?: EncryptedSecret
  /** Deterministic provenance footer bound at proposal time, preserved across edit_allow (MEP-900). */
  provenanceStamp?: string
  createdAt: Date
  expiresAt: Date
  /** The receipt goes then, by TTL. */
  purgeAt: Date
  decidedAt?: Date
  attemptId?: string
  finalDigest?: string
  finishedAt?: Date
  /** A fixed code; never provider text. */
  reason?: string
}

export type ClaimArgs = {
  scope: ReviewScope
  id: string
  revision: string
  proposalDigest: string
  to: 'executing' | 'rejected'
  attemptId: string
  finalDigest?: string
}
