import { record, text } from './contract.ts'
import { parseLast } from './messages.ts'

import type { LastMessage } from './messages.ts'

/** The server's contact ids (Mongo ObjectIds) and page cursors, checked before they go in a URL. */
export const CONTACT_ID = /^[a-f0-9]{24}$/u
export const CONTACTS_CURSOR = /^\d{1,15}\.[a-f0-9]{24}(?:\.[1-9]\d{0,6})?$/u

export type WhatsappContact = {
  id: string
  name: string | null
  maskedNumber: string | null
  group: boolean
  groupCode?: string
  /** Only a marked contact may wake the bot. */
  marked: boolean
  unread: number
  lastAt: string | null
  /** The newest message, cut short; null from a server that does not send it. */
  last: LastMessage | null
}

export type ContactsPage = { contacts: WhatsappContact[]; next: string | null }

export function parseGroupCode(value: unknown) {
  return typeof value === 'string' && /^[0-9A-F]{10}$/u.test(value) ? value : undefined
}

/** One contact as the server shows it; null when its id is not one the app can send back. */
export function parseContact(value: unknown): WhatsappContact | null {
  const body = record(value)

  if (typeof body.id !== 'string' || !CONTACT_ID.test(body.id)) return null

  return {
    id: body.id,
    name: text(body.name),
    maskedNumber: text(body.maskedNumber, 40),
    group: body.group === true,
    ...(body.group === true ? { groupCode: parseGroupCode(body.groupCode) } : {}),
    marked: body.marked === true,
    unread:
      typeof body.unread === 'number' && Number.isInteger(body.unread) && body.unread > 0
        ? body.unread
        : 0,
    lastAt: text(body.lastAt, 40),
    last: parseLast(body.last),
  }
}

/** `GET .../contacts`: one page, newest first, and the cursor of the next one. */
export function parseContactsPage(value: unknown): ContactsPage {
  const body = record(value)
  const contacts = Array.isArray(body.contacts) ? body.contacts.map(parseContact) : []
  const next = typeof body.next === 'string' && CONTACTS_CURSOR.test(body.next) ? body.next : null

  return { contacts: contacts.filter((contact) => contact !== null), next }
}

const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/**
 * Whether a contact matches the search, over what the list already shows: the name, the masked
 * number and the newest message. Nothing is asked of the server.
 */
export function contactMatches(contact: WhatsappContact, query: string): boolean {
  const words = fold(query).trim()

  if (!words) return true
  const digits = words.replace(/\D/gu, '')
  const number = contact.maskedNumber ?? ''

  return (
    [contact.name, contact.groupCode, number, contact.last?.text].some(
      (field) => field && fold(field).includes(words),
    ) ||
    (digits.length > 0 &&
      digits === words.replace(/[\s+()-]/gu, '') &&
      number.replace(/\D/gu, '').includes(digits))
  )
}
