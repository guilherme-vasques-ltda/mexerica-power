import { record, text } from './contract.ts'

/** The server's contact ids (Mongo ObjectIds) and page cursors, checked before they go in a URL. */
export const CONTACT_ID = /^[a-f0-9]{24}$/u
export const CONTACTS_CURSOR = /^\d{1,15}\.[a-f0-9]{24}(?:\.[1-9]\d{0,6})?$/u

export type WhatsappContact = {
  id: string
  name: string | null
  maskedNumber: string | null
  group: boolean
  /** Only a marked contact may wake the bot. */
  marked: boolean
}

export type ContactsPage = { contacts: WhatsappContact[]; next: string | null }

/** One contact as the server shows it; null when its id is not one the app can send back. */
export function parseContact(value: unknown): WhatsappContact | null {
  const body = record(value)

  if (typeof body.id !== 'string' || !CONTACT_ID.test(body.id)) return null

  return {
    id: body.id,
    name: text(body.name),
    maskedNumber: text(body.maskedNumber, 40),
    group: body.group === true,
    marked: body.marked === true,
  }
}

/** `GET .../contacts`: one page, newest first, and the cursor of the next one. */
export function parseContactsPage(value: unknown): ContactsPage {
  const body = record(value)
  const contacts = Array.isArray(body.contacts) ? body.contacts.map(parseContact) : []
  const next = typeof body.next === 'string' && CONTACTS_CURSOR.test(body.next) ? body.next : null

  return { contacts: contacts.filter((contact) => contact !== null), next }
}
