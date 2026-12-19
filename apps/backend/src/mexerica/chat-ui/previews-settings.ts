// Whether a team shows link previews in chat (MEP-1100, owner's decision 3A on MEP-1110):
// on by default, an administrator may turn them off. Absent means on.
import { db } from '@/lib/db'

type SettingsDoc = { _id: string; linkPreviews: boolean; updatedAt: Date; updatedBy: string }

export type ChatPreviewSettings = { linkPreviews: boolean }

export type ChatPreviewSettingsStore = {
  read: (teamId: string) => Promise<ChatPreviewSettings>
  save: (teamId: string, settings: ChatPreviewSettings, userId: string) => Promise<void>
}

export const chatPreviewSettings = () =>
  db().collection<SettingsDoc>('mexerica_chat_preview_settings')

export function mongoChatPreviewSettingsStore(): ChatPreviewSettingsStore {
  return {
    read: async (teamId) => {
      const doc = await chatPreviewSettings().findOne(
        { _id: teamId },
        { projection: { linkPreviews: 1 } },
      )

      return { linkPreviews: doc?.linkPreviews !== false }
    },
    save: async (teamId, settings, userId) => {
      await chatPreviewSettings().updateOne(
        { _id: teamId },
        { $set: { linkPreviews: settings.linkPreviews, updatedAt: new Date(), updatedBy: userId } },
        { upsert: true },
      )
    },
  }
}
