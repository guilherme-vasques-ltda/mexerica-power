// The operator's side: the ticket queue, one conversation, the answer and the ticket's state. Part of
// the management area's closed list, so each call is signed, holds a session and a grant with the
// capability, and is recorded about the ticket. Each change needs the operator's passkey for that one
// change, tied to all it carries. An answer is kept first; its e-mail follows on its own and never
// holds it back.
import { ObjectId } from 'mongodb'

import { users } from '@/lib/identity/shared'
import { logError } from '@/lib/observability'

import { askChange, takeChange } from '../gestao/confirmations'

import { sendNotice } from './notice'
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
import { contentOf, isId, readChange, TICKET_WRITES } from './writes'

import type { Asker } from '../gestao/confirmations'
import type { Operation, OperationResult } from '../gestao/operations'
import type { NoticeDeps } from './notice'
import type { SupportTicket } from './store'
import type { Person } from './view'
import type { Change, TicketWrite } from './writes'
import type { verifyAuthenticationResponse } from '@/lib/identity/webauthn'

const PAGE = 50
const ID = /^[0-9a-f]{24}$/u

const bad = (code: string): OperationResult => ({ status: 400, body: { error: { code } } })
const refused = (code: string, id?: string): OperationResult => ({
  status: 409,
  body: { error: { code } },
  ...(id ? { target: { kind: 'ticket', id } } : {}),
})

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

type Input = Parameters<Operation['run']>[0]

const askerOf = (input: Input): Asker => ({
  userId: input.decision.operator.userId,
  sessionId: input.decision.session.id,
  clientIp: input.clientIp,
})

const messageOf = (ticket: SupportTicket, id: string) =>
  supportMessages().findOne({ _id: new ObjectId(id), ticketId: ticket._id, from: 'team' })

async function apply(change: Change, ticket: SupportTicket, input: Input, notice?: NoticeDeps) {
  const { now } = input
  const operatorId = input.decision.operator.id

  if (change.write === 'reply') {
    const { clientId, text } = change
    const added = await addMessage(ticket, { from: 'team', clientId, text, operatorId }, now)

    if (!added) return { ticket: null }
    // Not awaited: the answer is already kept, and a slow mail service must not hold it.
    if (!added.repeated)
      void sendNotice(added.row._id, now, notice).catch((error: unknown) => {
        logError('mexerica.support_chat.notice_failed', error)
      })
  } else if (change.write === 'notify') {
    const message = await messageOf(ticket, change.message)

    if (message) await sendNotice(message._id, now, notice)
  } else {
    const moved = await moveTicket(change.id, change.from, change.to, operatorId, now)

    return {
      changed: Boolean(moved),
      ...(await show(moved ?? (await findTicket(change.id)), now)),
    }
  }

  return show(await findTicket(change.id), now)
}

export type TicketOperationDeps = {
  notice?: NoticeDeps
  /** Stands in for the check of the passkey's signature in tests. */
  verify?: typeof verifyAuthenticationResponse
}

/** With the support chat off, nothing is read, written or sent from here either. */
const whileOn = (operation: Operation): Operation => ({
  ...operation,
  run: (input) =>
    supportChatOn() ? operation.run(input) : Promise.resolve(refused('support_disabled')),
})

/**
 * One change, confirmed: the passkey must have been asked for this action, on this ticket, with this
 * content. On record before anything changes; without the record, nothing does.
 */
const confirmedWrite = (write: TicketWrite, deps: TicketOperationDeps): Operation => ({
  action: 'tickets.confirm',
  capability: 'tickets.write',
  limit: 'ticket-write',
  run: async (input) => {
    const { body, now } = input
    const change = readChange(write, body)

    if ('wrong' in change) return bad(change.wrong)
    const action = `tickets.${write}`
    const confirmed = await takeChange(
      askerOf(input),
      { ticket: body.confirmation, response: body.response, origin: input.origin },
      { actions: [action], content: contentOf(change) },
      now,
      deps.verify,
    )

    if (confirmed?.targetId !== change.id) return refused('not_confirmed', change.id)
    const ticket = await findTicket(change.id)

    if (!ticket) return { body: { ticket: null } }
    const target = { kind: 'ticket' as const, id: change.id }

    if (!(await input.record({ action, target, outcome: 'allowed' })))
      return { status: 503, body: { error: { code: 'audit_unavailable' } }, target }
    try {
      return { body: await apply(change, ticket, input, deps.notice), target, changed: true }
    } catch (error) {
      await input.record({ action, target, outcome: 'failed' })
      throw error
    }
  },
})

export function ticketOperations(deps: TicketOperationDeps = {}): Record<string, Operation> {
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
          ...(ticket ? { target: { kind: 'ticket' as const, id: body.id } } : {}),
        }
      },
    },
    // The passkey for one change, asked for with all the change carries.
    'POST /v1/tickets/ask': {
      action: 'tickets.ask',
      capability: 'tickets.write',
      limit: 'ticket-write',
      run: async (input) => {
        const write = TICKET_WRITES.find((known) => known === input.body.action)

        if (!write) return bad('invalid_action')
        const change = readChange(write, input.body)

        if ('wrong' in change) return bad(change.wrong)
        const ticket = await findTicket(change.id)

        if (!ticket || (change.write === 'notify' && !(await messageOf(ticket, change.message))))
          return refused('not_found')
        const asked = await askChange(
          askerOf(input),
          { action: `tickets.${write}`, targetId: change.id, content: contentOf(change) },
          input.now,
        )

        return asked
          ? {
              body: { confirmation: asked.ticket, options: asked.options },
              target: { kind: 'ticket', id: change.id },
            }
          : refused('passkey_required', change.id)
      },
    },
    'POST /v1/tickets/reply': confirmedWrite('reply', deps),
    'POST /v1/tickets/notify': confirmedWrite('notify', deps),
    'POST /v1/tickets/status': confirmedWrite('status', deps),
  }

  return Object.fromEntries(
    Object.entries(operations).map(([route, operation]) => [route, whileOn(operation)]),
  )
}
