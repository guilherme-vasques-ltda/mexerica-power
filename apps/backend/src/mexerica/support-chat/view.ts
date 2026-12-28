// What each side reads of a ticket. The person never sees who on the team wrote or how an e-mail
// went; the operator sees the person masked, as everywhere in the management area.
import { maskEmail, maskName } from '../gestao/masking'

import { noticeView } from './notice'
import { MESSAGES_SHOWN } from './store'

import type { SupportMessage, SupportTicket } from './store'

const time = (at: Date) => at.toISOString()
const activity = (ticket: SupportTicket) =>
  ticket.lastMessageAt ?? ticket.sentAt ?? ticket.createdAt

export const personTicketRow = (ticket: SupportTicket) => ({
  id: ticket._id.toHexString(),
  title: ticket.title,
  status: ticket.status,
  updatedAt: time(activity(ticket)),
  unread: Boolean(
    ticket.lastTeamAt && (!ticket.personSeenAt || ticket.personSeenAt < ticket.lastTeamAt),
  ),
})

/** The person's first message is the ticket itself. */
const first = (ticket: SupportTicket) => ({
  id: ticket._id.toHexString(),
  from: 'person' as const,
  text: ticket.steps ? `${ticket.description}\n\n${ticket.steps}` : ticket.description,
  at: time(ticket.sentAt ?? ticket.createdAt),
})

const message = (row: SupportMessage) => ({
  id: row._id.toHexString(),
  from: row.from,
  text: row.text,
  at: time(row.createdAt),
})

export const personTicket = (ticket: SupportTicket, messages: SupportMessage[]) => ({
  ...personTicketRow(ticket),
  messages: [first(ticket), ...messages.map(message)],
  truncated: messages.length >= MESSAGES_SHOWN,
})

export type Person = { email?: string; name?: string }

export const operatorTicketRow = (ticket: SupportTicket, person: Person | undefined) => ({
  id: ticket._id.toHexString(),
  title: ticket.title,
  status: ticket.status,
  origin: ticket.origin,
  kind: ticket.kind,
  waiting:
    ticket.status === 'new' || (ticket.status === 'in_review' && ticket.lastFrom === 'person'),
  createdAt: time(ticket.sentAt ?? ticket.createdAt),
  updatedAt: time(activity(ticket)),
  account: {
    id: ticket.userId,
    email: maskEmail(person?.email),
    name: maskName(person?.name),
  },
})

export const operatorTicket = (
  ticket: SupportTicket,
  person: Person | undefined,
  messages: SupportMessage[],
  now: Date,
) => ({
  ...operatorTicketRow(ticket, person),
  ...(ticket.client ? { client: ticket.client } : {}),
  ...(ticket.platform ? { platform: ticket.platform } : {}),
  ...(ticket.images ? { images: ticket.images } : {}),
  messages: [
    first(ticket),
    ...messages.map((row) => ({
      ...message(row),
      ...(row.operatorId ? { operatorId: row.operatorId } : {}),
      ...(row.email ? { email: noticeView(row.email, now) } : {}),
    })),
  ],
  truncated: messages.length >= MESSAGES_SHOWN,
})
