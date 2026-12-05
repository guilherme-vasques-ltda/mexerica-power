import { createHmac } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import { openSessionValue, SessionKeyError } from './session-crypto'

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

export type ContactDoc = {
  _id: ObjectId
  botId: string
  key: string
  sealed: SealedValue
  group: boolean
  marked: boolean
  unread: number
  lastAt: Date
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

export const inboxContacts = () => db().collection<ContactDoc>('mexerica_whatsapp_contacts')
export const inboxMessages = () => db().collection<MessageDoc>('mexerica_whatsapp_messages')

let indexes: Promise<unknown> | undefined

export function readyInbox(): Promise<unknown> {
  indexes ??= Promise.all([
    inboxContacts().createIndex({ botId: 1, key: 1 }, { unique: true }),
    inboxContacts().createIndex({ botId: 1, lastAt: -1 }),
    inboxMessages().createIndex({ botId: 1, contactId: 1, waId: 1 }, { unique: true }),
    inboxMessages().createIndex({ botId: 1, contactId: 1, at: -1 }),
    inboxMessages().createIndex({ botId: 1, receivedAt: 1 }),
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

export const contactContext = (botId: string) => `inbox-contact:${botId}`
export const messageContext = (botId: string, waId: string) => `inbox-message:${botId}:${waId}`

export type ContactSecret = { chat: string; name?: string }
export type MessageSecret = { text?: string; sender?: string; senderName?: string }

export function parseObjectId(id: string): ObjectId | null {
  return /^[a-f0-9]{24}$/.test(id) ? new ObjectId(id) : null
}
