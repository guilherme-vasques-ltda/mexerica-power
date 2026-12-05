import '@/routes/agent'

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'

import { LocalDiskProvider } from './providers/local'
import { limitFor } from './quota'
import { createBotStorageObjectRoutes, createBotStorageRoutes } from './routes'
import { dropStaleUploads } from './stale-uploads'
import { storageFiles, storageQuotas, storageSpaces, storageUsage } from './store'

import type { BotStorageRouteDeps } from './routes'
import type { AgentConversation } from '@/lib/agent/db'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const OWNER = `64b5f1c2e4b0a1d2c3e4${crypto.randomUUID().slice(0, 4)}`
const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const BOT = `bot-${crypto.randomUUID()}`
const LIMIT = 10
let root = ''

useIdentity({ authenticateToken: async () => ({ user: { id: OWNER } }) })
useAgentDb({
  getReadableConversation: async (sessionId: string) =>
    sessionId === BOT
      ? ({ sessionId: BOT, userId: OWNER, teamId: TEAM, avatar: 'a' } as AgentConversation)
      : null,
})

const context = (later = 0) => ({
  provider: new LocalDiskProvider(root),
  limit: () => Promise.resolve(LIMIT),
  maxFileBytes: 64,
  trashDays: 1,
  now: () => new Date(Date.now() + later),
})
const deps = (): Partial<BotStorageRouteDeps> => ({
  settings: () => ({
    enabled: true,
    shared: false,
    dir: root,
    maxFileBytes: 64,
    trashDays: 1,
    concurrentUploads: 2,
    s3: false,
    s3Endpoints: [],
    encryptionKeyId: 'v1',
    managed: null,
    freeBytes: LIMIT,
    alertBytes: null,
  }),
  context: () => context(),
})
const app = new Hono()
  .route('/mexerica-storage', createBotStorageObjectRoutes(deps()))
  .route('/agent', new Hono().use('*', requireAuth).route('/', createBotStorageRoutes(deps())))
  .onError(errorHandler)

function call(path: string, method = 'GET', body?: unknown) {
  return app.request(`/agent/${path}`, {
    method,
    headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

const create = (name: string, size: number) =>
  call(`bots/${BOT}/mexerica-storage/files`, 'POST', { folder: 'gerados', name, size })

async function upload(name: string, text: string) {
  const created = await create(name, Buffer.byteLength(text))
  const { file, upload: target } = (await created.json()) as {
    file: { id: string }
    upload: { url: string }
  }

  await app.request(new URL(target.url).pathname, { method: 'PUT', body: text })

  return file.id
}

const usage = async () =>
  (await (await call('mexerica-storage/usage')).json()) as {
    bytes: number
    limitBytes: number | null
    freeBytes: number | null
  }

describe.skipIf(!mongoEnabled)('what a person may keep', () => {
  beforeAll(async () => {
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'bot-storage-quota-'))
  })

  afterAll(async () => {
    await storageFiles().deleteMany({ teamId: TEAM })
    await storageSpaces().deleteMany({ teamId: TEAM })
    await storageUsage().deleteOne({ _id: OWNER })
    await storageQuotas().deleteOne({ _id: OWNER })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })

  test('the server announces the usage and shows how much is used and free', async () => {
    expect(await (await call('mexerica-storage/capabilities')).json()).toMatchObject({
      botStorageQuota: true,
    })
    await upload('a.txt', 'seis b')
    expect(await usage()).toEqual({ bytes: 6, limitBytes: LIMIT, freeBytes: 4 })
  })

  test('an empty file still fits', async () => {
    expect((await create('vazio.txt', 0)).status).toBe(201)
  })

  test('a file past the limit is refused before any byte moves, and reading goes on', async () => {
    const refused = await create('grande.txt', 5)

    expect(refused.status).toBe(507)
    expect(await refused.json()).toMatchObject({ error: { code: 'storage_quota_exceeded' } })
    expect((await call(`bots/${BOT}/mexerica-storage/files?folder=gerados`)).status).toBe(200)
  })

  test('two uploads at once never both fit where only one does', async () => {
    const answers = await Promise.all([create('x.txt', 4), create('y.txt', 4)])

    expect(answers.map((answer) => answer.status).sort((a, b) => a - b)).toEqual([201, 507])
    expect((await storageUsage().findOne({ _id: OWNER }))?.reserved).toBe(4)
    expect(await usage()).toEqual({ bytes: 6, limitBytes: LIMIT, freeBytes: 0 })
  })

  test('an upload that never comes gives its room back', async () => {
    expect(await dropStaleUploads(context(2 * 60 * 60 * 1000))).toBeGreaterThan(0)
    expect((await storageUsage().findOne({ _id: OWNER }))?.reserved).toBe(0)
    expect((await create('z.txt', 4)).status).toBe(201)
  })

  test('a quota set for the person wins over the free amount', async () => {
    expect(await limitFor(OWNER, LIMIT)).toBe(LIMIT)
    await storageQuotas().insertOne({
      _id: OWNER,
      limitBytes: 100,
      source: 'admin',
      updatedAt: new Date(),
    })
    expect(await limitFor(OWNER, LIMIT)).toBe(100)
    expect(await limitFor(OWNER, null)).toBe(100)
  })
})
