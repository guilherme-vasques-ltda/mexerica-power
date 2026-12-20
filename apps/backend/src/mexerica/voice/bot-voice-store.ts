import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { accountDeletionRequested } from './key-store'

import type { BotVoice } from './bot-voice'

type BotVoiceDoc = {
  /** The Bot's session id. */
  _id: string
  teamId: string
  /** The Bot's maker, whose account the choice goes with. */
  userId: string
  choice: BotVoice
  updatedAt: Date
}

export type BotVoiceStore = {
  /** The saved choices of these Bots, by Bot; a Bot with none is left out. */
  saved(botIds: string[]): Promise<Map<string, unknown>>
  save(bot: { botId: string; teamId: string; userId: string }, choice: BotVoice): Promise<void>
}

/** How each Bot speaks, in a collection of Mexerica's own, apart from the Bot's own record. */
export const botVoiceCollection = () => db().collection<BotVoiceDoc>('mexerica_bot_voice')

export const eraseAccountBotVoices = (userId: string) => botVoiceCollection().deleteMany({ userId })

/**
 * A choice saved while its maker's account deletion is asked for never outlives it: the request is
 * checked after the write, so a save that lands after the last cleanup removes itself.
 */
export function mongoBotVoiceStore(deletionRequested = accountDeletionRequested): BotVoiceStore {
  return {
    async saved(botIds) {
      const docs = await botVoiceCollection()
        .find({ _id: { $in: botIds } }, { projection: { choice: 1 } })
        .toArray()

      return new Map(docs.map((doc) => [doc._id, doc.choice]))
    },
    async save({ botId, teamId, userId }, choice) {
      await botVoiceCollection().updateOne(
        { _id: botId },
        { $set: { teamId, userId, choice, updatedAt: new Date() } },
        { upsert: true },
      )
      if (!(await deletionRequested(userId))) return
      await eraseAccountBotVoices(userId)
      throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
    },
  }
}
