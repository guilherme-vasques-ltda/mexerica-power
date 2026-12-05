import { createHmac } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import { openSessionValue, SessionKeyError, sealSessionValue } from './session-crypto'

import type { SealedValue, SessionSealKeys } from './session-crypto'

/** The inbox's stored shapes and the sealing helpers; the reads and writes are in `inbox.ts`. */
export type InboxIncoming = {
  id: string
  chat: string
  sender: string
  fromMe: boolean
  group: boolean
  pushName?: string
  kind: 'text' | 'other'
  text?: string
  timestamp: number
}

export type ContactView = {
  id: string
  name: string | null
  maskedNumber: string | null
  group: boolean
  marked: boolean
  unread: number
  lastAt: string
}

export type MessageView = {
  id: string
  fromMe: boolean
  kind: 'text' | 'other'
  text: string | null
  senderName: string | null
  at: string
}

/**
 * One chat of a bot. `key` is a keyed hash of the chat address under the key `keyId`; after a
 * key rotation the sweep moves it to the new key (`rekey`). `touchedAt` is when a message last
 * arrived here, which retention reads; `lastAt` is the newest message time, for sorting.
 */
export type ContactDoc = {
  _id: ObjectId
  botId: string
  key: string
  keyId: string
  sealed: SealedValue
  group: boolean
  marked: boolean
  readAt: Date | null
  lastAt: Date
  touchedAt: Date
  createdAt: Date
}

export type MessageDoc = {
  _id: ObjectId
  botId: string
  contactId: ObjectId
  waId: string
  fromMe: boolean
  kind: 'text' | 'other'
  sealed: SealedValue | null
  at: Date
  receivedAt: Date
}

/** Longest text kept from one message; WhatsApp allows more, the bot never needs it. */
export const MAX_KEPT_TEXT = 16_384
export const PAGE_LIMIT = 100
/** The longest retention a bot can pick; anything older goes even without a sweep. */
export const MAX_RETENTION_DAYS = 90

export const inboxContacts = () => db().collection<ContactDoc>('mexerica_whatsapp_contacts')
export const inboxMessages = () => db().collection<MessageDoc>('mexerica_whatsapp_messages')

let indexes: Promise<unknown> | undefined

export function readyInbox(): Promise<unknown> {
  indexes ??= Promise.all([
    inboxContacts().createIndex({ botId: 1, key: 1 }, { unique: true }),
    inboxContacts().createIndex({ botId: 1, lastAt: -1, _id: -1 }),
    inboxContacts().createIndex({ botId: 1, keyId: 1 }),
    inboxMessages().createIndex({ botId: 1, waId: 1 }, { unique: true }),
    inboxMessages().createIndex({ botId: 1, contactId: 1, at: -1, _id: -1 }),
    inboxMessages().createIndex({ botId: 1, 'sealed.keyId': 1 }),
    inboxMessages().createIndex(
      { receivedAt: 1 },
      { expireAfterSeconds: MAX_RETENTION_DAYS * 86_400 },
    ),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

export function contactKey(key: Buffer, botId: string, chat: string): string {
  return createHmac('sha256', key)
    .update(`mexerica-whatsapp-contact\n${botId}\n${chat}`)
    .digest('hex')
}

export const isDuplicate = (error: unknown) => (error as { code?: unknown })?.code === 11000

export function open<T>(
  keys: SessionSealKeys,
  context: string,
  sealed: SealedValue | null,
): T | null {
  if (!sealed) return null
  try {
    return JSON.parse(openSessionValue(keys, context, sealed).plaintext) as T
  } catch (error) {
    if (error instanceof SessionKeyError || error instanceof SyntaxError) return null
    throw error
  }
}

/** A sealed value opens only for its own contact, and a message only in its own contact. */
export const contactContext = (botId: string, contactId: ObjectId) =>
  `inbox-contact:${botId}:${contactId.toHexString()}`
export const messageContext = (botId: string, contactId: ObjectId, waId: string) =>
  `inbox-message:${botId}:${contactId.toHexString()}:${waId}`

export type ContactSecret = { chat: string; name?: string }
export type MessageSecret = { text?: string; sender?: string; senderName?: string }

export function parseObjectId(id: string): ObjectId | null {
  return /^[a-f0-9]{24}$/.test(id) ? new ObjectId(id) : null
}

/** A page position: the time and id of the last item seen, so equal times never drop items. */
export type Cursor = { at: Date; id: ObjectId }

export function parseCursor(value: string | undefined): Cursor | undefined {
  const match = value ? /^(\d{1,15})\.([a-f0-9]{24})$/.exec(value) : null

  return match ? { at: new Date(Number(match[1])), id: new ObjectId(match[2]) } : undefined
}

export const cursorOf = (at: Date, id: ObjectId) => `${at.getTime()}.${id.toHexString()}`

/** Items strictly after the cursor in (time desc, id desc) order. */
export const afterCursor = (field: string, cursor?: Cursor) =>
  cursor
    ? { $or: [{ [field]: { $lt: cursor.at } }, { [field]: cursor.at, _id: { $lt: cursor.id } }] }
    : {}

/** Keeps the newest name the contact gave itself, sealed to the contact. */
export async function renameContact(
  keys: SessionSealKeys,
  contact: ContactDoc,
  message: InboxIncoming,
): Promise<void> {
  if (message.fromMe || message.group || !message.pushName) return
  const context = contactContext(contact.botId, contact._id)
  const secret = open<ContactSecret>(keys, context, contact.sealed)

  if (!secret || secret.name === message.pushName) return
  await inboxContacts().updateOne(
    { _id: contact._id, sealed: contact.sealed },
    {
      $set: {
        sealed: sealSessionValue(
          keys,
          context,
          JSON.stringify({ chat: secret.chat, name: message.pushName }),
        ),
      },
    },
  )
}
