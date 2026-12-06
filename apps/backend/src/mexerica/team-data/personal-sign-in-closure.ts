// Closing a person's own catalog sign-ins while their account deletion is open (MEP-96).
import { db } from '@/lib/db'

import { withMemberRow } from '../composio-connection-slots'
import { PERSONAL_ROWS, composioConnections } from '../composio-connections'
import { normalizeId } from '../composio-departure-marks'
import { retireOrigins } from '../composio-google-migrated'
import { queueRevocation } from '../composio-revocation-queue'
import { catalogConnectionKey } from '../connection-policy'
import { closeConnectionPolicies } from '../connection-policy-store'

import type { ComposioConnection } from '../composio-connections'
import type { ClientSession } from 'mongodb'

type NameLists = { _id: string; revision: number; entries: { id: string }[] }

/**
 * Takes names out of every person's names list. The revision moves, so a rename that read the
 * list before cannot write the names back.
 */
export async function pullNames(ids: RegExp | string[], session?: ClientSession) {
  const entry = { id: ids instanceof RegExp ? ids : { $in: ids } }

  await db()
    .collection<NameLists>('mexerica_connection_names')
    .updateMany(
      { entries: { $elemMatch: entry } },
      { $pull: { entries: entry }, $inc: { revision: 1 } },
      { session },
    )
}

type RemovedRow = Pick<ComposioConnection, '_id' | 'migratedFrom'>

/**
 * Closes every bot's choice for removed catalog rows, and for the older record a moved Google
 * row takes with it, so no choice is left naming a connection that no longer exists.
 */
export async function closeRemovedCatalogPolicies(
  rows: RemovedRow[],
  actor: string,
  session?: ClientSession,
) {
  if (!rows.length) return
  await closeConnectionPolicies(
    rows.flatMap((row) => [
      catalogConnectionKey(row._id),
      ...(row.migratedFrom?.kind === 'personal'
        ? [`personal:${row.migratedFrom.id.toHexString()}`]
        : []),
    ]),
    actor,
    session,
  )
}

/** What goes with removed catalog rows: their names and every bot's choice naming them. */
export async function forgetRemovedRows(rows: RemovedRow[], actor: string, session: ClientSession) {
  await pullNames(
    rows.map((row) => row._id.toHexString()),
    session,
  )
  await closeRemovedCatalogPolicies(rows, actor, session)
}

/**
 * Closes a person's own catalog sign-ins, the migrated ones too, with no call to the provider:
 * in one transaction each row goes, its account is queued, the older record that still names
 * that account goes, its names go and every bot's permission for it closes. A first pass that stopped before its removal is taken up here.
 */
export async function closePersonalRows(userId: string) {
  const id = normalizeId(userId)
  const own = { userId: id, ...PERSONAL_ROWS }

  if (!(await composioConnections().findOne(own, { projection: { _id: 1 } }))) return
  await withMemberRow(id, async (session) => {
    const closed: RemovedRow[] = []

    for (const row of await composioConnections()
      .find(own, {
        session,
        projection: { teamId: 1, userId: 1, composioAccountId: 1, migratedFrom: 1 },
      })
      .toArray()) {
      await queueRevocation(
        row.composioAccountId,
        { teamId: row.teamId, userId: row.userId ?? id },
        'account_deleted',
        session,
      )
      await retireOrigins([row], session)
      await composioConnections().deleteOne({ _id: row._id }, { session })
      closed.push(row)
    }
    if (closed.length) await forgetRemovedRows(closed, id, session)
  })
}
