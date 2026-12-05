// A bot's transcription choice, kept on its WhatsApp number beside `settings`: an older server
// reads those with a strict schema, and removing the number removes this with it. Every change
// raises `transcriptionRev`; `transcriptionSynced` is the last one the bridge confirmed.
import { whatsappNumberCollection } from '@/mexerica/whatsapp/numbers'

import { readTranscriptionSettings, TRANSCRIPTION_MEDIA } from './settings'

import type { BotTranscriptionSettings, TranscriptionMedia } from './settings'

type Stored = { transcription?: unknown; transcriptionRev?: number; transcriptionSynced?: number }

export type BotChoice = { settings: BotTranscriptionSettings; rev: number; synced: number }

const PROJECTION = { transcription: 1, transcriptionRev: 1, transcriptionSynced: 1 }
const ACTIVE = { retired: { $ne: true as const } }

const choiceOf = (doc: Stored): BotChoice => ({
  settings: readTranscriptionSettings(doc.transcription),
  rev: doc.transcriptionRev ?? 0,
  synced: doc.transcriptionSynced ?? 0,
})

/** The bot's saved choice and its revisions; with no number, everything off. */
export async function botChoice(botId: string): Promise<BotChoice> {
  const doc = (await whatsappNumberCollection().findOne(
    { _id: botId, ...ACTIVE },
    { projection: PROJECTION },
  )) as Stored | null

  return choiceOf(doc ?? {})
}

/** The bot's saved choice; every value missing or invalid reads as off. */
export async function botTranscriptionSettings(botId: string): Promise<BotTranscriptionSettings> {
  return (await botChoice(botId)).settings
}

/**
 * Sets only the values sent, each on its own path, on the live number, and raises its revision;
 * null when the bot has no number record.
 */
export async function saveBotTranscriptionSettings(
  botId: string,
  patch: Partial<BotTranscriptionSettings>,
): Promise<BotChoice | null> {
  const paths: Record<string, unknown> = {}

  for (const [name, value] of Object.entries(patch) as [string, unknown][]) {
    if (value !== undefined) paths[`transcription.${name}`] = value
  }
  const doc = (await whatsappNumberCollection().findOneAndUpdate(
    { _id: botId, ...ACTIVE },
    { $set: { ...paths, updatedAt: new Date() }, $inc: { transcriptionRev: 1 } },
    { returnDocument: 'after', projection: PROJECTION },
  )) as Stored | null

  return doc ? choiceOf(doc) : null
}

/** Records that the bridge holds this revision, unless a newer one was saved meanwhile. */
export async function markSynced(botId: string, rev: number): Promise<void> {
  await whatsappNumberCollection().updateOne(
    { _id: botId, ...ACTIVE, transcriptionRev: rev },
    { $max: { transcriptionSynced: rev } },
  )
}

/**
 * Forgets that the bridge holds the bot's choice, so the sweep sends it again unless a sync
 * confirms it first. A bot that never chose anything has nothing to send.
 */
export async function unconfirmBot(botId: string): Promise<void> {
  await whatsappNumberCollection().updateOne(
    { _id: botId, ...ACTIVE, transcriptionRev: { $gt: 0 } },
    { $set: { transcriptionSynced: -1 } },
  )
}

/**
 * Raises the revision of every bot of this owner that has a choice: whether media may be kept
 * depends on their key, so the sweep sends each choice again, and the bridge refuses any sync
 * that read the key before it changed.
 */
export async function unconfirmOwnerBots(ownerId: string): Promise<void> {
  await whatsappNumberCollection().updateMany(
    { ownerId, ...ACTIVE, transcriptionRev: { $gt: 0 } },
    { $inc: { transcriptionRev: 1 } },
  )
}

/** Linked numbers whose last choice the bridge has not confirmed yet. */
export async function unsyncedBots(): Promise<string[]> {
  const docs = await whatsappNumberCollection()
    .find(
      {
        ...ACTIVE,
        state: { $in: ['connected', 'reconnecting'] },
        $expr: { $gt: ['$transcriptionRev', { $ifNull: ['$transcriptionSynced', 0] }] },
      },
      { projection: { _id: 1 } },
    )
    .limit(200)
    .toArray()

  return docs.map((doc) => doc._id)
}

/** The media kinds the owner turned on, in a fixed order. */
export function mediaTurnedOn(settings: BotTranscriptionSettings): TranscriptionMedia[] {
  return TRANSCRIPTION_MEDIA.filter((media) => settings[media])
}
