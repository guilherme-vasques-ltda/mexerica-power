import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { openCalendar, sealCalendar } from '../google-calendar/seal'

import { TodoistError } from './http'
import { refreshTokens } from './oauth'
import { connectionContext, todoistConnections } from './store'

import type { TodoistFetch } from './http'
import type { TodoistConnection, TodoistGrant } from './store'

export type TodoistDeps = {
  fetch?: TodoistFetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

const SKEW_MS = 60_000
/** Longer than a refresh and its one repeat, so a live refresh keeps its lease. */
const LEASE_MS = 45_000
const WAIT_STEP_MS = 250
const WAIT_TOTAL_MS = 5_000

export const reconnect = () =>
  new AppError(409, 'todoist_reconnect', 'Todoist ended this authorization; connect it again')

export const notConnected = () =>
  new AppError(404, 'todoist_not_connected', 'Todoist is not connected here')

const busy = () =>
  new AppError(503, 'todoist_busy', 'The connection is being renewed; try again shortly')

export function grantOf(row: TodoistConnection): TodoistGrant {
  if (!row.grant) throw reconnect()

  return JSON.parse(openCalendar(row.grant, connectionContext(row))) as TodoistGrant
}

/** Makes the connection unusable and drops its tokens, unless something newer was written. */
export async function markReconnect(row: Pick<TodoistConnection, '_id' | 'generation'>) {
  await todoistConnections().updateOne(
    { _id: row._id, generation: row.generation, status: 'active' },
    {
      $set: { status: 'reconnect', updatedAt: new Date() },
      $inc: { generation: 1 },
      $unset: { grant: '', lease: '' },
    },
  )
}

/** Todoist said the authorization, or this server's registration, is over; anything else may pass. */
export const ended = (error: unknown) =>
  error instanceof TodoistError &&
  [400, 401].includes(error.status) &&
  ['invalid_grant', 'invalid_client'].includes(error.reason)

/**
 * The bearer for one call, renewed here shortly before it expires or when Todoist `refused` it.
 * One renewal at a time per connection, kept only if the connection is still active on the same
 * generation and lease, so a disconnect or a late answer can never restore access.
 */
async function accessToken(
  id: TodoistConnection['_id'],
  deps: TodoistDeps,
  refused?: string,
): Promise<string> {
  const now = () => deps.now?.() ?? Date.now()
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)))
  const waitUntil = now() + WAIT_TOTAL_MS

  for (;;) {
    const row = await todoistConnections().findOne({ _id: id })

    if (!row) throw notConnected()
    if (row.status !== 'active') throw reconnect()
    const grant = grantOf(row)
    const fresh = grant.expiresAt === null || grant.expiresAt - SKEW_MS > now()

    if (fresh && grant.accessToken !== refused) return grant.accessToken
    if (!grant.refreshToken) {
      await markReconnect(row)
      throw reconnect()
    }
    const lease = { id: randomUUID(), until: new Date(now() + LEASE_MS) }
    const leased = await todoistConnections().updateOne(
      {
        _id: id,
        status: 'active',
        generation: row.generation,
        $or: [{ lease: { $exists: false } }, { 'lease.until': { $lte: new Date(now()) } }],
      },
      { $set: { lease } },
    )

    if (leased.modifiedCount === 0) {
      if (now() >= waitUntil) throw busy()
      await sleep(WAIT_STEP_MS)
      continue
    }
    const held = { _id: id, status: 'active' as const, generation: row.generation }
    let next: TodoistGrant

    try {
      const tokens = await refreshTokens(grant.client, grant.refreshToken, deps.fetch, now())

      // The used refresh token is spent even when no new one came: keeping it would end the
      // authorization on its next use, while without it the person is simply asked to reconnect.
      next = {
        ...tokens,
        client: grant.client,
        scopes: tokens.scopes.length ? tokens.scopes : grant.scopes,
      }
    } catch (error) {
      if (ended(error)) {
        await markReconnect(row)
        throw reconnect()
      }
      await todoistConnections().updateOne(
        { ...held, 'lease.id': lease.id },
        { $unset: { lease: '' } },
      )
      throw busy()
    }
    const written = await todoistConnections().updateOne(
      { ...held, 'lease.id': lease.id },
      {
        $set: {
          grant: sealCalendar(JSON.stringify(next), connectionContext(row)),
          scopes: next.scopes,
          updatedAt: new Date(now()),
        },
        $inc: { generation: 1 },
        $unset: { lease: '' },
      },
    )

    if (written.modifiedCount === 0) throw notConnected()

    return next.accessToken
  }
}

/** Todoist's answer as an error the app and the Bot can act on. */
export function todoistFailure(error: unknown): AppError {
  if (error instanceof AppError) return error
  const status = error instanceof TodoistError ? error.status : 0

  if (status === 404) return new AppError(404, 'todoist_item_not_found', 'Not found in Todoist')
  if (status === 403) return new AppError(403, 'todoist_forbidden', 'Todoist does not allow this')
  if (status === 429) {
    return new AppError(429, 'todoist_rate_limited', 'Todoist asked to slow down; try later')
  }
  if (status === 400) return new AppError(400, 'todoist_invalid', 'Todoist refused these details')

  return new AppError(502, 'todoist_failed', 'Todoist did not answer')
}

/**
 * Runs one piece of work with the connection's token. A refused token is renewed once; refused
 * again, the person ended the authorization in Todoist and has to connect again.
 */
export async function withToken<T>(
  row: Pick<TodoistConnection, '_id'>,
  deps: TodoistDeps,
  work: (token: string) => Promise<T>,
): Promise<T> {
  const refusedToken = (error: unknown) => error instanceof TodoistError && error.status === 401
  const token = await accessToken(row._id, deps)

  try {
    return await work(token)
  } catch (error) {
    if (!refusedToken(error)) throw todoistFailure(error)
  }
  const renewed = await accessToken(row._id, deps, token)

  try {
    return await work(renewed)
  } catch (error) {
    if (!refusedToken(error)) throw todoistFailure(error)
    const current = await todoistConnections().findOne({ _id: row._id })

    if (current) await markReconnect(current)
    throw reconnect()
  }
}
