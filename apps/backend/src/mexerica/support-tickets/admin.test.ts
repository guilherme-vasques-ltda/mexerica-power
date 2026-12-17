import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { registerSupportTicketAdminRoutes } from './admin'
import { memoryReportStore } from './test-doubles'

import type { AdminVars } from '@/routes/admin/auth'

async function setup() {
  const { store, docs } = memoryReportStore()
  const admin = new Hono<{ Variables: AdminVars }>()

  admin.onError(errorHandler)
  admin.use('*', async (c, next) => {
    c.set('adminUserId', 'admin-1')
    await next()
  })
  registerSupportTicketAdminRoutes(admin, store, () => new Date(5000))
  const base = {
    userId: 'user-ana',
    teamId: 'team-1',
    sessionId: 'chat-1',
    origin: 'bot' as const,
    kind: 'bug' as const,
    title: 'The chat froze',
    description: 'After sending a message the chat stopped scrolling.',
  }
  const sent = await store.create(base, new Date(0), 60_000)
  const proposed = await store.create(base, new Date(0), 60_000)

  await store.decide(
    sent._id.toHexString(),
    'user-ana',
    'new',
    { client: 'mexerica-desktop/1.0.0' },
    new Date(1),
  )

  return { admin, docs, sent: sent._id.toHexString(), proposed: proposed._id.toHexString() }
}

const status = (value: unknown) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ status: value }),
})

describe('Management lists and moves reports', () => {
  test('lists only sent reports, never a proposal', async () => {
    const { admin, sent } = await setup()
    const body = (await (await admin.request('/mexerica/support-tickets')).json()) as {
      tickets: { id: string; status: string; client?: string }[]
      next: string | null
    }

    expect(body.tickets.map((t) => t.id)).toEqual([sent])
    expect(body.tickets[0]).toMatchObject({ status: 'new', client: 'mexerica-desktop/1.0.0' })
    expect(body.next).toBeNull()
  })

  test('moves a ticket through its states and filters by state', async () => {
    const { admin, sent, docs } = await setup()

    expect(
      (await admin.request(`/mexerica/support-tickets/${sent}/status`, status('in_review'))).status,
    ).toBe(200)
    expect(docs.find((d) => d._id.toHexString() === sent)).toMatchObject({
      status: 'in_review',
      statusChangedBy: 'admin-1',
    })
    const reviewing = (await (
      await admin.request('/mexerica/support-tickets?status=in_review')
    ).json()) as {
      tickets: unknown[]
    }

    expect(reviewing.tickets).toHaveLength(1)
    expect(
      (await admin.request(`/mexerica/support-tickets/${sent}/status`, status('resolved'))).status,
    ).toBe(200)
  })

  test('a proposal, an unknown state or a bad id is refused', async () => {
    const { admin, proposed, sent } = await setup()

    expect(
      (await admin.request(`/mexerica/support-tickets/${proposed}/status`, status('resolved')))
        .status,
    ).toBe(404)
    expect(
      (await admin.request(`/mexerica/support-tickets/${sent}/status`, status('proposed'))).status,
    ).toBe(400)
    expect((await admin.request('/mexerica/support-tickets/x/status', status('new'))).status).toBe(
      400,
    )
    expect((await admin.request('/mexerica/support-tickets?status=proposed')).status).toBe(400)
  })
})
