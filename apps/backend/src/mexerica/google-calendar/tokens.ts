import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { calendarClient } from './availability'
import { GoogleCalendarError } from './google-http'
import { refreshTokens } from './google-oauth'
import { openCalendar, sealCalendar } from './seal'
import { connectionContext, googleCalendarConnections } from './store'

import type { GoogleFetch } from './google-http'
import type { GoogleCalendarConnection, GoogleCalendarGrant } from './store'

const SKEW_MS = 60_000
/** Longer than the refresh request's own timeout, so a live refresh keeps its lease. */
const LEASE_MS = 30_000
const WAIT_STEP_MS = 250
const WAIT_TOTAL_MS = 5_000

export type TokenDeps = {
  fetch?: GoogleFetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

export const reconnect = () =>
  new AppError(409, 'google_calendar_reconnect', 'Connect this calendar again to keep using it')

export const notFound = () =>
  new AppError(404, 'google_calendar_not_found', 'Calendar connection not found')

export const busy = () =>
  new AppError(503, 'google_calendar_busy', 'The connection is being renewed; try again shortly')

export const grantOf = (connection: GoogleCalendarConnection): GoogleCalendarGrant => {
  if (!connection.grant) throw reconnect()

  return JSON.parse(
    openCalendar(connection.grant, connectionContext(connection)),
  ) as GoogleCalendarGrant
}

/** Makes the connection unusable and drops the grant, unless something newer was written. */
export async function markReconnect(connection: GoogleCalendarConnection, generation: number) {
  await googleCalendarConnections().updateOne(
    { _id: connection._id, generation, status: 'active' },
    {
      $set: { status: 'reconnect', updatedAt: new Date() },
      $inc: { generation: 1 },
      $unset: { grant: '', accessExpiresAt: '', lease: '' },
    },
  )
}

/**
 * The bearer for one call, renewed on the server shortly before it expires; it never leaves the
 * server. One renewal at a time per connection, kept only if the connection is still active on
 * the same generation and lease, so a disconnect or a late answer can never restore access.
 */
export async function accessTokenFor(
  connectionId: GoogleCalendarConnection['_id'],
  deps: TokenDeps = {},
): Promise<string> {
  const now = () => deps.now?.() ?? Date.now()
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)))
  const waitUntil = now() + WAIT_TOTAL_MS

  for (;;) {
    const connection = await googleCalendarConnections().findOne({ _id: connectionId })

    if (!connection || connection.status === 'closing') throw notFound()
    if (connection.status !== 'active') throw reconnect()
    const grant = grantOf(connection)

    if (grant.expiresAt === null || grant.expiresAt - SKEW_MS > now()) return grant.accessToken
    if (!grant.refreshToken) {
      await markReconnect(connection, connection.generation)
      throw reconnect()
    }
    const lease = { id: randomUUID(), until: new Date(now() + LEASE_MS) }
    const leased = await googleCalendarConnections().updateOne(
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
    let next: GoogleCalendarGrant

    try {
      const tokens = await refreshTokens(calendarClient(), grant.refreshToken, deps.fetch, now())

      next = {
        ...grant,
        accessToken: tokens.accessToken,
        // Google keeps the refresh token unless it sends a new one.
        refreshToken: tokens.refreshToken ?? grant.refreshToken,
        expiresAt: tokens.expiresAt,
        scopes: tokens.scopes.length ? tokens.scopes : grant.scopes,
      }
    } catch (error) {
      if (
        error instanceof GoogleCalendarError &&
        (error.reason === 'invalid_grant' || error.status === 401)
      ) {
        await markReconnect(connection, connection.generation)
        throw reconnect()
      }
      await googleCalendarConnections().updateOne(
        { _id: connection._id, 'lease.id': lease.id },
        { $unset: { lease: '' } },
      )
      throw busy()
    }
    const written = await googleCalendarConnections().updateOne(
      {
        _id: connection._id,
        status: 'active',
        generation: connection.generation,
        'lease.id': lease.id,
      },
      {
        $set: {
          grant: sealCalendar(JSON.stringify(next), connectionContext(connection)),
          accessExpiresAt: next.expiresAt === null ? null : new Date(next.expiresAt),
          scopes: next.scopes,
          updatedAt: new Date(now()),
        },
        $inc: { generation: 1 },
        $unset: { lease: '' },
      },
    )

    if (written.modifiedCount === 0) throw notFound()

    return next.accessToken
  }
}
