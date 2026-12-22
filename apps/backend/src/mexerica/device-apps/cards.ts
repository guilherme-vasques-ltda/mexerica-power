// The cards a bot's device app change or location read waits on (MEP-194), in a collection of
// Mexerica's own. Only the person, in the app, answers one; each answer is used once. A card
// keeps only who, where and its state, never what it changes, and is gone soon after it expires.
// What it shows names the app, the operation and the device, never the call's arguments; a
// removal adds only the title and date the device checks before it deletes.
import { db } from '@/lib/db'

import type { DeviceAppId } from './types'
import type { DateWarning } from '../calendar/date-checks'

/** The one item a removal deletes, as the bot read it: its title and, for an event, its start. */
export type DeviceAppCardItem = { title: string; start?: string }

export type DeviceAppCard = {
  app: DeviceAppId
  operation: string
  device: string
  item?: DeviceAppCardItem
  /** What to look at in a date being set (MEP-461): codes only, never the date itself. */
  dateWarnings?: DateWarning[]
}

const REMOVALS = new Set(['delete_event', 'delete_reminder'])
const ITEM_TITLE_MAX = 120
const CONTROL = /\p{Cc}/gu
const BIDI = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu

/**
 * A title as the card shows it: a control character turns into a space and a bidi mark is
 * dropped, so neither hides nor reorders what the person reads; at most `ITEM_TITLE_MAX`.
 */
export function shownTitle(title: string): string {
  return Array.from(title.replace(CONTROL, ' ').replace(BIDI, '')).slice(0, ITEM_TITLE_MAX).join('')
}

/**
 * What a removal's card names: the title the device compares before it deletes and, for an event,
 * the start of the one occurrence, never the rest of the call. Null for a removal that does not
 * name the title it read; undefined for any other operation.
 */
export function removedItem(
  operation: string,
  args: Record<string, unknown>,
): DeviceAppCardItem | null | undefined {
  if (!REMOVALS.has(operation)) return undefined
  const expected = args.expected as { title?: unknown; start?: unknown } | null | undefined

  if (typeof expected?.title !== 'string' || Array.from(expected.title).length > ITEM_TITLE_MAX)
    return null
  const start = expected.start

  return {
    title: shownTitle(expected.title),
    ...(typeof start === 'string' && !Number.isNaN(Date.parse(start)) ? { start } : {}),
  }
}

export type DeviceAppCardStatus = 'open' | 'approved' | 'rejected' | 'consumed' | 'expired'

export type DeviceAppCardDoc = {
  _id: string
  userId: string
  teamId: string
  botId: string
  deviceId: string
  status: DeviceAppCardStatus
  createdAt: Date
  expiresAt: Date
}

export type DeviceAppCardStore = {
  create: (doc: DeviceAppCardDoc) => Promise<void>
  status: (id: string) => Promise<DeviceAppCardStatus | null>
  /** The person's answer, taken only while the card is theirs, open and not expired. */
  decide: (id: string, userId: string, approve: boolean, now: Date) => Promise<boolean>
  /** Spends an approval once; a second call, or an unapproved card, gets false. */
  consume: (id: string) => Promise<boolean>
  expire: (id: string) => Promise<void>
}

const cards = () => db().collection<DeviceAppCardDoc>('mexerica_device_app_cards')

let indexed: Promise<unknown> | null = null

function ensureIndexes(): Promise<unknown> {
  indexed ??= cards()
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 10 * 60 })
    .catch((error: unknown) => {
      indexed = null
      throw error
    })

  return indexed
}

/** The cards that wait on this person in a Bot's conversation, for a call to ask them aloud. */
export const openDeviceAppCards = (userId: string, botId: string, now: Date) =>
  cards()
    .find({ userId, botId, status: 'open', expiresAt: { $gt: now } })
    .sort({ createdAt: 1 })
    .toArray()

export function mongoDeviceAppCardStore(): DeviceAppCardStore {
  return {
    create: async (doc) => {
      await ensureIndexes()
      await cards().insertOne(doc)
    },
    status: async (id) =>
      (await cards().findOne({ _id: id }, { projection: { status: 1 } }))?.status ?? null,
    decide: async (id, userId, approve, now) => {
      const result = await cards().updateOne(
        { _id: id, userId, status: 'open', expiresAt: { $gt: now } },
        { $set: { status: approve ? 'approved' : 'rejected' } },
      )

      return result.modifiedCount === 1
    },
    consume: async (id) =>
      (await cards().updateOne({ _id: id, status: 'approved' }, { $set: { status: 'consumed' } }))
        .modifiedCount === 1,
    expire: async (id) => {
      await cards().updateOne({ _id: id, status: 'open' }, { $set: { status: 'expired' } })
    },
  }
}
