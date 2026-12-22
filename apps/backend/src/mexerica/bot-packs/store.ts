import { db } from '@/lib/db'

import { MAX_LOADED, NO_SESSION_PACKS } from './model'

import type { LoadedPack, PackStates, SessionPacks } from './model'
import type { Document } from 'mongodb'

export type BotPackRow = {
  /** The Bot's conversation id. */
  _id: string
  teamId: string
  ownerId: string
  states: PackStates
  /** Grows with every new choice of states; a load made under an older one no longer counts. */
  generation?: number
  updatedAt: Date
}

/**
 * One session's packs and turns in a single document, so each load, drop and new turn is one atomic
 * step in one order.
 */
export type SessionPackRow = {
  /** `<bot id>:<session id>`. */
  _id: string
  botId: string
  sessionId: string
  teamId: string
  ownerId: string
  /** The Bot's generation this row belongs to; a newer one starts it empty. */
  generation: number
  /** The order of the latest turn begun. */
  seq: number
  /** The latest turns and their order. A turn that left the list has no order, so no load counts for it. */
  turns: { key: string; order: number }[]
  packs: LoadedPack[]
  updatedAt: Date
}

export const BOT_PACKS_COLLECTION = 'mexerica_bot_packs'
export const BOT_PACK_SESSIONS_COLLECTION = 'mexerica_bot_pack_sessions'
export const MAX_TURNS = 50

export const botPacks = () => db().collection<BotPackRow>(BOT_PACKS_COLLECTION)
export const botPackSessions = () => db().collection<SessionPackRow>(BOT_PACK_SESSIONS_COLLECTION)

type Titular = { botId: string; teamId: string; ownerId: string }

export type PackStore = {
  /** The states and their generation, read together so a decision never mixes two revisions. */
  bot(bot: Titular): Promise<{ states: PackStates; generation: number }>
  /** Replaces the states and starts a new generation, so every earlier load stops counting. */
  saveStates(bot: Titular, states: PackStates, now: Date): Promise<void>
  session(bot: Titular, sessionId: string, generation: number): Promise<SessionPacks>
  /**
   * Gives the turn its order, the same one if it already has it, and forgets loads of packs the Bot
   * no longer has. Nothing is written when the states changed since `generation` was read.
   */
  beginTurn(
    bot: Titular,
    sessionId: string,
    generation: number,
    turn: { turn: string; known: string[]; now: Date },
  ): Promise<SessionPacks>
  /**
   * Loads a pack for the turns that begin after now. False, with nothing written, when the pack was
   * loaded or dropped since `rev` was read (0 for no entry), or the generation or limit moved.
   */
  load(
    bot: Titular,
    sessionId: string,
    generation: number,
    pack: { id: string; rev: number },
    now: Date,
  ): Promise<boolean>
  /** Drops a pack at once and always leaves a record, so a load decided before it is refused. */
  drop(bot: Titular, sessionId: string, generation: number, id: string, now: Date): Promise<void>
}

const itemKey = (botId: string, sessionId: string) => `${botId}:${sessionId}`
const literal = (value: unknown): Document => ({ $literal: value })
const without = (id: string): Document => ({
  $filter: { input: '$packs', as: 'pack', cond: { $ne: ['$$pack.id', literal(id)] } },
})
const isDuplicate = (error: unknown) => (error as { code?: unknown } | null)?.code === 11000

function sessionPacks(
  row: SessionPackRow | null,
  { ownerId, teamId }: Titular,
  generation: number,
): SessionPacks {
  if (row?.generation !== generation || row.ownerId !== ownerId || row.teamId !== teamId)
    return NO_SESSION_PACKS
  const orders = new Map(row.turns.map(({ key, order }) => [key, order]))

  return { packs: row.packs, order: (turn) => (turn && orders.get(turn)) || 0 }
}

/** The stored row counts only while the Bot still has the same owner: a Bot handed over starts at `always`. */
export const mongoPackStore: PackStore = {
  async bot({ botId, ownerId, teamId }) {
    const row = await botPacks().findOne({ _id: botId, ownerId, teamId })

    return { states: row?.states ?? {}, generation: row?.generation ?? 0 }
  },
  async saveStates({ botId, ownerId, teamId }, states, now) {
    const row = await botPacks().findOneAndUpdate(
      { _id: botId },
      { $set: { teamId, ownerId, states, updatedAt: now }, $inc: { generation: 1 } },
      { upsert: true, returnDocument: 'after' },
    )

    await botPackSessions().deleteMany({ botId, generation: { $lt: row?.generation ?? 0 } })
  },
  async session(bot, sessionId, generation) {
    const row = await botPackSessions().findOne({ _id: itemKey(bot.botId, sessionId) })

    return sessionPacks(row, bot, generation)
  },
  async beginTurn(bot, sessionId, generation, { turn, known, now }) {
    const { botId, ownerId, teamId } = bot
    const same = {
      $and: [
        { $eq: ['$generation', generation] },
        { $eq: ['$ownerId', literal(ownerId)] },
        { $eq: ['$teamId', literal(teamId)] },
      ],
    }
    const begun = { $in: [literal(turn), '$turns.key'] }
    const update = [
      {
        $set: {
          botId: literal(botId),
          sessionId: literal(sessionId),
          teamId: literal(teamId),
          ownerId: literal(ownerId),
          generation,
          seq: { $ifNull: ['$seq', 0] },
          turns: { $cond: [same, '$turns', []] },
          packs: {
            $cond: [
              same,
              {
                $filter: {
                  input: '$packs',
                  as: 'pack',
                  cond: {
                    $or: [
                      { $in: ['$$pack.id', literal(known)] },
                      { $gt: ['$$pack.dropped', null] },
                    ],
                  },
                },
              },
              [],
            ],
          },
          updatedAt: now,
        },
      },
      { $set: { seq: { $cond: [begun, '$seq', { $add: ['$seq', 1] }] } } },
      {
        $set: {
          turns: {
            $cond: [
              begun,
              '$turns',
              {
                $slice: [
                  { $concatArrays: ['$turns', [{ key: literal(turn), order: '$seq' }]] },
                  -MAX_TURNS,
                ],
              },
            ],
          },
        },
      },
    ]
    const attempt = () =>
      botPackSessions().findOneAndUpdate(
        { _id: itemKey(botId, sessionId), generation: { $lte: generation } },
        update,
        { upsert: true, returnDocument: 'after' },
      )

    // A duplicate key is either another first turn landing beside this one, which a second try
    // joins, or a row of a newer generation, under which this reading of the states is void.
    try {
      return sessionPacks(await attempt(), bot, generation)
    } catch (error) {
      if (!isDuplicate(error)) throw error
    }
    try {
      return sessionPacks(await attempt(), bot, generation)
    } catch (error) {
      if (!isDuplicate(error)) throw error

      return NO_SESSION_PACKS
    }
  },
  async load({ botId, ownerId, teamId }, sessionId, generation, { id, rev }, now) {
    const result = await botPackSessions().updateOne(
      {
        _id: itemKey(botId, sessionId),
        ownerId,
        teamId,
        generation,
        packs: rev === 0 ? { $not: { $elemMatch: { id } } } : { $elemMatch: { id, rev } },
        $expr: { $lt: [{ $size: without(id) }, MAX_LOADED] },
      },
      [
        {
          $set: {
            packs: {
              $concatArrays: [without(id), [{ id: literal(id), rev: rev + 1, since: '$seq' }]],
            },
            updatedAt: now,
          },
        },
      ],
    )

    return result.modifiedCount === 1
  },
  async drop({ botId, ownerId, teamId }, sessionId, generation, id, now) {
    const current = {
      $ifNull: [
        {
          $first: {
            $filter: { input: '$packs', as: 'pack', cond: { $eq: ['$$pack.id', literal(id)] } },
          },
        },
        { rev: 0, since: '$seq' },
      ],
    }

    await botPackSessions().updateOne(
      { _id: itemKey(botId, sessionId), ownerId, teamId, generation },
      [
        {
          $set: {
            packs: {
              $concatArrays: [
                without(id),
                [
                  {
                    $let: {
                      vars: { current },
                      in: {
                        id: literal(id),
                        rev: { $add: ['$$current.rev', 1] },
                        since: '$$current.since',
                        dropped: '$seq',
                      },
                    },
                  },
                ],
              ],
            },
            updatedAt: now,
          },
        },
      ],
    )
  },
}

export const eraseBotPacks = async (filter: { teamId: string } | { ownerId: string }) => {
  await Promise.all([botPacks().deleteMany(filter), botPackSessions().deleteMany(filter)])
}
