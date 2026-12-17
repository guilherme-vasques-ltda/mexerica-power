// The reports people sent, in Management (MEP-991): the server admins list them and move each one
// between new, in review and resolved. The admin record keeps every call, as for any admin route.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { mongoSupportReportStore, TICKET_STATUSES } from './store'
import { MAX_REPORT_IMAGES } from './image'
import { FIXED_IN, ticketView } from './view'

import type { SupportReportStore } from './store'

const PAGE = 50
const ID = /^[0-9a-f]{24}$/u
const statusBody = z
  .strictObject({ status: z.enum(TICKET_STATUSES), fixedIn: z.string().regex(FIXED_IN).optional() })
  .refine((body) => body.fixedIn === undefined || body.status === 'resolved')

/** What the admin router leaves on a request that these routes read. */
export type AdminCaller = { Variables: { adminUserId?: string } }

/** Mounted under the admin router, behind its sign-in and its record of calls. */
export function supportTicketAdminRoutes(
  store: SupportReportStore = mongoSupportReportStore,
  now: () => Date = () => new Date(),
) {
  const admin = new Hono<AdminCaller>()

  admin.get('/mexerica/support-tickets', async (c) => {
    const status = c.req.query('status')
    const before = c.req.query('before')

    if (status !== undefined && !(TICKET_STATUSES as readonly string[]).includes(status))
      throw new AppError(400, 'bad_request', 'Invalid status')
    if (before !== undefined && !ID.test(before))
      throw new AppError(400, 'bad_request', 'Invalid page')
    const page = await store.list(
      {
        ...(status ? { status: status as (typeof TICKET_STATUSES)[number] } : {}),
        ...(before ? { before } : {}),
      },
      PAGE,
    )

    return c.json({ tickets: page.tickets.map(ticketView), next: page.next })
  })

  admin.post('/mexerica/support-tickets/:id/status', async (c) => {
    const id = c.req.param('id')
    const body = statusBody.safeParse(await c.req.json().catch(() => null))

    if (!ID.test(id) || !body.success) throw new AppError(400, 'bad_request', 'Invalid request')
    const changed = await store.setStatus(
      id,
      body.data.status,
      c.get('adminUserId') ?? 'admin',
      now(),
      body.data.fixedIn,
    )

    if (!changed) throw new AppError(404, 'not_found', 'Report not found')
    logEvent('info', 'mexerica.support_ticket.status', { report_id: id, status: body.data.status })

    return c.json(ticketView(changed))
  })

  admin.get('/mexerica/support-tickets/:id/images/:index', async (c) => {
    const id = c.req.param('id')
    const index = Number(c.req.param('index'))

    if (!ID.test(id) || !Number.isInteger(index) || index < 0 || index >= MAX_REPORT_IMAGES)
      throw new AppError(400, 'bad_request', 'Invalid request')
    const report = await store.get(id)
    const image =
      report &&
      (TICKET_STATUSES as readonly string[]).includes(report.status) &&
      index < (report.images ?? 0)
        ? await store.image(id, index)
        : null

    if (!image) throw new AppError(404, 'not_found', 'Screenshot not found')

    return c.body(new Uint8Array(image), 200, {
      'Content-Type': 'image/jpeg',
      'Content-Security-Policy': "default-src 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    })
  })

  return admin
}
