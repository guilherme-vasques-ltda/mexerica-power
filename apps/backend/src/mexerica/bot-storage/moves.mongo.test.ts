import '@/routes/agent'

import { stat, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  CreateBucketCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3'
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'

import { eraseAccountStorage, eraseTeamStorage } from '../team-data/storage-data'
import { dropRetiredConnections } from './connection-cleanup'
import { storageContext } from './context'
import { botSpace, createPendingFile, receiveFile } from './files'
import { dropLeftovers } from './move-copy'
import { sweepMoves } from './move-sweep'
import { S3BucketProvider } from './providers/s3'
import { movePayer } from './quota'
import { createBotStorageObjectRoutes, createBotStorageRoutes } from './routes'
import {
  storageConnectionHeads,
  storageConnections,
  storageFiles,
  storageMoveItems,
  storageMoves,
  storageSpaces,
  storageUsage,
} from './store'
import { deleteForever, trashFile } from './trash'

import type { ConnectionDeps } from './connections'
import type { BotStorageContext } from './files'
import type { BotStorageProvider } from './provider'
import type { BotStorageRouteDeps } from './routes'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { LookupFunction } from 'node:net'

const here: LookupFunction = (_host, options, callback) => {
  if (options.all) callback(null, [{ address: '127.0.0.1', family: 4 }])
  else callback(null, '127.0.0.1', 4)
}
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
const OWNER = `64b5f1c2e4b0a1d2c3e5${crypto.randomUUID().slice(0, 4)}`
const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const BOT = `bot-${crypto.randomUUID()}`
const bucket = `mexerica-move-${crypto.randomUUID().slice(0, 8)}`
let root = ''
let agentRun = false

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

let freeBytes: number | null = 4096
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
  freeBytes,
  alertBytes: null,
})

/** Runs `during` right after a copy is written, before its record changes: a race, on demand. */
let during: ((key: string) => Promise<void>) | undefined
/** Runs as a write starts, before its body is read: a change while bytes are on their way. */
let starting: ((key: string) => Promise<void>) | undefined
const context = (current = settings()): BotStorageContext => {
  const ctx = storageContext(current, local)
  const hooked = (provider: BotStorageProvider): BotStorageProvider => ({
    kind: provider.kind,
    read: (key) => provider.read(key),
    remove: (key) => provider.remove(key),
    write: async (key, body, size, signal) => {
      if (starting) await starting(key)
      const written = await provider.write(key, body, size, signal)

      if (during) await during(key)

      return written
    },
  })

  return {
    ...ctx,
    provider: hooked(ctx.provider),
    providers: async (location) => hooked(await ctx.providers!(location)),
  }
}
const deps: Partial<BotStorageRouteDeps> = { settings, context, connections: local }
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
const moves = `teams/${TEAM}/mexerica-storage/moves`
const keys = { service: 's3', endpoint: named, bucket, accessKeyId, secretAccessKey }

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

type Move = {
  id: string
  state: string
  oldCopies: number
  files: Record<string, { files: number; bytes: number }>
  failures: { fileId: string; name: string | null; reason: string; retrying: boolean }[]
}

async function start(): Promise<Move> {
  const started = await call(moves, 'POST')

  expect(started.status).toBe(201)

  return ((await started.json()) as { move: Move }).move
}

const progress = async (id: string) =>
  ((await (await call(`${moves}/${id}`)).json()) as { move: Move }).move
const sweep = (ctx = context()) => sweepMoves(ctx, { copy: true })
const usage = async () => (await storageUsage().findOne({ _id: OWNER }))?.bytes ?? 0
const onDisk = (key: string) =>
  stat(join(root, ...key.split('/'))).then(
    (info) => info.isFile(),
    () => false,
  )
const inBucket = (key: string) =>
  admin.send(new GetObjectCommand({ Bucket: bucket, Key: key })).then(
    async (object) => (await object.Body?.transformToString()) ?? null,
    () => null,
  )
const row = async (id: string) => (await storageFiles().findOne({ _id: id }))!

/** Every move of the person ends, so the next test starts its own. */
async function settleMoves() {
  for (const move of await storageMoves().find({ teamId: TEAM, active: true }).toArray())
    await call(`${moves}/${move._id}/cancel`, 'POST')
  for (const move of await storageMoves()
    .find({ teamId: TEAM, state: { $in: ['copied', 'cancelled'] } })
    .toArray())
    await call(`${moves}/${move._id}/confirm`, 'POST')
  await sweep()
}

describe.skipIf(!ready)('moving files to another place', () => {
  const savedKey = process.env.MEXERICA_BOT_STORAGE_ENCRYPTION_KEY

  beforeAll(async () => {
    process.env.MEXERICA_BOT_STORAGE_ENCRYPTION_KEY = 'cd'.repeat(32)
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'bot-storage-move-'))
    await admin.send(new CreateBucketCommand({ Bucket: bucket }))
  })

  beforeEach(async () => {
    during = undefined
    starting = undefined
    agentRun = false
    freeBytes = 4096
    await settleMoves()
  })

  afterAll(async () => {
    if (savedKey === undefined) delete process.env.MEXERICA_BOT_STORAGE_ENCRYPTION_KEY
    else process.env.MEXERICA_BOT_STORAGE_ENCRYPTION_KEY = savedKey
    await storageFiles().deleteMany({ teamId: TEAM })
    await storageSpaces().deleteMany({ teamId: TEAM })
    await storageConnections().deleteMany({ teamId: TEAM })
    await storageConnectionHeads().deleteMany({ teamId: TEAM })
    await storageMoves().deleteMany({ teamId: TEAM })
    await storageMoveItems().deleteMany({ teamId: TEAM })
    await storageUsage().deleteOne({ _id: OWNER })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })

  test('the server announces it, and only the person starts one', async () => {
    expect(await (await call('mexerica-storage/capabilities')).json()).toMatchObject({
      botStorageMove: true,
    })
    agentRun = true
    expect((await call(moves, 'POST')).status).toBe(403)
    expect((await call(moves)).status).toBe(403)
  })

  test('files on the disk go to the bucket, charged once, and the old copies wait for a yes', async () => {
    const first = await upload('um.txt', 'primeiro')
    const second = await upload('dois.txt', 'segundo')
    const before = await row(first)
    const charged = await usage()

    expect(before.location).toEqual({ provider: 'local' })
    expect(charged).toBeGreaterThanOrEqual(15)
    expect((await call(connection, 'PUT', keys)).status).toBe(200)
    const move = await start()

    expect(move).toMatchObject({ state: 'copying', to: { provider: 's3', bucket } })
    expect((await call(moves, 'POST')).status).toBe(409)
    await sweep()
    const after = await row(first)

    expect(after.location).toMatchObject({ provider: 's3', bucket })
    expect(after.objectKey).not.toBe(before.objectKey)
    expect(await inBucket(after.objectKey)).toBe('primeiro')
    expect(await download(first)).toBe('primeiro')
    expect(await download(second)).toBe('segundo')
    // Their bytes are in the person's own bucket now: off the count, once.
    expect(await usage()).toBe(charged - 15)
    await sweep()
    expect(await usage()).toBe(charged - 15)
    // Not confirmed: the old copies stay, as many passes as it takes.
    const waiting = await progress(move.id)

    expect(waiting).toMatchObject({ state: 'copied', oldCopies: 2 })
    expect(await onDisk(before.objectKey)).toBe(true)
    await sweep()
    expect(await onDisk(before.objectKey)).toBe(true)
    agentRun = true
    expect((await call(`${moves}/${move.id}/confirm`, 'POST')).status).toBe(403)
    agentRun = false
    expect((await call(`${moves}/${move.id}/confirm`, 'POST')).status).toBe(200)
    await sweep()
    expect(await onDisk(before.objectKey)).toBe(false)
    expect(await download(first)).toBe('primeiro')
    expect(await progress(move.id)).toMatchObject({
      state: 'done',
      oldCopies: 0,
      files: { removed: { files: 2 } },
    })
    expect(await storageMoveItems().countDocuments({ moveId: move.id })).toBe(0)
  })

  test('back from the bucket after a disconnect; the bucket stays until its old copies go', async () => {
    const id = await upload('tres.txt', 'terceiro')
    const there = await row(id)

    expect(there.location).toMatchObject({ provider: 's3' })
    const connectionId = there.location.provider === 's3' ? there.location.connectionId : ''
    const charged = await usage()

    expect((await call(connection, 'DELETE')).status).toBe(200)
    const move = await start()

    expect(move).toMatchObject({ to: { provider: 'local' } })
    await sweep()
    const back = await row(id)

    expect(back.location).toEqual({ provider: 'local' })
    expect(await download(id)).toBe('terceiro')
    // Every file comes back, and joins the count once.
    const files = await storageFiles().countDocuments({ teamId: TEAM, state: 'ready' })

    expect(files).toBe(3)
    expect(await usage()).toBe(charged + 8 + 15)
    const later = new Date(Date.now() + 2 * 86_400_000)

    expect(await dropRetiredConnections(later)).toBe(0)
    expect(await storageConnections().countDocuments({ _id: connectionId })).toBe(1)
    expect(await inBucket(there.objectKey)).toBe('terceiro')
    await call(`${moves}/${move.id}/confirm`, 'POST')
    await sweep()
    expect(await inBucket(there.objectKey)).toBeNull()
    expect(await dropRetiredConnections(later)).toBeGreaterThan(0)
    expect(await storageConnections().countDocuments({ _id: connectionId })).toBe(0)
  })

  test('a move back that does not fit the limit leaves the file where it is', async () => {
    expect((await call(connection, 'PUT', keys)).status).toBe(200)
    await start()
    await sweep()
    await settleMoves()
    expect(await usage()).toBe(0)
    freeBytes = 10
    expect((await call(connection, 'DELETE')).status).toBe(200)
    const move = await start()

    await sweep()
    const shown = await progress(move.id)

    expect(shown.failures.length).toBeGreaterThan(0)
    expect(shown.failures[0]?.reason).toBe('storage_quota_exceeded')
    expect(await usage()).toBeLessThanOrEqual(10)
    freeBytes = 4096
    await sweep(context())
    // Retried later, once there is room.
    await storageMoveItems().updateMany({ moveId: move.id }, { $set: { retryAt: new Date(0) } })
    await sweep()
    expect(await storageFiles().countDocuments({ teamId: TEAM, 'location.provider': 's3' })).toBe(0)
    expect(await usage()).toBe(23)
  })

  test('a copy cut off by a crash is taken up again, without paying twice', async () => {
    const id = await upload('quatro.txt', 'quarto')
    const charged = await usage()
    const onServer = (
      await storageFiles()
        .find({ teamId: TEAM, state: 'ready', 'location.provider': 'local' })
        .toArray()
    ).reduce((sum, file) => sum + file.size, 0)

    expect((await call(connection, 'PUT', keys)).status).toBe(200)
    const move = await start()
    const crashed = new Date(Date.now() - 60 * 60_000)
    const item = await storageMoveItems().findOne({ moveId: move.id, fileId: id })
    const first = (await row(id)).objectKey
    const lostKey = `${first.slice(0, first.lastIndexOf('/'))}/${id}-${move.id.replaceAll('-', '')}-1`

    // The process wrote the first attempt's copy, then died before its record changed.
    await admin.send(
      new (await import('@aws-sdk/client-s3')).PutObjectCommand({
        Bucket: bucket,
        Key: lostKey,
        Body: 'quarto',
      }),
    )
    await storageMoveItems().updateOne(
      { _id: item!._id },
      {
        $set: {
          state: 'copying',
          attempt: 1,
          from: (await row(id)).location,
          fromKey: (await row(id)).objectKey,
          toKey: lostKey,
          startedAt: crashed,
          beatAt: crashed,
        },
      },
    )
    await sweep()
    const moved = await row(id)

    expect(moved.location).toMatchObject({ provider: 's3' })
    expect(moved.objectKey).toEndWith('-2')
    expect(await download(id)).toBe('quarto')
    expect(onServer).toBeGreaterThan(0)
    expect(await usage()).toBe(charged - onServer)
    await sweep()
    expect(await usage()).toBe(charged - onServer)
    // The first attempt's copy is a leftover, removed once no writer of it can still publish.
    expect(await inBucket(lostKey)).toBe('quarto')
    expect(
      await dropLeftovers(context(), new Date(Date.now() + 7 * 60 * 60_000)),
    ).toBeGreaterThanOrEqual(1)
    expect(await inBucket(lostKey)).toBeNull()
    expect(await inBucket(moved.objectKey)).toBe('quarto')
  })

  test('the trash, a rename and a deletion for good that race the copy', async () => {
    const renamed = await upload('cinco.txt', 'quinto')
    const trashed = await upload('seis.txt', 'sexto')
    const purged = await upload('sete.txt', 'setimo')
    const ctx = context()

    expect((await call(connection, 'DELETE')).status).toBe(200)
    // All three are in the bucket; the move takes them back to the disk.
    const move = await start()
    const keyOf = async (id: string) => (await row(id)).objectKey
    const purgedFrom = await keyOf(purged)
    let purgedCopy = ''

    during = async (key) => {
      if (key.includes(renamed))
        await call(`bots/${BOT}/mexerica-storage/files/${renamed}`, 'PATCH', { name: 'novo.txt' })
      if (key.includes(trashed)) await trashFile(ctx, await row(trashed))
      if (key.includes(purged)) {
        purgedCopy = key
        // A deletion for good claimed the record while its bytes were being copied.
        await storageFiles().updateOne(
          { _id: purged },
          { $set: { trashedAt: new Date(), purgingAt: new Date() } },
        )
      }
    }
    await sweep()
    during = undefined
    expect(await row(renamed)).toMatchObject({ name: 'novo.txt', location: { provider: 'local' } })
    expect(await download(renamed)).toBe('quinto')
    expect((await row(trashed)).trashedAt).toBeDefined()
    expect((await row(trashed)).location).toEqual({ provider: 'local' })
    // The record being deleted is left as it was, and the copy it never got is removed.
    expect(await row(purged)).toMatchObject({ objectKey: purgedFrom })
    expect(await onDisk(purgedCopy)).toBe(false)
    const item = await storageMoveItems().findOne({ moveId: move.id, fileId: purged })

    expect(item).toMatchObject({ state: 'failed', reason: 'file_changed' })
    // The deletion finishes with the copy the record names; a retry then finds the file gone.
    await storageFiles().updateOne({ _id: purged }, { $unset: { purgingAt: '' } })
    await deleteForever(ctx, await row(purged))
    expect(await inBucket(purgedFrom)).toBeNull()
    await storageMoveItems().updateOne({ _id: item!._id }, { $set: { retryAt: new Date(0) } })
    await sweep()
    expect(await storageMoveItems().findOne({ _id: item!._id })).toMatchObject({
      state: 'skipped',
      reason: 'file_gone',
    })
  })

  test('a file deleted for good after it moved takes the copy its record names, and its old one', async () => {
    const id = await upload('oito.txt', 'oitavo')
    const ctx = context()

    expect((await call(connection, 'PUT', keys)).status).toBe(200)
    const stale = await row(id)
    const move = await start()

    await sweep()
    const moved = await row(id)

    expect(moved.location).toMatchObject({ provider: 's3' })
    // Read before the move, as a request already running would have it.
    await trashFile(ctx, stale)
    await deleteForever(ctx, { ...stale, trashedAt: new Date() })
    expect(await inBucket(moved.objectKey)).toBeNull()
    expect(await storageFiles().countDocuments({ _id: id })).toBe(0)
    // Deleting it for good was the yes for its bytes: the old copy goes too.
    expect(await onDisk(stale.objectKey)).toBe(true)
    await sweep()
    expect(await onDisk(stale.objectKey)).toBe(false)
    expect(await storageMoveItems().findOne({ moveId: move.id, fileId: id })).toMatchObject({
      state: 'removed',
    })
  })

  test('an upload on its way is waited for; a file that cannot be read fails alone', async () => {
    expect((await call(connection, 'DELETE')).status).toBe(200)
    const broken = await upload('nove.txt', 'nono')
    const space = await botSpace({ teamId: TEAM, sessionId: BOT, userId: OWNER })
    const ctx = context()
    const late = await createPendingFile(ctx, space, {
      folder: 'gerados',
      name: 'dez.txt',
      size: 3,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
    })

    expect((await call(connection, 'PUT', keys)).status).toBe(200)
    await rm(join(root, ...(await row(broken)).objectKey.split('/')))
    const move = await start()

    await sweep()
    let shown = await progress(move.id)

    expect(shown.state).toBe('copying')
    const failure = shown.failures.find((each) => each.fileId === broken)

    expect(failure).toMatchObject({ name: 'nove.txt', reason: 'source_missing' })
    expect(JSON.stringify(shown)).not.toContain('ENOENT')
    expect(
      await storageFiles().countDocuments({
        teamId: TEAM,
        'location.provider': 'local',
        state: 'ready',
      }),
    ).toBe(1)
    await receiveFile(ctx, late._id, new Blob(['dez']).stream())
    // The failed file is tried again until its attempts run out; the others go on meanwhile.
    for (let pass = 0; pass < 4; pass++) {
      await storageMoveItems().updateMany(
        { moveId: move.id, retryAt: { $exists: true } },
        { $set: { retryAt: new Date(0) } },
      )
      await sweep()
    }
    expect((await row(late._id)).location).toMatchObject({ provider: 's3' })
    shown = await progress(move.id)
    expect(shown.state).toBe('copied')
    expect(shown.failures).toMatchObject([
      { fileId: broken, reason: 'source_missing', retrying: false },
    ])
    // The broken record is left for the person; it is no longer in the way of what follows.
    await storageFiles().deleteOne({ _id: broken })
  })

  test('a cancel stops the copy; what moved stays and its old copies still wait for a yes', async () => {
    expect((await call(connection, 'DELETE')).status).toBe(200)
    const move = await start()
    let copies = 0

    during = async () => {
      copies++
      if (copies === 2) expect((await call(`${moves}/${move.id}/cancel`, 'POST')).status).toBe(200)
    }
    await sweep()
    during = undefined
    const shown = await progress(move.id)

    expect(shown.state).toBe('cancelled')
    expect(shown.oldCopies).toBe(1)
    expect(shown.files.skipped?.files).toBeGreaterThan(0)
    // The copy that was on its way is a leftover, out of the way of the next move.
    expect(
      await storageMoveItems().countDocuments({
        moveId: move.id,
        state: 'skipped',
        'leftovers.0': { $exists: true },
      }),
    ).toBe(1)
    expect((await call(`${moves}/${move.id}/cancel`, 'POST')).status).toBe(409)
    await sweep()
    expect((await progress(move.id)).state).toBe('cancelled')
    expect((await call(`${moves}/${move.id}/confirm`, 'POST')).status).toBe(200)
    await sweep()
    expect((await progress(move.id)).state).toBe('done')
  })

  const OTHER = `64b5f1c2e4b0a1d2c3e6${crypto.randomUUID().slice(0, 4)}`
  /** The keys this move wrote in the bucket for one file, found by their ids. */
  const keysOf = async (moveId: string, fileId: string) =>
    (
      (await admin.send(new ListObjectsV2Command({ Bucket: bucket }))).Contents?.map(
        (object) => object.Key ?? '',
      ) ?? []
    ).filter((key) => key.includes(`${fileId}-${moveId.replaceAll('-', '')}-`))
  const handOver = async (fileId: string, payerUserId: string) =>
    movePayer(
      (await storageSpaces().findOne({ _id: (await row(fileId)).spaceId }))!,
      payerUserId,
      new Date(),
    )

  test("a space handed to someone else before its copy writes nothing in the old payer's bucket", async () => {
    await call(connection, 'DELETE')
    const id = await upload('antes.txt', 'antes da troca')

    expect((await call(connection, 'PUT', keys)).status).toBe(200)
    const move = await start()

    try {
      await handOver(id, OTHER)
      // The hand-over itself takes the file out of the old payer's queue.
      expect(await storageMoveItems().findOne({ _id: `${move.id}:${id}` })).toMatchObject({
        state: 'skipped',
        reason: 'payer_changed',
      })
      // A row read before the hand-over is asked again before the bucket is opened.
      await storageMoveItems().updateOne(
        { _id: `${move.id}:${id}` },
        { $set: { state: 'queued' }, $unset: { reason: '' } },
      )
      await sweep()
      expect(await progress(move.id)).toMatchObject({ state: 'done', oldCopies: 0 })
      expect((await row(id)).location).toEqual({ provider: 'local' })
      expect(await keysOf(move.id, id)).toEqual([])
    } finally {
      await handOver(id, OWNER)
      await storageUsage().deleteOne({ _id: OTHER })
    }
  })

  test('a hand-over while the copy is on its way aborts it, and nothing stays in the bucket', async () => {
    await call(connection, 'DELETE')
    const id = await upload('durante.txt', 'durante a troca')

    expect((await call(connection, 'PUT', keys)).status).toBe(200)
    const move = await start()

    starting = async (key) => {
      if (key.includes(`${id}-${move.id.replaceAll('-', '')}-`)) await handOver(id, OTHER)
    }
    try {
      await sweep()
      starting = undefined
      const item = (await storageMoveItems().findOne({ _id: `${move.id}:${id}` }))!

      // Its row stays only while what the stopped write may have left is still to be removed.
      expect(item).toMatchObject({ state: 'skipped', reason: 'payer_changed', attempt: 1 })
      expect(item.leftovers).toHaveLength(1)
      expect((await row(id)).location).toEqual({ provider: 'local' })
      expect(await download(id)).toBe('durante a troca')
      await storageMoveItems().updateOne(
        { _id: item._id },
        { $set: { 'leftovers.$[].after': new Date(0) } },
      )
      await dropLeftovers(context(), new Date())
      expect((await storageMoveItems().findOne({ _id: item._id }))?.leftovers ?? []).toEqual([])
      expect(await keysOf(move.id, id)).toEqual([])
    } finally {
      starting = undefined
      await handOver(id, OWNER)
      await storageUsage().deleteOne({ _id: OTHER })
    }
  })

  test('a hand-over that lands just after the copy was written removes it at once', async () => {
    await call(connection, 'DELETE')
    const id = await upload('depois.txt', 'depois da escrita')

    expect((await call(connection, 'PUT', keys)).status).toBe(200)
    const move = await start()

    const warned: string[] = []
    const warn = spyOn(console, 'warn').mockImplementation((line: unknown) => {
      warned.push(String(line))
    })

    during = async (key) => {
      if (key.includes(`${id}-${move.id.replaceAll('-', '')}-`)) await handOver(id, OTHER)
    }
    try {
      await sweep()
      during = undefined
      const item = (await storageMoveItems().findOne({ _id: `${move.id}:${id}` }))!

      expect(item).toMatchObject({ state: 'skipped', reason: 'payer_changed', attempt: 1 })
      expect((await row(id)).location).toEqual({ provider: 'local' })
      expect(await download(id)).toBe('depois da escrita')
      // Gone before any leftover sweep: the former payer's bucket holds nothing of it.
      expect(await keysOf(move.id, id)).toEqual([])
      const audit = warned
        .filter((line) => line.startsWith('{'))
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter((line) => line.event === 'mexerica.bot_storage.move_destination_revoked')

      // Ids and the outcome alone: no name, key or content.
      expect(audit).toEqual([
        expect.objectContaining({
          moveId: move.id,
          fileId: id,
          reason: 'payer_changed',
          removed: true,
        }),
      ])
      expect(JSON.stringify(audit)).not.toContain('depois.txt')
    } finally {
      warn.mockRestore()
      during = undefined
      await handOver(id, OWNER)
      await storageUsage().deleteOne({ _id: OTHER })
    }
  })

  test("a person's erasure waits for a move's copies, then takes its rows", async () => {
    const gone = `apagada-${crypto.randomUUID()}`
    const at = new Date()
    const base = {
      teamId: TEAM,
      payerUserId: gone,
      size: 1,
      to: { provider: 'local' as const },
      attempt: 1,
      updatedAt: at,
    }

    await storageMoves().insertOne({
      _id: gone,
      teamId: TEAM,
      payerUserId: gone,
      to: { provider: 'local' },
      state: 'copied',
      createdAt: at,
      updatedAt: at,
    })
    await storageMoveItems().insertMany([
      { ...base, _id: `${gone}:a`, moveId: gone, fileId: 'a', state: 'moved' },
      { ...base, _id: `${gone}:b`, moveId: gone, fileId: 'b', state: 'skipped' },
    ])
    await expect(eraseAccountStorage(gone)).rejects.toThrow('A move still holds copies')
    expect(await storageMoveItems().countDocuments({ payerUserId: gone })).toBe(1)
    await storageMoveItems().updateOne({ _id: `${gone}:a` }, { $set: { state: 'removed' } })
    await eraseAccountStorage(gone)
    expect(await storageMoves().countDocuments({ payerUserId: gone })).toBe(0)
    expect(await storageMoveItems().countDocuments({ payerUserId: gone })).toBe(0)
  })

  test("a person's erasure keeps their bucket while another payer's move holds copies in it", async () => {
    const leaver = `saiu-${crypto.randomUUID()}`
    const payer = `pagadora-${crypto.randomUUID()}`
    const bucketId = `bucket-${crypto.randomUUID()}`
    const at = new Date()

    await storageConnections().insertOne({
      _id: bucketId,
      teamId: TEAM,
      userId: leaver,
      service: 's3',
      bucket,
      region: 'us-east-1',
      accessKeyIdTail: '1234',
      secret: {},
      state: 'retired',
      createdAt: at,
      updatedAt: at,
    } as never)
    await storageMoves().insertOne({
      _id: payer,
      teamId: TEAM,
      payerUserId: payer,
      to: { provider: 'local' },
      state: 'copied',
      createdAt: at,
      updatedAt: at,
    })
    await storageMoveItems().insertOne({
      _id: `${payer}:a`,
      moveId: payer,
      teamId: TEAM,
      payerUserId: payer,
      fileId: 'a',
      size: 1,
      from: { provider: 's3', connectionId: bucketId, bucket, region: 'us-east-1' },
      fromKey: 'old/a',
      to: { provider: 'local' },
      state: 'moved',
      attempt: 1,
      updatedAt: at,
    })
    await expect(eraseAccountStorage(leaver)).rejects.toThrow("still holds this person's data")
    expect(await storageConnections().countDocuments({ _id: bucketId })).toBe(1)
    expect(await storageMoveItems().countDocuments({ _id: `${payer}:a` })).toBe(1)
    await storageMoveItems().updateOne({ _id: `${payer}:a` }, { $set: { state: 'removed' } })
    await eraseAccountStorage(leaver)
    expect(await storageConnections().countDocuments({ _id: bucketId })).toBe(0)
  })

  test("a team's erasure waits for the old copies, which go once their files are gone", async () => {
    expect((await call(connection, 'DELETE')).status).toBe(200)
    const move = await start()

    await sweep()
    expect((await progress(move.id)).oldCopies).toBeGreaterThan(0)
    const ctx = context()

    for (const file of await storageFiles().find({ teamId: TEAM }).toArray())
      await deleteForever(ctx, await trashFile(ctx, file))
    await storageMoveItems().updateMany(
      { teamId: TEAM, 'leftovers.0': { $exists: true } },
      { $set: { 'leftovers.$[].after': new Date(0) } },
    )
    await expect(eraseTeamStorage(TEAM)).rejects.toThrow('A move still holds copies')
    await sweep()
    await eraseTeamStorage(TEAM)
    expect(await storageMoves().countDocuments({ teamId: TEAM })).toBe(0)
    expect(await storageMoveItems().countDocuments({ teamId: TEAM })).toBe(0)
    expect(await storageConnections().countDocuments({ teamId: TEAM })).toBe(0)
  })
})
