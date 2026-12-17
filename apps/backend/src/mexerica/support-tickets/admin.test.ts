import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { supportTicketAdminRoutes } from './admin'
import { memoryReportStore } from './test-doubles'

import type { AdminCaller } from './admin'

async function setup() {
  const { store, docs, images } = memoryReportStore()
  const admin = new Hono<AdminCaller>()

  admin.onError(errorHandler)
  admin.use('*', async (c, next) => {
    c.set('adminUserId', 'admin-1')
    await next()
  })
  admin.route(
    '/',
    supportTicketAdminRoutes(store, () => new Date(5000)),
  )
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

  return {
    admin,
    docs,
    images,
    store,
    sent: sent._id.toHexString(),
    proposed: proposed._id.toHexString(),
  }
}

const status = (value: unknown, fixedIn?: unknown) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ status: value, ...(fixedIn === undefined ? {} : { fixedIn }) }),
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

describe('the fix goes back to the person', () => {
  test('resolved names the version; moving back clears it', async () => {
    const { admin, sent, docs } = await setup()
    const doc = () => docs.find((d) => d._id.toHexString() === sent)
    const move = (value: string, fixedIn?: string) =>
      admin.request(`/mexerica/support-tickets/${sent}/status`, status(value, fixedIn))

    const resolved = await move('resolved', '0.173.0')

    expect(resolved.status).toBe(200)
    expect(await resolved.json()).toMatchObject({ status: 'resolved', fixedIn: '0.173.0' })
    expect(doc()?.fixedIn).toBe('0.173.0')
    expect((await move('in_review')).status).toBe(200)
    expect(doc()?.fixedIn).toBeUndefined()
  })

  test('a version that is not one, or on another state, is refused', async () => {
    const { admin, sent } = await setup()

    for (const [value, fixedIn] of [
      ['resolved', 'latest'],
      ['resolved', '1.2'],
      ['resolved', '<b>1.2.3</b>'],
      ['in_review', '1.2.3'],
    ] as const)
      expect(
        (await admin.request(`/mexerica/support-tickets/${sent}/status`, status(value, fixedIn)))
          .status,
      ).toBe(400)
  })
})

describe('screenshots in Management', () => {
  test('served as a plain JPEG that runs nothing', async () => {
    const { admin, sent, store, docs } = await setup()
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9])

    await store.saveImages(
      docs.find((d) => d._id.toHexString() === sent)!,
      [jpeg],
      new Date(2),
    )
    expect((await admin.request(`/mexerica/support-tickets/${sent}/images/0`)).status).toBe(404)
    await store.keepImages(sent)
    expect((await admin.request(`/mexerica/support-tickets/${sent}/images/0`)).status).toBe(404)
    docs.find((d) => d._id.toHexString() === sent)!.images = 1
    const response = await admin.request(`/mexerica/support-tickets/${sent}/images/0`)

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/jpeg')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('content-security-policy')).toBe("default-src 'none'")
    expect(Buffer.from(await response.arrayBuffer()).equals(jpeg)).toBe(true)
    expect((await admin.request(`/mexerica/support-tickets/${sent}/images/1`)).status).toBe(404)
    expect((await admin.request(`/mexerica/support-tickets/${sent}/images/3`)).status).toBe(400)
    expect((await admin.request(`/mexerica/support-tickets/${sent}/images/x`)).status).toBe(400)
  })

  test('a proposal’s screenshots are never read', async () => {
    const { admin, proposed, store, docs } = await setup()
    const doc = docs.find((d) => d._id.toHexString() === proposed)!

    await store.saveImages(doc, [Buffer.from([0xff, 0xd8, 0xff, 0xd9])], new Date(2))
    await store.keepImages(proposed)
    doc.images = 1
    expect((await admin.request(`/mexerica/support-tickets/${proposed}/images/0`)).status).toBe(404)
  })
})
