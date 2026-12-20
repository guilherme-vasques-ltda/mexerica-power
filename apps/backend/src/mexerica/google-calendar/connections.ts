import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { closeAgentGrant } from './agent-auth'
import { eraseFeedsWhere } from './feeds/feeds'
import { revokeGrant } from './google-oauth'
import { openCalendar } from './seal'
import {
  connectionContext,
  googleCalendarConnections,
  googleCalendarPending,
  pendingContext,
  ready,
} from './store'
import { notFound } from './tokens'

import type { GoogleFetch } from './google-http'
import type { GoogleCalendarConnection, GoogleCalendarGrant, GoogleCalendarPending } from './store'

export type ConnectionDeps = { fetch?: GoogleFetch; now?: () => number }

const MAX_REVOKE_ATTEMPTS = 8
const SWEEP_BATCH = 20

export type GoogleCalendarAccountView = {
  id: string
  email: string
  label: string | null
  status: 'active' | 'reconnect'
  agentStatus: 'not_connected' | 'pending' | 'active' | 'closing'
  hiddenCalendarIds: string[]
  createdAt: string
}

export const accountView = (row: GoogleCalendarConnection): GoogleCalendarAccountView => ({
  id: row._id.toHexString(),
  email: row.email,
  label: row.label,
  status: row.status === 'active' ? 'active' : 'reconnect',
  agentStatus: row.agent
    ? row.agent.phase === 'active' || row.agent.phase === 'closing'
      ? row.agent.phase
      : 'pending'
    : 'not_connected',
  hiddenCalendarIds: row.hiddenCalendarIds,
  createdAt: row.createdAt.toISOString(),
})

export function connectionId(raw: string): ObjectId {
  if (!ObjectId.isValid(raw) || new ObjectId(raw).toHexString() !== raw) throw notFound()

  return new ObjectId(raw)
}

export async function discardPending(pending: GoogleCalendarPending, fetchImpl?: GoogleFetch) {
  const removed = await googleCalendarPending().findOneAndDelete({ _id: pending._id })

  if (removed?.grant) {
    try {
      const grant = JSON.parse(
        openCalendar(removed.grant, pendingContext(removed._id, 'grant')),
      ) as GoogleCalendarGrant

      await revokeGrant(grant, fetchImpl)
    } catch {
      // A grant that cannot be opened cannot be revoked either; it expires at Google.
    }
  }
}

/** Abandoned sign-ins: removed, and a grant nobody claimed is revoked at Google. */
export async function sweepAbandoned(deps: ConnectionDeps = {}): Promise<number> {
  await ready()
  const now = new Date(deps.now?.() ?? Date.now())
  const expired = await googleCalendarPending()
    .find({ expiresAt: { $lte: now } })
    .limit(SWEEP_BATCH)
    .toArray()

  for (const pending of expired) await discardPending(pending, deps.fetch)

  return expired.length
}

/**
 * Tries to revoke a closing connection at Google once. Removed when Google confirmed, when the
 * grant is already gone, or when `final` (erasure); otherwise kept for the sweep to try again.
 */
export async function finishClosing(
  closing: GoogleCalendarConnection,
  fetchImpl: GoogleFetch | undefined,
  final: boolean,
): Promise<boolean> {
  const agentRevoked = await closeAgentGrant(closing, { fetch: fetchImpl }, final)
  let manualRevoked = true

  if (closing.grant) {
    try {
      manualRevoked = await revokeGrant(
        JSON.parse(openCalendar(closing.grant, connectionContext(closing))) as GoogleCalendarGrant,
        fetchImpl,
      )
    } catch {
      manualRevoked = false
    }
  }
  const revoked = agentRevoked && manualRevoked
  const attempts = (closing.revoke?.attempts ?? 0) + 1

  if (revoked || final || attempts >= MAX_REVOKE_ATTEMPTS) {
    if (!revoked) logEvent('error', 'google_calendar.revoke_dropped', { attempts })
    await googleCalendarConnections().deleteOne({ _id: closing._id, status: 'closing' })
  } else {
    logEvent('warn', 'google_calendar.revoke_retry', { attempts })
    await googleCalendarConnections().updateOne(
      { _id: closing._id, status: 'closing' },
      {
        $set: { revoke: { attempts, nextAt: new Date(Date.now() + 2 ** attempts * 60_000) } },
        ...(manualRevoked ? { $unset: { grant: '', accessExpiresAt: '' } } : {}),
      },
    )
  }

  return revoked
}

/** Stops the connection at once (every use checks the status), then revokes it at Google. */
export async function closeConnection(
  filter: Record<string, unknown>,
  deps: ConnectionDeps = {},
  final = false,
): Promise<{ found: boolean; revoked: boolean }> {
  const closing = await googleCalendarConnections().findOneAndUpdate(
    { ...filter, status: { $ne: 'closing' } },
    {
      $set: { status: 'closing', updatedAt: new Date() },
      $inc: { generation: 1 },
      $unset: { lease: '' },
    },
    { returnDocument: 'after' },
  )

  if (!closing) return { found: false, revoked: false }

  return { found: true, revoked: await finishClosing(closing, deps.fetch, final) }
}

/** Revocations Google did not confirm yet, tried again with a growing wait. */
export async function retryRevocations(deps: ConnectionDeps = {}): Promise<number> {
  await ready()
  const due = await googleCalendarConnections()
    .find({ status: 'closing', 'revoke.nextAt': { $lte: new Date(deps.now?.() ?? Date.now()) } })
    .limit(SWEEP_BATCH)
    .toArray()

  for (const row of due) await finishClosing(row, deps.fetch, false)

  return due.length
}

export async function listAccounts(input: { teamId: string; userId: string; membership: number }) {
  await ready()

  return (
    await googleCalendarConnections()
      .find({ ...input, status: { $ne: 'closing' } })
      .sort({ createdAt: 1 })
      .toArray()
  ).map(accountView)
}

export async function updateAccount(
  input: { teamId: string; userId: string; id: string },
  change: { label?: string | null; hiddenCalendarIds?: string[] },
): Promise<GoogleCalendarAccountView> {
  const set: Record<string, unknown> = { updatedAt: new Date() }

  if (change.label !== undefined) set.label = change.label?.trim() || null
  if (change.hiddenCalendarIds !== undefined) {
    set.hiddenCalendarIds = [...new Set(change.hiddenCalendarIds)]
  }
  const updated = await googleCalendarConnections().findOneAndUpdate(
    {
      _id: connectionId(input.id),
      teamId: input.teamId,
      userId: input.userId,
      status: { $ne: 'closing' },
    },
    { $set: set },
    { returnDocument: 'after' },
  )

  if (!updated) throw notFound()

  return accountView(updated)
}

export async function disconnectAccount(
  input: { teamId: string; userId: string; id: string },
  deps: ConnectionDeps = {},
): Promise<{ revoked: boolean }> {
  await ready()
  const closed = await closeConnection(
    { _id: connectionId(input.id), teamId: input.teamId, userId: input.userId },
    deps,
  )

  if (!closed.found) throw notFound()

  return { revoked: closed.revoked }
}

/** Every connection, sign-in and linked calendar matched: revoked where possible, then removed. */
export async function eraseWhere(
  filter: { teamId?: string; userId?: string; membership?: { $ne: number } },
  deps: ConnectionDeps = {},
): Promise<void> {
  if (!filter.teamId && !filter.userId) throw new AppError(500, 'internal', 'Unscoped erase')
  await ready()
  for (const pending of await googleCalendarPending().find(filter).toArray())
    await discardPending(pending, deps.fetch)
  for (const row of await googleCalendarConnections()
    .find({ ...filter, status: { $ne: 'closing' } })
    .toArray())
    await closeConnection({ _id: row._id }, deps, true)
  for (const row of await googleCalendarConnections()
    .find({ ...filter, status: 'closing' })
    .toArray())
    await finishClosing(row, deps.fetch, true)
  await eraseFeedsWhere(filter)
}
