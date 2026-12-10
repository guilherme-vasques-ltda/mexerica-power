import { db } from '@/lib/db'
import { consumeEmailOtp, discardScopedEmailOtp, requestEmailOtp } from '@/lib/email-otp'
import { AppError } from '@/lib/errors'
import { users } from '@/lib/identity/shared'
import { SOCIAL_ID_FIELDS } from '@/lib/identity/social'
import { generateOpaqueToken, hashToken } from '@/lib/oauth/tokens'
import { assertEmailNotDisposable } from '@/mexerica/disposable-email'
import { readyAccountSocialLink } from '@/mexerica/google-link'
import {
  assertSocialIdentityAvailable,
  attachSocialIdentity,
  linkableUser,
} from '@/mexerica/social-link-identity'

import type { SocialClaims, SocialProvider } from '@/lib/identity/social'
import type { SignInSource } from '@/lib/request-origin'

export const SOCIAL_LINK_TTL_SECONDS = 300

type Target = { handle?: string; next?: string; signedIn: boolean }
type Confirmation = Target & {
  _id: string
  provider: SocialProvider
  sub: string
  userId: string
  email: string
  expiresAt: Date
}
type LinkMessage = (code: string) => { subject: string; text: string }

const confirmations = () => db().collection<Confirmation>('mexerica_social_link_confirmations')

let indexes: Promise<unknown> | undefined

function ensureIndexes() {
  indexes ??= Promise.all([
    confirmations().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    confirmations().createIndex({ userId: 1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

export async function eraseSocialLinkConfirmations(userId: string) {
  const pending = await confirmations()
    .find({ userId }, { projection: { email: 1 } })
    .toArray()

  await Promise.all(pending.map(({ _id, email }) => discardScopedEmailOtp(email, _id)))
  await confirmations().deleteMany({ userId })
}

const unavailable = () => new AppError(409, 'account_exists', 'Use your existing sign-in method')
const expired = () => new AppError(400, 'invalid_handle', 'Start sign-in again')

export async function beginSocialLinkConfirmation(
  provider: SocialProvider,
  claims: SocialClaims,
  target: Target,
  source: SignInSource,
  message: LinkMessage,
  expectedUserId?: string,
) {
  if (!claims.email || (claims.email_verified !== true && claims.email_verified !== 'true'))
    throw unavailable()
  const email = claims.email.toLowerCase()

  assertEmailNotDisposable(email)
  const account = await users().findOne({ email, deletedAt: { $exists: false } })
  const userId = account?._id.toHexString()

  if (
    !account ||
    !userId ||
    (expectedUserId && userId !== expectedUserId) ||
    account[SOCIAL_ID_FIELDS[provider]]
  )
    throw unavailable()
  await linkableUser(userId)
  await assertSocialIdentityAvailable(provider, claims.sub)
  await ensureIndexes()

  const token = generateOpaqueToken()
  const id = hashToken(token)
  const expiresAt = new Date(Date.now() + SOCIAL_LINK_TTL_SECONDS * 1000)

  await confirmations().insertOne({
    _id: id,
    ...target,
    userId,
    email,
    provider,
    sub: claims.sub,
    expiresAt,
  })
  try {
    await requestEmailOtp(email, source.ip, source, { id, expiresAt, message })
  } catch (error) {
    await confirmations().deleteOne({ _id: id })
    throw error
  }

  return token
}

export async function findSocialLinkConfirmation(token: string) {
  return confirmations().findOne({ _id: hashToken(token), expiresAt: { $gt: new Date() } })
}

export async function finishSocialLinkConfirmation(pending: Confirmation, code: string) {
  if (pending.expiresAt.getTime() <= Date.now()) throw expired()
  await consumeEmailOtp(pending.email, code, pending._id)
  const confirmed = await confirmations().findOneAndDelete({
    _id: pending._id,
    expiresAt: { $gt: new Date() },
  })

  if (!confirmed) throw expired()
  const { provider, userId, sub, email, handle } = confirmed

  if (confirmed.signedIn) {
    if (!handle) throw expired()
    const user = await linkableUser(userId)

    if (user.email !== email || user[SOCIAL_ID_FIELDS[provider]]) throw unavailable()
    await assertSocialIdentityAvailable(provider, sub)
    await readyAccountSocialLink(handle, provider, sub, userId, email)

    return userId
  }

  return (await attachSocialIdentity(provider, sub, userId, email)).id
}
