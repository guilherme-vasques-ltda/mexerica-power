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
  followsAllBots,
} from './connection-policy-store'

import type { ComposioConnection, PendingConnection } from './composio-connection-types'
import type { ClientSession } from 'mongodb'

const MAX_BOTS = 200

/** Every Bot it names gets every action, so it always carries the owner's confirmation. */
const botIds = z.array(z.string().min(1).max(160)).max(MAX_BOTS)

export const botAccessChoice = z.discriminatedUnion('mode', [
  z.strictObject({
    mode: z.literal('all'),
    /** Bots all does not reach on its own, each opened by its owner's word. */
    botIds: botIds.optional(),
    confirmAllActions: z.literal(true),
  }),
  z.strictObject({
    mode: z.literal('selected'),
    botIds,
    confirmAllActions: z.literal(true),
  }),
])
export type BotAccessChoice = z.infer<typeof botAccessChoice>

export type BotAccessView = { mode: BotAccessChoice['mode']; revision: number }

type Scope = { teamId: string; ownerId: string; connection: string }

const ALL = { mode: 'all' as const, effects: [] }
const NONE = { mode: 'none' as const, effects: [] }

const changed = () =>
  new AppError(
    409,
    'connection_policy_changed',
    'These permissions changed; reload them and try again',
  )

const ownBots = (teamId: string, ownerId: string, session?: ClientSession) =>
  agentConversations()
    .find(
      { userId: ownerId, teamId, avatar: { $type: 'string' } },
      {
        projection: {
          sessionId: 1,
          userId: 1,
          teamId: 1,
          kind: 1,
          avatar: 1,
          archivedAt: 1,
          madeByOwner: 1,
        },
        session,
      },
    )
    .toArray()

/**
 * Saves the choice in the caller's transaction. A Bot's own choice is kept: choosing all opens
 * no Bot its owner closed and changes no custom level, one with no action included. Naming a Bot
 * opens it only when it has no choice of its own; one closed meanwhile means the list was old, so
 * nothing is saved. Picking closes the Bots left out, and writes it down so no older screen opens
 * them again.
 */
async function saveBotAccess(
  { teamId, ownerId, connection }: Scope,
  choice: BotAccessChoice,
  session: ClientSession,
  expectedRevision = 0,
): Promise<void> {
  const store = connectionPolicyStoreIn(session)
  const all = { teamId, botId: allBotsOf(ownerId), connection }

  if (((await store.read(all))?.revision ?? 0) !== expectedRevision) throw changed()
  const named = new Set(choice.botIds)
  const write = async (botId: string, policy: typeof ALL | typeof NONE, revision: number) => {
    if (!(await store.save({ teamId, botId, connection }, policy, revision, ownerId)))
      throw changed()
  }

  if (choice.mode === 'selected' || named.size > 0) {
    for (const bot of await ownBots(teamId, ownerId, session)) {
      const { sessionId } = bot
      const current = await store.read({ teamId, botId: sessionId, connection })

      if (named.has(sessionId) && isLiveBotOf(bot, ownerId, teamId)) {
        if (current?.mode === 'none') throw changed()
        if (!current || (current.inherited && choice.mode === 'selected'))
          await write(sessionId, ALL, 0)
      } else if (choice.mode === 'selected' && policyGrantsAny(current)) {
        await write(sessionId, NONE, current?.revision ?? 0)
      }
    }
  }
  await write(all.botId, choice.mode === 'all' ? ALL : NONE, expectedRevision)
}

/** The person's live Bots all does not reach on its own: made by an agent, or by nobody knows whom. */
export async function botsToConfirm(teamId: string, ownerId: string): Promise<string[]> {
  return (await ownBots(teamId, ownerId))
    .filter((bot) => isLiveBotOf(bot, ownerId, teamId) && !followsAllBots(bot, ownerId, teamId))
    .map(({ sessionId }) => sessionId)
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

  await ensureConnectionPolicyIndexes()
  await withOwnerAndTeam(ownerId, teamId, async (session) => {
    if (!(await composioConnections().countDocuments(ownRow(teamId, ownerId, id), { session })))
      throw notFound()
    await saveBotAccess(
      { teamId, ownerId, connection: catalogConnectionKey(id) },
      choice,
      session,
      revision,
    )
  })

  return { mode: choice.mode, revision: revision + 1 }
}
