// Whether a team shows link previews (MEP-1100) and maps (MEP-1101) in chat (owner's decision 3A
// on MEP-1110), and whether its Bots add visuals to their answers: on by default, an
// administrator may turn each off. Absent means on.
import { db } from '@/lib/db'

type SettingsDoc = {
  _id: string
  linkPreviews?: boolean
  maps?: boolean
  visuals?: boolean
  updatedAt: Date
  updatedBy: string
}

export type ChatPreviewSettings = { linkPreviews: boolean; maps: boolean; visuals: boolean }

export type ChatPreviewSettingsStore = {
  read: (teamId: string) => Promise<ChatPreviewSettings>
  /** Changes only the switches given; an older app that knows fewer switches keeps the others. */
  save: (teamId: string, settings: Partial<ChatPreviewSettings>, userId: string) => Promise<void>
}

export const chatPreviewSettings = () =>
  db().collection<SettingsDoc>('mexerica_chat_preview_settings')

export function mongoChatPreviewSettingsStore(): ChatPreviewSettingsStore {
  return {
    read: async (teamId) => {
      const doc = await chatPreviewSettings().findOne(
        { _id: teamId },
        { projection: { linkPreviews: 1, maps: 1, visuals: 1 } },
      )

      return {
        linkPreviews: doc?.linkPreviews !== false,
        maps: doc?.maps !== false,
        visuals: doc?.visuals !== false,
      }
    },
    save: async (teamId, settings, userId) => {
      await chatPreviewSettings().updateOne(
        { _id: teamId },
        { $set: { ...settings, updatedAt: new Date(), updatedBy: userId } },
        { upsert: true },
      )
    },
  }
}
