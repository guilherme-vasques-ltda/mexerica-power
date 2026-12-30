import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import type { DepartureVia } from './composio-departure-marks'
import type { ClientSession } from 'mongodb'

/** One account to delete at Composio; its id is the key, so recording it twice is one request. */
type Revocation = {
  _id: string
  teamId: string
  userId: string
  /**
   * `migrated_disconnect`: an older Google record whose catalog copy was removed with it.
   * `team_removed`: a team connection's account, removed by an administrator.
   * `account_deleted`: one its administrator authorized, closed when they asked to delete the account.
   * `connection_removed`: a member's own connection, removed by them.
   */
  via:
    DepartureVia | 'migrated_disconnect' | 'team_removed' | 'account_deleted' | 'connection_removed'
  attempts: number
  nextAttemptAt: Date
  createdAt: Date
  /** Set after the last attempt; only an operator puts it back in the queue. */
  failedAt?: Date
  /** The replica working on it; only that one may finish it. */
  leaseId?: string
}

export const MAX_REVOCATION_ATTEMPTS = 12
const LEASE_MS = 5 * 60 * 1000
const MAX_BACKOFF_MS = 6 * 60 * 60 * 1000
const BATCH = 20

export const revocationBackoff = (attempts: number) =>
  Math.min(MAX_BACKOFF_MS, 60_000 * 2 ** (attempts - 1))

export const revocations = () => db().collection<Revocation>('mexerica_composio_revocations')

/** In the caller's transaction, when it has one: the account joins the durable queue once, whoever asks again. */
export async function queueRevocation(
  accountId: string,
  owner: { teamId: string; userId: string },
  via: Revocation['via'],
  session?: ClientSession,
) {
  const now = new Date()

  await revocations().updateOne(
    { _id: accountId },
    {
      $setOnInsert: {
        teamId: owner.teamId,
        userId: owner.userId,
        via,
        attempts: 0,
        nextAttemptAt: now,
        createdAt: now,
      },
    },
    { upsert: true, session },
  )
}

const upstreamStatus = (error: unknown) =>
  error instanceof AppError
    ? (error.details as { upstreamStatus?: number } | undefined)?.upstreamStatus
    : undefined

const due = (now: Date) => ({ failedAt: { $exists: false }, nextAttemptAt: { $lte: now } })

/**
 * Deletes due accounts at Composio, oldest first. Each row is leased when it is taken, with
 * its own lease time and id, so two replicas never work on it together however long the
 * batch before it took; it leaves the queue only once Composio confirms (404 counts as
 * gone), and only by the replica holding the lease. A failure waits longer each time and
 * stops after the last attempt.
 */
export function departureRevoker(deleteAccount: (accountId: string) => Promise<void>) {
  async function processRevocations(accountIds?: string[], limit = BATCH) {
    const rows = await revocations()
      .find({ ...due(new Date()), ...(accountIds ? { _id: { $in: accountIds } } : {}) })
      .sort({ nextAttemptAt: 1 })
      .limit(limit)
      .project<{ _id: string }>({ _id: 1 })
      .toArray()
    let revoked = 0

    for (const row of rows) {
      const leaseId = randomUUID()
      const now = new Date()
      const claimed = await revocations().findOneAndUpdate(
        { _id: row._id, ...due(now) },
        { $set: { nextAttemptAt: new Date(now.getTime() + LEASE_MS), leaseId } },
        { returnDocument: 'after' },
      )

      if (!claimed) continue
      const held = { _id: claimed._id, leaseId }

      try {
        await deleteAccount(claimed._id)
        await revocations().deleteOne(held)
        revoked++
      } catch (error) {
        const attempts = claimed.attempts + 1
        const gaveUp = attempts >= MAX_REVOCATION_ATTEMPTS

        await revocations().updateOne(held, {
          $set: {
            attempts,
            nextAttemptAt: new Date(Date.now() + revocationBackoff(attempts)),
            ...(gaveUp ? { failedAt: new Date() } : {}),
          },
          $unset: { leaseId: '' },
        })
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

/** One part of the departure sweep: a failure is logged with only its part and kind. */
export const sweepStep = (step: 'reconcile' | 'revoke', run: () => Promise<unknown>) =>
  run().then(
    () => true,
    (error: unknown) => {
      logEvent('warn', 'composio.departure.sweep_failed', {
        step,
        errorName: error instanceof Error ? error.name : 'unknown',
      })

      return false
    },
  )
