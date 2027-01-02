import { createHmac, randomBytes } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { openSessionValue, SessionKeyError, sealSessionValue } from './session-crypto'

import type { SealedValue, SessionSealKeys } from './session-crypto'
import type { StoredMediaField } from './stored-media'
import type { MessageMedia, TranscriptField } from './transcript-field'

export { isDuplicateKey as isDuplicate }

/** The inbox's stored shapes and helpers; the reads and writes are in `inbox.ts`. */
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

/**
 * One inbox of a bot. A bot has at most one live inbox; deleting it (or the bot) retires it in
 * one write, and the data of a retired inbox is deleted by the sweep until none is left, so a
 * crash halfway never leaves it behind and a new inbox of the same bot is never touched. `key` is
 * the inbox's own random hash key, sealed with the session key: contacts are found by a hash
 * that a key rotation never changes.
 */
export type InboxDoc = {
  _id: ObjectId
  botId: string
  /** The number's generation when the inbox began; removing a later generation retires it. */
  generation: number
  /** Null only on a host-notice inbox (MEP-397), which seals nothing on this server. */
  key: SealedValue | null
  /** A host-notice inbox (MEP-397): notices only, no sealed content of its own. */
  noticeOnly?: true
  retired: boolean
  retiredAt: Date | null
  cleanedAt: Date | null
  createdAt: Date
  /** Host mode: chats deleted here whose content the bot computer has not deleted yet. */
  forgotten?: ForgottenChat[]
  /** Host mode: transcripts turned off here that the bot computer still keeps. */
  forgottenTranscripts?: ForgottenTranscript[]
}

export type ForgottenTranscript = { chatKey: string; waId: string }

/** `at`: when it was forgotten; what the bot computer got after that stays. */
export type ForgottenChat = { id: ObjectId; at: Date; contactId: ObjectId; chatKey: string }

/** `touchedAt`: when a message last arrived, which retention reads; `lastAt`: newest message. */
export type ContactDoc = {
  _id: ObjectId
  inboxId: ObjectId
  botId: string
  key: string
  /** Null only on a host-notice contact (MEP-397); the address lives on the bot computer. */
  sealed: SealedValue | null
  group: boolean
  marked: boolean
  readAt: Date | null
  lastAt: Date
  touchedAt: Date
  createdAt: Date
  /** Only history from the phone so far: hidden from the bot unless the owner allowed it. */
  historyOnly?: boolean
}

/**
 * A wake the message asked for when it was stored: the number's attempt and wake mode then.
 * A look reserves it (`takenBy`, until `takenUntil`) and marks it `done` once decided; a look
 * that fails leaves it to the next once the reservation ends.
 */
export type WakeIntent = {
  generation: number
  mode: 'each-message' | 'interval'
  takenBy?: string
  takenUntil?: Date
  done?: true
  /** The look that settled it, and whether it was in that look's batch. */
  batch?: string
  wakes?: boolean
}

/** What the intake knows as a message arrives; `replyTo` is the number's list at that moment. */
export type WakeRequest = Pick<WakeIntent, 'generation' | 'mode'> & { replyTo: string[] }

/** The wake a stored message asks for: only from others, of a contact the bot may answer now. */
export function wakeFields(request: WakeRequest | undefined, contact: ContactDoc, fromMe: boolean) {
  const asks =
    request && !fromMe && contact.marked && request.replyTo.includes(contact._id.toHexString())

  return asks ? { wake: { generation: request.generation, mode: request.mode } } : {}
}

/** `stillLive` is asked after the write; `generation` is the number's, for a new inbox. */
export type ReceiveOptions = {
  stillLive?: () => Promise<boolean>
  generation?: number
  /** Whether this message may wake the bot, decided as it arrives. */
  wake?: WakeRequest
  /**
   * From before the link: kept as received when sent (so retention counts from then), already
   * read, and hidden from the bot unless the owner allowed it.
   */
  history?: true
}

export type MessageDoc = {
  _id: ObjectId
  inboxId: ObjectId
  botId: string
  contactId: ObjectId
  waId: string
  fromMe: boolean
  kind: 'text' | 'other'
  sealed: SealedValue | null
  at: Date
  receivedAt: Date
  /** Imported from the phone's history, not received live. */
  history?: true
  /** A host notice (MEP-397): metadata only; the sealed content lives on the bot computer. */
  notice?: true
  wake?: WakeIntent
  by?: 'bot'
  delivery?: 'unknown'
  media?: MessageMedia
  transcript?: TranscriptField
  stored?: StoredMediaField
}

/** Longest text kept from one message; WhatsApp allows more, the bot never needs it. */
export const MAX_KEPT_TEXT = 16_384
export const PAGE_LIMIT = 100
/** The longest retention a bot can pick; anything older goes even without a sweep. */
export const MAX_RETENTION_DAYS = 90

export const inboxes = () => db().collection<InboxDoc>('mexerica_whatsapp_inboxes')
export const inboxContacts = () => db().collection<ContactDoc>('mexerica_whatsapp_contacts')
export const inboxMessages = () => db().collection<MessageDoc>('mexerica_whatsapp_messages')

let indexes: Promise<unknown> | undefined

export function readyInbox(): Promise<unknown> {
  indexes ??= Promise.all([
    inboxes().createIndex(
      { botId: 1 },
      { unique: true, partialFilterExpression: { retired: false } },
    ),
    inboxes().createIndex({ retired: 1, cleanedAt: 1 }),
    inboxContacts().createIndex({ inboxId: 1, key: 1 }, { unique: true }),
    inboxContacts().createIndex({ inboxId: 1, lastAt: -1, _id: -1 }),
    inboxMessages().createIndex({ contactId: 1, fromMe: 1, waId: 1 }, { unique: true }),
    inboxMessages().createIndex({ contactId: 1, at: -1, _id: -1 }),
    inboxMessages().createIndex({ inboxId: 1, receivedAt: 1 }),
    inboxMessages().createIndex(
      { inboxId: 1, receivedAt: 1, _id: 1 },
      { partialFilterExpression: { wake: { $exists: true } }, name: 'wake_pending' },
    ),
    inboxMessages().createIndex(
      { 'wake.batch': 1 },
      { partialFilterExpression: { 'wake.batch': { $exists: true } }, name: 'wake_batch' },
    ),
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

/** A sealed value opens only in its own inbox and contact, and a message only as itself. */
export const inboxKeyContext = (inboxId: ObjectId) => `inbox-key:${inboxId.toHexString()}`
export const contactContext = (botId: string, contactId: ObjectId) =>
  `inbox-contact:${botId}:${contactId.toHexString()}`
export const messageContext = (botId: string, contactId: ObjectId, waId: string) =>
  `inbox-message:${botId}:${contactId.toHexString()}:${waId}`

/** `historyName`: a name only the phone's history gave, shown while the contact is only history. */
export type ContactSecret = { chat: string; name?: string; historyName?: string }
export type MessageSecret = { text?: string; sender?: string; senderName?: string }

export function contactKey(inboxKey: Buffer, chat: string): string {
  return createHmac('sha256', inboxKey).update(`mexerica-whatsapp-contact\n${chat}`).digest('hex')
}

export const newInboxKey = (keys: SessionSealKeys, inboxId: ObjectId) =>
  sealSessionValue(keys, inboxKeyContext(inboxId), randomBytes(32).toString('base64'))

export function openInboxKey(keys: SessionSealKeys, inbox: InboxDoc): Buffer | null {
  if (!inbox.key) return null
  try {
    const plain = openSessionValue(keys, inboxKeyContext(inbox._id), inbox.key).plaintext

    return Buffer.from(plain, 'base64')
  } catch (error) {
    if (error instanceof SessionKeyError) return null
    throw error
  }
}

export function parseObjectId(id: string): ObjectId | null {
  return /^[a-f0-9]{24}$/.test(id) ? new ObjectId(id) : null
}

/**
 * A page position: the time and id of the last item seen, so equal times never drop items. With
 * `offset`, that message's transcript goes on from there before the older messages.
 */
export type Cursor = { at: Date; id: ObjectId; offset?: number }

export const CURSOR_PATTERN = /^(\d{1,15})\.([a-f0-9]{24})(?:\.([1-9]\d{0,6}))?$/

export function parseCursor(value: string | undefined): Cursor | undefined {
  const match = value ? CURSOR_PATTERN.exec(value) : null

  if (!match) return undefined

  return {
    at: new Date(Number(match[1])),
    id: new ObjectId(match[2]),
    ...(match[3] ? { offset: Number(match[3]) } : {}),
  }
}

export const cursorOf = (at: Date, id: ObjectId, offset?: number) =>
  [at.getTime(), id.toHexString(), ...(offset ? [offset] : [])].join('.')

/** Items strictly after the cursor in (time desc, id desc) order. */
export const afterCursor = (field: string, cursor?: Cursor) =>
  cursor
    ? {
        $or: [
          { [field]: { $lt: cursor.at } },
          { [field]: cursor.at, _id: { [cursor.offset ? '$lte' : '$lt']: cursor.id } },
        ],
      }
    : {}

/** Keeps the newest name the contact gave itself, sealed to the contact. */
export async function renameContact(
  keys: SessionSealKeys,
  contact: ContactDoc,
  message: InboxIncoming,
  history?: true,
): Promise<void> {
  if (message.fromMe || message.group || !message.pushName) return
  // A contact the bot may see is never named by history.
  if (history && !contact.historyOnly) return
  const context = contactContext(contact.botId, contact._id)
  const secret = open<ContactSecret>(keys, context, contact.sealed)
  const name = history ? { historyName: message.pushName } : { name: message.pushName }

  if (!secret || (history ? secret.historyName : secret.name) === message.pushName) return
  await inboxContacts().updateOne(
    { _id: contact._id, sealed: contact.sealed },
    {
      $set: {
        sealed: sealSessionValue(
          keys,
          context,
          JSON.stringify({ chat: secret.chat, ...(history ? { name: secret.name } : {}), ...name }),
        ),
      },
    },
  )
}
