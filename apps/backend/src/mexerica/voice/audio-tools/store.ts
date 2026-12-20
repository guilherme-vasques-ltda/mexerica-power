// Where the audio tools keep their state: each person's choice per service, and each Bot's use per
// day, which also holds the daily limit. Both in collections of Mexerica's own.
import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { accountDeletionRequested } from '../key-store'

import { audioChoiceOf } from './choice'

import type { AudioToolsChoice } from './choice'
import type { AudioTool } from './limits'
import type { VoiceProvider } from '../capabilities'

type ChoiceDoc = {
  /** `${userId}:${service}`. */
  _id: string
  userId: string
  service: VoiceProvider
  choice: AudioToolsChoice
  updatedAt: Date
}

type UsageDoc = {
  /** `${botId}:${day}`. */
  _id: string
  botId: string
  teamId: string
  /** The Bot's maker, whose key paid. */
  payerUserId: string
  day: string
  count: number
  byTool: Partial<Record<AudioTool, number>>
  expiresAt: Date
}

export type AudioToolsStore = {
  read(userId: string, service: VoiceProvider): Promise<AudioToolsChoice>
  save(userId: string, service: VoiceProvider, choice: AudioToolsChoice): Promise<void>
}

export type AudioUsageBot = { botId: string; teamId: string; payerUserId: string }

export type AudioUsageStore = {
  /** Takes one call of the Bot's day, or false once the day's limit is spent. */
  reserve(bot: AudioUsageBot, day: string, limit: number): Promise<boolean>
  /** Records the call that went through, or gives the taken one back. */
  settle(botId: string, day: string, tool: AudioTool, ok: boolean): Promise<void>
}

/** The use of a day is kept this long, for the person to see what their Bots spent. */
const USAGE_KEPT_MS = 90 * 24 * 60 * 60 * 1000

export const audioChoiceCollection = () => db().collection<ChoiceDoc>('mexerica_voice_audio_tools')
export const audioUsageCollection = () => db().collection<UsageDoc>('mexerica_voice_audio_usage')

export const eraseAccountAudioTools = async (userId: string) => {
  await audioChoiceCollection().deleteMany({ userId })
  await audioUsageCollection().deleteMany({ payerUserId: userId })
}

/** The day a call counts in, by UTC date. */
export const usageDay = (at: Date) => at.toISOString().slice(0, 10)

let indexed: Promise<unknown> | undefined

const ready = () => {
  indexed ??= audioUsageCollection()
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch((error: unknown) => {
      indexed = undefined
      throw error
    })

  return indexed
}

/**
 * A choice saved while its maker's account deletion is asked for never outlives it: the request is
 * checked after the write, as with each Bot's voice.
 */
export function mongoAudioToolsStore(
  deletionRequested = accountDeletionRequested,
): AudioToolsStore {
  return {
    async read(userId, service) {
      const doc = await audioChoiceCollection().findOne({ _id: `${userId}:${service}` })

      return audioChoiceOf(doc?.choice)
    },
    async save(userId, service, choice) {
      await audioChoiceCollection().updateOne(
        { _id: `${userId}:${service}` },
        { $set: { userId, service, choice, updatedAt: new Date() } },
        { upsert: true },
      )
      if (!(await deletionRequested(userId))) return
      await eraseAccountAudioTools(userId)
      throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
    },
  }
}

export function mongoAudioUsageStore(now: () => Date = () => new Date()): AudioUsageStore {
  return {
    async reserve(bot, day, limit) {
      await ready()
      try {
        await audioUsageCollection().updateOne(
          { _id: `${bot.botId}:${day}`, count: { $lt: limit } },
          {
            $inc: { count: 1 },
            $setOnInsert: {
              ...bot,
              day,
              byTool: {},
              expiresAt: new Date(now().getTime() + USAGE_KEPT_MS),
            },
          },
          { upsert: true },
        )

        return true
      } catch (error) {
        // The day's row is at its limit, so the upsert found no row to raise and met the key.
        if (error instanceof MongoServerError && error.code === 11000) return false
        throw error
      }
    },
    async settle(botId, day, tool, ok) {
      await audioUsageCollection().updateOne(
        { _id: `${botId}:${day}` },
        ok ? { $inc: { [`byTool.${tool}`]: 1 } } : { $inc: { count: -1 } },
      )
    },
  }
}
