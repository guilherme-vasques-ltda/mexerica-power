import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { OfficialMcpOAuthError, refreshGrant, revokeGrant } from './oauth'
import { officialMcpProvider } from './providers'
import { openOfficial, sealOfficial } from './seal'
import { connectionContext, officialMcpConnections } from './store'

import type { OAuthFetch } from './oauth'
import type { OfficialMcpConnection, OfficialMcpGrant } from './store'

const SKEW_MS = 60_000
/** Longer than the refresh request's own timeout, so a live refresh keeps its lease. */
const LEASE_MS = 30_000
const WAIT_STEP_MS = 250
const WAIT_TOTAL_MS = 5_000

export type TokenDeps = {
  fetch?: OAuthFetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

const reconnect = () =>
  new AppError(409, 'official_mcp_reconnect', 'Sign in again to keep using this connection')

const busy = () =>
  new AppError(503, 'official_mcp_busy', 'The connection is being renewed; try again shortly')

const fresh = (grant: OfficialMcpGrant, now: number) =>
  grant.expiresAt === null || grant.expiresAt - SKEW_MS > now

const grantOf = (connection: OfficialMcpConnection) => {
  if (!connection.grant) throw reconnect()

  return JSON.parse(
    openOfficial(connection.grant, connectionContext(connection)),
  ) as OfficialMcpGrant
}

/** Makes the connection unusable and drops the grant, unless something newer was written. */
async function markReconnect(connection: OfficialMcpConnection, generation: number) {
  await officialMcpConnections().updateOne(
    { _id: connection._id, generation, status: 'active' },
    {
      $set: { status: 'reconnect', updatedAt: new Date() },
      $inc: { generation: 1 },
      $unset: { grant: '', accessExpiresAt: '', lease: '' },
    },
  )
}

/**
 * The bearer for one call, renewed on the server shortly before it expires. One renewal at a time
 * per connection (a lease), and its result is kept only if the connection is still active on the
 * same generation and lease: a disconnect, a reconnection or a late answer can never restore
 * access. A renewal whose outcome is unknown is not repeated, since a rotating refresh token may
 * already be spent; the connection asks to sign in again instead.
 */
export async function accessTokenFor(
  connectionId: OfficialMcpConnection['_id'],
  deps: TokenDeps = {},
): Promise<string> {
  const now = () => deps.now?.() ?? Date.now()
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)))
  const waitUntil = now() + WAIT_TOTAL_MS

  for (;;) {
    const connection = await officialMcpConnections().findOne({ _id: connectionId })

    if (!connection || connection.status === 'closing') {
      throw new AppError(404, 'official_mcp_not_found', 'Connection not found')
    }
    if (connection.status !== 'active') throw reconnect()
    const grant = grantOf(connection)

    if (fresh(grant, now())) return grant.accessToken
    const lease = { id: randomUUID(), until: new Date(now() + LEASE_MS) }
    const leased = await officialMcpConnections().updateOne(
      {
        _id: connection._id,
        status: 'active',
        generation: connection.generation,
        $or: [{ lease: { $exists: false } }, { 'lease.until': { $lte: new Date(now()) } }],
      },
      { $set: { lease } },
    )

    if (leased.modifiedCount === 0) {
      if (now() >= waitUntil) throw busy()
      await sleep(WAIT_STEP_MS)
      continue
    }
    const provider = officialMcpProvider(connection.provider)

    if (!provider) throw reconnect()
    let next: OfficialMcpGrant

    try {
      next = await refreshGrant(
        provider,
        { clientId: connection.clientId, grant },
        deps.fetch,
        now(),
      )
    } catch (error) {
      if (
        error instanceof OfficialMcpOAuthError &&
        error.kind !== 'invalid_grant' &&
        error.kind !== 'ambiguous'
      ) {
        await officialMcpConnections().updateOne(
          { _id: connection._id, 'lease.id': lease.id },
          { $unset: { lease: '' } },
        )
        throw busy()
      }
      await markReconnect(connection, connection.generation)
      throw reconnect()
    }
    const written = await officialMcpConnections().updateOne(
      {
        _id: connection._id,
        status: 'active',
        generation: connection.generation,
        'lease.id': lease.id,
      },
      {
        $set: {
          grant: sealOfficial(JSON.stringify(next), connectionContext(connection)),
          accessExpiresAt: next.expiresAt === null ? null : new Date(next.expiresAt),
          scopes: next.scopes,
          updatedAt: new Date(now()),
        },
        $inc: { generation: 1 },
        $unset: { lease: '' },
      },
    )

    if (written.modifiedCount === 0) {
      await revokeGrant(provider, { clientId: connection.clientId, grant: next }, deps.fetch).catch(
        () => false,
      )
      throw new AppError(404, 'official_mcp_not_found', 'Connection not found')
    }

    return next.accessToken
  }
}
