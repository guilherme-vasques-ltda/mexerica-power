// Grants of a team's own Google OAuth client that Google did not confirm as revoked when the
// client was replaced or removed. The credential is gone from personal_credentials either way;
// this queue keeps only its sealed token, so the grant is revoked later instead of forgotten.
import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { logEvent } from '@/lib/observability'
import { open } from '@/lib/personal-credentials/seal'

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

/** Resolves only once Google confirms the grant is gone; a token it no longer knows counts. */
async function revokeAtGoogle(token: string): Promise<void> {
  const res = await fetch(REVOKE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }).toString(),
    signal: AbortSignal.timeout(10_000),
  })

  if (res.ok) return
  if (res.status === 400) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null

    if (body?.error === 'invalid_token') return
  }
  throw new Error(`Google revoke answered ${String(res.status)}`)
}

const errorName = (error: unknown) => (error instanceof Error ? error.name : 'unknown')

/**
 * Revokes a direct Google grant now or, when Google does not confirm, queues its sealed token
 * for the sweep. Throws only when the queue write fails, so the caller keeps the credential.
 */
export async function revokeOrQueueGoogleGrant(doc: PersonalCredential): Promise<void> {
  const sealed = doc.encryptedRefreshToken ?? doc.encryptedAccessToken

  if (!sealed) return
  try {
    await revokeAtGoogle(open(doc.provider, sealed))

    return
  } catch (error) {
    logEvent('warn', 'google_direct.revoke_queued', { errorName: errorName(error) })
  }
  const now = new Date()

  await googleRevocations().insertOne({
    _id: new ObjectId(),
    teamId: doc.teamId ?? '',
    userId: doc.userId,
    provider: doc.provider,
    encryptedToken: sealed,
    attempts: 1,
    nextAttemptAt: new Date(now.getTime() + revocationBackoff(1)),
    createdAt: now,
  })
}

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
    await revokeAtGoogle(open(row.provider, row.encryptedToken)).catch((error: unknown) => {
      logEvent('error', 'google_direct.revoke_dropped', { errorName: errorName(error) })
    })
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
