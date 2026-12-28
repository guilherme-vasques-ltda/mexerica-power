import { openGrant, revokeSealed } from './grants'
import { officialMcpProvider } from './providers'
import { sealOfficial } from './seal'
import { connectionContext, officialMcpConnections } from './store'

import type { FlowDeps } from './grants'
import type { OfficialMcpConnection, OfficialMcpGrant, OfficialMcpPending } from './store'

/**
 * A new sign-in to the very account a connection already holds: the connection stays, with its
 * Bots and their rules, and only its grant changes. Null when the provider does not prove it is the
 * same account, when the person entered the team again since, or when the new grant reaches further
 * than the one the Bots were allowed on.
 */
export async function renewSameAccount(
  held: OfficialMcpConnection,
  pending: Pick<OfficialMcpPending, 'clientId' | 'membership'>,
  grant: OfficialMcpGrant,
  now: Date,
  deps: FlowDeps,
): Promise<OfficialMcpConnection | null> {
  if (!grant.account || !grant.scopes.every((scope) => held.scopes.includes(scope))) return null
  const renewed = {
    status: 'active' as const,
    clientId: pending.clientId,
    scopes: grant.scopes,
    grant: sealOfficial(JSON.stringify(grant), connectionContext(held)),
    accessExpiresAt: grant.expiresAt === null ? null : new Date(grant.expiresAt),
    updatedAt: now,
  }
  const before = await officialMcpConnections().findOneAndUpdate(
    {
      _id: held._id,
      account: grant.account,
      membership: pending.membership,
      status: { $in: ['active', 'reconnect'] },
    },
    { $set: renewed, $inc: { generation: 1 }, $unset: { lease: '' } },
    { returnDocument: 'before' },
  )

  if (!before) return null
  const provider = officialMcpProvider(before.provider)
  const old = before.grant

  if (provider && old && provider.id !== 'googlesheets') {
    await revokeSealed(
      provider,
      before.clientId,
      () => openGrant(old, connectionContext(before)),
      deps.fetch,
    )
  }

  return { ...before, ...renewed }
}
