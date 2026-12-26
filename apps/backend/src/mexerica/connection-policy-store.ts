/* eslint-disable max-lines -- the file was at the limit; the choice for all of a person's Bots adds its lines */
import { agentConversations } from '@/lib/agent/db'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { ACCOUNT_BOT, takesAccountsOf } from './account-bot'
import { withTeamRow } from './composio-connection-slots'
import { normalizeId } from './composio-departure-marks'
import { teamConnectionsOn } from './composio-team-connections'
import { decideConnectionAction } from './connection-policy'

import type {
  ClassifiedAction,
  ConnectionDecision,
  ConnectionEffect,
  ConnectionPolicy,
  ConnectionPolicyMode,
} from './connection-policy'
import type { ClientSession, Collection, ObjectId } from 'mongodb'

/** One bot and one connection, both by stable id in one team. */
export type ConnectionPair = { teamId: string; botId: string; connection: string }

type StoredConnectionPolicy = ConnectionPair & {
  _id?: ObjectId
  mode: ConnectionPolicyMode
  effects: ConnectionEffect[]
  revision: number
  updatedBy: string
  updatedAt: Date
}

/**
 * The bot id an owner's choice for all their bots is saved under, those made later included. No
 * conversation has it, so a server that does not know it opens nothing.
 */
export const allBotsOf = (userId: string) => `*:${normalizeId(userId)}`
const isAllBots = (botId: string) => botId.startsWith('*:')

export type ConnectionPolicyStore = {
  /** The bot's own choice, or its owner's choice for all their bots when it has none. */
  read(pair: ConnectionPair): Promise<ConnectionPolicy | null>
  /** Writes only over `expectedRevision`; returns null when someone else saved first. */
  save(
    pair: ConnectionPair,
    policy: Omit<ConnectionPolicy, 'revision'>,
    expectedRevision: number,
    actor: string,
  ): Promise<ConnectionPolicy | null>
}

const collection = (): Collection<StoredConnectionPolicy> =>
  db().collection<StoredConnectionPolicy>('mexerica_connection_policies')

export const connectionPolicyRevisions = (teamId: string, ids: string[]) =>
  collection()
    .find(
      { teamId, botId: { $in: [...ids, /^\*:/u] } },
      { projection: { botId: 1, connection: 1, revision: 1 } },
    )
    .sort({ botId: 1, connection: 1 })
    .toArray()

let indexes: Promise<unknown> | undefined

function ensureIndexes() {
  indexes ??= collection()
    .createIndex(
      { teamId: 1, botId: 1, connection: 1 },
      { unique: true, name: 'mexerica_connection_policies_pair' },
    )
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

const pairFilter = ({ teamId, botId, connection }: ConnectionPair) => ({
  teamId,
  botId,
  connection,
})

const isDuplicateKey = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000

/** Creates the pair index; call before a transaction, where an index cannot be created. */
export const ensureConnectionPolicyIndexes = () => ensureIndexes()

const FOLLOWS_ALL = { ...ACCOUNT_BOT, madeByOwner: 1 } as const

/** Whether the owner's choice for all their bots reaches this one. */
export const followsAllBots = (
  bot: Parameters<typeof takesAccountsOf>[0] & { madeByOwner?: true },
  ownerId: string,
  teamId: string,
) => takesAccountsOf(bot, ownerId, teamId) && bot.madeByOwner === true

/** The connections a bot uses only through its owner's choice for all their bots. */
async function openThroughAll(teamId: string, botId: string, session?: ClientSession) {
  const bot = await agentConversations().findOne(
    { sessionId: botId, teamId },
    { projection: FOLLOWS_ALL, session },
  )

  if (!bot || !followsAllBots(bot, bot.userId, teamId)) return []
  const own = await collection().distinct('connection', { teamId, botId }, { session })
  const all = await collection()
    .find(
      { teamId, botId: allBotsOf(bot.userId), mode: 'all', connection: { $nin: own } },
      { projection: { connection: 1, mode: 1, effects: 1 }, session },
    )
    .toArray()

  return all.filter(({ connection }) => connection.startsWith('composio:'))
}

/**
 * What a bot with no choice of its own gets from its owner's choice for all their bots. Only
 * Mexerica Plugins connections have one, and only a live bot that same person is known to have
 * made takes it: one an agent made, or of unknown origin, waits for its owner to open it.
 */
async function inheritedPolicy(
  pair: ConnectionPair,
  session?: ClientSession,
): Promise<ConnectionPolicy | null> {
  if (!pair.connection.startsWith('composio:') || isAllBots(pair.botId)) return null
  const bot = await agentConversations().findOne(
    { sessionId: pair.botId, teamId: pair.teamId },
    { projection: FOLLOWS_ALL, session },
  )

  if (!bot || !followsAllBots(bot, bot.userId, pair.teamId)) return null
  const all = await collection().countDocuments(
    { ...pairFilter({ ...pair, botId: allBotsOf(bot.userId) }), mode: 'all' },
    { session },
  )

  return all ? { mode: 'all', effects: [], revision: 0, inherited: true } : null
}

/** The store, optionally inside a transaction so its writes commit with others or not at all. */
export const connectionPolicyStoreIn = (session?: ClientSession): ConnectionPolicyStore => ({
  async read(pair) {
    const doc = await collection().findOne(pairFilter(pair), {
      projection: { mode: 1, effects: 1, revision: 1 },
      session,
    })

    return doc
      ? { mode: doc.mode, effects: doc.effects, revision: doc.revision }
      : inheritedPolicy(pair, session)
  },

  async save(pair, policy, expectedRevision, actor) {
    if (!session) await ensureIndexes()
    const next = { ...policy, revision: expectedRevision + 1 }
    const fields = { ...next, updatedBy: actor, updatedAt: new Date() }

    if (expectedRevision === 0) {
      try {
        await collection().insertOne({ ...pairFilter(pair), ...fields }, { session })
      } catch (error) {
        if (isDuplicateKey(error)) return null
        throw error
      }

      return next
    }
    const result = await collection().updateOne(
      { ...pairFilter(pair), revision: expectedRevision },
      { $set: fields },
      { session },
    )

    return result.matchedCount ? next : null
  },
})

export const mongoConnectionPolicyStore: ConnectionPolicyStore = connectionPolicyStoreIn()

const DENIALS = {
  not_granted: 'This connection is not enabled for this bot. Ask its owner to enable it.',
  empty_selection: 'No action is enabled for this bot on this connection.',
  unclassified: 'This action is not classified yet, so only the all-actions choice can run it.',
  effect_not_allowed: 'This action needs a permission this bot does not have on this connection.',
  unverifiable: 'This call could not be fully verified, so it was not sent.',
} as const

function audit(pair: ConnectionPair, decision: ConnectionDecision, legacy: boolean) {
  logEvent(decision.allowed ? 'info' : 'warn', 'connection_policy.decision', {
    teamId: pair.teamId,
    botId: pair.botId,
    connection: pair.connection,
    revision: decision.revision,
    allowed: decision.allowed,
    reason: decision.allowed ? undefined : decision.reason,
    legacy,
  })
}

export const auditLegacyMcpDispatch = (pair: ConnectionPair) =>
  audit(pair, { allowed: true, revision: 0 }, true)

function refuse(decision: ConnectionDecision): never {
  const reason = decision.allowed ? 'not_granted' : decision.reason

  throw new AppError(403, 'connection_policy_denied', DENIALS[reason], { reason })
}

/**
 * The gate for every new server path that runs an action on a connection: no
 * policy means no execution. The policy is read right before the dispatch and
 * never cached, so a change saved before this call always wins.
 */
export async function authorizeConnectionDispatch<T>(
  pair: ConnectionPair,
  action: ClassifiedAction,
  dispatch: () => Promise<T>,
  store: ConnectionPolicyStore = mongoConnectionPolicyStore,
): Promise<T> {
  const decision = decideConnectionAction(await store.read(pair), action)

  audit(pair, decision, false)
  if (!decision.allowed) refuse(decision)

  return dispatch()
}

/**
 * For the paths that existed before this policy. A pair nobody configured keeps
 * the rules it had, which this never widens; once its owner saves a choice, the
 * policy applies on top of those rules, and closing it never reopens them.
 * Returns whether the pair is configured; a null action only asks that.
 */
export async function enforceConfiguredConnectionPolicy(
  pair: ConnectionPair,
  action: ClassifiedAction | null,
  store: ConnectionPolicyStore = mongoConnectionPolicyStore,
): Promise<boolean> {
  const policy = await store.read(pair)

  if (!policy) return false
  if (!action) return true
  const decision = decideConnectionAction(policy, action)

  audit(pair, decision, true)
  if (!decision.allowed) refuse(decision)

  return true
}

/** A member's own connection on the paths that existed before: runs it under the Bot's choice, once made. */
export const enforcePersonalConnectionPolicy = (
  claims: { tid: string; botId: string },
  credential: { _id: { toHexString(): string } },
) =>
  enforceConfiguredConnectionPolicy(
    {
      teamId: claims.tid,
      botId: claims.botId,
      connection: `personal:${credential._id.toHexString()}`,
    },
    { effects: null, verified: true },
  )

/** Every choice in force for a bot: its own, and what it has only through the one for all of them. */
export async function choicesInForce(teamId: string, botId: string, session?: ClientSession) {
  const own = await collection()
    .find({ teamId, botId }, { projection: { connection: 1, mode: 1, effects: 1 }, session })
    .toArray()

  return [...own, ...(await openThroughAll(teamId, botId, session))]
}

/**
 * A Bot that another Bot creates starts with its maker's choices, as it starts
 * with its maker's credential selection: never more than the maker has now. What the maker has
 * only through its owner's choice for all their bots is written down as the new Bot's own.
 */
export async function inheritConnectionPolicies(
  teamId: string,
  makerId: string,
  botId: string,
  actor: string,
): Promise<void> {
  const copy = async (session?: ClientSession) => {
    const choices = await choicesInForce(teamId, makerId, session)

    if (!choices.length) return
    if (!session) await ensureIndexes()
    // A conversation's id is its client's, so a first message sent again copies over itself.
    await collection().bulkWrite(
      choices.map(({ connection, mode, effects }) => {
        const pair = { teamId, botId, connection }
        const row = { ...pair, mode, effects, revision: 1, updatedBy: actor, updatedAt: new Date() }

        return { replaceOne: { filter: pair, replacement: row, upsert: true } }
      }),
      { session },
    )
  }

  if (!teamConnectionsOn() && !(await openThroughAll(teamId, makerId)).length) return copy()
  await ensureIndexes()
  // Under the team's row, as a change of space is: a choice it closed is never copied open after.
  await withTeamRow(teamId, copy)
}

const closedBy = (actor: string) => ({
  mode: 'none' as const,
  effects: [],
  updatedBy: actor,
  updatedAt: new Date(),
})

/** Closes every bot's choice for these connections, in the caller's transaction when there is one. */
export async function closeConnectionPolicies(
  connections: string[],
  actor: string,
  session?: ClientSession,
) {
  await collection().updateMany(
    { connection: { $in: connections }, mode: { $ne: 'none' } },
    { $set: closedBy(actor), $inc: { revision: 1 } },
    { session },
  )
}

/** In the caller's transaction, closes the choices for `connection` of the bots `keep` turns down. */
export async function closeConnectionPoliciesExcept(
  connection: string,
  keep: (pair: ConnectionPair) => Promise<boolean>,
  actor: string,
  session: ClientSession,
) {
  for (const pair of await collection()
    .find(
      { connection, mode: { $ne: 'none' } },
      { session, projection: { _id: 0, teamId: 1, botId: 1, connection: 1 } },
    )
    .toArray()) {
    if (!(await keep(pair))) await closeConnectionPolicy(pair, actor, session)
  }
}

/**
 * In the caller's transaction, closes one bot's choice for `connection` when it has one that
 * is not closed already; with `create`, a pair with no choice gets a closed one, which applies
 * over the older rules. The pair index must exist before the transaction starts.
 */
export async function closeConnectionPolicy(
  pair: ConnectionPair,
  actor: string,
  session: ClientSession,
  options: { create?: boolean } = {},
): Promise<void> {
  const fields = closedBy(actor)

  await collection().updateOne(
    { ...pairFilter(pair), mode: { $ne: 'none' } },
    { $set: fields, $inc: { revision: 1 } },
    { session },
  )
  if (!options.create) return
  await collection().updateOne(
    pairFilter(pair),
    { $setOnInsert: { ...pairFilter(pair), ...fields, revision: 1 } },
    { upsert: true, session },
  )
}
