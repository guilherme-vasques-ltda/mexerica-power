// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Which of a person's Bots may use one Mexerica Plugins account (MEP-1954): all of them, those made
// later included, or the ones picked. It lives in the same permissions the Bot screen saves.
import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { agentConversations } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import { ACCOUNT_BOT, takesAccountsOf } from './account-bot'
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

const MAX_BOTS = 1000

/** Every Bot it names gets every action, so it always carries the owner's confirmation. */
const botIds = z.array(z.string().min(1).max(160)).max(MAX_BOTS)

export const botAccessChoice = z.discriminatedUnion('mode', [
  z.strictObject({
    mode: z.literal('all'),
    /** The Bots left on in the list its owner was shown, and which list that was. */
    botIds,
    listVersion: z.string().length(64),
    confirmAllActions: z.literal(true),
  }),
  z.strictObject({
    mode: z.literal('selected'),
    botIds,
    confirmAllActions: z.literal(true),
  }),
])
export type BotAccessChoice = z.infer<typeof botAccessChoice>

/** The confirmed choice as an attempt keeps it: with all, also the listed Bots turned off. */
export type ConfirmedBots = { mode: BotAccessChoice['mode']; botIds: string[]; offIds: string[] }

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

export const ownBots = (teamId: string, ownerId: string, session?: ClientSession) =>
  agentConversations()
    .find(
      { userId: ownerId, teamId, avatar: { $type: 'string' } },
      {
        projection: {
          ...ACCOUNT_BOT,
          madeByOwner: 1,
          migratedBot: 1,
          title: 1,
          avatarBackground: 1,
        },
        session,
      },
    )
    .toArray()

/**
 * The Bots a person confirms by name before choosing all: their live ones here and, for an account
 * already connected, only those with no choice of their own on it. The version is of what the
 * list says, so a Bot that came, left, was renamed or was turned off meanwhile makes another one.
 */
export async function botsToConfirm(
  { teamId, ownerId, connection }: Omit<Scope, 'connection'> & { connection?: string },
  session?: ClientSession,
) {
  const store = connectionPolicyStoreIn(session)
  const bots = []

  for (const bot of await ownBots(teamId, ownerId, session)) {
    // The app checks every Bot on this list by default. A migrated Bot needs an individual pick.
    if (bot.migratedBot || !takesAccountsOf(bot, ownerId, teamId)) continue
    const own = connection && (await store.read({ teamId, botId: bot.sessionId, connection }))

    if (own && !own.inherited) continue
    bots.push({
      sessionId: bot.sessionId,
      title: bot.title,
      avatar: bot.avatar,
      ...(bot.avatarBackground ? { avatarBackground: bot.avatarBackground } : {}),
      madeByOwner: bot.madeByOwner === true,
    })
  }
  const seen = bots
    .map(({ sessionId, title, madeByOwner }) => JSON.stringify([sessionId, title, madeByOwner]))
    .sort((one, other) => (one < other ? -1 : 1))

  return { version: createHash('sha256').update(seen.join('\n')).digest('hex'), bots }
}

/** Reads the owner's word against the list as it is now; one given over an older list is refused. */
export async function confirmBots(
  scope: Parameters<typeof botsToConfirm>[0],
  choice: BotAccessChoice,
  session?: ClientSession,
): Promise<ConfirmedBots> {
  const { mode, botIds: named } = choice

  if (mode === 'selected') return { mode, botIds: named, offIds: [] }
  const { version, bots } = await botsToConfirm(scope, session)
  const listed = bots.map(({ sessionId }) => sessionId)

  if (version !== choice.listVersion || named.some((id) => !listed.includes(id))) throw changed()

  return { mode, botIds: named, offIds: listed.filter((id) => !named.includes(id)) }
}

/**
 * What an attempt keeps for a new account; a reconnection takes no choice. Runs before anything is
 * opened at the service: a list that changed asks for the word again.
 */
export const confirmNewAccountBots = async (args: {
  teamId: string
  userId: string
  reconnect?: string
  botAccess?: BotAccessChoice
}) =>
  args.botAccess && !args.reconnect
    ? {
        botAccess: await confirmBots({ teamId: args.teamId, ownerId: args.userId }, args.botAccess),
      }
    : {}

/**
 * Saves the choice in the caller's transaction. A Bot's own choice is kept: choosing all opens
 * no Bot its owner closed and changes no custom level, one with no action included. Naming a Bot
 * opens it only when it has no choice of its own; one closed meanwhile means the list was old, so
 * nothing is saved. With all, a named Bot that all does not reach on its own is opened for this
 * account alone, and a listed one left off is closed. Picking closes the Bots left out, and writes
 * it down so no older screen opens them again.
 */
async function saveBotAccess(
  { teamId, ownerId, connection }: Scope,
  { mode, ...choice }: ConfirmedBots,
  session: ClientSession,
  expectedRevision = 0,
): Promise<void> {
  const store = connectionPolicyStoreIn(session)
  const all = { teamId, botId: allBotsOf(ownerId), connection }

  if (((await store.read(all))?.revision ?? 0) !== expectedRevision) throw changed()
  const named = new Set(choice.botIds)
  const off = new Set(choice.offIds)
  const write = async (botId: string, policy: typeof ALL | typeof NONE, revision: number) => {
    if (!(await store.save({ teamId, botId, connection }, policy, revision, ownerId)))
      throw changed()
  }

  for (const bot of await ownBots(teamId, ownerId, session)) {
    if (mode === 'all' && bot.migratedBot) continue
    const { sessionId } = bot
    const current = await store.read({ teamId, botId: sessionId, connection })

    if (named.has(sessionId) && takesAccountsOf(bot, ownerId, teamId)) {
      if (current?.mode === 'none') throw changed()
      const follows = mode === 'all' && followsAllBots(bot, ownerId, teamId)

      if (!follows && (!current || current.inherited)) await write(sessionId, ALL, 0)
    } else if (off.has(sessionId)) {
      if (!current || current.inherited) await write(sessionId, NONE, 0)
    } else if (mode === 'selected' && policyGrantsAny(current)) {
      await write(sessionId, NONE, current?.revision ?? 0)
    }
  }
  await write(all.botId, mode === 'all' ? ALL : NONE, expectedRevision)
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

/** The list for one account already connected, which has to be the person's own. */
export async function botsToConfirmOn(teamId: string, ownerId: string, id: string) {
  if (!(await composioConnections().countDocuments(ownRow(teamId, ownerId, id)))) throw notFound()

  return botsToConfirm({ teamId, ownerId, connection: catalogConnectionKey(id) })
}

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
    const scope = { teamId, ownerId, connection: catalogConnectionKey(id) }

    await saveBotAccess(scope, await confirmBots(scope, choice, session), session, revision)
  })

  return { mode: choice.mode, revision: revision + 1 }
}
