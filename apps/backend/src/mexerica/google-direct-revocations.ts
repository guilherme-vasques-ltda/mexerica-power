// Grants of a team's own Google OAuth client that Google did not confirm as revoked when the
// client was replaced or removed, or a member disconnected. The credential is gone from personal_credentials either way;
// this queue keeps only its sealed token, so the grant is revoked later instead of forgotten.
import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { logEvent } from '@/lib/observability'
import { GOOGLE_PROVIDERS } from '@/lib/personal-credentials/google'
import { open, seal } from '@/lib/personal-credentials/seal'
import { personalCredentials } from '@/models'

import { MAX_REVOCATION_ATTEMPTS, revocationBackoff } from './composio-revocation-queue'

import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { PersonalCredential, PersonalCredentialProvider } from '@/models'

type GoogleRevocation = {
  _id: ObjectId
  teamId: string
  userId: string
  provider: PersonalCredentialProvider
  /** The refresh token when there is one, since revoking it ends the whole grant. */
  encryptedToken: EncryptedSecret
  /** Google's id for the account, when the grant came from E-mail's own sign-in. */
  subject?: string
  /** Google's id for an account its member disconnected; connected again, its grant is kept. */
  account?: string
  attempts: number
  nextAttemptAt: Date
  createdAt: Date
  /** Set after the last attempt; only an operator puts it back in the queue. */
  failedAt?: Date
  leaseId?: string
}

const REVOKE_URL = 'https://oauth2.googleapis.com/revoke'
const LEASE_MS = 5 * 60 * 1000
const SWEEP_EVERY_MS = 10 * 60 * 1000
const BATCH = 20

export const googleRevocations = () =>
  db().collection<GoogleRevocation>('mexerica_google_revocations')

/**
 * `revoked` once Google confirms; `unknown` when Google no longer knows this token, which
 * proves nothing about the grant's other tokens. Anything else throws.
 */
export async function revokeAtGoogle(token: string): Promise<'revoked' | 'unknown'> {
  const res = await fetch(REVOKE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }).toString(),
    signal: AbortSignal.timeout(10_000),
  })

  if (res.ok) return 'revoked'
  if (res.status === 400) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null

    if (body?.error === 'invalid_token') return 'unknown'
  }
  throw new Error(`Google revoke answered ${String(res.status)}`)
}

const errorName = (error: unknown) => (error instanceof Error ? error.name : 'unknown')

async function queue(
  doc: Pick<PersonalCredential, 'teamId' | 'userId' | 'provider'>,
  sealed: EncryptedSecret,
  owner: Pick<GoogleRevocation, 'subject' | 'account'> = {},
): Promise<void> {
  const now = new Date()

  await googleRevocations().insertOne({
    _id: new ObjectId(),
    teamId: doc.teamId ?? '',
    userId: doc.userId,
    provider: doc.provider,
    encryptedToken: sealed,
    ...owner,
    attempts: 1,
    nextAttemptAt: new Date(now.getTime() + revocationBackoff(1)),
    createdAt: now,
  })
}

/** A grant of E-mail's own sign-in that Google did not confirm as ended. */
export const queueGoogleRevocation = (grant: {
  teamId: string
  userId: string
  provider: PersonalCredentialProvider
  subject: string
  token: string
}) => queue(grant, seal(grant.provider, grant.token), { subject: grant.subject })

/** The person signed in again: ending the older grant now would end the new one with it. */
export const forgetGoogleRevocations = (subject: string) =>
  googleRevocations().deleteMany({ subject })

/**
 * Ends one Google account's grant to the team's client, given every stored credential of it.
 * Refresh tokens go first; tokens are tried until Google confirms one, and a token Google
 * does not answer for is queued for the sweep. Throws only when the queue write fails.
 * False when Google did not confirm. `account` is set when the member disconnected it.
 */
export async function revokeOrQueueGoogleAccount(
  docs: PersonalCredential[],
  account?: string,
): Promise<boolean> {
  const candidates = [
    ...docs.flatMap((doc) =>
      doc.encryptedRefreshToken ? [{ doc, sealed: doc.encryptedRefreshToken }] : [],
    ),
    ...docs.flatMap((doc) =>
      doc.encryptedAccessToken ? [{ doc, sealed: doc.encryptedAccessToken }] : [],
    ),
  ]

  let queued = false

  for (const { doc, sealed } of candidates) {
    try {
      if ((await revokeAtGoogle(open(doc.provider, sealed))) === 'revoked') return true
    } catch (error) {
      logEvent('warn', 'google_direct.revoke_queued', { errorName: errorName(error) })
      await queue(doc, sealed, account ? { account } : {})
      queued = true
    }
  }

  return !queued
}

/** Ending the older grant of an account connected again would end the new one with it. */
const connectedAgain = async ({ teamId, account }: GoogleRevocation) =>
  account !== undefined &&
  (await personalCredentials().countDocuments({
    teamId,
    providerUserId: account,
    provider: { $in: [...GOOGLE_PROVIDERS] },
    composioAccountId: { $exists: false },
  })) > 0

const due = (now: Date) => ({ failedAt: { $exists: false }, nextAttemptAt: { $lte: now } })

/** Retries due rows, each leased so two replicas never revoke the same one together. */
export async function processGoogleRevocations(limit = BATCH): Promise<void> {
  const rows = await googleRevocations()
    .find(due(new Date()), { projection: { _id: 1 } })
    .sort({ nextAttemptAt: 1 })
    .limit(limit)
    .toArray()

  for (const row of rows) {
    const leaseId = randomUUID()
    const now = new Date()
    const claimed = await googleRevocations().findOneAndUpdate(
      { _id: row._id, ...due(now) },
      { $set: { nextAttemptAt: new Date(now.getTime() + LEASE_MS), leaseId } },
      { returnDocument: 'after' },
    )

    if (!claimed) continue
    const held = { _id: claimed._id, leaseId }

    try {
      if (!(await connectedAgain(claimed)))
        await revokeAtGoogle(open(claimed.provider, claimed.encryptedToken))
      await googleRevocations().deleteOne(held)
    } catch (error) {
      const attempts = claimed.attempts + 1
      const gaveUp = attempts >= MAX_REVOCATION_ATTEMPTS

      await googleRevocations().updateOne(held, {
        $set: {
          attempts,
          nextAttemptAt: new Date(Date.now() + revocationBackoff(attempts)),
          ...(gaveUp ? { failedAt: new Date() } : {}),
        },
        $unset: { leaseId: '' },
      })
      logEvent(
        gaveUp ? 'error' : 'warn',
        gaveUp ? 'google_direct.revoke_failed' : 'google_direct.revoke_retry',
        { attempts, errorName: errorName(error) },
      )
    }
  }
}

/** On erasure: one last try at Google, then the sealed tokens go with the team or person. */
export async function eraseGoogleRevocations(filter: { teamId: string } | { userId: string }) {
  for (const row of await googleRevocations().find(filter).toArray()) {
    try {
      await revokeAtGoogle(open(row.provider, row.encryptedToken))
    } catch (error) {
      logEvent('error', 'google_direct.revoke_dropped', { errorName: errorName(error) })
    }
  }
  await googleRevocations().deleteMany(filter)
}

const tick = () =>
  void processGoogleRevocations().catch((error: unknown) => {
    logEvent('warn', 'google_direct.sweep_failed', { errorName: errorName(error) })
  })

export function startGoogleRevocationSweep(): () => void {
  const first = setTimeout(tick, 30_000)
  const timer = setInterval(tick, SWEEP_EVERY_MS)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
