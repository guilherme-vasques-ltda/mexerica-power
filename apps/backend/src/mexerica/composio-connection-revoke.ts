import { composioConnections, pendingConnections } from './composio-connections'

import type { ComposioConnection, PendingConnection } from './composio-connections'
import type { ObjectId } from 'mongodb'

/**
 * Revocations at Composio that only disappear here once Composio confirms them, so an
 * outage never leaves an authorized account without a reference to retry.
 */
export function composioRevoker(deleteAccount: (accountId: string) => Promise<void>) {
  async function revokePending(filter: Record<string, unknown>, limit = 0) {
    const rows = await pendingConnections()
      .find(filter, { projection: { composioAccountId: 1 } })
      .sort({ expiresAt: 1 })
      .limit(limit)
      .toArray()

    for (const row of rows) {
      try {
        await deleteAccount(row.composioAccountId)
        await pendingConnections().deleteOne({ _id: row._id })
      } catch {
        // Kept until Composio confirms; the next sweep tries again.
      }
    }
  }

  /** Revokes an account no record holds; when Composio fails, a sweep retries it later. */
  async function revokeLater(pending: PendingConnection) {
    try {
      await deleteAccount(pending.composioAccountId)
    } catch {
      const { codeHash: _, ...rest } = pending

      await pendingConnections().replaceOne(
        { _id: pending._id },
        { ...rest, expiresAt: new Date() },
        { upsert: true },
      )
    }
  }

  /** The record a reconnection replaced goes only once Composio revoked its account. */
  async function retireReplaced(claimed: ComposioConnection, by: ObjectId, now: Date) {
    try {
      await deleteAccount(claimed.composioAccountId)
      await composioConnections().deleteOne({ _id: claimed._id, replacedBy: by })
    } catch {
      await composioConnections().updateOne(
        { _id: claimed._id, replacedBy: by },
        { $set: { status: 'needs_reconnect', updatedAt: now }, $unset: { replacedBy: '' } },
      )
    }
  }

  return { revokePending, revokeLater, retireReplaced }
}
