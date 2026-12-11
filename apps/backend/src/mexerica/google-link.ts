import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { db } from '@/lib/db'
import { emailOtpDeliveryAvailable } from '@/lib/email-otp'
import { AppError } from '@/lib/errors'
import { mapUser, users } from '@/lib/identity/shared'
import {
  SOCIAL_ID_FIELDS,
  SOCIAL_PROVIDERS,
  oidcConfigured,
  providerSettings,
} from '@/lib/identity/social'
import { findPendingNativeSession, redeemNativeSession } from '@/lib/native-auth'
import { hashToken } from '@/lib/oauth/tokens'
import {
  alreadyLinked,
  assertSocialIdentityAvailable,
  attachSocialIdentity,
  linkableUser,
} from '@/mexerica/social-link-identity'

import type { SocialClaims, SocialProvider } from '@/lib/identity/social'

/**
 * Connecting Google to an account that already exists. The person is signed in to that account
 * by our own sign-in (email code, second factor when on), asks the server for a request tied to
 * their session and to the app's native sign-in handle, then goes through the provider and
 * confirms the account email. The server writes the provider id only when that same session
 * finishes the request with the handle's PKCE verifier.
 */
const REQUEST_TTL_MS = 10 * 60 * 1000

type LinkDoc = {
  _id: string
  kind: 'request' | 'event'
  userId: string
  sessionId?: string
  provider?: SocialProvider
  email?: string
  status?: 'waiting' | 'ready'
  sub?: string
  action?: 'linked' | 'unlinked'
  subHash?: string
  at: Date
  expiresAt?: Date
}

const links = () => db().collection<LinkDoc>('mexerica_google_links')
let indexes: Promise<unknown> | undefined

function ready() {
  indexes ??= Promise.all([
    links().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    links().createIndex({ userId: 1, at: -1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

export function googleConfigured(): boolean {
  return Boolean(config.auth.google.clientId && config.auth.google.clientSecret)
}

async function record(
  userId: string,
  action: 'linked' | 'unlinked',
  sessionId: string,
  sub: string,
  provider: SocialProvider,
) {
  await links().insertOne({
    _id: new ObjectId().toHexString(),
    kind: 'event',
    userId,
    provider,
    action,
    sessionId,
    subHash: hashToken(sub),
    at: new Date(),
  })
}

/** Whether the provider can sign someone in on this server, without asking it over the network. */
function socialConfigured(provider: SocialProvider): boolean {
  if (provider === 'google') return googleConfigured()
  if (provider === 'oidc') return oidcConfigured()
  const { clientId, teamId, keyId, privateKey } = config.auth.apple

  return Boolean(clientId && teamId && keyId && privateKey)
}

export async function googleLinkStatus(userId: string) {
  const user = await linkableUser(userId)

  return { available: googleConfigured(), linked: Boolean(user.googleID) }
}

export async function startGoogleLink(userId: string, sessionId: string, handle: unknown) {
  return startAccountSocialLink('google', userId, sessionId, handle)
}

export async function startAccountSocialLink(
  provider: SocialProvider,
  userId: string,
  sessionId: string,
  handle: unknown,
) {
  await providerSettings(provider)
  if (typeof handle !== 'string' || !(await findPendingNativeSession(handle)))
    throw new AppError(400, 'invalid_handle', 'Start again from the app')
  if ((await linkableUser(userId))[SOCIAL_ID_FIELDS[provider]]) throw alreadyLinked(provider)
  await ready()
  const now = new Date()

  await links().deleteMany({ kind: 'request', userId, provider })
  await links().insertOne({
    _id: hashToken(handle),
    kind: 'request',
    userId,
    sessionId,
    provider,
    status: 'waiting',
    at: now,
    expiresAt: new Date(now.getTime() + REQUEST_TTL_MS),
  })

  return { url: `${config.auth.publicBaseUrl}/auth/social/${provider}/start?handle=${handle}` }
}

/**
 * The Google leg of a link request. Returns the account the request belongs to, or null when
 * this handle has no request (an ordinary sign-in). It writes nothing to the account.
 */
export async function findAccountSocialLink(handle: string) {
  return links().findOne({ _id: hashToken(handle), kind: 'request' })
}

export async function captureAccountSocialLink(
  provider: SocialProvider,
  handle: string,
  claims: SocialClaims,
) {
  const id = hashToken(handle)
  const request = await findAccountSocialLink(handle)

  if (!request) return null
  try {
    if (
      (request.provider ?? 'google') !== provider ||
      request.status !== 'waiting' ||
      !request.expiresAt ||
      request.expiresAt.getTime() <= Date.now()
    )
      throw new AppError(400, 'invalid_handle', 'Start again from the app')
    const user = await linkableUser(request.userId)
    const field = SOCIAL_ID_FIELDS[provider]

    if (user[field]) throw alreadyLinked(provider)
    if (
      !claims.email ||
      (claims.email_verified !== true && claims.email_verified !== 'true') ||
      claims.email.toLowerCase() !== user.email
    )
      throw new AppError(
        403,
        provider === 'google' ? 'google_email_mismatch' : 'social_email_mismatch',
        'Use the provider account with this email',
      )
    await assertSocialIdentityAvailable(provider, claims.sub)

    return { user: mapUser(user) }
  } catch (error) {
    await links().deleteOne({ _id: id, kind: 'request' })
    throw error
  }
}

export async function discardAccountSocialLink(handle: string) {
  await links().deleteOne({ _id: hashToken(handle), kind: 'request' })
}

export async function readyAccountSocialLink(
  handle: string,
  provider: SocialProvider,
  sub: string,
  userId: string,
  email: string,
) {
  const marked = await links().findOneAndUpdate(
    {
      _id: hashToken(handle),
      kind: 'request',
      provider,
      userId,
      status: 'waiting',
      expiresAt: { $gt: new Date() },
    },
    { $set: { status: 'ready', sub, email } },
  )

  if (!marked) throw new AppError(400, 'invalid_handle', 'Start again from the app')
}

export async function completeGoogleLink(
  userId: string,
  sessionId: string,
  input: { handle?: unknown; codeVerifier?: unknown; code?: unknown },
) {
  return completeAccountSocialLink('google', userId, sessionId, input)
}

export async function completeAccountSocialLink(
  provider: SocialProvider,
  userId: string,
  sessionId: string,
  input: { handle?: unknown; codeVerifier?: unknown; code?: unknown },
) {
  const pending =
    typeof input.handle === 'string' ? await findAccountSocialLink(input.handle) : null

  if (
    !pending ||
    pending.userId !== userId ||
    pending.sessionId !== sessionId ||
    pending.provider !== provider
  )
    throw new AppError(403, 'invalid_handle', 'This request belongs to another sign-in')
  if (!pending.email || !pending.sub || pending.status !== 'ready')
    throw new AppError(400, 'invalid_handle', 'Start again from the app')
  const redeemed = await redeemNativeSession(
    input.handle,
    input.codeVerifier,
    input.code,
    'social-link',
  )

  if (redeemed.id !== userId)
    throw new AppError(403, 'invalid_handle', 'This request belongs to another sign-in')
  const request = await links().findOneAndDelete({
    _id: hashToken(input.handle as string),
    kind: 'request',
    provider,
    status: 'ready',
    userId,
    sessionId,
    expiresAt: { $gt: new Date() },
  })

  if (!request?.sub || !request.email)
    throw new AppError(400, 'invalid_handle', 'Start again from the app')
  await attachSocialIdentity(provider, request.sub, userId, request.email)
  await ready()
  await record(userId, 'linked', sessionId, request.sub, provider)

  return { linked: true }
}

export const unlinkGoogle = (userId: string, sessionId: string) =>
  unlinkAccountSocialLink('google', userId, sessionId)

/** Removes a sign-in method, never the last way the person can still sign in. */
export async function unlinkAccountSocialLink(
  provider: SocialProvider,
  userId: string,
  sessionId: string,
) {
  const user = await linkableUser(userId)
  const field = SOCIAL_ID_FIELDS[provider]
  const sub = user[field]

  if (!sub)
    throw new AppError(
      404,
      provider === 'google' ? 'google_not_linked' : 'social_not_linked',
      'This sign-in method is not connected',
    )
  const otherSocial = SOCIAL_PROVIDERS.some(
    (other) => other !== provider && user[SOCIAL_ID_FIELDS[other]] && socialConfigured(other),
  )

  if (!emailOtpDeliveryAvailable() && !user.passwordHash && !otherSocial)
    throw new AppError(
      409,
      'last_sign_in_method',
      'This is the only way to sign in to this account',
    )
  const removed = await users().updateOne(
    { _id: new ObjectId(userId), [field]: sub },
    { $unset: { [field]: '' }, $set: { updatedAt: new Date() } },
  )

  if (!removed.matchedCount)
    throw new AppError(409, 'sign_in_methods_changed', 'Sign-in methods changed, try again')
  await ready()
  await record(userId, 'unlinked', sessionId, sub, provider)

  return { linked: false }
}

export const removeGoogleLinks = (userId: string) => links().deleteMany({ userId })
