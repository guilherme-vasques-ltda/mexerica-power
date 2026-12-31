// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomBytes } from 'node:crypto'

import { MongoServerError, ObjectId as MongoObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { getGoogleAccessToken, getGoogleProfile } from '@/lib/identity/google'
import { findLiveSession, isSessionToken } from '@/lib/identity/sessions'
import { mapUser, teams, users } from '@/lib/identity/shared'
import { verifyNuphosToken } from '@/lib/identity/token'
import { assertEmailNotDisposable, isMexericaDisposableEmail } from '@/mexerica/disposable-email'
import {
  importedProfileName,
  offensiveProfileName,
  publicationReviewEnabled,
} from '@/mexerica/publication-review/names'

import type { NuphosUserDoc } from '@/lib/identity/shared'
import type { AuthenticatedIdentity, NuphosUser } from '@/lib/identity/types'
import type { StoredLegalConsent } from '@/mexerica/legal-consent/store'
import type { ClientSession } from 'mongodb'

export { signNuphosToken } from '@/lib/identity/token'

export async function setupIdentityIndexes(): Promise<void> {
  await Promise.all([
    users().createIndex({ email: 1 }, { unique: true, background: true }),
    users().createIndex({ appleID: 1 }, { unique: true, sparse: true, background: true }),
    users().createIndex({ googleID: 1 }, { unique: true, sparse: true, background: true }),
    users().createIndex({ oidcID: 1 }, { unique: true, sparse: true, background: true }),
    users().createIndex({ username: 1 }, { unique: true, background: true }),
    users().createIndex(
      { 'avatarReview.status': 1, 'avatarReview.id': -1 },
      { partialFilterExpression: { 'avatarReview.status': 'pending' } },
    ),
    teams().createIndex({ ownerID: 1 }, { background: true }),
    teams().createIndex({ 'members.userId': 1 }, { background: true }),
    teams().createIndex({ allowedEmailDomains: 1 }, { sparse: true, background: true }),
  ])
}

/**
 * A sign-in session (`nus_…`), or a short-lived JWT the backend minted for an
 * agent run. Only a session carries `sessionId`; only a JWT is an agent run,
 * which `requireAuth` keeps off routes that mint credentials. `touch: false` checks
 * a session without counting it as use.
 */
export async function authenticateToken(
  token: string,
  touch = true,
  snapshot?: ClientSession,
): Promise<AuthenticatedIdentity | null> {
  const session = isSessionToken(token) ? await findLiveSession(token, touch, snapshot) : null
  const claims = session ? null : verifyNuphosToken(token)
  const credential = session
    ? { userId: session.userId, issuedAt: session.createdAt }
    : claims && { userId: claims.sub, issuedAt: new Date(claims.iat * 1000) }

  if (!credential) return null
  let legalConsent: StoredLegalConsent | undefined
  const user = await getNuphosUserForCredential(
    credential.userId,
    credential.issuedAt,
    snapshot,
    (doc) => {
      legalConsent = doc.legalConsent ?? {}
    },
  )

  if (!user) return null

  return {
    user,
    ...(legalConsent ? { legalConsent } : {}),
    cacheHit: false,
    provider: 'nuphos',
    ...(session ? { sessionId: session._id.toHexString() } : {}),
    ...(claims ? { agentRun: true } : {}),
    ...(claims?.sid ? { runSessionId: claims.sid } : {}),
  }
}

/**
 * A sign-in session only, never an agent run: what a browser cookie carries.
 * Every cookie-authenticated page uses this, so a run's JWT set as a cookie
 * reaches nothing a sign-in reaches there.
 */
export async function authenticateSession(token: string): Promise<AuthenticatedIdentity | null> {
  const identity = isSessionToken(token) ? await authenticateToken(token) : null

  return identity?.sessionId ? identity : null
}

/**
 * A deleted account is a disabled one. Signing in with its email or Google
 * identity is refused rather than creating a second account for that email.
 */
function refuseDisabled<T extends { deletedAt?: Date; mexericaBlockedAt?: Date } | null>(
  user: T,
): T {
  if (user?.deletedAt || user?.mexericaBlockedAt)
    throw new AppError(403, 'account_disabled', 'This account has been disabled')

  return user
}

export async function signInWithGoogleCode(code: string, redirectUri: string): Promise<NuphosUser> {
  const accessToken = await getGoogleAccessToken(code, redirectUri)
  const profile = await getGoogleProfile(accessToken)

  if (!profile.email) {
    throw new Error('Email is required')
  }
  if (!profile.verified_email) {
    throw new Error('Google email is not verified')
  }

  const normalizedEmail = profile.email.toLowerCase()

  assertEmailNotDisposable(normalizedEmail)
  let user = refuseDisabled(await users().findOne({ googleID: profile.id }))

  const now = new Date()

  if (user) {
    const update: Partial<NuphosUserDoc> = {
      googleID: profile.id,
      ...(user.profileEdited
        ? {}
        : {
            name: importedProfileName(profile.name || user.name, user.name),
            ...(!publicationReviewEnabled()
              ? { avatarURL: profile.picture || user.avatarURL || '' }
              : {}),
          }),
      updatedAt: now,
    }

    await users().updateOne({ _id: user._id }, { $set: update })
    user = { ...user, ...update }
  } else {
    const existing = refuseDisabled(await users().findOne({ email: normalizedEmail }))

    if (existing) throw new AppError(409, 'account_exists', 'Use the existing sign-in method')
    const _id = new MongoObjectId()
    const username = await uniqueUsername(normalizedEmail)

    user = {
      _id,
      email: normalizedEmail,
      name: importedProfileName(profile.name || normalizedEmail, username),
      username,
      avatarURL: publicationReviewEnabled() ? '' : profile.picture || '',
      language: 'en-US',
      googleID: profile.id,
      createdAt: now,
      updatedAt: now,
    }
    try {
      await users().insertOne(user)
    } catch (err) {
      if (!(err instanceof MongoServerError) || err.code !== 11000) throw err
      user = refuseDisabled(await users().findOne({ googleID: profile.id }))
      if (!user) throw err
    }
  }

  return mapUser(user)
}

// Sign in (or sign up) with an email address whose ownership has already been
// proven — e.g. via an OTP code. Callers must never pass an unverified email.
export async function signInWithVerifiedEmail(email: string): Promise<NuphosUser> {
  const normalizedEmail = email.toLowerCase()

  assertEmailNotDisposable(normalizedEmail)
  let user = refuseDisabled(await users().findOne({ email: normalizedEmail }))

  if (!user) {
    const now = new Date()
    const username = await uniqueUsername(normalizedEmail)
    const candidate: NuphosUserDoc = {
      _id: new MongoObjectId(),
      email: normalizedEmail,
      name: importedProfileName(normalizedEmail, username),
      username,
      avatarURL: '',
      language: 'en-US',
      createdAt: now,
      updatedAt: now,
    }

    try {
      await users().insertOne(candidate)
      user = candidate
    } catch (err) {
      if (!(err instanceof MongoServerError) || err.code !== 11000) throw err
      user = refuseDisabled(await users().findOne({ email: normalizedEmail }))
      if (!user) throw err
    }
  }

  return mapUser(user)
}

/** Loads a live (non-deleted) user by id. */
export async function getNuphosUserById(userId: string): Promise<NuphosUser | null> {
  if (!MongoObjectId.isValid(userId)) return null
  const user = await users().findOne({
    _id: new MongoObjectId(userId),
    deletedAt: { $exists: false },
  })

  return user ? mapUser(user) : null
}

/**
 * The `signedInAt` of what a request signs in or approves. Take it before the
 * check, so that a "sign out everywhere" during the request, or before the
 * credential is issued, still ends it. A second early because
 * `sessionsInvalidBefore` counts whole seconds.
 */
export const signInTime = () => new Date(Date.now() - 1000)

function signedOutSince(user: NuphosUserDoc, issuedAt: Date): boolean {
  const issued = Math.floor(issuedAt.getTime() / 1000)

  return (
    user.sessionsInvalidBefore !== undefined &&
    (!Number.isFinite(issued) || issued < user.sessionsInvalidBefore)
  )
}

/**
 * The user a sign-in checked at `signedInAt` is for, unless "sign out everywhere"
 * happened since. A blocked or suspended account passes: `issueSession` tells it why.
 */
export async function getNuphosUserForSignIn(
  userId: string,
  signedInAt: Date,
): Promise<NuphosUser | null> {
  if (!MongoObjectId.isValid(userId)) return null
  const user = await users().findOne({
    _id: new MongoObjectId(userId),
    deletedAt: { $exists: false },
  })

  return user && !signedOutSince(user, signedInAt) ? mapUser(user) : null
}

/**
 * The live user behind a credential issued at `issuedAt`, unless "sign out
 * everywhere" (a password reset) happened since, as for session tokens.
 */
export async function getNuphosUserForCredential(
  userId: string,
  issuedAt: Date,
  session?: ClientSession,
  /** Given the account as stored, for what else the caller needs from this one read. */
  onAccount?: (user: NuphosUserDoc) => void,
): Promise<NuphosUser | null> {
  if (!MongoObjectId.isValid(userId)) return null
  const user = await users().findOne(
    {
      _id: new MongoObjectId(userId),
      deletedAt: { $exists: false },
      moderationSuspendedAt: { $exists: false },
    },
    { session },
  )

  if (
    !user ||
    user.mexericaBlockedAt ||
    isMexericaDisposableEmail(user.email) ||
    signedOutSince(user, issuedAt)
  )
    return null
  onAccount?.(user)

  return mapUser(user)
}

export async function uniqueUsername(email: string): Promise<string> {
  const local = email.split('@')[0] ?? 'user'
  const raw = local.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'user'
  const base =
    publicationReviewEnabled() && (offensiveProfileName(local) || offensiveProfileName(raw))
      ? `user${randomBytes(4).toString('hex')}`
      : raw
  let candidate = base

  while (await users().findOne({ username: candidate })) {
    candidate = `${base}${randomBytes(2).toString('hex')}`
  }

  return candidate
}
