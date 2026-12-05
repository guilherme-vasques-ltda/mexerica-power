// Each person's choice for the bot's reactions and emoji, in a collection of Mexerica's own.
// Absent means on: the bot reacts and may use emoji unless the person turned it off.
import { db } from '@/lib/db'

type PreferenceDoc = { _id: string; botReactions: boolean; updatedAt: Date }

export type ReactionPreferenceStore = {
  botReactions: (userId: string) => Promise<boolean>
  setBotReactions: (userId: string, on: boolean) => Promise<void>
}

const preferences = () => db().collection<PreferenceDoc>('mexerica_reaction_preferences')

export function mongoReactionPreferenceStore(): ReactionPreferenceStore {
  return {
    botReactions: async (userId) => {
      const doc = await preferences().findOne({ _id: userId }, { projection: { botReactions: 1 } })

      return doc?.botReactions !== false
    },
    setBotReactions: async (userId, on) => {
      await preferences().updateOne(
        { _id: userId },
        { $set: { botReactions: on, updatedAt: new Date() } },
        { upsert: true },
      )
    },
  }
}
