import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { decryptWebhookSecret, sealers } from '@/lib/byos/secrets'
import { errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import { teamWebhooksRoutes } from '@/routes/team-webhooks'

import type { TeamWebhook } from '@/lib/webhooks/store'

const KEY_ENVS = [
  'LINODE_BYOK_ENCRYPTION_KEY',
  'CLOUDFLARE_BYOK_ENCRYPTION_KEY',
  'CUSTOM_MCP_BYOK_ENCRYPTION_KEY',
  'HETZNER_BYOK_ENCRYPTION_KEY',
  'MEXERICA_WEBHOOK_ENCRYPTION_KEY',
] as const
const savedEnv = Object.fromEntries(KEY_ENVS.map((name) => [name, process.env[name]]))

beforeAll(() => {
  // Other suites in the same worker may have supplied their own provider keys.
  for (const name of KEY_ENVS) delete process.env[name]
  process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY = 'c'.repeat(64)
})
afterAll(() => {
  for (const name of KEY_ENVS) {
    if (savedEnv[name] === undefined) delete process.env[name]
    else process.env[name] = savedEnv[name]
  }
})

type Doc = Record<string, unknown>
const tables = new Map<string, Doc[]>()
const table = (name: string) => {
  const rows = tables.get(name) ?? []

  tables.set(name, rows)

  return rows
}
const matches = (doc: Doc, filter: Doc) =>
  Object.entries(filter).every(([field, want]) => String(doc[field]) === String(want))

function collection(name: string) {
  const rows = table(name)

  return {
    find: (filter: Doc) => {
      const found = rows.filter((row) => matches(row, filter))
      const cursor = { sort: () => cursor, toArray: async () => found }

      return cursor
    },
    countDocuments: async (filter: Doc) => rows.filter((row) => matches(row, filter)).length,
    insertOne: async (doc: Doc) => {
      rows.push(doc)
    },
    findOne: async (filter: Doc) => rows.find((row) => matches(row, filter)) ?? null,
    findOneAndUpdate: async (filter: Doc, update: { $set: Doc; $unset?: Doc }) => {
      const row = rows.find((r) => matches(r, filter))

      if (!row) return null
      Object.assign(row, update.$set)
      for (const field of Object.keys(update.$unset ?? {})) Reflect.deleteProperty(row, field)

      return row
    },
    deleteOne: async (filter: Doc) => {
      rows.splice(
        rows.findIndex((row) => matches(row, filter)),
        1,
      )
    },
    deleteMany: async (filter: Doc) => {
      const keep = rows.filter((row) => !matches(row, filter))

      rows.splice(0, rows.length, ...keep)
    },
  }
}

useDb({ db: () => ({ collection }) as never })

let role = 'ADMINISTRATOR'
let member = true

useIdentity({
  getTeamMembership: async () => (member ? { role, team: {} } : null),
})
const app = new Hono()

app.onError(errorHandler)
app.use('*', async (c, next) => {
  c.set('teamId' as never, 'team-1')
  c.set('userId' as never, 'admin-1')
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

const valid = {
  name: 'Ops',
  url: 'https://hooks.example.com/one',
  events: ['session.turn.completed'],
  headers: [{ name: 'Authorization', value: 'Bearer s3cret' }],
}

const stored = () => table('team_webhooks')[0] as unknown as TeamWebhook

async function create(): Promise<string> {
  const res = await call('POST', '', valid)

  expect(res.status).toBe(201)

  return ((await res.json()) as { webhook: { id: string } }).webhook.id
}

beforeEach(() => {
  tables.clear()
  role = 'ADMINISTRATOR'
  member = true
})

describe('webhook header key', () => {
  test('only the webhook key is enough to save headers; other sealers stay unavailable', async () => {
    await create()
    expect(decryptWebhookSecret(stored().headers[0]!.value)).toBe('Bearer s3cret')
    for (const sealer of [sealers.mfa, sealers.customMcp, sealers.linode, sealers.hetzner])
      expect(() => sealer.seal('x')).toThrow(/is required to store/)
  })

  test('without the key a header cannot be saved, a webhook without headers can', async () => {
    const key = process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY

    delete process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY
    try {
      expect((await call('POST', '', valid)).status).toBe(503)
      expect((await call('POST', '', { ...valid, headers: [] })).status).toBe(201)
    } finally {
      process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY = key
    }
  })
})

describe('headers stay with their URL', () => {
  test('an update that keeps the URL keeps the saved value', async () => {
    const id = await create()
    const res = await call('PATCH', `/${id}`, {
      name: 'Renamed',
      headers: [{ name: 'Authorization' }],
    })

    expect(res.status).toBe(200)
    expect(decryptWebhookSecret(stored().headers[0]!.value)).toBe('Bearer s3cret')
  })

  test('a new URL drops the saved headers when none are sent again', async () => {
    const id = await create()
    const res = await call('PATCH', `/${id}`, { url: 'https://other.example.com/hook' })

    expect(res.status).toBe(200)
    expect(stored().url).toBe('https://other.example.com/hook')
    expect(stored().headers).toEqual([])
  })

  test('a new URL asks for the value again instead of reusing the saved one', async () => {
    const id = await create()
    const res = await call('PATCH', `/${id}`, {
      url: 'https://other.example.com/hook',
      headers: [{ name: 'Authorization' }],
    })

    expect(res.status).toBe(400)
    expect(decryptWebhookSecret(stored().headers[0]!.value)).toBe('Bearer s3cret')
    expect(stored().url).toBe(valid.url)
  })

  test('a new URL takes headers whose value is entered again', async () => {
    const id = await create()
    const res = await call('PATCH', `/${id}`, {
      url: 'https://other.example.com/hook',
      headers: [{ name: 'Authorization', value: 'Bearer new' }],
    })

    expect(res.status).toBe(200)
    expect(decryptWebhookSecret(stored().headers[0]!.value)).toBe('Bearer new')
  })
})
