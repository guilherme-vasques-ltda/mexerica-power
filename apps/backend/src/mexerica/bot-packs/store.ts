import { db } from '@/lib/db'

import { MAX_LOADED } from './model'

import type { LoadedPack, PackStates } from './model'

export type BotPackRow = {
  /** The Bot's conversation id. */
  _id: string
  teamId: string
  ownerId: string
  states: PackStates
  updatedAt: Date
}

export type SessionPackRow = {
  /** `<bot id>:<session id>`: what one session loaded for one Bot. */
  _id: string
  botId: string
  sessionId: string
  teamId: string
  ownerId: string
  loaded: LoadedPack[]
  updatedAt: Date
}

export const BOT_PACKS_COLLECTION = 'mexerica_bot_packs'
export const BOT_PACK_SESSIONS_COLLECTION = 'mexerica_bot_pack_sessions'

export const botPacks = () => db().collection<BotPackRow>(BOT_PACKS_COLLECTION)
export const botPackSessions = () => db().collection<SessionPackRow>(BOT_PACK_SESSIONS_COLLECTION)

type Titular = { botId: string; teamId: string; ownerId: string }

export type PackStore = {
  states(bot: Titular): Promise<PackStates>
  saveStates(bot: Titular, states: PackStates, now: Date): Promise<void>
  loaded(bot: Titular, sessionId: string): Promise<LoadedPack[]>
  saveLoaded(bot: Titular, sessionId: string, loaded: LoadedPack[], now: Date): Promise<void>
  /** Forgets what every session of the Bot loaded: a new choice of states starts them clean. */
  clearLoaded(bot: Titular): Promise<void>
}

const sessionKey = (botId: string, sessionId: string) => `${botId}:${sessionId}`

/** The stored row counts only while the Bot still has the same owner: a Bot handed over starts at `always`. */
export const mongoPackStore: PackStore = {
  async states({ botId, ownerId, teamId }) {
    const row = await botPacks().findOne({ _id: botId, ownerId, teamId })

    return row?.states ?? {}
  },
  async saveStates({ botId, ownerId, teamId }, states, now) {
    await botPacks().updateOne(
      { _id: botId },
      { $set: { teamId, ownerId, states, updatedAt: now } },
      { upsert: true },
    )
  },
  async loaded({ botId, ownerId, teamId }, sessionId) {
    const row = await botPackSessions().findOne({
      _id: sessionKey(botId, sessionId),
      ownerId,
      teamId,
    })

    return row?.loaded ?? []
  },
  async clearLoaded({ botId }) {
    await botPackSessions().deleteMany({ botId })
  },
  async saveLoaded({ botId, ownerId, teamId }, sessionId, loaded, now) {
    const _id = sessionKey(botId, sessionId)

    if (loaded.length === 0) {
      await botPackSessions().deleteOne({ _id })

      return
    }
    await botPackSessions().updateOne(
      { _id },
      {
        $set: {
          botId,
          sessionId,
          teamId,
          ownerId,
          loaded: loaded.slice(-MAX_LOADED),
          updatedAt: now,
        },
      },
      { upsert: true },
    )
  },
}

export const eraseBotPacks = async (filter: { teamId: string } | { ownerId: string }) => {
  await Promise.all([botPacks().deleteMany(filter), botPackSessions().deleteMany(filter)])
}
