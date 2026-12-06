// A bot's transcription choice, kept on its WhatsApp number beside `settings`: an older server
// reads those with a strict schema, and removing the number removes this with it. Every change
// raises `transcriptionRev`; `transcriptionSynced` is the last one the bridge confirmed.
import { whatsappNumberCollection } from '@/mexerica/whatsapp/numbers'

import { readTranscriptionSettings, TRANSCRIPTION_MEDIA } from './settings'

import type { BotTranscriptionSettings, TranscriptionMedia } from './settings'

type Stored = {
  transcription?: unknown
  transcriptionRev?: number
  transcriptionSynced?: number
  transcriptionOff?: Partial<Record<TranscriptionMedia, unknown>>
}

/** `off`: for each kind, the revision that last turned it off. */
export type BotChoice = {
  settings: BotTranscriptionSettings
  rev: number
  synced: number
  off: Partial<Record<TranscriptionMedia, number>>
}

const PROJECTION = {
  transcription: 1,
  transcriptionRev: 1,
  transcriptionSynced: 1,
  transcriptionOff: 1,
}
const ACTIVE = { retired: { $ne: true as const } }

const choiceOf = (doc: Stored): BotChoice => ({
  settings: readTranscriptionSettings(doc.transcription),
  rev: doc.transcriptionRev ?? 0,
  synced: doc.transcriptionSynced ?? 0,
  off: Object.fromEntries(
    TRANSCRIPTION_MEDIA.flatMap((media) => {
      const rev = doc.transcriptionOff?.[media]

      return typeof rev === 'number' ? [[media, rev]] : []
    }),
  ),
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
 * null when the bot has no number record. A kind turned off records that revision, so a record
 * queued under an earlier one never goes on, even once the kind is turned on again.
 */
export async function saveBotTranscriptionSettings(
  botId: string,
  patch: Partial<BotTranscriptionSettings>,
): Promise<BotChoice | null> {
  const paths: Record<string, unknown> = {}
  const off: Record<string, unknown> = {}

  for (const [name, value] of Object.entries(patch) as [string, unknown][]) {
    if (value !== undefined) paths[`transcription.${name}`] = { $literal: value }
  }
  for (const media of TRANSCRIPTION_MEDIA) {
    if (patch[media] === false) {
      off[`transcriptionOff.${media}`] = {
        $max: [{ $ifNull: [`$transcriptionOff.${media}`, 0] }, '$transcriptionRev'],
      }
    }
  }
  // One write: the choice, its new revision and the revision that turned each kind off land
  // together, so no reader sees a kind off without the mark that stops what came before.
  const doc = (await whatsappNumberCollection().findOneAndUpdate(
    { _id: botId, ...ACTIVE },
    [
      {
        $set: {
          transcriptionRev: { $add: [{ $ifNull: ['$transcriptionRev', 0] }, 1] },
          updatedAt: '$$NOW',
        },
      },
      { $set: { ...paths, ...off } },
    ],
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

/**
 * Raises the revision of every number (or only `botId`) whose bridge list changes because the bot
 * storage turned on or off, so the sweep sends the new list under a revision the bridge accepts. A
 * bot that never chose anything gets its first revision this way.
 */
export async function markStorageMedia(on: boolean, botId?: string): Promise<void> {
  await whatsappNumberCollection().updateMany(
    {
      ...(botId === undefined ? {} : { _id: botId }),
      ...ACTIVE,
      ...(on ? { mediaStored: { $ne: true } } : { mediaStored: true }),
    },
    [
      {
        $set: {
          mediaStored: on,
          transcriptionRev: { $add: [{ $ifNull: ['$transcriptionRev', 0] }, 1] },
        },
      },
    ],
  )
}

/** Whether some number still holds the list the bot storage asked for. */
export async function storageMediaLeft(): Promise<boolean> {
  return (
    (await whatsappNumberCollection().countDocuments(
      { ...ACTIVE, mediaStored: true },
      { limit: 1 },
    )) > 0
  )
}

/** One page of linked numbers whose choice the bridge has not confirmed, by id after `after`. */
export const UNSYNCED_PAGE = 200

export async function unsyncedBots(after?: string): Promise<string[]> {
  const docs = await whatsappNumberCollection()
    .find(
      {
        ...ACTIVE,
        ...(after === undefined ? {} : { _id: { $gt: after } }),
        state: { $in: ['connected', 'reconnecting'] },
        $expr: { $gt: ['$transcriptionRev', { $ifNull: ['$transcriptionSynced', 0] }] },
      },
      { projection: { _id: 1 } },
    )
    .sort({ _id: 1 })
    .limit(UNSYNCED_PAGE)
    .toArray()

  return docs.map((doc) => doc._id)
}

/** The media kinds the owner turned on, in a fixed order. */
export function mediaTurnedOn(settings: BotTranscriptionSettings): TranscriptionMedia[] {
  return TRANSCRIPTION_MEDIA.filter((media) => settings[media])
}
