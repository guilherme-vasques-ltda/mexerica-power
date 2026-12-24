// The conversation of a support ticket. A ticket is a row of `mexerica_support_tickets`, whether
// the person wrote it in the support chat or sent it from a Bot's report card; what they and the
// team write after it is kept here, one row per message. Every write names its message with an id
// made by whoever writes, so sending the same one again changes nothing.
import { MongoServerError, ObjectId } from 'mongodb'

import { db, withTransaction } from '@/lib/db'

import { TICKET_STATUSES } from '../support-tickets/store'

import type { TicketStatus } from '../support-tickets/store'
import type { SupportedLanguage } from '../error-copy'
import type { Filter } from 'mongodb'

export type SupportTicket = {
  _id: ObjectId
  userId: string
  /** Only a ticket that came from a report card names a team. */
  teamId?: string
  origin: 'bot' | 'dev' | 'chat'
  kind: 'bug' | 'feature' | 'question'
  title: string
  /** The person's first message. */
  description: string
  steps?: string
  client?: string
  platform?: string
  images?: number
  status: TicketStatus
  clientId?: string
  createdAt: Date
  sentAt?: Date
  lastMessageAt?: Date
  lastFrom?: 'person' | 'team'
  lastTeamAt?: Date
  personSeenAt?: Date
  statusChangedAt?: Date
  statusChangedBy?: string
}

export type EmailFailure = 'not_configured' | 'no_address' | 'refused' | 'unavailable'

/** Where the notice of a team's answer stands. The answer itself never depends on it. */
export type EmailState = {
  state: 'pending' | 'sending' | 'sent' | 'failed'
  at: Date
  attempts: number
  reason?: EmailFailure
  /** Fixed on the first try, so a repeated send carries the same text. */
  language?: SupportedLanguage
}

export type SupportMessage = {
  _id: ObjectId
  ticketId: ObjectId
  /** The ticket's person, whoever wrote the message. */
  userId: string
  teamId?: string
  from: 'person' | 'team'
  clientId: string
  text: string
  createdAt: Date
  operatorId?: string
  email?: EmailState
}

export const QUEUES = ['waiting', 'all', ...TICKET_STATUSES] as const
export type Queue = (typeof QUEUES)[number]

export const TICKETS_PER_DAY = 10
export const MESSAGES_PER_10_MINUTES = 20
/** A conversation shows its latest messages, this many at most. */
export const MESSAGES_SHOWN = 200
const DAY_MS = 86_400_000

export const supportTickets = () => db().collection<SupportTicket>('mexerica_support_tickets')
export const supportMessages = () =>
  db().collection<SupportMessage>('mexerica_support_ticket_messages')

let indexed: Promise<unknown> | null = null

function ensureIndexes(): Promise<unknown> {
  indexed ??= Promise.all([
    supportTickets().createIndex(
      { userId: 1, clientId: 1 },
      { unique: true, partialFilterExpression: { clientId: { $exists: true } } },
    ),
    supportMessages().createIndex({ ticketId: 1, from: 1, clientId: 1 }, { unique: true }),
    supportMessages().createIndex({ ticketId: 1, _id: -1 }),
    supportMessages().createIndex({ userId: 1, createdAt: -1 }),
    supportMessages().createIndex({ teamId: 1 }, { sparse: true }),
  ]).catch((error: unknown) => {
    indexed = null
    throw error
  })

  return indexed
}

const isDuplicate = (error: unknown) => error instanceof MongoServerError && error.code === 11000
const objectId = (id: string) => (/^[0-9a-f]{24}$/u.test(id) ? new ObjectId(id) : null)
/** A report nobody sent yet is not a ticket. */
const SENT = { status: { $in: [...TICKET_STATUSES] } }

export type Written<T> = { row: T; repeated: boolean }

/** A new ticket from the support chat, or the one this id already made; null past the daily limit. */
export async function openTicket(
  input: Pick<SupportTicket, 'userId' | 'title' | 'description' | 'client' | 'platform'> & {
    clientId: string
  },
  now: Date,
): Promise<Written<SupportTicket> | null> {
  await ensureIndexes()
  const same = { userId: input.userId, clientId: input.clientId }
  const existing = await supportTickets().findOne(same)

  if (existing) return { row: existing, repeated: true }
  const today = await supportTickets().countDocuments({
    userId: input.userId,
    origin: 'chat',
    createdAt: { $gt: new Date(now.getTime() - DAY_MS) },
  })

  if (today >= TICKETS_PER_DAY) return null
  const row: SupportTicket = {
    ...input,
    _id: new ObjectId(),
    origin: 'chat',
    kind: 'question',
    status: 'new',
    createdAt: now,
    sentAt: now,
    lastMessageAt: now,
    lastFrom: 'person',
  }

  try {
    await supportTickets().insertOne(row, { writeConcern: { w: 'majority', wtimeoutMS: 5_000 } })
  } catch (error) {
    const winner = isDuplicate(error) ? await supportTickets().findOne(same) : null

    if (!winner) throw error

    return { row: winner, repeated: true }
  }

  return { row, repeated: false }
}

/** A ticket by its id; with `userId`, only when it is that person's. */
export async function findTicket(id: string, userId?: string): Promise<SupportTicket | null> {
  const _id = objectId(id)

  return _id
    ? await supportTickets().findOne({ _id, ...SENT, ...(userId === undefined ? {} : { userId }) })
    : null
}

export const ticketsOf = (userId: string, limit: number) =>
  supportTickets()
    .find({ userId, ...SENT })
    .sort({ _id: -1 })
    .limit(limit)
    .toArray()

/** What the team still has to answer: new, or open with the person's message last. */
const WAITING: Filter<SupportTicket> = {
  $or: [{ status: 'new' }, { status: 'in_review', lastFrom: 'person' }],
}

export async function queuePage(queue: Queue, before: string | undefined, limit: number) {
  const cursor = before ? objectId(before) : null
  const rows = await supportTickets()
    .find({
      ...(queue === 'waiting' ? WAITING : queue === 'all' ? SENT : { status: queue }),
      ...(cursor ? { _id: { $lt: cursor } } : {}),
    })
    .sort({ _id: -1 })
    .limit(limit + 1)
    .toArray()
  const tickets = rows.slice(0, limit)

  return {
    tickets,
    next: rows.length > limit ? (tickets.at(-1)?._id.toHexString() ?? null) : null,
  }
}

/** The latest messages, oldest first. */
export async function messagesOf(ticketId: ObjectId): Promise<SupportMessage[]> {
  const rows = await supportMessages()
    .find({ ticketId })
    .sort({ _id: -1 })
    .limit(MESSAGES_SHOWN)
    .toArray()

  return rows.reverse()
}

/** Whether the person may write one more message now. */
export async function mayWrite(userId: string, now: Date): Promise<boolean> {
  const recent = await supportMessages().countDocuments({
    userId,
    from: 'person',
    createdAt: { $gt: new Date(now.getTime() - 10 * 60_000) },
  })

  return recent < MESSAGES_PER_10_MINUTES
}

export const findMessage = (ticketId: ObjectId, from: SupportMessage['from'], clientId: string) =>
  supportMessages().findOne({ ticketId, from, clientId })

/**
 * Adds a message and moves its ticket, together or not at all: a person writing on a resolved one
 * opens it again, and the team's first answer puts a new one in review. Repeated, it returns the
 * message already kept and moves nothing. Null when the ticket was erased meanwhile.
 */
export async function addMessage(
  ticket: SupportTicket,
  input: Pick<SupportMessage, 'from' | 'clientId' | 'text' | 'operatorId'>,
  now: Date,
): Promise<Written<SupportMessage> | null> {
  await ensureIndexes()
  const team = input.from === 'team'
  const row: SupportMessage = {
    ...input,
    _id: new ObjectId(),
    ticketId: ticket._id,
    userId: ticket.userId,
    ...(ticket.teamId ? { teamId: ticket.teamId } : {}),
    createdAt: now,
    ...(team ? { email: { state: 'pending', at: now, attempts: 0 } } : {}),
  }
  const status = team
    ? { $cond: [{ $eq: ['$status', 'new'] }, 'in_review', '$status'] }
    : { $cond: [{ $eq: ['$status', 'resolved'] }, 'new', '$status'] }
  const moved = { lastMessageAt: now, lastFrom: input.from, ...(team ? { lastTeamAt: now } : {}) }
  let kept = false

  try {
    await withTransaction(async (session) => {
      const { matchedCount } = await supportTickets().updateOne(
        { _id: ticket._id, ...SENT },
        [{ $set: { ...moved, status } }],
        { session },
      )

      kept = matchedCount === 1
      if (kept) await supportMessages().insertOne(row, { session })
    })
  } catch (error) {
    const existing = isDuplicate(error)
      ? await findMessage(ticket._id, input.from, input.clientId)
      : null

    if (!existing) throw error

    return { row: existing, repeated: true }
  }

  return kept ? { row, repeated: false } : null
}

export async function markSeen(id: string, userId: string, now: Date): Promise<boolean> {
  const _id = objectId(id)
  const result = _id
    ? await supportTickets().updateOne({ _id, userId, ...SENT }, { $max: { personSeenAt: now } })
    : null

  return result?.matchedCount === 1
}

/** Moves a ticket only from the state the operator saw; null when it is no longer there. */
export async function moveTicket(
  id: string,
  from: TicketStatus,
  to: TicketStatus,
  operatorId: string,
  now: Date,
): Promise<SupportTicket | null> {
  const _id = objectId(id)

  return _id
    ? await supportTickets().findOneAndUpdate(
        { _id, status: from },
        { $set: { status: to, statusChangedAt: now, statusChangedBy: operatorId } },
        { returnDocument: 'after' },
      )
    : null
}
