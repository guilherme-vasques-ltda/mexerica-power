import '@/routes/agent'

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { CreateBucketCommand, GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'

import { connectionProvider } from './connections'
import { storageContext } from './context'
import { createBotStorageObjectRoutes, createBotStorageRoutes } from './routes'
import { storageConnections, storageFiles, storageSpaces, storageUsage } from './store'

import type { BotStorageRouteDeps } from './routes'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { AgentConversation } from '@/lib/agent/db'

// Needs Mongo and an S3-compatible server (see providers/s3.test.ts).
const endpoint = process.env.TEST_BOT_STORAGE_S3_ENDPOINT
const accessKeyId = process.env.TEST_BOT_STORAGE_S3_ACCESS_KEY_ID ?? ''
const secretAccessKey = process.env.TEST_BOT_STORAGE_S3_SECRET_ACCESS_KEY ?? ''
const ready = Boolean(process.env.TEST_MONGODB_URI && endpoint)
const OWNER = `64b5f1c2e4b0a1d2c3e4${crypto.randomUUID().slice(0, 4)}`
const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const BOT = `bot-${crypto.randomUUID()}`
const bucket = `mexerica-conn-${crypto.randomUUID().slice(0, 8)}`
let agentRun = false
let root = ''

useIdentity({
  authenticateToken: async () => ({ user: { id: OWNER }, ...(agentRun ? { agentRun: true } : {}) }),
  getTeamMembership: (userId: string, teamId: string) =>
    Promise.resolve(
      userId === OWNER && teamId === TEAM
        ? ({ role: 'ADMINISTRATOR', team: { id: TEAM, ownerID: OWNER } } as never)
        : null,
    ),
})
useAgentDb({
  getReadableConversation: async (sessionId: string) =>
    sessionId === BOT ? { sessionId: BOT, userId: OWNER, teamId: TEAM, avatar: 'a' } : null,
})

const settings = (): MexericaBotStorageSettings => ({
  enabled: true,
  shared: false,
  dir: root,
  maxFileBytes: 1024,
  trashDays: 1,
  concurrentUploads: 2,
  s3: true,
  s3Endpoints: endpoint ? [endpoint] : [],
  encryptionKeyId: 'v1',
})
const deps: Partial<BotStorageRouteDeps> = { settings, context: storageContext }
const app = new Hono()
  .route('/mexerica-storage', createBotStorageObjectRoutes(deps))
  .route('/agent', new Hono().use('*', requireAuth).route('/', createBotStorageRoutes(deps)))
  .onError(errorHandler)
const admin = new S3Client({
  region: 'us-east-1',
  endpoint,
  forcePathStyle: true,
  credentials: { accessKeyId, secretAccessKey },
})

function call(path: string, method = 'GET', body?: unknown) {
  return app.request(`/agent/${path}`, {
    method,
    headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

const connection = `teams/${TEAM}/mexerica-storage/connection`
const keys = { service: 's3', endpoint, bucket, accessKeyId, secretAccessKey }

describe.skipIf(!ready)('a person’s own bucket', () => {
  const savedKey = process.env.MEXERICA_BOT_STORAGE_ENCRYPTION_KEY

  beforeAll(async () => {
    process.env.MEXERICA_BOT_STORAGE_ENCRYPTION_KEY = 'ab'.repeat(32)
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'bot-storage-s3-'))
    await admin.send(new CreateBucketCommand({ Bucket: bucket }))
  })

  beforeEach(() => {
    agentRun = false
  })

  afterAll(async () => {
    if (savedKey === undefined) delete process.env.MEXERICA_BOT_STORAGE_ENCRYPTION_KEY
    else process.env.MEXERICA_BOT_STORAGE_ENCRYPTION_KEY = savedKey
    await storageFiles().deleteMany({ teamId: TEAM })
    await storageSpaces().deleteMany({ teamId: TEAM })
    await storageConnections().deleteMany({ teamId: TEAM })
    await storageUsage().deleteOne({ _id: OWNER })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })

  test('the server announces it', async () => {
    expect(await (await call('mexerica-storage/capabilities')).json()).toMatchObject({
      botStorageS3: true,
    })
  })

  test('only the person connects it, after a test that the bucket passes', async () => {
    agentRun = true
    expect((await call(connection, 'PUT', keys)).status).toBe(403)
    agentRun = false
    const missing = await call(connection, 'PUT', { ...keys, bucket: `${bucket}-none` })

    expect(missing.status).toBe(400)
    expect(await missing.json()).toMatchObject({
      error: { code: 'storage_connection_failed', message: 'This bucket does not exist' },
    })
    expect(
      (await call(connection, 'PUT', { ...keys, endpoint: 'https://s3.example.test' })).status,
    ).toBe(400)
    expect(await storageConnections().countDocuments({ teamId: TEAM })).toBe(0)
    const saved = await call(connection, 'PUT', keys)
    const text = await saved.text()

    expect(saved.status).toBe(200)
    expect(text).not.toContain(secretAccessKey)
    expect(JSON.parse(text)).toMatchObject({ connection: { bucket, service: 's3' } })
    const stored = await storageConnections().findOne({ teamId: TEAM })

    expect(JSON.stringify(stored)).not.toContain(secretAccessKey)
    expect(JSON.stringify(stored)).not.toContain(accessKeyId)
    const shown = await (await call(connection)).text()

    expect(shown).not.toContain(secretAccessKey)
    expect(JSON.parse(shown)).toMatchObject({ connection: { bucket } })
  })

  test('new files go to the bucket, come back from it and leave it when deleted for good', async () => {
    const text = 'no meu bucket'
    const created = await call(`bots/${BOT}/mexerica-storage/files`, 'POST', {
      folder: 'gerados',
      name: 'nota.txt',
      size: Buffer.byteLength(text),
    })
    const { file, upload } = (await created.json()) as {
      file: { id: string }
      upload: { url: string }
    }

    expect(
      (await app.request(new URL(upload.url).pathname, { method: 'PUT', body: text })).status,
    ).toBe(200)
    const row = await storageFiles().findOne({ _id: file.id })

    expect(row?.location).toMatchObject({ provider: 's3', bucket })
    const object = await admin.send(new GetObjectCommand({ Bucket: bucket, Key: row!.objectKey }))

    expect(await object.Body?.transformToString()).toBe(text)
    const link = (await (
      await call(`bots/${BOT}/mexerica-storage/files/${file.id}/download`)
    ).json()) as { url: string }

    expect(await (await app.request(new URL(link.url).pathname)).text()).toBe(text)
    expect((await call(connection, 'DELETE')).status).toBe(409)
    await call(`bots/${BOT}/mexerica-storage/files/${file.id}/trash`, 'POST')
    expect((await call(`bots/${BOT}/mexerica-storage/files/${file.id}`, 'DELETE')).status).toBe(200)
    await expect(
      admin.send(new GetObjectCommand({ Bucket: bucket, Key: row!.objectKey })),
    ).rejects.toThrow()
    expect((await call(connection, 'DELETE')).status).toBe(200)
    expect(await (await call(connection)).json()).toMatchObject({ connection: null })
  })
  test('a file is only read from the bucket it was placed in, and a bucket in use stays', async () => {
    expect((await call(connection, 'PUT', keys)).status).toBe(200)
    const saved = await storageConnections().findOne({ teamId: TEAM })
    const location = {
      provider: 's3' as const,
      connectionId: saved!._id,
      bucket,
      region: saved!.region,
    }

    expect(await connectionProvider(settings(), location)).toBeDefined()
    await expect(
      connectionProvider(settings(), { ...location, bucket: `${bucket}-other` }),
    ).rejects.toMatchObject({ status: 503 })
    const at = new Date()

    await storageFiles().insertOne({
      _id: crypto.randomUUID(),
      spaceId: 'space',
      teamId: TEAM,
      folder: 'gerados',
      name: 'fica.txt',
      size: 1,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
      location,
      objectKey: 'mexerica/v1/a/b/c/d',
      state: 'ready',
      createdAt: at,
      updatedAt: at,
    })
    const moved = await call(connection, 'PUT', { ...keys, bucket: `${bucket}-new` })

    expect(await moved.json()).toMatchObject({ error: { code: 'storage_connection_in_use' } })
    expect((await call(connection, 'DELETE')).status).toBe(409)
    expect(await storageConnections().findOne({ _id: saved!._id })).toMatchObject({
      bucket,
      state: 'ok',
    })
  })

  test('a bucket an upload is choosing can be neither changed nor removed until it is recorded', async () => {
    await storageFiles().deleteMany({ teamId: TEAM })
    const saved = await storageConnections().findOne({ teamId: TEAM })

    await storageConnections().updateOne(
      { _id: saved!._id },
      { $push: { holds: { id: 'h1', at: new Date() } } },
    )
    const removing = await call(connection, 'DELETE')

    expect(await removing.json()).toMatchObject({ error: { code: 'storage_connection_busy' } })
    expect((await call(connection, 'PUT', { ...keys, bucket: `${bucket}-new` })).status).toBe(409)
    await storageConnections().updateOne(
      { _id: saved!._id },
      { $set: { holds: [{ id: 'h1', at: new Date(Date.now() - 6 * 60_000) }] } },
    )
    expect((await call(connection, 'DELETE')).status).toBe(200)
  })
})
