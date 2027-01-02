import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { emailOtpDeliveryAvailable } from '@/lib/email-otp'
import { AppError } from '@/lib/errors'
import { getDeletionRequest } from '@/lib/identity/account-deletion'
import { mapUser, users } from '@/lib/identity/shared'
import { SOCIAL_ID_FIELDS, oidcConfigured } from '@/lib/identity/social'
import { ownAppleGrant } from '@/mexerica/apple-grants'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import type { SocialProvider } from '@/lib/identity/social'

export async function linkableUser(userId: string) {
  const user = ObjectId.isValid(userId)
    ? await users().findOne({ _id: new ObjectId(userId), deletedAt: { $exists: false } })
    : null

  if (!user) throw new AppError(404, 'account_not_found', 'This account is no longer available')
  if ((await getDeletionRequest(userId)).request)
    throw new AppError(409, 'account_closing', 'This account is being deleted')

  return user
}

export const alreadyLinked = (provider: SocialProvider) =>
  new AppError(
    409,
    provider === 'google' ? 'google_already_linked' : 'social_already_linked',
    'A sign-in with this provider is already connected',
  )
const identityInUse = (provider: SocialProvider) =>
  new AppError(
    409,
    provider === 'google' ? 'google_in_use' : 'social_in_use',
    'This provider account is connected to another account',
  )

export async function assertSocialIdentityAvailable(provider: SocialProvider, sub: string) {
  if (await users().findOne({ [SOCIAL_ID_FIELDS[provider]]: sub }, { projection: { _id: 1 } }))
    throw identityInUse(provider)
}

export async function attachSocialIdentity(
  provider: SocialProvider,
  sub: string,
  userId: string,
  email: string,
) {
  const user = await linkableUser(userId)
  const field = SOCIAL_ID_FIELDS[provider]

  await assertSocialIdentityAvailable(provider, sub)
  try {
    const updated = await users().findOneAndUpdate(
      { _id: user._id, email, [field]: { $exists: false }, deletedAt: { $exists: false } },
      { $set: { [field]: sub, updatedAt: new Date() } },
      { returnDocument: 'after' },
    )

    if (!updated) throw alreadyLinked(provider)
    if (provider === 'apple') await ownAppleGrant(sub, userId)

    return mapUser(updated)
  } catch (error) {
    if (isDuplicateKey(error)) throw identityInUse(provider)
    throw error
  }
}

/** Whether the provider can sign someone in on this server, without asking it over the network. */
export function socialConfigured(provider: SocialProvider): boolean {
  if (provider === 'google')
    return Boolean(config.auth.google.clientId && config.auth.google.clientSecret)
  if (provider === 'oidc') return oidcConfigured()
  const { clientId, teamId, keyId, privateKey } = config.auth.apple

  return Boolean(clientId && teamId && keyId && privateKey)
}

/**
 * The email code is a way in only when this server can send it and the address reaches the
 * person: Apple's private relay stops forwarding once Apple is no longer connected.
 */
export function emailCodeSignsIn(email: string): boolean {
  return emailOtpDeliveryAvailable() && !email.toLowerCase().endsWith('@privaterelay.appleid.com')
}
