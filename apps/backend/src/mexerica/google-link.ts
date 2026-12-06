import { MongoServerError, ObjectId } from 'mongodb'

import { config } from '@/config'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { getDeletionRequest } from '@/lib/identity/account-deletion'
import { mapUser, users } from '@/lib/identity/shared'
import { findPendingNativeSession, redeemNativeSession } from '@/lib/native-auth'
import { hashToken } from '@/lib/oauth/tokens'

import type { SocialClaims, SocialProvider } from '@/lib/identity/social'

/**
 * Connecting Google to an account that already exists. The person is signed in to that account
 * by our own sign-in (email code, second factor when on), asks the server for a request tied to
 * their session and to the app's native sign-in handle, then goes through Google. The server
 * writes the Google id only when that same session finishes the request with the handle's PKCE
 * verifier, so another browser, device or session cannot complete it.
 */
const REQUEST_TTL_MS = 10 * 60 * 1000

type LinkDoc = {
  _id: string
  kind: 'request' | 'event'
  userId: string
  sessionId?: string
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

async function linkableUser(userId: string) {
  const user = ObjectId.isValid(userId)
    ? await users().findOne({ _id: new ObjectId(userId), deletedAt: { $exists: false } })
    : null

  if (!user) throw new AppError(404, 'account_not_found', 'This account is no longer available')
  if ((await getDeletionRequest(userId)).request)
    throw new AppError(409, 'account_closing', 'This account is being deleted')

  return user
}

async function record(
  userId: string,
  action: 'linked' | 'unlinked',
  sessionId: string,
  sub: string,
) {
  await links().insertOne({
    _id: new ObjectId().toHexString(),
    kind: 'event',
    userId,
    action,
    sessionId,
    subHash: hashToken(sub),
    at: new Date(),
  })
}

export async function googleLinkStatus(userId: string) {
  const user = await linkableUser(userId)

  return { available: googleConfigured(), linked: Boolean(user.googleID) }
}

export async function startGoogleLink(userId: string, sessionId: string, handle: unknown) {
  if (!googleConfigured())
    throw new AppError(503, 'provider_unavailable', 'google sign-in is not configured')
  if (typeof handle !== 'string' || !(await findPendingNativeSession(handle)))
    throw new AppError(400, 'invalid_handle', 'Start again from the app')
  if ((await linkableUser(userId)).googleID)
    throw new AppError(409, 'google_already_linked', 'Google is already connected')
  await ready()
  const now = new Date()

  await links().deleteMany({ kind: 'request', userId })
  await links().insertOne({
    _id: hashToken(handle),
    kind: 'request',
    userId,
    sessionId,
    status: 'waiting',
    at: now,
    expiresAt: new Date(now.getTime() + REQUEST_TTL_MS),
  })

  return { url: `${config.auth.publicBaseUrl}/auth/social/google/start?handle=${handle}` }
}

/**
 * The Google leg of a link request. Returns the account the request belongs to, or null when
 * this handle has no request (an ordinary sign-in). It writes nothing to the account.
 */
export async function captureGoogleLink(
  provider: SocialProvider,
  handle: string,
  claims: SocialClaims,
) {
  const id = hashToken(handle)
  const request = await links().findOne({ _id: id, kind: 'request' })

  if (!request) return null
  try {
    if (provider !== 'google' || !request.expiresAt || request.expiresAt.getTime() <= Date.now())
      throw new AppError(400, 'invalid_handle', 'Start again from the app')
    const user = await linkableUser(request.userId)

    if (user.googleID)
      throw new AppError(409, 'google_already_linked', 'Google is already connected')
    if (
      !claims.email ||
      (claims.email_verified !== true && claims.email_verified !== 'true') ||
      claims.email.toLowerCase() !== user.email
    )
      throw new AppError(403, 'google_email_mismatch', 'Use the Google account with this email')
    if (await users().findOne({ googleID: claims.sub }, { projection: { _id: 1 } }))
      throw new AppError(
        409,
        'google_in_use',
        'This Google account is connected to another account',
      )
    const marked = await links().findOneAndUpdate(
      { _id: id, kind: 'request', status: 'waiting' },
      { $set: { status: 'ready', sub: claims.sub } },
    )

    if (!marked) throw new AppError(400, 'invalid_handle', 'Start again from the app')

    return { user: mapUser(user) }
  } catch (error) {
    await links().deleteOne({ _id: id, kind: 'request' })
    throw error
  }
}

export async function completeGoogleLink(
  userId: string,
  sessionId: string,
  input: { handle?: unknown; codeVerifier?: unknown; code?: unknown },
) {
  const redeemed = await redeemNativeSession(input.handle, input.codeVerifier, input.code)

  if (redeemed.id !== userId)
    throw new AppError(403, 'invalid_handle', 'This request belongs to another sign-in')
  const request = await links().findOneAndDelete({
    _id: hashToken(input.handle as string),
    kind: 'request',
    status: 'ready',
    userId,
    sessionId,
    expiresAt: { $gt: new Date() },
  })

  if (!request?.sub) throw new AppError(400, 'invalid_handle', 'Start again from the app')
  await linkableUser(userId)
  try {
    const result = await users().updateOne(
      { _id: new ObjectId(userId), googleID: { $exists: false }, deletedAt: { $exists: false } },
      { $set: { googleID: request.sub, updatedAt: new Date() } },
    )

    if (result.matchedCount !== 1)
      throw new AppError(409, 'google_already_linked', 'Google is already connected')
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000)
      throw new AppError(
        409,
        'google_in_use',
        'This Google account is connected to another account',
      )
    throw error
  }
  await ready()
  await record(userId, 'linked', sessionId, request.sub)

  return { linked: true }
}

export async function unlinkGoogle(userId: string, sessionId: string) {
  const user = await linkableUser(userId)

  const sub = user.googleID

  if (!sub) throw new AppError(404, 'google_not_linked', 'Google is not connected')
  await users().updateOne(
    { _id: user._id, googleID: sub },
    { $unset: { googleID: '' }, $set: { updatedAt: new Date() } },
  )
  await ready()
  await record(userId, 'unlinked', sessionId, sub)

  return { linked: false }
}

export const removeGoogleLinks = (userId: string) => links().deleteMany({ userId })
