// The operator's side: the ticket queue, one conversation, the answer and the ticket's state. Part of
// the management area's closed list, so each call is signed, holds a session and a grant with the
// capability, and is recorded about the ticket's account. An answer is kept first; its e-mail
// follows on its own and never holds it back.
import { ObjectId } from 'mongodb'

import { users } from '@/lib/identity/shared'
import { logError } from '@/lib/observability'

import { TICKET_STATUSES } from '../support-tickets/store'

import { sendNotice } from './notice'
import { TEXT_MAX } from './routes'
import {
  addMessage,
  findTicket,
  messagesOf,
  moveTicket,
  queuePage,
  QUEUES,
  supportMessages,
} from './store'
import { supportChatOn } from './switch'
import { operatorTicket, operatorTicketRow } from './view'

import type { Operation, OperationResult } from '../gestao/operations'
import type { NoticeDeps } from './notice'
import type { SupportTicket } from './store'
import type { Person } from './view'

const PAGE = 50
const ID = /^[0-9a-f]{24}$/u
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu

const bad = (code: string): OperationResult => ({ status: 400, body: { error: { code } } })
const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value)
const statusOf = (value: unknown) => TICKET_STATUSES.find((status) => status === value)

async function peopleOf(tickets: SupportTicket[]): Promise<Map<string, Person>> {
  const ids = [...new Set(tickets.map((ticket) => ticket.userId))].filter((id) => ID.test(id))
  const rows = await users()
    .find(
      { _id: { $in: ids.map((id) => new ObjectId(id)) } },
      { projection: { email: 1, name: 1 } },
    )
    .toArray()

  return new Map(rows.map((row) => [row._id.toHexString(), { email: row.email, name: row.name }]))
}

async function show(ticket: SupportTicket | null, now: Date) {
  if (!ticket) return { ticket: null }
  const [people, messages] = await Promise.all([peopleOf([ticket]), messagesOf(ticket._id)])

  return { ticket: operatorTicket(ticket, people.get(ticket.userId), messages, now) }
}

async function accountOf(body: Record<string, unknown>) {
  const ticket = isId(body.id) ? await findTicket(body.id) : null

  return ticket ? { kind: 'account' as const, id: ticket.userId } : undefined
}

/** With the support chat off, nothing is read, written or sent from here either. */
const whileOn = (operation: Operation): Operation => ({
  ...operation,
  run: (input) =>
    supportChatOn() ? operation.run(input) : Promise.resolve(bad('support_disabled')),
})

export function ticketOperations(deps: { notice?: NoticeDeps } = {}): Record<string, Operation> {
  const operations: Record<string, Operation> = {
    'POST /v1/tickets/list': {
      action: 'tickets.list',
      capability: 'tickets.read',
      limit: 'read',
      run: async ({ body }) => {
        const queue = QUEUES.find((name) => name === (body.queue ?? 'waiting'))

        if (!queue) return bad('invalid_filter')
        if (body.before !== undefined && !isId(body.before)) return bad('invalid_cursor')
        const page = await queuePage(queue, body.before, PAGE)
        const people = await peopleOf(page.tickets)

        return {
          body: {
            tickets: page.tickets.map((row) => operatorTicketRow(row, people.get(row.userId))),
            nextCursor: page.next,
          },
        }
      },
    },
    'POST /v1/tickets/read': {
      action: 'tickets.read',
      capability: 'tickets.read',
      limit: 'read',
      run: async ({ body, now }) => {
        if (!isId(body.id)) return bad('invalid_id')
        const ticket = await findTicket(body.id)

        return {
          body: await show(ticket, now),
          ...(ticket ? { target: { kind: 'account' as const, id: ticket.userId } } : {}),
        }
      },
    },
    'POST /v1/tickets/reply': {
      action: 'tickets.reply',
      capability: 'tickets.write',
      limit: 'read',
      recordFirst: true,
      targetOf: accountOf,
      run: async ({ body, decision, now }) => {
        const text = typeof body.text === 'string' ? body.text.trim() : ''

        if (!isId(body.id)) return bad('invalid_id')
        if (typeof body.clientId !== 'string' || !UUID.test(body.clientId))
          return bad('invalid_client_id')
        if (!text || text.length > TEXT_MAX) return bad('invalid_text')
        const ticket = await findTicket(body.id)
        const added =
          ticket &&
          (await addMessage(
            ticket,
            {
              from: 'team',
              clientId: body.clientId.toLowerCase(),
              text,
              operatorId: decision.operator.id,
            },
            now,
          ))

        if (!added) return { body: { ticket: null } }
        // Not awaited: the answer is already kept, and a slow mail service must not hold it.
        if (!added.repeated)
          void sendNotice(added.row._id, now, deps.notice).catch((error: unknown) => {
            logError('mexerica.support_chat.notice_failed', error)
          })

        return { body: await show(await findTicket(body.id), now) }
      },
    },
    'POST /v1/tickets/notify': {
      action: 'tickets.notify',
      capability: 'tickets.write',
      limit: 'read',
      recordFirst: true,
      targetOf: accountOf,
      run: async ({ body, now }) => {
        if (!isId(body.id) || !isId(body.message)) return bad('invalid_id')
        const ticket = await findTicket(body.id)
        const message =
          ticket &&
          (await supportMessages().findOne({
            _id: new ObjectId(body.message),
            ticketId: ticket._id,
          }))

        if (message) await sendNotice(message._id, now, deps.notice)

        return { body: await show(ticket, now) }
      },
    },
    'POST /v1/tickets/status': {
      action: 'tickets.status',
      capability: 'tickets.write',
      limit: 'read',
      recordFirst: true,
      targetOf: accountOf,
      run: async ({ body, decision, now }) => {
        const from = statusOf(body.from)
        const to = statusOf(body.to)

        if (!isId(body.id)) return bad('invalid_id')
        if (!from || !to) return bad('invalid_status')
        const moved = await moveTicket(body.id, from, to, decision.operator.id, now)

        return {
          body: {
            changed: Boolean(moved),
            ...(await show(moved ?? (await findTicket(body.id)), now)),
          },
        }
      },
    },
  }

  return Object.fromEntries(
    Object.entries(operations).map(([route, operation]) => [route, whileOn(operation)]),
  )
}
