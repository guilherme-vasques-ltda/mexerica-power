import { composioConnections, pendingConnections } from './composio-connections'

import type { PendingConnection } from './composio-connections'
import type { Filter } from 'mongodb'

const CLAIM_GRACE_MS = 5 * 60 * 1000
const OPEN_GRACE_MS = 30 * 60 * 1000
const MAX_BACKOFF_MS = 6 * 60 * 60 * 1000

const backoff = (attempts: number) => Math.min(MAX_BACKOFF_MS, 60_000 * 2 ** attempts)

/**
 * Revocations at Composio that only disappear here once Composio confirms them, so an
 * outage never leaves an authorized account without a reference to retry.
 */
export function composioRevoker(deleteAccount: (accountId: string) => Promise<void>) {
  /** Tries again later, with a growing wait, so one failing account never blocks the rest. */
  async function later(row: Pick<PendingConnection, '_id' | 'attempts'>) {
    const attempts = (row.attempts ?? 0) + 1

    await pendingConnections().updateOne(
      { _id: row._id },
      {
        $set: { attempts, nextAttemptAt: new Date(Date.now() + backoff(attempts)) },
        $unset: { processing: '' },
      },
    )
  }

  /** The attempts that are due: expired, not being finished, and not waiting to retry. */
  async function revokePending(filter: Filter<PendingConnection>, limit = 0) {
    const now = Date.now()
    const rows = await pendingConnections()
      .find({
        ...filter,
        $and: [
          {
            $or: [
              { processing: { $ne: true }, expiresAt: { $lte: new Date(now) } },
              { processing: true, expiresAt: { $lte: new Date(now - CLAIM_GRACE_MS) } },
            ],
          },
          {
            $or: [
              { nextAttemptAt: { $exists: false } },
              { nextAttemptAt: { $lte: new Date(now) } },
            ],
          },
        ],
      })
      .sort({ nextAttemptAt: 1, expiresAt: 1 })
      .limit(limit)
      .toArray()

    for (const row of rows) {
      if (!row.composioAccountId) {
        if ((row.openedAt?.getTime() ?? 0) < now - OPEN_GRACE_MS) {
          await pendingConnections().deleteOne({ _id: row._id, composioAccountId: '' })
        }
        continue
      }
      if (await composioConnections().findOne({ composioAccountId: row.composioAccountId })) {
        await pendingConnections().deleteOne({ _id: row._id })
        continue
      }
      try {
        await deleteAccount(row.composioAccountId)
        await pendingConnections().deleteOne({ _id: row._id })
      } catch {
        await later(row)
      }
    }
  }

  /** An attempt that will not become a connection: revoked now, or kept to retry. */
  async function retire(pending: PendingConnection) {
    try {
      await deleteAccount(pending.composioAccountId)
      await pendingConnections().deleteOne({ _id: pending._id })
    } catch {
      await pendingConnections().updateOne(
        { _id: pending._id },
        { $set: { expiresAt: new Date(0) } },
      )
      await later(pending)
    }
  }

  return { revokePending, retire }
}
