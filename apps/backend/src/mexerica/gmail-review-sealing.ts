// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A pending Gmail review's address, subject, text and provenance stamp at rest (MEP-805/900):
// one AES-256-GCM envelope from the server's BYOK sealer, bound to the review it belongs to.
// MongoDB never holds them in clear; every way out of pending removes the envelope.
import { config } from '@/config'
import { createSealer } from '@/lib/byos/secrets/shared'

import type { MailContent } from './approval-edit'
import type { EncryptedSecret, Sealer } from '@/lib/byos/secrets/shared'

export type ContentSealer = Pick<Sealer, 'seal' | 'open' | 'available'>

/** The key that seals connector credentials on this server, as for MFA and on-prem secrets. */
export const gmailReviewSealer: ContentSealer = createSealer({
  subject: 'Gmail review messages',
  keyEnvs: ['LINODE_BYOK_ENCRYPTION_KEY', 'CLOUDFLARE_BYOK_ENCRYPTION_KEY'],
  keyId: () => config.byos.linode.encryptionKeyId,
  recovery: 'Ask for a new review.',
})

type Sealable = {
  _id: string
  content?: MailContent
  provenanceStamp?: string
  sealed?: EncryptedSecret
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The document as stored: content and provenanceStamp sealed under the review's id, never in clear. */
export function sealContent<T extends Sealable>(doc: T, sealer: ContentSealer): T {
  const { content, provenanceStamp, ...rest } = doc

  if (!content) return rest as T
  const plain = JSON.stringify({
    id: doc._id,
    to: content.to,
    subject: content.subject,
    body: content.body,
    ...(provenanceStamp ? { provenanceStamp } : {}),
  })

  return { ...rest, sealed: sealer.seal(plain) } as T
}

/**
 * The document as read: the content and provenanceStamp opened, if its envelope opens and was sealed
 * for this very review. An envelope that does not reads as no content: nothing to send.
 */
export function openContent<T extends Sealable>(doc: T, sealer: ContentSealer): T {
  const { sealed, content: _ignored, provenanceStamp: _ignoredStamp, ...rest } = doc

  if (!sealed) return rest as T
  try {
    const value = JSON.parse(sealer.open(sealed)) as unknown

    if (
      isRecord(value) &&
      value.id === doc._id &&
      typeof value.to === 'string' &&
      typeof value.subject === 'string' &&
      typeof value.body === 'string' &&
      (value.provenanceStamp === undefined || typeof value.provenanceStamp === 'string')
    ) {
      return {
        ...rest,
        content: { to: value.to, subject: value.subject, body: value.body },
        ...(typeof value.provenanceStamp === 'string'
          ? { provenanceStamp: value.provenanceStamp }
          : {}),
      } as T
    }
  } catch {
    // Unreadable with the configured keys: treated as gone.
  }

  return rest as T
}
