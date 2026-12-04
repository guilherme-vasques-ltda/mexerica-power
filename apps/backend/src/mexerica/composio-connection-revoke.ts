import { pendingConnections } from './composio-connections'

import type { PendingConnection } from './composio-connections'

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
        if (row.composioAccountId) await deleteAccount(row.composioAccountId)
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

  return { revokePending, revokeLater }
}
