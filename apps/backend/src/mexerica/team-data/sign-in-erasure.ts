// Erasing the sign-ins of Mexerica Plugins and the names people gave them (MEP-183).
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'

import { PLUGINS_BRAND_NAME } from '../brand'
import { withMemberRow } from '../composio-connection-slots'
import {
  COMPOSIO_NAME_PREFIX,
  composioConnections,
  pendingConnections,
} from '../composio-connections'
import { normalizeId } from '../composio-departure-marks'
import { notHeldByBinding } from '../composio-figma-live'
import { queueRevocation } from '../composio-revocation-queue'

import { closePersonalRows, forgetRemovedRows, pullNames } from './personal-sign-in-closure'

import type { ComposioConnection } from '../composio-connections'
import type { ClientSession } from 'mongodb'

export const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const prefix = (value: string) => new RegExp(`^${escape(value)}`)
// A team id written in other letter case is the same team.
export const sameTeam = (teamId: string) => new RegExp(`^${escape(teamId)}$`, 'i')
export const teamPrefix = (value: string) => new RegExp(`^${escape(value)}`, 'i')

/**
 * Done only once no sign-in is left and the provider confirmed every revocation. One a completion
 * under way wrote late, or a deferred revocation, keeps the erasure pending for a later run.
 */
async function revoked(filter: { teamId: RegExp } | { userId: string }) {
  if (await pendingConnections().findOne(filter, { projection: { _id: 1 } }))
    throw new Error('Sign-in revocations are still pending at the provider')
  if (await composioConnections().findOne(filter, { projection: { _id: 1 } }))
    throw new Error('A sign-in was written while it was being erased')
}

type NameLists = { _id: string; revision: number; entries: { id: string }[] }

export { forgetRemovedRows, pullNames }

/**
 * Moves the revision of the team's names for one service, created empty when there is none, in
 * the transaction that removes one of its connections: a rename that read the space before the
 * removal, even the first one there, can then no longer write a name for it.
 */
export async function moveTeamNames(teamId: string, toolkit: string, session: ClientSession) {
  await db()
    .collection<NameLists & { nextNumber: number }>('mexerica_connection_names')
    .updateOne(
      { _id: `team:${normalizeId(teamId)}:shared:${COMPOSIO_NAME_PREFIX}${toolkit}` },
      { $inc: { revision: 1 }, $setOnInsert: { entries: [], nextNumber: 1 } },
      { upsert: true, session },
    )
}

/** The ids under which people named the team's connections, found through the connections. */
async function connectionNameIds(teamId: string) {
  const ids: string[] = []

  for await (const { _id } of composioConnections().find({ teamId }, { projection: { _id: 1 } })) {
    const id = _id.toHexString()

    ids.push(id, `personal:${id}`, `team:${teamId}:${id}`)
  }

  return ids
}

/** Everyone who was ever a member of the team, as the names lists spell them. */
async function memberIds(teamId: string) {
  if (!ObjectId.isValid(teamId)) return []
  const team = await teams().findOne(
    { _id: new ObjectId(teamId) },
    { projection: { members: 1, ownerID: 1 } },
  )

  return [
    ...new Set([
      ...(team?.members ?? []).map((member) => member.userId.toHexString()),
      ...(team ? [team.ownerID.toHexString()] : []),
    ]),
  ]
}

/**
 * Names of sign-ins that no longer exist, such as one a member disconnected before a fix took the
 * name with it. Only in the lists of the team's own members: a sign-in that is gone is in no
 * team's 30 days, and no one else's list is read.
 */
async function pullOrphanNames(userIds: string[]) {
  const lists = db().collection<NameLists>('mexerica_connection_names')

  // A bounded pattern per batch: a team of thousands would make one pattern too long.
  for (let at = 0; at < userIds.length; at += 100) {
    const owners = userIds
      .slice(at, at + 100)
      .map((userId) => escape(userId))
      .join('|')

    for await (const { _id, entries } of lists.find(
      { _id: new RegExp(`^personal:(${owners}):composio-`) },
      { projection: { entries: 1 } },
    )) {
      const ids = entries.map(({ id }) => id).filter((id) => ObjectId.isValid(id))
      const live = new Set(
        (
          await composioConnections()
            .find({ _id: { $in: ids.map((id) => new ObjectId(id)) } }, { projection: { _id: 1 } })
            .toArray()
        ).map((row) => row._id.toHexString()),
      )
      const gone = ids.filter((id) => !live.has(id))

      // Only in the list just read.
      if (gone.length)
        await lists.updateOne(
          { _id },
          { $pull: { entries: { id: { $in: gone } } }, $inc: { revision: 1 } },
        )
    }
  }
}

async function pullConnectionNames(ids: string[]) {
  for (let at = 0; at < ids.length; at += 1000) await pullNames(ids.slice(at, at + 1000))
}

/** Erasers for the sign-ins, given what removes them at the provider. */
export const signInErasers = (
  removeTeam: (teamId: string) => Promise<unknown>,
  removeAll: (userId: string) => Promise<unknown>,
) => ({
  eraseTeam: async (teamId: string) => {
    const same = sameTeam(teamId)
    const spellings = new Set([teamId])

    for (const store of [composioConnections(), pendingConnections()])
      for (const spelling of (await store.distinct('teamId', { teamId: same })) as string[])
        spellings.add(spelling)
    for (const id of spellings) {
      // The names first: once a connection is gone, nothing says which names were its. Again
      // after, for a rename that was under way while the provider revoked it.
      const ids = await connectionNameIds(id)

      await pullConnectionNames(ids)
      await removeTeam(id)
      await pullConnectionNames(ids)
    }
    await pullOrphanNames(await memberIds(teamId))
    await revoked({ teamId: same })
  },
  eraseAccount: async (userId: string) => {
    await removeAll(userId)
    await revoked({ userId })
  },
  sweep: closeRequestedDeletions,
})

/** The team's own row next to its members', the lock its team connections take (MEP-96). */
export const eraseTeamLock = (teamId: string) =>
  db()
    .collection<{ _id: string }>('mexerica_composio_members')
    .deleteOne({ _id: `team:${teamId.trim().toLowerCase()}` })

/**
 * A team's departure marks, and the sign-in counter of each person in them whose account is gone:
 * deleting a team marks every member it ever had, even one whose own erasure was already final.
 */
export async function eraseDepartureMarks(teamId: string) {
  const marks = db().collection('mexerica_composio_departures')
  const named = (await marks.distinct('userId', { teamId: sameTeam(teamId) })).map(String)
  const valid = named.filter((userId) => ObjectId.isValid(userId))
  const live = new Set(
    (
      await users()
        .find(
          { _id: { $in: valid.map((userId) => new ObjectId(userId)) } },
          { projection: { _id: 1 } },
        )
        .toArray()
    ).map((row) => row._id.toHexString()),
  )
  const gone = valid.filter((userId) => !live.has(userId.toLowerCase()))

  await db()
    .collection<{ _id: string }>('mexerica_composio_members')
    .deleteMany({ _id: { $in: gone } })
  await marks.deleteMany({ teamId: sameTeam(teamId) })
}

/** The provider still has to confirm a revocation: the erasure waits for it. */
export async function noRevocationLeft(filter: Record<string, RegExp>) {
  if (
    await db()
      .collection('mexerica_composio_revocations')
      .findOne(filter, { projection: { _id: 1 } })
  )
    throw new Error(`A ${PLUGINS_BRAND_NAME} revocation is not confirmed yet`)
}

/**
 * Takes back, on each pass, the rows a late writer left for accounts already erased: each pair
 * names a collection and the field that holds the person's id.
 */
export const sweepErasedAccountRows = (rows: [collection: string, field: string][]) => async () => {
  const receipts = db()
    .collection<{ _id: string }>('mexerica_data_erasures')
    .find({ _id: /^account:/, erasedAt: { $exists: true } }, { projection: { _id: 1 } })
  let erased: string[] = []
  const takeBack = async () => {
    for (const [name, field] of rows)
      await db()
        .collection(name)
        .deleteMany({ [field]: { $in: erased } })
    erased = []
  }

  for await (const { _id } of receipts) {
    erased.push(_id.slice('account:'.length))
    if (erased.length === 1000) await takeBack()
  }
  if (erased.length) await takeBack()
}

/**
 * Closes the team connections a person authorized and takes them off every team list, with no
 * call to the provider (MEP-96): in one transaction each row goes and its account is queued, so
 * a provider that fails leaves no bot a way in and the queue revokes it later. Account deletion
 * runs it when asked, and the erasure sweep again while the request is open.
 */
export async function closeAuthorizedBy(userId: string) {
  const id = normalizeId(userId)
  const authorized = { authorizedBy: id }
  const queued: string[] = []
  const found = await composioConnections().findOne(
    { $or: [authorized, { memberAllowList: id }] },
    { projection: { _id: 1 } },
  )

  if (!found) return queued
  await withMemberRow(id, async (session) => {
    const closed: ComposioConnection[] = []

    queued.length = 0
    for (const row of await composioConnections().find(authorized, { session }).toArray()) {
      if ((await notHeldByBinding(row.teamId, [row], session)).length) {
        await queueRevocation(
          row.composioAccountId,
          { teamId: row.teamId, userId: id },
          'account_deleted',
          session,
        )
        queued.push(row.composioAccountId)
      }
      await composioConnections().deleteOne({ _id: row._id }, { session })
      await moveTeamNames(row.teamId, row.toolkit, session)
      closed.push(row)
    }
    // Their names in the team's space and every bot's choice go, as with one removed by hand.
    if (closed.length) await forgetRemovedRows(closed, id, session)
    await composioConnections().updateMany(
      { memberAllowList: id },
      {
        $pull: { memberAllowList: id },
        $unset: { [`listedAs.${id}`]: '' },
        $inc: { listRevision: 1 },
      },
      { session },
    )
  })

  return queued
}

/**
 * Account deletions still open: what their first pass may not have closed is closed again.
 * It sets no removal mark: the request itself already refuses every new attempt, completion
 * and Google move, personal or team, and an account with nothing left gets no row written.
 */
export async function closeRequestedDeletions() {
  for await (const { _id } of db()
    .collection<{ _id: string }>('account_deletion_requests')
    .find({ status: { $ne: 'completed' } }, { projection: { _id: 1 } })) {
    await closeAuthorizedBy(_id)
    await closePersonalRows(_id)
  }
}

/**
 * A team deletion that ran alongside an account's erasure can write the person's departure marks
 * and sign-in counter after the account's receipt: each pass takes them back.
 */
export const sweepErasedAccounts = sweepErasedAccountRows([
  ['mexerica_composio_departures', 'userId'],
  ['mexerica_composio_members', '_id'],
])
