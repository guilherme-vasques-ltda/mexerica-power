// A bot's transcription choice, kept on its WhatsApp number beside `settings`: an older server
// reads those with a strict schema, and removing the number removes this with it.
import { whatsappNumberCollection } from '@/mexerica/whatsapp/numbers'

import { readTranscriptionSettings, TRANSCRIPTION_MEDIA } from './settings'

import type { BotTranscriptionSettings, TranscriptionMedia } from './settings'

type Stored = { transcription?: unknown }

/** The bot's saved choice; every value missing or invalid reads as off. */
export async function botTranscriptionSettings(botId: string): Promise<BotTranscriptionSettings> {
  const doc = (await whatsappNumberCollection().findOne(
    { _id: botId, retired: { $ne: true } },
    { projection: { transcription: 1 } },
  )) as Stored | null

  return readTranscriptionSettings(doc?.transcription)
}

/**
 * Sets only the values sent, each on its own path, on the live number; null when the bot has no
 * number record. Returns the choice as saved.
 */
export async function saveBotTranscriptionSettings(
  botId: string,
  patch: Partial<BotTranscriptionSettings>,
): Promise<BotTranscriptionSettings | null> {
  const paths: Record<string, unknown> = {}

  for (const [name, value] of Object.entries(patch) as [string, unknown][]) {
    if (value !== undefined) paths[`transcription.${name}`] = value
  }
  const doc = (await whatsappNumberCollection().findOneAndUpdate(
    { _id: botId, retired: { $ne: true } },
    { $set: { ...paths, updatedAt: new Date() } },
    { returnDocument: 'after', projection: { transcription: 1 } },
  )) as Stored | null

  return doc ? readTranscriptionSettings(doc.transcription) : null
}

/** The media kinds the owner turned on, in a fixed order. */
export function mediaTurnedOn(settings: BotTranscriptionSettings): TranscriptionMedia[] {
  return TRANSCRIPTION_MEDIA.filter((media) => settings[media])
}
