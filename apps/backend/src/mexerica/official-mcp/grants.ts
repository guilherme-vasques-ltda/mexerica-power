import { OfficialMcpOAuthError, revokeGrant } from './oauth'
import { officialMcpProvider } from './providers'
import { openOfficial } from './seal'
import {
  connectionContext,
  officialMcpConnections,
  officialMcpPending,
  pendingContext,
  ready,
} from './store'

import type { OAuthFetch } from './oauth'
import type { OfficialMcpProvider, OfficialMcpProviderId } from './providers'
import type { OfficialMcpConnection, OfficialMcpGrant, OfficialMcpPending } from './store'

const SWEEP_BATCH = 20

export type CallbackResult = { state: string; code: string; provider: string } | { error: string }

export type FlowDeps = { fetch?: OAuthFetch; now?: () => number }

export const openGrant = (envelope: Parameters<typeof openOfficial>[0], context: string) =>
  JSON.parse(openOfficial(envelope, context)) as OfficialMcpGrant

/** Revokes a sealed grant at the provider, best effort; never throws. */
export async function revokeSealed(
  provider: OfficialMcpProvider,
  clientId: string,
  open: () => OfficialMcpGrant,
  fetchImpl?: OAuthFetch,
): Promise<boolean> {
  try {
    return await revokeGrant(provider, { clientId, grant: open() }, fetchImpl)
  } catch {
    return false
  }
}

/** Revokes the grant an `overreach` refused, best effort; any other failure left none to revoke. */
export async function revokeRefused(
  provider: OfficialMcpProvider,
  clientId: string,
  error: unknown,
  fetchImpl?: OAuthFetch,
): Promise<void> {
  if (error instanceof OfficialMcpOAuthError && error.refused)
    await revokeGrant(provider, { clientId, grant: error.refused }, fetchImpl)
}

export async function discardPending(pending: OfficialMcpPending, fetchImpl?: OAuthFetch) {
  const removed = await officialMcpPending().findOneAndDelete({ _id: pending._id })
  const provider = officialMcpProvider(pending.provider)

  if (removed?.grant && provider) {
    const grant = removed.grant

    await revokeSealed(
      provider,
      removed.clientId,
      () => openGrant(grant, pendingContext(removed._id, 'grant')),
      fetchImpl,
    )
  }
}

/** Abandoned sign-ins: removed, and a grant nobody claimed is revoked at the provider. */
export async function sweepAbandoned(deps: FlowDeps = {}): Promise<number> {
  await ready()
  const now = new Date(deps.now?.() ?? Date.now())
  const expired = await officialMcpPending()
    .find({ expiresAt: { $lte: now } })
    .limit(SWEEP_BATCH)
    .toArray()

  for (const pending of expired) await discardPending(pending, deps.fetch)

  return expired.length
}

export type OfficialMcpConnectionView = {
  id: string
  name: string
  provider: OfficialMcpProviderId
  status: OfficialMcpConnection['status']
  scopes: string[]
  botIds: string[]
  createdAt: string
  updatedAt: string
}

export const connectionView = (connection: OfficialMcpConnection): OfficialMcpConnectionView => ({
  id: connection._id.toHexString(),
  name: connection.name ?? officialMcpProvider(connection.provider)?.name ?? connection.provider,
  provider: connection.provider,
  status: connection.status,
  scopes: connection.scopes,
  botIds: connection.botIds,
  createdAt: connection.createdAt.toISOString(),
  updatedAt: connection.updatedAt.toISOString(),
})

export async function closeConnection(
  filter: Record<string, unknown>,
  fetchImpl?: OAuthFetch,
): Promise<{ found: boolean; revoked: boolean }> {
  const closing = await officialMcpConnections().findOneAndUpdate(
    filter,
    {
      $set: { status: 'closing', updatedAt: new Date() },
      $inc: { generation: 1 },
      $unset: { lease: '' },
    },
    { returnDocument: 'after' },
  )

  if (!closing) return { found: false, revoked: false }
  const provider = officialMcpProvider(closing.provider)
  const grant = closing.grant
  const revoked =
    provider && grant
      ? await revokeSealed(
          provider,
          closing.clientId,
          () => openGrant(grant, connectionContext(closing)),
          fetchImpl,
        )
      : false

  await officialMcpConnections().deleteOne({ _id: closing._id })

  return { found: true, revoked }
}
