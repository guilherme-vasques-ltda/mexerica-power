import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import type { DepartureVia } from './composio-departure-marks'

/** One account to delete at Composio; its id is the key, so recording it twice is one request. */
type Revocation = {
  _id: string
  teamId: string
  userId: string
  via: DepartureVia
  attempts: number
  nextAttemptAt: Date
  createdAt: Date
  /** Set after the last attempt; only an operator puts it back in the queue. */
  failedAt?: Date
}

export const MAX_REVOCATION_ATTEMPTS = 12
const LEASE_MS = 5 * 60 * 1000
const MAX_BACKOFF_MS = 6 * 60 * 60 * 1000
const BATCH = 20

export const revocationBackoff = (attempts: number) =>
  Math.min(MAX_BACKOFF_MS, 60_000 * 2 ** (attempts - 1))

export const revocations = () => db().collection<Revocation>('mexerica_composio_revocations')

const upstreamStatus = (error: unknown) =>
  error instanceof AppError
    ? (error.details as { upstreamStatus?: number } | undefined)?.upstreamStatus
    : undefined

/**
 * Deletes due accounts at Composio, oldest first. A row is leased before the call, so two
 * replicas never work on it together; it leaves the queue only once Composio confirms
 * (404 counts as gone). A failure waits longer each time and stops after the last attempt.
 */
export function departureRevoker(deleteAccount: (accountId: string) => Promise<void>) {
  async function processRevocations(accountIds?: string[], limit = BATCH) {
    const now = new Date()
    const due = await revocations()
      .find({
        failedAt: { $exists: false },
        nextAttemptAt: { $lte: now },
        ...(accountIds ? { _id: { $in: accountIds } } : {}),
      })
      .sort({ nextAttemptAt: 1 })
      .limit(limit)
      .toArray()
    let revoked = 0

    for (const row of due) {
      const claimed = await revocations().findOneAndUpdate(
        { _id: row._id, attempts: row.attempts, nextAttemptAt: row.nextAttemptAt },
        { $set: { nextAttemptAt: new Date(now.getTime() + LEASE_MS) } },
        { returnDocument: 'after' },
      )

      if (!claimed) continue
      try {
        await deleteAccount(claimed._id)
        await revocations().deleteOne({ _id: claimed._id, attempts: claimed.attempts })
        revoked++
      } catch (error) {
        const attempts = claimed.attempts + 1
        const gaveUp = attempts >= MAX_REVOCATION_ATTEMPTS

        await revocations().updateOne(
          { _id: claimed._id, attempts: claimed.attempts },
          {
            $set: {
              attempts,
              nextAttemptAt: new Date(Date.now() + revocationBackoff(attempts)),
              ...(gaveUp ? { failedAt: new Date() } : {}),
            },
          },
        )
        // Neither the account nor the provider's text: only what an operator needs to look.
        logEvent(
          gaveUp ? 'error' : 'warn',
          gaveUp ? 'composio.departure.revoke_failed' : 'composio.departure.revoke_retry',
          {
            via: claimed.via,
            attempts,
            ...(upstreamStatus(error) === undefined
              ? {}
              : { upstreamStatus: upstreamStatus(error) }),
          },
        )
      }
    }
    if (revoked > 0) logEvent('info', 'composio.departure.revoked', { accounts: revoked })
  }

  return { processRevocations }
}
