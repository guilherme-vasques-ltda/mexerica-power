import { db } from '@/lib/db'

import { MAX_LOADED } from './model'

import type { LoadedPack, PackStates } from './model'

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

/** One document per pack a session loaded, so a load and a drop never overwrite each other. */
export type SessionPackRow = {
  /** `<bot id>:<session id>:<generation>:<pack id>`: a generation never touches another's documents. */
  _id: string
  botId: string
  sessionId: string
  teamId: string
  ownerId: string
  generation: number
  packId: string
  since: string
  dropTurn?: string
  updatedAt: Date
}

export const BOT_PACKS_COLLECTION = 'mexerica_bot_packs'
export const BOT_PACK_SESSIONS_COLLECTION = 'mexerica_bot_pack_sessions'

export const botPacks = () => db().collection<BotPackRow>(BOT_PACKS_COLLECTION)
export const botPackSessions = () => db().collection<SessionPackRow>(BOT_PACK_SESSIONS_COLLECTION)

type Titular = { botId: string; teamId: string; ownerId: string }

export type PackStore = {
  /** The states and their generation, read together so a decision never mixes two revisions. */
  bot(bot: Titular): Promise<{ states: PackStates; generation: number }>
  /** Replaces the states and starts a new generation, so every earlier load stops counting. */
  saveStates(bot: Titular, states: PackStates, now: Date): Promise<void>
  loaded(bot: Titular, sessionId: string, generation: number): Promise<LoadedPack[]>
  /** One load, atomic and repeatable: it never touches another pack's entry. */
  load(
    bot: Titular,
    sessionId: string,
    generation: number,
    pack: { id: string; since: string },
    now: Date,
  ): Promise<void>
  /** One drop, atomic: two drops of different packs, or of one, never undo each other. */
  drop(
    bot: Titular,
    sessionId: string,
    generation: number,
    id: string,
    turn: string,
    now: Date,
  ): Promise<void>
  /** Forgets entries exactly as they were read, so a load made meanwhile is kept. */
  forget(bot: Titular, sessionId: string, generation: number, entries: LoadedPack[]): Promise<void>
}

const itemKey = (botId: string, sessionId: string, generation: number, id: string) =>
  `${botId}:${sessionId}:${String(generation)}:${id}`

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
  async loaded({ botId, ownerId, teamId }, sessionId, generation) {
    const rows = await botPackSessions()
      .find({ botId, sessionId, ownerId, teamId, generation })
      .limit(MAX_LOADED)
      .toArray()

    return rows.map((row) => ({
      id: row.packId,
      since: row.since,
      ...(row.dropTurn === undefined ? {} : { dropTurn: row.dropTurn }),
    }))
  },
  async load({ botId, ownerId, teamId }, sessionId, generation, pack, now) {
    await botPackSessions().updateOne(
      { _id: itemKey(botId, sessionId, generation, pack.id) },
      {
        $set: {
          botId,
          sessionId,
          teamId,
          ownerId,
          generation,
          packId: pack.id,
          since: pack.since,
          updatedAt: now,
        },
        $unset: { dropTurn: '' },
      },
      { upsert: true },
    )
  },
  async drop({ botId }, sessionId, generation, id, turn, now) {
    await botPackSessions().updateOne(
      { _id: itemKey(botId, sessionId, generation, id), generation },
      { $set: { dropTurn: turn, updatedAt: now } },
    )
  },
  async forget({ botId }, sessionId, generation, entries) {
    await Promise.all(
      entries.map((entry) =>
        botPackSessions().deleteOne({
          _id: itemKey(botId, sessionId, generation, entry.id),
          generation,
          since: entry.since,
          dropTurn: entry.dropTurn ?? { $exists: false },
        }),
      ),
    )
  },
}

export const eraseBotPacks = async (filter: { teamId: string } | { ownerId: string }) => {
  await Promise.all([botPacks().deleteMany(filter), botPackSessions().deleteMany(filter)])
}
