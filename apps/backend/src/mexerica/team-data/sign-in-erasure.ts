// Erasing the sign-ins of Mexerica Plugins and the names people gave them (MEP-183).
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import { composioConnections, pendingConnections } from '../composio-connections'

export const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const prefix = (value: string) => new RegExp(`^${escape(value)}`)
// A team id written in other letter case is the same team.
export const sameTeam = (teamId: string) => new RegExp(`^${escape(teamId)}$`, 'i')
export const teamPrefix = (value: string) => new RegExp(`^${escape(value)}`, 'i')

/** Done only once the provider confirmed every revocation: a deferred one is tried on a later run. */
async function revoked(filter: { teamId: RegExp } | { userId: string }) {
  if (await pendingConnections().findOne(filter, { projection: { _id: 1 } }))
    throw new Error('Sign-in revocations are still pending at the provider')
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

/**
 * Names of sign-ins that no longer exist, such as one a member disconnected before a fix took the
 * name with it: the sign-in is gone, so nothing says whose team it was.
 */
export async function pullOrphanNames() {
  const lists = db().collection<NameLists>('mexerica_connection_names')

  for await (const { entries } of lists.find(
    { _id: /^personal:[^:]+:composio-/ },
    { projection: { entries: 1 } },
  )) {
    const ids = entries.map(({ id }) => id).filter((id) => ObjectId.isValid(id))
    const live = new Set(
      (
        await composioConnections()
          .find({ _id: { $in: ids.map((id) => new ObjectId(id)) } }, { projection: { _id: 1 } })
          .toArray()
      ).map(({ _id }) => _id.toHexString()),
    )
    const gone = ids.filter((id) => !live.has(id))

    if (gone.length) await pullNames(gone)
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
    await pullOrphanNames()
    await revoked({ teamId: same })
  },
  eraseAccount: async (userId: string) => {
    await removeAll(userId)
    await revoked({ userId })
  },
})
