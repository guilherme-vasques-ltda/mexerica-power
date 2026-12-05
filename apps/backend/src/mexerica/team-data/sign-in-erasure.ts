// Erasing the sign-ins of Mexerica Plugins and the names people gave them (MEP-183).
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { composioConnections, pendingConnections } from '../composio-connections'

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

/**
 * Takes names out of every person's names list. The revision moves, so a rename that read the
 * list before cannot write the names back.
 */
export async function pullNames(ids: RegExp | string[]) {
  const entry = { id: ids instanceof RegExp ? ids : { $in: ids } }

  await db()
    .collection<NameLists>('mexerica_connection_names')
    .updateMany(
      { entries: { $elemMatch: entry } },
      { $pull: { entries: entry }, $inc: { revision: 1 } },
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
})
