// Signing out the other devices also signs out every connected app. The time it happened is kept on
// the account, so an app whose approval was already under way is refused when it connects.
import { ObjectId } from 'mongodb'

import { users } from '@/lib/identity/shared'
import { mcpConnections } from '@/lib/oauth/connections'

export async function markAppsSignedOut(userId: string): Promise<void> {
  await users().updateOne({ _id: new ObjectId(userId) }, { $set: { appsSignedOutAt: new Date() } })
}

/**
 * Whether the person signed every app out since `approvedAt`. Ask after opening the connection: a
 * sign-out that missed it had already left its time. Ends the connection if this request, begun at
 * `startedAt`, is what opened it.
 */
export async function signedOutMeanwhile(opened: {
  userId: string
  clientId: string
  grantId: string
  approvedAt: Date
  startedAt: Date
}): Promise<boolean> {
  const { userId, clientId, grantId, approvedAt, startedAt } = opened
  const account = await users().findOne(
    { _id: new ObjectId(userId) },
    { projection: { appsSignedOutAt: 1 } },
  )

  if (!account?.appsSignedOutAt || account.appsSignedOutAt < approvedAt) return false
  const now = new Date()

  await mcpConnections().updateOne(
    { userId, clientId, grantId, connectedAt: { $gte: startedAt } },
    { $set: { endedAt: now, lastEndedAt: now } },
  )

  return true
}
