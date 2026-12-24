// The person's side of the support chat, announced as `supportChat` on
// /agent/mexerica-support/capabilities. Only a signed-in app session reaches it, so a Bot can
// neither read nor write here, and every read and write is limited to the caller's own tickets.
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { config } from '@/config'
import { supportChatAvailable } from '@/config/mexerica-support-tickets'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { maskReportText } from '../support-tickets/mask'
import { requireSignedInPerson } from '../support-tickets/session'
import { PLATFORMS, reportClient } from '../support-tickets/view'

import { takeMessage } from './allowance'
import {
  addMessage,
  findMessage,
  findTicket,
  markSeen,
  messagesOf,
  openTicket,
  ticketsOf,
} from './store'
import { personTicket, personTicketRow } from './view'

import type { SupportTicket } from './store'
import type { AuthVariables } from '@/lib/identity/request-variables'

export const TEXT_MAX = 4_000
const TITLE_MAX = 80
const LISTED = 50
const MAX_BODY = 32 * 1024

const text = z.string().trim().min(1).max(TEXT_MAX)
const openBody = z.strictObject({
  clientId: z.string().uuid().toLowerCase(),
  text,
  platform: z.enum(PLATFORMS).optional(),
})
const messageBody = z.strictObject({ clientId: z.string().uuid().toLowerCase(), text })

/** The first line of what the person wrote, as the ticket's name. */
function titleOf(message: string): string {
  const line = message.split('\n', 1)[0]!.trim()
  const letters = Array.from(line)

  return letters.length > TITLE_MAX ? `${letters.slice(0, TITLE_MAX - 1).join('')}…` : line
}

export function createSupportChatRoutes(
  deps: { available?: () => boolean; now?: () => Date } = {},
) {
  const available =
    deps.available ??
    (() => supportChatAvailable(config.mexericaSupportTickets, config.mexericaGestao))
  const now = deps.now ?? (() => new Date())
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('/mexerica-support/tickets/*', requireSignedInPerson, async (c, next) => {
    if (!available())
      throw new AppError(404, 'mexerica_support_disabled', 'This server has no support chat')
    await next()
    c.header('Cache-Control', 'no-store')
  })
  app.use('/mexerica-support/tickets/*', bodyLimit({ maxSize: MAX_BODY }))

  async function mine(userId: string, id: string): Promise<SupportTicket> {
    const ticket = await findTicket(id, userId)

    if (!ticket) throw new AppError(404, 'not_found', 'Conversation not found')

    return ticket
  }
  const read = async (ticket: SupportTicket) => personTicket(ticket, await messagesOf(ticket._id))

  app.get('/mexerica-support/tickets', async (c) =>
    c.json({ tickets: (await ticketsOf(c.get('userId'), LISTED)).map(personTicketRow) }),
  )

  app.post('/mexerica-support/tickets', async (c) => {
    const body = openBody.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid request')
    const description = maskReportText(body.data.text)
    const client = reportClient(c.req.header('X-Atlas-Client'))
    const opened = await openTicket(
      {
        userId: c.get('userId'),
        clientId: body.data.clientId,
        title: titleOf(description),
        description,
        ...(client ? { client } : {}),
        ...(body.data.platform ? { platform: body.data.platform } : {}),
      },
      now(),
    )

    if (!opened)
      throw new AppError(
        429,
        'support_chat_day_limit',
        'Too many new conversations today: try tomorrow',
      )
    if (!opened.repeated)
      logEvent('info', 'mexerica.support_chat.opened', { ticket_id: opened.row._id.toHexString() })

    return c.json(await read(opened.row))
  })

  app.get('/mexerica-support/tickets/:id', async (c) =>
    c.json(await read(await mine(c.get('userId'), c.req.param('id')))),
  )

  app.post('/mexerica-support/tickets/:id/messages', async (c) => {
    const body = messageBody.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid request')
    const userId = c.get('userId')
    const ticket = await mine(userId, c.req.param('id'))
    const at = now()
    const { clientId } = body.data

    if (!(await findMessage(ticket._id, 'person', clientId)) && !(await takeMessage(userId, at)))
      throw new AppError(429, 'rate_limited', 'Too many messages: try again later')
    const added = await addMessage(
      ticket,
      { from: 'person', clientId, text: maskReportText(body.data.text) },
      at,
    )

    if (!added) throw new AppError(404, 'not_found', 'Conversation not found')

    return c.json(await read(await mine(userId, c.req.param('id'))))
  })

  app.post('/mexerica-support/tickets/:id/seen', async (c) => {
    if (!(await markSeen(c.req.param('id'), c.get('userId'), now())))
      throw new AppError(404, 'not_found', 'Conversation not found')

    return c.json({ ok: true })
  })

  return app
}
