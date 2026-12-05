import { markMemberRemoved } from './composio-connection-slots'
import { composioConnections, composioUserIdFor, pendingConnections } from './composio-connections'
import { findPersonalKeyAttemptAccount, permitsAttemptRevocation } from './composio-personal-key'

import type { PendingConnection, Request } from './composio-connections'
import type { Filter } from 'mongodb'

const CLAIM_GRACE_MS = 5 * 60 * 1000
const OPEN_GRACE_MS = 30 * 60 * 1000
const MAX_BACKOFF_MS = 6 * 60 * 60 * 1000

const backoff = (attempts: number) => Math.min(MAX_BACKOFF_MS, 60_000 * 2 ** attempts)

const attemptClaim = (pending: PendingConnection): Filter<PendingConnection> => ({
  _id: pending._id,
  composioAccountId: pending.composioAccountId,
  revokingAt: pending.revokingAt ?? { $exists: false },
})

/**
 * Revocations at Composio that only disappear here once Composio confirms them, so an
 * outage never leaves an authorized account without a reference to retry.
 */
export function composioRevoker(
  deleteAccount: (accountId: string) => Promise<void>,
  request: Request,
) {
  /** Tries again later, with a growing wait, so one failing account never blocks the rest. */
  async function later(row: PendingConnection) {
    const attempts = (row.attempts ?? 0) + 1

    await pendingConnections().updateOne(attemptClaim(row), {
      $set: {
        attempts,
        expiresAt: new Date(0),
        nextAttemptAt: new Date(Date.now() + backoff(attempts)),
      },
      $unset: { processing: '', revokingAt: '' },
    })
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
      // Claimed before the DELETE: a completion can no longer adopt it from here on.
      const claimed = await pendingConnections().findOneAndUpdate(
        {
          _id: row._id,
          $or: [
            { revokingAt: { $exists: false } },
            { revokingAt: { $lte: new Date(now - CLAIM_GRACE_MS) } },
          ],
        },
        { $set: { revokingAt: new Date() } },
        { returnDocument: 'after' },
      )

      if (!claimed) continue
      if (!claimed.composioAccountId) {
        if (claimed.personalKey || claimed.projectCandidate) {
          await reconcileMissingAccount(claimed)
        } else if ((row.openedAt?.getTime() ?? 0) < now - OPEN_GRACE_MS) {
          await pendingConnections().deleteOne(attemptClaim(claimed))
        } else {
          await pendingConnections().updateOne(attemptClaim(claimed), {
            $unset: { revokingAt: '' },
          })
        }
        continue
      }
      await retire(claimed)
    }
  }

  async function reconcileMissingAccount(pending: PendingConnection) {
    const id = await findPersonalKeyAttemptAccount(
      request,
      pending,
      composioUserIdFor(pending.teamId, pending.userId),
    ).catch(() => {})

    if (!id) {
      await later(pending)

      return
    }
    const claimed = await pendingConnections().findOneAndUpdate(
      attemptClaim(pending),
      { $set: { composioAccountId: id } },
      { returnDocument: 'after' },
    )

    if (claimed) await retire(claimed)
  }

  /** An attempt that will not become a connection: revoked now, or kept to retry. */
  async function retire(pending: PendingConnection) {
    if (!pending.revokingAt) {
      const claimed = await pendingConnections().findOneAndUpdate(
        {
          _id: pending._id,
          composioAccountId: pending.composioAccountId,
          revokingAt: { $exists: false },
        },
        { $set: { revokingAt: new Date() } },
        { returnDocument: 'after' },
      )

      if (!claimed) return
      pending = claimed
    }
    try {
      if (
        !(await composioConnections().findOne({ composioAccountId: pending.composioAccountId }))
      ) {
        const verified = await permitsAttemptRevocation(
          request,
          pending,
          composioUserIdFor(pending.teamId, pending.userId),
        )

        if (verified === false) {
          await later(pending)

          return
        }
        if (
          verified === true &&
          !(await composioConnections().findOne({ composioAccountId: pending.composioAccountId }))
        ) {
          const refreshed = await pendingConnections().findOneAndUpdate(
            attemptClaim(pending),
            { $set: { revokingAt: new Date() } },
            { returnDocument: 'after' },
          )

          if (!refreshed) return
          pending = refreshed
          await deleteAccount(refreshed.composioAccountId)
        }
      }
      await pendingConnections().deleteOne(attemptClaim(pending))
    } catch {
      await later(pending)
    }
  }

  // A removal only marks slots without an account, so a late account is revoked here,
  // and a slot that is gone is written back first so a failed revoke can be retried.
  async function recordAccount(reserved: PendingConnection, accountId: string) {
    let slot: PendingConnection | null = await pendingConnections().findOneAndUpdate(
      { _id: reserved._id },
      { $set: { composioAccountId: accountId } },
      { returnDocument: 'after' },
    )

    if (!slot) {
      slot = { ...reserved, composioAccountId: accountId, cancelled: true, expiresAt: new Date(0) }
      await pendingConnections().insertOne(slot)
    }
    if (slot.cancelled) {
      await retire(slot)

      return null
    }

    return slot
  }

  async function removeAll(userId: string) {
    // The user is marked first, so no request still in flight takes a slot or adopts
    // one; then attempts are stopped, and a late account is revoked by its start.
    await markMemberRemoved(userId)
    await removeWhere({ userId })
    // The team connections they authorized go too, and no team still lists them.
    const id = userId.trim().toLowerCase()

    for (const row of await composioConnections()
      .find({ authorizedBy: id }, { projection: { composioAccountId: 1 } })
      .toArray()) {
      await deleteAccount(row.composioAccountId)
      await composioConnections().deleteOne({
        _id: row._id,
        authorizedBy: id,
        composioAccountId: row.composioAccountId,
      })
    }
    for (const row of await composioConnections()
      .find({ memberAllowList: id }, { projection: { _id: 1 } })
      .toArray()) {
      await composioConnections().updateOne({ _id: row._id }, { $pull: { memberAllowList: id } })
    }
  }

  /** Every connection made in a team, when the deleted team's data is erased. */
  async function removeTeam(teamId: string) {
    await removeWhere({ teamId })
  }

  async function removeWhere(filter: { userId: string } | { teamId: string }) {
    for (const row of await pendingConnections()
      .find(filter, { projection: { _id: 1 } })
      .toArray()) {
      await pendingConnections().updateOne(
        { _id: row._id },
        { $set: { cancelled: true, expiresAt: new Date(0) } },
      )
    }
    const rows = await composioConnections()
      .find(filter, { projection: { composioAccountId: 1 } })
      .toArray()

    for (const row of rows) {
      await deleteAccount(row.composioAccountId)
      // Only the row as it was read: one that got another account meanwhile keeps it.
      await composioConnections().deleteOne({
        _id: row._id,
        ...filter,
        composioAccountId: row.composioAccountId,
      })
    }
    await revokePending(filter)
  }

  return { revokePending, retire, recordAccount, removeAll, removeTeam }
}
