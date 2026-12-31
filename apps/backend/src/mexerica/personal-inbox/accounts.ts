import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { providerOf } from './providers'
import { inboxReplies } from './reply-store'
import { inboxAccounts, inboxMarks, inboxPending, ready } from './store'
import { grantOf } from './tokens'

import type { InboxAccountRow, Owner } from './store'
import type { InboxDeps, InboxGrant } from './types'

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
  await inboxPending().deleteMany(filter)
  for (;;) {
    const removed = await inboxAccounts().findOneAndDelete(filter)

    if (!removed) break
    await clear(removed, deps)
  }
  await inboxMarks().deleteMany(filter)
}
