import { randomUUID } from 'node:crypto'

import { openCalendar, sealCalendar } from '../google-calendar/seal'

import { teamHasInbox } from './pilot'
import { providerOf } from './providers'
import { markBroken } from './slack/recovery-store'
import { accountContext, inboxAccounts } from './store'
import { InboxError } from './types'

import type { InboxAccountRow } from './store'
import type { InboxAccess, InboxDeps, InboxGrant, InboxProvider } from './types'

const SKEW_MS = 60_000
const LEASE_MS = 45_000
const WAIT_STEP_MS = 250
const WAIT_TOTAL_MS = 5_000

export function grantOf(row: InboxAccountRow): InboxGrant {
  if (!row.grant) throw new InboxError('auth')

  return JSON.parse(openCalendar(row.grant, accountContext(row))) as InboxGrant
}

/** Makes the account unusable and drops its tokens, unless something newer was written. */
export async function markReconnect(row: Pick<InboxAccountRow, '_id' | 'generation'>) {
  const { modifiedCount } = await inboxAccounts().updateOne(
    { _id: row._id, generation: row.generation, status: 'active' },
    {
      $set: { status: 'reconnect', updatedAt: new Date() },
      $inc: { generation: 1 },
      $unset: { grant: '', lease: '' },
    },
  )

  // Noted now: signed in again before the next sign of life, the loss would not show.
  if (modifiedCount > 0) await markBroken([row._id.toHexString()])
}

/**
 * The account and a token for one call, renewed shortly before it expires or when the source
 * `refused` it. One renewal at a time, kept only if the same authorization is still there.
 */
async function authorized(id: InboxAccountRow['_id'], deps: InboxDeps, refused?: string) {
  const now = () => deps.now?.() ?? Date.now()
  const waitUntil = Date.now() + WAIT_TOTAL_MS

  for (;;) {
    const row = await inboxAccounts().findOne({ _id: id })

    if (row?.status !== 'active' || !teamHasInbox(row.teamId)) throw new InboxError('auth')
    const grant = grantOf(row)
    const fresh = grant.expiresAt === null || grant.expiresAt - SKEW_MS > now()

    if (fresh && grant.accessToken !== refused) return { row, token: grant.accessToken }
    const provider = providerOf(row.source)

    if (!grant.refreshToken || !provider?.refresh) {
      await markReconnect(row)
      throw new InboxError('auth')
    }
    const lease = { id: randomUUID(), until: new Date(now() + LEASE_MS) }
    const leased = await inboxAccounts().updateOne(
      {
        _id: id,
        status: 'active',
        generation: row.generation,
        'grant.iv': row.grant!.iv,
        $or: [{ lease: { $exists: false } }, { 'lease.until': { $lte: new Date(now()) } }],
      },
      { $set: { lease } },
    )

    if (leased.modifiedCount === 0) {
      if (Date.now() >= waitUntil) throw new InboxError('failed')
      await new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS))
      continue
    }

    return renew(row, lease.id, grant, provider, deps)
  }
}

async function renew(
  row: InboxAccountRow,
  leaseId: string,
  grant: InboxGrant,
  provider: InboxProvider,
  deps: InboxDeps,
) {
  const held = { _id: row._id, generation: row.generation, 'lease.id': leaseId }
  let next: InboxGrant

  try {
    next = await provider.refresh!(grant, deps)
  } catch (error) {
    if (error instanceof InboxError && error.kind === 'auth') await markReconnect(row)
    else await inboxAccounts().updateOne(held, { $unset: { lease: '' } })
    throw error
  }
  const written = await inboxAccounts().updateOne(held, {
    $set: {
      grant: sealCalendar(JSON.stringify(next), accountContext(row)),
      scopes: next.scopes,
      updatedAt: new Date(deps.now?.() ?? Date.now()),
    },
    $unset: { lease: '' },
  })

  if (written.modifiedCount === 0) throw new InboxError('failed')

  return { row: { ...row, scopes: next.scopes }, token: next.accessToken }
}

const accessFor = (row: InboxAccountRow, accessToken: string): InboxAccess => ({
  accountId: row._id.toHexString(),
  externalUserId: row.externalUserId,
  workspaceId: row.workspaceId,
  scopes: row.scopes,
  accessToken,
  generation: row.generation,
})

const isAuth = (error: unknown) => error instanceof InboxError && error.kind === 'auth'

/**
 * Runs one read with the account's token and says which authorization it used. A refused token is
 * renewed once; refused again, the person has to connect again.
 */
export async function withAccess<T>(
  id: InboxAccountRow['_id'],
  deps: InboxDeps,
  work: (access: InboxAccess) => Promise<T>,
): Promise<{ value: T; generation: number }> {
  const first = await authorized(id, deps)

  try {
    return {
      value: await work(accessFor(first.row, first.token)),
      generation: first.row.generation,
    }
  } catch (error) {
    if (!isAuth(error)) throw error
  }
  const again = await authorized(id, deps, first.token)

  try {
    return {
      value: await work(accessFor(again.row, again.token)),
      generation: again.row.generation,
    }
  } catch (error) {
    if (isAuth(error)) await markReconnect(again.row)
    throw error
  }
}
