import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { Hono } from 'hono'

import { decryptWebhookSecret } from '@/lib/byos/secrets'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teamWebhooksRoutes } from '@/routes/team-webhooks'

import { teamWebhooks } from '@/lib/webhooks/store'
import { nextRevision, savedState } from '@/mexerica/webhook-secrets'

const savedKey = process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY

const teamId = randomUUID()
const OLD = 'https://hooks.example.com/old'
const NEW = 'https://hooks.example.com/new'
const ROUNDS = 40

const app = new Hono()

app.onError(errorHandler)
app.use('*', async (c, next) => {
  c.set('teamId' as never, teamId)
  c.set('userId' as never, 'admin-1')
  c.set('teamRole' as never, 'ADMINISTRATOR')
  await next()
})
app.route('/webhooks', teamWebhooksRoutes)

const call = (method: string, path: string, body: unknown) =>
  app.request(`/webhooks${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

async function fresh(): Promise<string> {
  const res = await call('POST', '', {
    name: 'Ops',
    url: OLD,
    events: ['task.reported'],
    headers: [{ name: 'Authorization', value: 'old-secret' }],
  })

  expect(res.status).toBe(201)

  return ((await res.json()) as { webhook: { id: string } }).webhook.id
}

async function race(first: unknown, second: unknown, swap: boolean) {
  const id = await fresh()
  const a = () => call('PATCH', `/${id}`, first)
  const b = () => call('PATCH', `/${id}`, second)
  const results = swap ? (await Promise.all([b(), a()])).reverse() : await Promise.all([a(), b()])
  const doc = (await teamWebhooks().find({ teamId }).toArray()).find(
    (d) => d._id.toHexString() === id,
  )!

  await teamWebhooks().deleteMany({ teamId })

  return { statuses: results.map((r) => r.status), doc }
}

const oldSecretLeft = (doc: { headers: { value: never }[] }) =>
  doc.headers.some((h) => decryptWebhookSecret(h.value) === 'old-secret')

describe.skipIf(!process.env.TEST_MONGODB_URI)('concurrent webhook edits', () => {
  beforeAll(async () => {
    process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY = 'd'.repeat(64)
    await connectDb()
  })
  afterAll(async () => {
    await teamWebhooks().deleteMany({ teamId })
    await closeDb()
    if (savedKey === undefined) delete process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY
    else process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY = savedKey
  })

  test.each([false, true])(
    'a URL change beside an edit that re-sends the saved headers never leaves old headers on the new URL (swap %p)',
    async (swap) => {
      for (let i = 0; i < ROUNDS; i++) {
        const { statuses, doc } = await race(
          { url: NEW },
          { headers: [{ name: 'Authorization' }, { name: 'X-Extra', value: 'v' }] },
          swap,
        )

        for (const status of statuses) expect([200, 400, 409]).toContain(status)
        if (doc.url === NEW) expect(oldSecretLeft(doc as never)).toBe(false)
      }
    },
  )

  test.each([false, true])(
    'a URL change beside a rename never leaves old headers on the new URL (swap %p)',
    async (swap) => {
      for (let i = 0; i < ROUNDS; i++) {
        const { statuses, doc } = await race({ url: NEW }, { name: `Renamed ${String(i)}` }, swap)

        for (const status of statuses) expect([200, 400, 409]).toContain(status)
        if (doc.url === NEW) expect(oldSecretLeft(doc as never)).toBe(false)
      }
    },
  )

  test('an update decided from an older saved state matches nothing', async () => {
    const id = await fresh()
    const read = (await teamWebhooks().find({ teamId }).toArray()).find(
      (d) => d._id.toHexString() === id,
    )!

    expect((await call('PATCH', `/${id}`, { url: NEW })).status).toBe(200)
    const stale = await teamWebhooks().findOneAndUpdate(savedState(read), {
      $set: { name: 'late', updatedAt: nextRevision(read.updatedAt) },
    })

    expect(stale).toBeNull()
    await teamWebhooks().deleteMany({ teamId })
  })
})
