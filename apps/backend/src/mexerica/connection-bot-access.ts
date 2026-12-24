// Which of a person's Bots may use one Mexerica Plugins account (MEP-1954): all of them, those made
// later included, or the ones picked. It lives in the same permissions the Bot screen saves.
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { agentConversations } from '@/lib/agent/db'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { AppError } from '@/lib/errors'

import { withOwnerAndTeam } from './composio-connection-slots'
import { composioConnections } from './composio-connections'
import { normalizeId } from './composio-departure-marks'
import { catalogConnectionKey, policyGrantsAny } from './connection-policy'
import {
  allBotsOf,
  connectionPolicyStoreIn,
  ensureConnectionPolicyIndexes,
} from './connection-policy-store'

import type { ComposioConnection, PendingConnection } from './composio-connection-types'
import type { ClientSession } from 'mongodb'

const MAX_BOTS = 200

/** Every Bot it names gets every action, so it always carries the owner's confirmation. */
export const botAccessChoice = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('all'), confirmAllActions: z.literal(true) }),
  z.strictObject({
    mode: z.literal('selected'),
    botIds: z.array(z.string().min(1).max(160)).max(MAX_BOTS),
    confirmAllActions: z.literal(true),
  }),
])
export type BotAccessChoice = z.infer<typeof botAccessChoice>

export type BotAccessView = { mode: BotAccessChoice['mode']; revision: number }

type Scope = { teamId: string; ownerId: string; connection: string }

const ALL = { mode: 'all' as const, effects: [] }
const NONE = { mode: 'none' as const, effects: [] }

/**
 * Saves the choice in the caller's transaction. A Bot's own choice is kept: choosing all opens
 * no Bot its owner closed and changes no custom level, and a picked Bot that may already use the
 * account keeps how far. Picking closes the Bots left out. False when it changed meanwhile.
 */
async function saveBotAccess(
  { teamId, ownerId, connection }: Scope,
  choice: BotAccessChoice,
  session: ClientSession,
  expectedRevision = 0,
): Promise<boolean> {
  const store = connectionPolicyStoreIn(session)
  const all = { teamId, botId: allBotsOf(ownerId), connection }

  if (((await store.read(all))?.revision ?? 0) !== expectedRevision) return false
  if (choice.mode === 'selected') {
    const picked = new Set(choice.botIds)
    const bots = await agentConversations()
      .find(
        { userId: ownerId, teamId, avatar: { $type: 'string' } },
        {
          projection: { sessionId: 1, userId: 1, teamId: 1, kind: 1, avatar: 1, archivedAt: 1 },
          session,
        },
      )
      .toArray()

    for (const bot of bots) {
      const pair = { teamId, botId: bot.sessionId, connection }
      const current = await store.read(pair)
      const revision = current?.revision ?? 0

      if (picked.has(bot.sessionId) && isLiveBotOf(bot, ownerId, teamId)) {
        if (current?.inherited || !policyGrantsAny(current))
          await store.save(pair, ALL, revision, ownerId)
      } else if (current && !current.inherited && current.mode !== 'none') {
        await store.save(pair, NONE, revision, ownerId)
      }
    }
  }
  await store.save(all, choice.mode === 'all' ? ALL : NONE, expectedRevision, ownerId)

  return true
}

/**
 * Writes a new connection together with the choice confirmed before the sign-in, so neither
 * exists without the other. Undefined leaves the plain insert, with every Bot closed.
 */
export async function botAccessAdoption(
  pending: PendingConnection,
  connection: ComposioConnection,
) {
  const { botAccess } = pending
  const ownerId = connection.userId

  if (!botAccess || !ownerId || pending.reconnectOf || pending.space) return undefined
  await ensureConnectionPolicyIndexes()

  return async (session: ClientSession) => {
    await composioConnections().insertOne(connection, { session })
    await saveBotAccess(
      { teamId: connection.teamId, ownerId, connection: catalogConnectionKey(connection._id) },
      botAccess,
      session,
    )

    return undefined
  }
}

const notFound = () => new AppError(404, 'not_found', 'Connection not found')

/** The person's own account, shared with the team or not; one moved from an older record is not. */
const ownRow = (teamId: string, ownerId: string, id: string) => ({
  _id: ObjectId.createFromHexString(id),
  teamId: normalizeId(teamId),
  $or: [
    { userId: normalizeId(ownerId) },
    { authorizedBy: normalizeId(ownerId), sharedAt: { $exists: true } },
  ],
  orphanedAt: { $exists: false },
  migratedFrom: { $exists: false },
})

export async function readBotAccess(
  teamId: string,
  ownerId: string,
  id: string,
): Promise<BotAccessView> {
  if (!(await composioConnections().countDocuments(ownRow(teamId, ownerId, id)))) throw notFound()
  const saved = await connectionPolicyStoreIn().read({
    teamId,
    botId: allBotsOf(ownerId),
    connection: catalogConnectionKey(id),
  })

  return { mode: saved?.mode === 'all' ? 'all' : 'selected', revision: saved?.revision ?? 0 }
}

/** Under the owner's and the team's locks: removing, sharing or reconnecting never interleaves. */
export async function writeBotAccess(
  args: { teamId: string; ownerId: string; id: string; revision: number },
  choice: BotAccessChoice,
): Promise<BotAccessView> {
  const { teamId, ownerId, id, revision } = args
  let saved = false

  await ensureConnectionPolicyIndexes()
  await withOwnerAndTeam(ownerId, teamId, async (session) => {
    if (!(await composioConnections().countDocuments(ownRow(teamId, ownerId, id), { session })))
      throw notFound()
    saved = await saveBotAccess(
      { teamId, ownerId, connection: catalogConnectionKey(id) },
      choice,
      session,
      revision,
    )
  })
  if (!saved) {
    throw new AppError(
      409,
      'connection_policy_changed',
      'These permissions changed; reload them and try again',
    )
  }

  return { mode: choice.mode, revision: revision + 1 }
}
