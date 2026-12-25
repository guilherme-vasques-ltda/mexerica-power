// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { config } from '@/config'

import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

type Scope = { teamId: string; userId: string }

type MarkRow = Scope & { _id: string; at: Date }

/** Bots that read plugin data or were given plugin access: what they read stays in their session. */
export const pluginMarkedBots = () => db().collection<MarkRow>('mexerica_coding_marked_bots')

/**
 * Guards run while plugins can run (the key is set) or once any Bot was marked: removing the key
 * later does not undo what a Bot already read.
 */
export async function guarding() {
  if (config.byos.linear.encryptionKey) return true
  try {
    return (await pluginMarkedBots().countDocuments({}, { limit: 1 })) > 0
  } catch {
    // No database here means no mark was ever written to it either.
    return false
  }
}

export async function markBots(scope: Scope, botIds: readonly string[]) {
  await Promise.all(
    [...new Set(botIds)].map((id) =>
      pluginMarkedBots().updateOne(
        { _id: id },
        { $set: { teamId: scope.teamId, userId: scope.userId }, $setOnInsert: { at: new Date() } },
        { upsert: true },
      ),
    ),
  )
}

/**
 * Marked, or with any plugin access or plan now: reads before the mark existed left none, so a
 * grant, a project view or a plan of the Bot counts too.
 */
export async function markedBots(botIds: readonly string[]): Promise<Set<string>> {
  const ids = [...new Set(botIds)]

  if (!ids.length) return new Set()
  const [marks, connections, plans] = await Promise.all([
    pluginMarkedBots()
      .find({ _id: { $in: ids } }, { projection: { _id: 1 } })
      .toArray(),
    db()
      .collection<{ connection: { grants: Record<string, string>; overview?: string[] } }>(
        'mexerica_coding_connections',
      )
      .find(
        {
          $or: [
            ...ids.map((id) => ({ [`connection.grants.${id}`]: { $exists: true } })),
            { 'connection.overview': { $in: ids } },
          ],
        },
        { projection: { 'connection.grants': 1, 'connection.overview': 1 } },
      )
      .toArray(),
    db()
      .collection<{ botId: string }>('mexerica_coding_plans')
      .distinct('botId', { botId: { $in: ids } }),
  ])
  const found = new Set<string>([...marks.map((mark) => mark._id), ...plans])

  for (const row of connections)
    for (const id of ids)
      if (Object.hasOwn(row.connection.grants, id) || row.connection.overview?.includes(id))
        found.add(id)

  return found
}

/** Whether the team has a mark, a plugin grant or a plan of its own, or a teamless marked Bot in a room. */
export async function teamHasMarks(teamId: string): Promise<boolean> {
  const own = await Promise.all([
    pluginMarkedBots().findOne({ teamId }, { projection: { _id: 1 } }),
    ...['mexerica_coding_connections', 'mexerica_coding_plans'].map((name) =>
      db()
        .collection(name)
        .findOne({ teamId }, { projection: { _id: 1 } }),
    ),
  ])

  if (own.some(Boolean)) return true
  const teamless = await pluginMarkedBots()
    .find({ teamId: '' }, { projection: { _id: 1 } })
    .toArray()
  const agentSessionIds = { $in: teamless.map((mark) => mark._id) }

  return (
    teamless.length > 0 &&
    Boolean(
      await agentConversations().findOne({ teamId, agentSessionIds }, { projection: { _id: 1 } }),
    )
  )
}

/** Whether anyone but `owner` is in the team; a doubt counts as yes. */
export async function otherMembers(teamId: string, owner: string) {
  if (!ObjectId.isValid(teamId)) return true
  const team = await teams().findOne({ _id: new ObjectId(teamId) }, { projection: { members: 1 } })

  if (!team) return true

  return team.members.some((member) => !member.deletedAt && member.userId.toHexString() !== owner)
}
