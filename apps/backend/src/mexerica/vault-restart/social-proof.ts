// The provider's answer to a restart's social proof (MEP-539, RC2), and the one-time browser link
// that opens it.
import { AppError } from '@/lib/errors'
import { SOCIAL_ID_FIELDS } from '@/lib/identity/social'
import { hashToken, safeEqualStr } from '@/lib/oauth/tokens'

import { MAX_FAILURES, account, challenges, failed, invalid } from './challenge'
import { restartEnabled } from './generation'

import type { SocialClaims, SocialProvider } from '@/lib/identity/social'

/** The browser's one-time link: spent here, it names the challenge and its provider. */
export async function takeBrowserToken(token: string) {
  if (!restartEnabled()) throw new AppError(404, 'not_found', 'Not found')
  const doc = await challenges().findOneAndUpdate(
    {
      browserToken: hashToken(token),
      kind: 'challenge',
      used: { $exists: false },
      socialFresh: { $exists: false },
      expiresAt: { $gt: new Date() },
    },
    { $unset: { browserToken: '' } },
  )

  if (!doc || doc.method === 'password') throw invalid()

  return { challengeId: doc._id, provider: doc.method }
}

/**
 * The provider answered for this challenge: the identity must be the one the account links, and
 * the provider must say it signed the person in after the challenge began. Apple never says so
 * reliably, so it, and a provider that is silent about it, count as not fresh (a mailed code or
 * the second factor follows); a sign-in from before the challenge is refused.
 */
export async function acceptProvider(
  challengeId: string,
  provider: SocialProvider,
  claims: SocialClaims,
) {
  if (!restartEnabled()) throw new AppError(404, 'not_found', 'Not found')
  const doc = await challenges().findOne({
    _id: challengeId,
    kind: 'challenge',
    method: provider,
    used: { $exists: false },
    socialFresh: { $exists: false },
    expiresAt: { $gt: new Date() },
    failures: { $lt: MAX_FAILURES },
  })

  if (!doc) throw invalid()
  const linked = (await account(doc.userId))[SOCIAL_ID_FIELDS[provider]]

  if (!linked || !safeEqualStr(claims.sub, linked)) {
    await failed(doc._id)
    throw new AppError(
      403,
      'vault_restart_identity',
      'Sign in with the account this one is linked to',
    )
  }
  const authTime = (claims as Record<string, unknown>).auth_time
  const said = typeof authTime === 'number' && provider !== 'apple'

  if (said && authTime < Math.floor(doc.startedAt.getTime() / 1000)) {
    await failed(doc._id)
    throw new AppError(
      403,
      'vault_restart_not_fresh',
      'Sign in again with your password at the provider',
    )
  }
  await challenges().updateOne(
    { _id: doc._id, socialFresh: { $exists: false } },
    { $set: { socialFresh: said } },
  )
}
