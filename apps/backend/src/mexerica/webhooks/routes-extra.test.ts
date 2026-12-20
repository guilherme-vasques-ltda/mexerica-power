import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { decryptWebhookSecret } from '@/lib/byos/secrets'
import { errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { nuphosWebhooks } from '@/routes/mcp/webhooks'
import { teamWebhooksRoutes } from '@/routes/team-webhooks'

import type { TeamWebhook, WebhookDelivery } from '@/lib/webhooks/store'

const savedKey = process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY
const savedLinode = process.env.LINODE_BYOK_ENCRYPTION_KEY
const savedCf = process.env.CLOUDFLARE_BYOK_ENCRYPTION_KEY

beforeAll(() => {
  delete process.env.LINODE_BYOK_ENCRYPTION_KEY
  delete process.env.CLOUDFLARE_BYOK_ENCRYPTION_KEY
  process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY = 'b'.repeat(64)
})

afterAll(() => {
  if (savedKey === undefined) delete process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY
  else process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY = savedKey
  if (savedLinode === undefined) delete process.env.LINODE_BYOK_ENCRYPTION_KEY
  else process.env.LINODE_BYOK_ENCRYPTION_KEY = savedLinode
  if (savedCf === undefined) delete process.env.CLOUDFLARE_BYOK_ENCRYPTION_KEY
  else process.env.CLOUDFLARE_BYOK_ENCRYPTION_KEY = savedCf
})

type Doc = Record<string, unknown>
const tables = new Map<string, Doc[]>()
const table = (name: string) => {
  const rows = tables.get(name) ?? []

  tables.set(name, rows)

  return rows
}

function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([field, want]) => String(doc[field]) === String(want))
}

function collection(name: string) {
  const rows = table(name)

  return {
    find: (filter: Doc) => {
      const found = rows.filter((row) => matches(row, filter))
      const cursor = {
        sort: () => cursor,
        limit: (n: number) => {
          found.splice(n)

          return cursor
        },
        toArray: async () => found,
      }

      return cursor
    },
    countDocuments: async (filter: Doc) => rows.filter((row) => matches(row, filter)).length,
    insertOne: async (doc: Doc) => {
      rows.push(doc)
    },
    findOne: async (filter: Doc) => rows.find((row) => matches(row, filter)) ?? null,
    findOneAndUpdate: async (filter: Doc, update: { $set?: Doc; $unset?: Doc }) => {
      const row = rows.find((r) => matches(r, filter))

      if (!row) return null
      if (update.$set) Object.assign(row, update.$set)
      for (const field of Object.keys(update.$unset ?? {})) Reflect.deleteProperty(row, field)

      return row
    },
    deleteOne: async (filter: Doc) => {
      const idx = rows.findIndex((row) => matches(row, filter))

      if (idx >= 0) rows.splice(idx, 1)
    },
    deleteMany: async (filter: Doc) => {
      const keep = rows.filter((row) => !matches(row, filter))

      rows.splice(0, rows.length, ...keep)
    },
  }
}

useDb({ db: () => ({ collection }) as never })

let role = 'ADMINISTRATOR'
let admin1Role = 'ADMINISTRATOR'
let admin2Role = 'ADMINISTRATOR'
let currentUserId = 'admin-1'

useIdentity({
  getTeamMembership: async (userId) => {
    if (userId === 'admin-2') return { role: admin2Role }

    return { role: admin1Role }
  },
  getTeamMembers: async () => [
    { id: 'admin-1', role: admin1Role },
    { id: 'admin-2', role: admin2Role },
  ],
})

const app = new Hono()

app.onError(errorHandler)
app.use('*', async (c, next) => {
  c.set('teamId' as never, 'team-1')
  c.set('userId' as never, currentUserId)
  c.set('teamRole' as never, role)
  await next()
})
app.route('/webhooks', teamWebhooksRoutes)

const call = (method: string, path: string, body?: unknown) =>
  app.request(`/webhooks${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

const storedHook = () => table('team_webhooks')[0] as unknown as TeamWebhook

beforeEach(() => {
  tables.clear()
  role = 'ADMINISTRATOR'
  admin1Role = 'ADMINISTRATOR'
  admin2Role = 'ADMINISTRATOR'
  currentUserId = 'admin-1'
})

describe('team webhooks HMAC, scope, rotation, deliveries & MCP routes', () => {
  test('POST returns signingSecret once; GET omits it and reports scope & authorizationValid', async () => {
    const createRes = await call('POST', '', {
      name: 'Global Hook',
      url: 'https://hooks.example.com/global',
      scope: 'team',
      events: ['session.turn.completed'],
    })

    expect(createRes.status).toBe(201)
    const created = (await createRes.json()) as {
      webhook: Record<string, unknown>
      signingSecret?: string
    }

    expect(created.signingSecret).toMatch(/^whsec_[0-9a-f]{48}$/)
    expect(created.webhook).toMatchObject({
      scope: 'team',
      hasSigningSecret: true,
      authorizationValid: true,
    })
    expect(decryptWebhookSecret(storedHook().signingSecret!)).toBe(created.signingSecret!)

    admin1Role = 'VIEWER'
    currentUserId = 'admin-2'
    const listRes = await call('GET', '')
    const listed = (await listRes.json()) as { webhooks: Record<string, unknown>[] }

    expect(listed.webhooks[0]).toMatchObject({
      scope: 'team',
      hasSigningSecret: true,
      authorizationValid: false,
    })
    expect(JSON.stringify(listed)).not.toContain(created.signingSecret)
  })

  test('rejects reserved X-Mexerica-* headers', async () => {
    const res = await call('POST', '', {
      name: 'Bad',
      url: 'https://hooks.example.com/bad',
      events: ['session.turn.completed'],
      headers: [{ name: 'X-Mexerica-Signature-256', value: 'forged' }],
    })

    expect(res.status).toBe(400)
  })

  test('changing URL drops headers & previous secret and generates a fresh signingSecret', async () => {
    const createRes = await call('POST', '', {
      name: 'Ops',
      url: 'https://hooks.example.com/v1',
      events: ['session.turn.completed'],
      headers: [{ name: 'Authorization', value: 'Bearer a' }],
    })
    const created = (await createRes.json()) as {
      webhook: { id: string }
      signingSecret: string
    }

    await call('POST', `/${created.webhook.id}/rotate-secret`, { graceHours: 12 })
    expect(storedHook().previousSigningSecret).toBeDefined()

    const patchRes = await call('PATCH', `/${created.webhook.id}`, {
      url: 'https://hooks.example.com/v2',
    })

    expect(patchRes.status).toBe(200)
    const patched = (await patchRes.json()) as { signingSecret: string }

    expect(patched.signingSecret).toMatch(/^whsec_[0-9a-f]{48}$/)
    expect(patched.signingSecret).not.toBe(created.signingSecret)
    expect(storedHook().headers).toEqual([])
    expect(storedHook().previousSigningSecret).toBeUndefined()
  })

  test('rotate-secret supports graceHours, immediate revocation (0), and 503 without key', async () => {
    const createRes = await call('POST', '', {
      name: 'Rotate',
      url: 'https://hooks.example.com/rotate',
      events: ['session.turn.completed'],
    })
    const created = (await createRes.json()) as {
      webhook: { id: string }
      signingSecret: string
    }

    const r1 = await call('POST', `/${created.webhook.id}/rotate-secret`, { graceHours: 24 })

    expect(r1.status).toBe(200)
    const j1 = (await r1.json()) as { signingSecret: string }

    expect(j1.signingSecret).not.toBe(created.signingSecret)
    expect(decryptWebhookSecret(storedHook().previousSigningSecret!.value)).toBe(
      created.signingSecret,
    )

    const r2 = await call('POST', `/${created.webhook.id}/rotate-secret`, { graceHours: 0 })

    expect(r2.status).toBe(200)
    expect(storedHook().previousSigningSecret).toBeUndefined()

    const key = process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY

    delete process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY
    try {
      expect((await call('POST', `/${created.webhook.id}/rotate-secret`)).status).toBe(503)
    } finally {
      process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY = key
    }
  })

  test('reauthorize switches authorizedBy to calling admin', async () => {
    const createRes = await call('POST', '', {
      name: 'Auth',
      url: 'https://hooks.example.com/auth',
      events: ['session.turn.completed'],
    })
    const { webhook } = (await createRes.json()) as { webhook: { id: string } }

    admin1Role = 'MEMBER'
    currentUserId = 'admin-2'
    const patchRes = await call('PATCH', `/${webhook.id}`, { reauthorize: true })

    expect(patchRes.status).toBe(200)
    const patched = (await patchRes.json()) as { webhook: { authorizationValid: boolean } }

    expect(patched.webhook.authorizationValid).toBe(true)
    expect(storedHook().authorizedBy).toBe('admin-2')
  })

  test('changing url or scope transfers authorizedBy to calling admin, while rename keeps original principal', async () => {
    const createRes = await call('POST', '', {
      name: 'OwnedByAdmin1',
      url: 'https://hooks.example.com/owned',
      scope: 'session',
      events: ['session.turn.completed'],
    })
    const { webhook } = (await createRes.json()) as { webhook: { id: string } }

    currentUserId = 'admin-2'
    await call('PATCH', `/${webhook.id}`, { name: 'RenamedByAdmin2' })
    expect(storedHook().authorizedBy).toBe('admin-1')

    const scopeRes = await call('PATCH', `/${webhook.id}`, { scope: 'team' })

    expect(scopeRes.status).toBe(200)
    expect(storedHook().authorizedBy).toBe('admin-2')

    const create2 = await call('POST', '', {
      name: 'UrlSwap',
      url: 'https://hooks.example.com/orig',
      events: ['session.turn.completed'],
    })
    const hook2 = ((await create2.json()) as { webhook: { id: string } }).webhook
    const rows = table('team_webhooks') as unknown as TeamWebhook[]

    currentUserId = 'admin-1'
    await call('PATCH', `/${hook2.id}`, { url: 'https://hooks.example.com/moved' })
    expect(rows[1]?.authorizedBy).toBe('admin-1')
  })

  test('deliveries list omits body and manual retry re-queues only failed deliveries with same _id', async () => {
    const createRes = await call('POST', '', {
      name: 'History',
      url: 'https://hooks.example.com/hist',
      events: ['session.turn.completed'],
    })
    const { webhook } = (await createRes.json()) as { webhook: { id: string } }
    const hookObjectId = new ObjectId(webhook.id)
    const now = new Date()

    table('team_webhook_deliveries').push(
      {
        _id: 'evt_failed_1',
        webhookId: hookObjectId,
        teamId: 'team-1',
        sessionId: 'sess-1',
        type: 'session.turn.completed',
        body: '{"secret":"sensitive"}',
        state: 'failed',
        attempts: 3,
        lastStatus: 500,
        lastError: 'HTTP 500',
        nextAttemptAt: now,
        createdAt: now,
      } satisfies WebhookDelivery,
      {
        _id: 'evt_delivered_1',
        webhookId: hookObjectId,
        teamId: 'team-1',
        sessionId: 'sess-2',
        type: 'session.turn.completed',
        state: 'delivered',
        attempts: 1,
        lastStatus: 200,
        nextAttemptAt: now,
        deliveredAt: now,
        createdAt: now,
      } satisfies WebhookDelivery,
    )

    const listRes = await call('GET', `/${webhook.id}/deliveries?limit=10`)

    expect(listRes.status).toBe(200)
    const listJson = (await listRes.json()) as { deliveries: Record<string, unknown>[] }

    expect(listJson.deliveries).toHaveLength(2)
    expect(JSON.stringify(listJson)).not.toContain('sensitive')
    expect(listJson.deliveries[0]).not.toHaveProperty('body')

    expect((await call('POST', `/${webhook.id}/deliveries/evt_delivered_1/retry`)).status).toBe(409)
    const retryRes = await call('POST', `/${webhook.id}/deliveries/evt_failed_1/retry`)

    expect(retryRes.status).toBe(200)
    const retryJson = (await retryRes.json()) as {
      delivery: { id: string; state: string; attempts: number }
    }

    expect(retryJson.delivery).toMatchObject({
      id: 'evt_failed_1',
      state: 'pending',
      attempts: 0,
    })
  })

  test('nuphos_webhooks MCP tool supports scope, rotate_secret, deliveries, and retry_delivery', async () => {
    const team = 'a'.repeat(24)
    const tool = (args: Record<string, unknown>) =>
      nuphosWebhooks({ team_id: team, ...args }, { userId: 'admin-1' })

    const created = await tool({
      action: 'create',
      name: 'MCP Hook',
      url: 'https://hooks.example.com/mcp',
      scope: 'team',
      events: ['task.reported'],
    })

    expect(created.isError).not.toBe(true)
    const createdData = created.structuredContent as {
      webhook: { id: string; scope: string }
      signingSecret: string
    }

    expect(createdData.webhook.scope).toBe('team')
    expect(createdData.signingSecret).toMatch(/^whsec_[0-9a-f]{48}$/)

    const rotated = await tool({
      action: 'rotate_secret',
      webhook_id: createdData.webhook.id,
      grace_hours: 6,
    })

    expect(rotated.isError).not.toBe(true)
    expect((rotated.structuredContent as { signingSecret: string }).signingSecret).not.toBe(
      createdData.signingSecret,
    )

    table('team_webhook_deliveries').push({
      _id: 'evt_mcp_fail',
      webhookId: new ObjectId(createdData.webhook.id),
      teamId: team,
      sessionId: 'sess-mcp',
      type: 'task.reported',
      state: 'failed',
      attempts: 2,
      nextAttemptAt: new Date(),
      createdAt: new Date(),
    } satisfies WebhookDelivery)

    const deliveries = await tool({
      action: 'deliveries',
      webhook_id: createdData.webhook.id,
      limit: 5,
    })

    expect(deliveries.isError).not.toBe(true)
    expect(
      (deliveries.structuredContent as { deliveries: { id: string }[] }).deliveries[0]?.id,
    ).toBe('evt_mcp_fail')

    const retried = await tool({
      action: 'retry_delivery',
      webhook_id: createdData.webhook.id,
      delivery_id: 'evt_mcp_fail',
    })

    expect(retried.isError).not.toBe(true)
    expect(
      (retried.structuredContent as { delivery: { id: string; state: string } }).delivery,
    ).toMatchObject({ id: 'evt_mcp_fail', state: 'pending' })
  })
})
