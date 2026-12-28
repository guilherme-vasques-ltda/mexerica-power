// What an operator may change on a ticket, read from the request the same way when the passkey is
// asked for and when the change arrives, so both speak of exactly the same thing.
import { TICKET_STATUSES } from '../support-tickets/store'

import { TEXT_MAX } from './routes'

import type { TicketStatus } from '../support-tickets/store'

export const TICKET_WRITES = ['reply', 'notify', 'status'] as const
export type TicketWrite = (typeof TICKET_WRITES)[number]

export type Change = { id: string } & (
  | { write: 'reply'; clientId: string; text: string }
  | { write: 'notify'; message: string }
  | { write: 'status'; from: TicketStatus; to: TicketStatus }
)

const ID = /^[0-9a-f]{24}$/u
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu

export const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value)
const statusOf = (value: unknown) => TICKET_STATUSES.find((status) => status === value)

/** The change a request names, or the code of what is wrong with it. */
export function readChange(
  write: TicketWrite,
  body: Record<string, unknown>,
): Change | { wrong: string } {
  const { id } = body

  if (!isId(id)) return { wrong: 'invalid_id' }
  if (write === 'notify')
    return isId(body.message) ? { write, id, message: body.message } : { wrong: 'invalid_id' }
  if (write === 'status') {
    const from = statusOf(body.from)
    const to = statusOf(body.to)

    return from && to ? { write, id, from, to } : { wrong: 'invalid_status' }
  }
  const text = typeof body.text === 'string' ? body.text.trim() : ''

  if (typeof body.clientId !== 'string' || !UUID.test(body.clientId))
    return { wrong: 'invalid_client_id' }
  if (!text || text.length > TEXT_MAX) return { wrong: 'invalid_text' }

  return { write, id, clientId: body.clientId.toLowerCase(), text }
}

/** All a change carries, in one fixed order: what the passkey is tied to. */
export function contentOf(change: Change): string {
  if (change.write === 'reply') return JSON.stringify([change.id, change.clientId, change.text])
  if (change.write === 'notify') return JSON.stringify([change.id, change.message])

  return JSON.stringify([change.id, change.from, change.to])
}
