import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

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

export type ConnectionPolicyStore = {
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

/** The store, optionally inside a transaction so its writes commit with others or not at all. */
export const connectionPolicyStoreIn = (session?: ClientSession): ConnectionPolicyStore => ({
  async read(pair) {
    const doc = await collection().findOne(pairFilter(pair), {
      projection: { mode: 1, effects: 1, revision: 1 },
      session,
    })

    return doc && { mode: doc.mode, effects: doc.effects, revision: doc.revision }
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

/**
 * A Bot that another Bot creates starts with its maker's choices, as it starts
 * with its maker's credential selection: never more than the maker has now.
 */
export async function inheritConnectionPolicies(
  teamId: string,
  makerId: string,
  botId: string,
  actor: string,
): Promise<void> {
  const choices = await collection()
    .find({ teamId, botId: makerId }, { projection: { connection: 1, mode: 1, effects: 1 } })
    .toArray()

  if (!choices.length) return
  await ensureIndexes()
  await collection().insertMany(
    choices.map(({ connection, mode, effects }) => ({
      teamId,
      botId,
      connection,
      mode,
      effects,
      revision: 1,
      updatedBy: actor,
      updatedAt: new Date(),
    })),
  )
}

/**
 * Gives `to` every bot's choice for `from`, in the same mode and categories, inside the
 * caller's transaction. A bot without a choice for `from` gets none; a bot that already
 * has one for `to` keeps it.
 */
export async function copyConnectionPolicies(
  teamId: string,
  from: string,
  to: string,
  actor: string,
  session: ClientSession,
): Promise<void> {
  const choices = await collection()
    .find({ teamId, connection: from }, { projection: { botId: 1, mode: 1, effects: 1 }, session })
    .toArray()

  for (const { botId, mode, effects } of choices) {
    await collection().updateOne(
      { teamId, botId, connection: to },
      {
        $setOnInsert: {
          teamId,
          botId,
          connection: to,
          mode,
          effects,
          revision: 1,
          updatedBy: actor,
          updatedAt: new Date(),
        },
      },
      { upsert: true, session },
    )
  }
}

/** Closes one bot's choice for `connection`, when it has one that is not closed already. */
export async function closeConnectionPolicy(pair: ConnectionPair, actor: string): Promise<void> {
  await collection().updateOne(
    { ...pairFilter(pair), mode: { $ne: 'none' } },
    {
      $set: { mode: 'none', effects: [], updatedBy: actor, updatedAt: new Date() },
      $inc: { revision: 1 },
    },
  )
}
