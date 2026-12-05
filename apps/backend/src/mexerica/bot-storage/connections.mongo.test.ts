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

import { dropRetiredConnections } from './connection-cleanup'
import { connectionProvider, placeFile } from './connections'
import { storageContext } from './context'
import { botSpace, createPendingFile, receiveFile } from './files'
import { S3BucketProvider } from './providers/s3'
import { createBotStorageObjectRoutes, createBotStorageRoutes } from './routes'
import {
  storageConnectionHeads,
  storageConnections,
  storageFiles,
  storageSpaces,
  storageUsage,
} from './store'

import type { ConnectionDeps } from './connections'
import type { BotStorageContext } from './files'
import type { BotStorageRouteDeps } from './routes'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { AgentConversation } from '@/lib/agent/db'
import type { LookupFunction } from 'node:net'

// The test server runs on this machine, which the server refuses to reach: the bucket is given a
// public-looking name, and only here does that name lead to this machine. A server that reads the
// bucket from the host (moto) needs S3_IGNORE_SUBDOMAIN_BUCKETNAME=true.
const here: LookupFunction = (_host, options, callback) => {
  if (options.all) callback(null, [{ address: '127.0.0.1', family: 4 }])
  else callback(null, '127.0.0.1', 4)
}

// The server only takes https; the test server speaks plain http, so only here is it swapped.
const local: ConnectionDeps = {
  open: (options) =>
    new S3BucketProvider({
      ...options,
      ...(options.endpoint ? { endpoint: options.endpoint.replace(/^https:/u, 'http:') } : {}),
      lookup: here,
    }),
}

// Needs Mongo and an S3-compatible server (see providers/s3.test.ts).
const endpoint = process.env.TEST_BOT_STORAGE_S3_ENDPOINT
const accessKeyId = process.env.TEST_BOT_STORAGE_S3_ACCESS_KEY_ID ?? ''
const secretAccessKey = process.env.TEST_BOT_STORAGE_S3_SECRET_ACCESS_KEY ?? ''
const ready = Boolean(process.env.TEST_MONGODB_URI && endpoint)
const named = endpoint && `https://s3.bucket-test.example:${new URL(endpoint).port || '80'}`
const OWNER = `64b5f1c2e4b0a1d2c3e4${crypto.randomUUID().slice(0, 4)}`
const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const BOT = `bot-${crypto.randomUUID()}`
const bucket = `mexerica-conn-${crypto.randomUUID().slice(0, 8)}`
let agentRun = false
let root = ''

useIdentity({
  authenticateToken: async () => ({
    user: { id: OWNER },
    ...(agentRun ? { agentRun: true } : { sessionId: 'sign-in' }),
  }),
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
  s3Endpoints: named ? [named] : [],
  encryptionKeyId: 'v1',
  managed: null,
  freeBytes: 1024,
  alertBytes: null,
})
const deps: Partial<BotStorageRouteDeps> = {
  settings,
  context: (current) => storageContext(current, local),
  connections: local,
}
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

async function upload(name: string, text: string): Promise<string> {
  const created = await call(`bots/${BOT}/mexerica-storage/files`, 'POST', {
    folder: 'gerados',
    name,
    size: Buffer.byteLength(text),
  })
  const { file, upload: target } = (await created.json()) as {
    file: { id: string }
    upload: { url: string }
  }

  await app.request(new URL(target.url).pathname, { method: 'PUT', body: text })

  return file.id
}

async function download(id: string): Promise<string> {
  const link = (await (await call(`bots/${BOT}/mexerica-storage/files/${id}/download`)).json()) as {
    url: string
  }

  return await (await app.request(new URL(link.url).pathname)).text()
}
const keys = { service: 's3', endpoint: named, bucket, accessKeyId, secretAccessKey }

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
    await storageConnectionHeads().deleteMany({ teamId: TEAM })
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
    await call(`bots/${BOT}/mexerica-storage/files/${file.id}/trash`, 'POST')
    expect((await call(`bots/${BOT}/mexerica-storage/files/${file.id}`, 'DELETE')).status).toBe(200)
    await expect(
      admin.send(new GetObjectCommand({ Bucket: bucket, Key: row!.objectKey })),
    ).rejects.toThrow()
    expect((await call(connection, 'DELETE')).status).toBe(200)
    expect(await (await call(connection)).json()).toMatchObject({ connection: null })
    expect(await dropRetiredConnections(new Date(Date.now() + 2 * 86_400_000))).toBeGreaterThan(0)
    expect(await storageConnections().countDocuments({ teamId: TEAM })).toBe(0)
  })
  test('changing or disconnecting the bucket keeps the files already there opening', async () => {
    const second = `${bucket}-dois`

    await admin.send(new CreateBucketCommand({ Bucket: second }))
    expect((await call(connection, 'PUT', keys)).status).toBe(200)
    const first = await upload('um.txt', 'primeiro')

    const changed = await call(connection, 'PUT', { ...keys, bucket: second })

    expect(await changed.text()).toContain('"connection"')
    const moved = await upload('dois.txt', 'segundo')

    expect((await storageFiles().findOne({ _id: moved }))?.location).toMatchObject({
      bucket: second,
    })
    expect((await call(connection, 'DELETE')).status).toBe(200)
    const local = await upload('tres.txt', 'terceiro')

    expect((await storageFiles().findOne({ _id: local }))?.location).toEqual({ provider: 'local' })
    expect(await download(first)).toBe('primeiro')
    expect(await download(moved)).toBe('segundo')
    expect(await dropRetiredConnections(new Date(Date.now() + 2 * 86_400_000))).toBe(0)
    const row = await storageFiles().findOne({ _id: first })
    const before = await storageConnections().findOne({
      _id: row!.location.provider === 's3' ? row!.location.connectionId : '',
    })

    expect((await call(connection, 'PUT', keys)).status).toBe(200)
    const back = await storageConnections().findOne({ _id: before!._id })

    expect(back?.secret).not.toEqual(before?.secret)
    expect(back?.state).toBe('ok')
    expect(await (await call(connection)).json()).toMatchObject({ connection: { id: before!._id } })
    expect(await download(first)).toBe('primeiro')
    expect(
      (await storageFiles().findOne({ _id: await upload('quatro.txt', 'quarto') }))?.location,
    ).toMatchObject({ connectionId: before!._id })

    await expect(
      connectionProvider(settings(), { ...row!.location, bucket: second } as never),
    ).rejects.toMatchObject({ status: 503 })
  })

  test('the clean-up looks past connections files still use', async () => {
    const at = new Date('2020-01-01T00:00:00Z')
    const left = (id: string) => ({
      _id: id,
      teamId: TEAM,
      userId: OWNER,
      service: 's3' as const,
      bucket: id,
      region: 'us-east-1',
      accessKeyIdTail: 'abcd',
      secret: {} as never,
      state: 'retired' as const,
      idleSince: at,
      createdAt: at,
      updatedAt: at,
    })

    await storageConnections().insertMany([left('velha-usada'), left('velha-livre')])
    await storageFiles().insertOne({
      _id: 'arquivo-velho',
      teamId: TEAM,
      location: { provider: 's3', connectionId: 'velha-usada', bucket: 'velha-usada' },
    } as never)
    expect(await dropRetiredConnections(new Date(), 1)).toBe(1)
    expect(await storageConnections().findOne({ _id: 'velha-livre' })).toBeNull()
    expect(await storageConnections().findOne({ _id: 'velha-usada' })).not.toBeNull()
  })

  test('a head left on a retired bucket takes no new file', async () => {
    const at = new Date()
    const payer = `aposentado-${crypto.randomUUID()}`

    await storageConnections().insertOne({
      _id: payer,
      teamId: TEAM,
      userId: payer,
      service: 's3',
      bucket: payer,
      region: 'us-east-1',
      accessKeyIdTail: 'abcd',
      secret: {} as never,
      state: 'retired',
      idleSince: at,
      createdAt: at,
      updatedAt: at,
    })
    await storageConnectionHeads().insertOne({
      _id: `${TEAM}:${payer}`,
      teamId: TEAM,
      userId: payer,
      connectionId: payer,
      updatedAt: at,
    })
    const space = { teamId: TEAM, payerUserId: payer, location: { provider: 'local' } } as never

    expect(await placeFile(settings(), space)).toEqual({ provider: 'local' })
    await storageConnectionHeads().deleteOne({ _id: `${TEAM}:${payer}` })
    await storageConnections().deleteOne({ _id: payer })
  })

  test('placing a file writes its connection, so a disconnect at the same time waits for it', async () => {
    const at = new Date()
    const payer = `em-uso-${crypto.randomUUID()}`

    await storageConnections().insertOne({
      _id: payer,
      teamId: TEAM,
      userId: payer,
      service: 's3',
      bucket: payer,
      region: 'us-east-1',
      accessKeyIdTail: 'abcd',
      secret: {} as never,
      state: 'ok',
      createdAt: at,
      updatedAt: at,
    })
    await storageConnectionHeads().insertOne({
      _id: `${TEAM}:${payer}`,
      teamId: TEAM,
      userId: payer,
      connectionId: payer,
      updatedAt: at,
    })
    const space = { teamId: TEAM, payerUserId: payer, location: { provider: 'local' } } as never

    expect(await placeFile(settings(), space)).toMatchObject({ connectionId: payer })
    expect((await storageConnections().findOne({ _id: payer }))?.revision).toBe(1)
    await storageConnectionHeads().deleteOne({ _id: `${TEAM}:${payer}` })
    await storageConnections().deleteOne({ _id: payer })
  })

  test('a new file goes to the bucket of whoever pays for its space when it is recorded', async () => {
    const at = new Date()
    const payer = `novo-${crypto.randomUUID()}`
    const spaceId = crypto.randomUUID()

    await storageConnections().insertOne({
      _id: payer,
      teamId: TEAM,
      userId: payer,
      service: 's3',
      bucket: payer,
      region: 'us-east-1',
      accessKeyIdTail: 'abcd',
      secret: {} as never,
      state: 'ok',
      createdAt: at,
      updatedAt: at,
    })
    await storageConnectionHeads().insertOne({
      _id: `${TEAM}:${payer}`,
      teamId: TEAM,
      userId: payer,
      connectionId: payer,
      updatedAt: at,
    })
    const space = {
      _id: spaceId,
      teamId: TEAM,
      kind: 'group',
      ref: spaceId,
      payerUserId: payer,
      location: { provider: 'local' },
      createdAt: at,
      updatedAt: at,
    } as never

    await storageSpaces().insertOne(space)
    const ctx: BotStorageContext = {
      provider: {} as never,
      place: (current, session) => placeFile(settings(), current, session),
      maxFileBytes: 1024,
      trashDays: 30,
    }
    const file = await createPendingFile(
      ctx,
      { ...(space as object), payerUserId: 'antigo-titular' } as never,
      {
        folder: '/',
        name: 'a.txt',
        size: 3,
        contentType: 'text/plain',
        origin: { kind: 'upload' },
        createdBy: { userId: payer },
      },
    )

    expect(file.location).toMatchObject({ provider: 's3', connectionId: payer })
    expect((await storageSpaces().findOne({ _id: spaceId }))?.revision).toBe(1)
    await storageFiles().deleteOne({ _id: file._id })
    await storageSpaces().deleteOne({ _id: spaceId })
    await storageConnectionHeads().deleteOne({ _id: `${TEAM}:${payer}` })
    await storageConnections().deleteOne({ _id: payer })
  })

  test('a bucket that lost a race to be the one in use is cleaned up', async () => {
    const third = `${bucket}-tres`

    await admin.send(new CreateBucketCommand({ Bucket: third }))
    const answers = await Promise.all([
      call(connection, 'PUT', { ...keys, bucket: `${bucket}-dois` }),
      call(connection, 'PUT', { ...keys, bucket: third }),
    ])

    expect(answers.map((answer) => answer.status)).toContainEqual(200)
    const head = await storageConnectionHeads().findOne({ teamId: TEAM, userId: OWNER })

    for (const left of await storageConnections()
      .find({ teamId: TEAM, _id: { $ne: head!.connectionId } })
      .toArray())
      expect(left.idleSince).toBeInstanceOf(Date)
    await dropRetiredConnections(new Date(Date.now() + 2 * 86_400_000))
    const used = new Set(
      (await storageFiles().find({ teamId: TEAM }).toArray()).flatMap((file) =>
        file.location.provider === 's3' ? [file.location.connectionId] : [],
      ),
    )

    for (const kept of await storageConnections().find({ teamId: TEAM }).toArray())
      expect(kept._id === head!.connectionId || used.has(kept._id)).toBe(true)
  })

  test('of two key changes at once, the keys in use are the ones that got a yes', async () => {
    const answers = await Promise.all(
      ['AAAA', 'BBBB'].map((tail) =>
        call(connection, 'PUT', { ...keys, accessKeyId: `${accessKeyId}${tail}` }),
      ),
    )
    const accepted = await Promise.all(
      answers
        .filter((answer) => answer.status === 200)
        .map(
          async (answer) => (await answer.json()) as { connection: { accessKeyIdTail: string } },
        ),
    )
    const shown = (await (await call(connection)).json()) as {
      connection: { id: string; accessKeyIdTail: string }
    }

    expect(accepted.length).toBeGreaterThan(0)
    expect(answers.every((answer) => [200, 409].includes(answer.status))).toBe(true)
    if (accepted.length === 1)
      expect(shown.connection.accessKeyIdTail).toBe(accepted[0]!.connection.accessKeyIdTail)
    const stored = await storageConnections().findOne({ _id: shown.connection.id })

    expect(stored?.accessKeyIdTail).toBe(shown.connection.accessKeyIdTail)
  })

  test('key changes that lose to a disconnect leave the keys the files use as they were', async () => {
    const before = (await (await call(connection)).json()) as {
      connection: { id: string; accessKeyIdTail: string }
    }
    const answers = await Promise.all([
      call(connection, 'PUT', { ...keys, accessKeyId: `${accessKeyId}CCCC` }),
      call(connection, 'DELETE'),
      call(connection, 'PUT', { ...keys, accessKeyId: `${accessKeyId}DDDD` }),
    ])
    const yes = await Promise.all(
      [answers[0]!, answers[2]!]
        .filter((answer) => answer.status === 200)
        .map(
          async (answer) =>
            ((await answer.json()) as { connection: { accessKeyIdTail: string } }).connection
              .accessKeyIdTail,
        ),
    )
    const stored = await storageConnections().findOne({ _id: before.connection.id })

    expect([before.connection.accessKeyIdTail, ...yes]).toContain(stored!.accessKeyIdTail)
    if (yes.length === 0) expect(stored!.accessKeyIdTail).toBe(before.connection.accessKeyIdTail)
  })

  test('a person without a bucket of their own keeps files in the operator bucket', async () => {
    const managedBucket = `${bucket}-gerido`
    const payer = `64b5f1c2e4b0a1d2c3e5${crypto.randomUUID().slice(0, 4)}`

    await admin.send(new CreateBucketCommand({ Bucket: managedBucket }))
    const ctx = storageContext({
      ...settings(),
      managed: {
        endpoint: endpoint!,
        bucket: managedBucket,
        region: 'us-east-1',
        accessKeyId,
        secretAccessKey,
      },
      freeBytes: 8,
    })
    const space = await botSpace({ teamId: TEAM, sessionId: `${BOT}-gerido`, userId: payer })
    const pending = await createPendingFile(ctx, space, {
      folder: 'gerados',
      name: 'g.txt',
      size: 5,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: payer },
    } as never)

    expect(pending.location).toEqual({
      provider: 'managed',
      bucket: managedBucket,
      region: 'us-east-1',
      endpoint,
    })
    await receiveFile(ctx, pending._id, new Blob(['gerid']).stream())
    const object = await admin.send(
      new GetObjectCommand({ Bucket: managedBucket, Key: pending.objectKey }),
    )

    expect(await object.Body?.transformToString()).toBe('gerid')
    await expect(
      createPendingFile(ctx, space, {
        folder: 'gerados',
        name: 'h.txt',
        size: 4,
        contentType: 'text/plain',
        origin: { kind: 'upload' },
        createdBy: { userId: payer },
      } as never),
    ).rejects.toMatchObject({ status: 507, code: 'storage_quota_exceeded' })
    await expect(
      ctx.providers!({ ...pending.location, endpoint: 'https://outro.example.test' } as never),
    ).rejects.toMatchObject({ status: 503 })
    await storageUsage().deleteOne({ _id: payer })
  })
})
