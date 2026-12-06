// The cards a bot's device app change or location read waits on (MEP-194), in a collection of
// Mexerica's own. Only the person, in the app, answers one; each answer is used once. A card
// keeps only who, where and its state, never what it changes, and is gone soon after it expires.
// What it shows names the app, the operation and the device, never the call's arguments; a
// removal, and a note's change, add only the title and date the device checks before it writes.
import { db } from '@/lib/db'

import type { DeviceAppId } from './types'

/**
 * The one item a removal deletes or a note's change touches, as the bot read it: its title and its
 * date, an event's start or a note's last change. Apps read the date as `start`.
 */
export type DeviceAppCardItem = { title: string; start?: string }

export type DeviceAppCard = {
  app: DeviceAppId
  operation: string
  device: string
  item?: DeviceAppCardItem
}

const REMOVALS = new Set(['delete_event', 'delete_reminder'])
/** Notes changes ask with the note's title and last change, the two the Mac checks first. */
const NOTE_CHANGES = new Set(['append_note', 'delete_note'])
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
 * What the card of a removal or a note's change names: the title the device compares before it
 * writes and, for an event, the start of the one occurrence or, for a note, its last change, never
 * the rest of the call. Null when the call does not name what it read; undefined for any other
 * operation.
 */
export function namedItem(
  operation: string,
  args: Record<string, unknown>,
): DeviceAppCardItem | null | undefined {
  const note = NOTE_CHANGES.has(operation)

  if (!note && !REMOVALS.has(operation)) return undefined
  const expected = args.expected as
    { title?: unknown; start?: unknown; modified?: unknown } | null | undefined
  const start = note ? expected?.modified : expected?.start
  const dated = typeof start === 'string' && !Number.isNaN(Date.parse(start))

  if (typeof expected?.title !== 'string' || (note && !dated)) return null

  return {
    title: shownTitle(expected.title),
    ...(dated ? { start } : {}),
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
