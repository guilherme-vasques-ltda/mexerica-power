import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { openCalendar } from '../google-calendar/seal'

import { providerOf } from './providers'
import { inboxReplies } from './reply-store'
import { inboxAccounts, inboxMarks, inboxPending, pendingContext, ready } from './store'
import { grantOf } from './tokens'

import type { InboxAccountRow, InboxPendingRow, Owner } from './store'
import type { InboxDeps, InboxGrant, InboxIdentity, InboxSource } from './types'

export const accountNotFound = () =>
  new AppError(404, 'personal_inbox_not_found', 'Not found in your Inbox')

/** The person's account with this id; anyone else's is not found. */
export async function ownedAccount(owner: Owner, accountId: string): Promise<InboxAccountRow> {
  await ready()
  const row = ObjectId.isValid(accountId)
    ? await inboxAccounts().findOne({ ...owner, _id: new ObjectId(accountId) })
    : null

  if (!row) throw accountNotFound()

  return row
}

type External = Pick<InboxAccountRow, 'source' | 'workspaceId' | 'externalUserId'>

/**
 * Ends an authorization at its source, unless another team still has the same outside account
 * working: ending it there would end that one too.
 */
export async function revokeUnlessHeld(
  { source, workspaceId, externalUserId }: External,
  grant: () => InboxGrant,
  deps: InboxDeps,
): Promise<boolean> {
  const held = { source, workspaceId, externalUserId, status: 'active' as const }

  if (await inboxAccounts().countDocuments(held, { limit: 1 })) return true
  try {
    return (await providerOf(source)?.revoke(grant(), deps)) ?? false
  } catch {
    return false
  }
}

async function revokeApproved(
  { _id, source, approved }: InboxPendingRow,
  deps: InboxDeps,
): Promise<void> {
  if (!approved) return
  try {
    const { grant, identity } = JSON.parse(
      openCalendar(approved, pendingContext(_id, 'approved')),
    ) as { grant: InboxGrant; identity: InboxIdentity }

    await revokeUnlessHeld({ source, ...identity }, () => grant, deps)
  } catch (error) {
    // What cannot be opened cannot be revoked, and must not stop an erasure.
    logEvent('warn', 'mexerica.personal_inbox.pending_not_revoked', {
      errorName: error instanceof Error ? error.name : 'unknown',
    })
  }
}

type Matching = { teamId?: string; userId?: string; source?: InboxSource }

/** Removes sign-ins in progress; one approved and never claimed ends at its source too. */
export async function erasePending(filter: Matching, deps: InboxDeps): Promise<void> {
  for (;;) {
    const removed = await inboxPending().findOneAndDelete(filter)

    if (!removed) return
    await revokeApproved(removed, deps)
  }
}

/** The account is already gone from here; what hangs from it goes too, then it is revoked. */
async function clear(row: InboxAccountRow, deps: InboxDeps): Promise<boolean> {
  const accountId = row._id.toHexString()

  await inboxMarks().deleteMany({ accountId })
  await inboxReplies().deleteMany({ accountId })
  await providerOf(row.source)?.forget?.(accountId)

  if (row.status !== 'active' || !row.grant) return true

  return revokeUnlessHeld(row, () => grantOf(row), deps)
}

export async function disconnect(
  owner: Owner,
  accountId: string,
  deps: InboxDeps = {},
): Promise<{ revoked: boolean }> {
  const { _id } = await ownedAccount(owner, accountId)
  const removed = await inboxAccounts().findOneAndDelete({ ...owner, _id })

  if (!removed) throw accountNotFound()
  logEvent('info', 'mexerica.personal_inbox.disconnected', { source: removed.source })

  return { revoked: await clear(removed, deps) }
}

/** Everything matched, removed and revoked: erasure, departures and old entries in a team. */
export async function eraseWhere(
  filter: { teamId?: string; userId?: string; membership?: { $ne: number } },
  deps: InboxDeps = {},
): Promise<void> {
  if (!filter.teamId && !filter.userId) throw new AppError(500, 'internal', 'Unscoped erase')
  await ready()
  await erasePending(filter, deps)
  for (;;) {
    const removed = await inboxAccounts().findOneAndDelete(filter)

    if (!removed) break
    await clear(removed, deps)
  }
  await inboxMarks().deleteMany(filter)
  // A send settled without a record is left with no account to take it away.
  await inboxReplies().deleteMany(filter)
}
