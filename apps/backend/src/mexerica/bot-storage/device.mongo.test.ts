import '@/routes/agent'

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { Collection } from 'mongodb'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'

import { eraseTeamStorage } from '../team-data/storage-data'
import { DEVICE_FILES_KEPT_BY_OWNER } from '../team-data/receipt-note'

import { placeFile } from './connections'
import { devicePlace, deviceProvider, dropDeviceFiles } from './device'
import { LocalDiskProvider } from './providers/local'
import { createBotStorageObjectRoutes, createBotStorageRoutes } from './routes'
import { storageFiles, storageSpaces, storageUsage } from './store'

import type { DeviceDeps } from './device'
import type { DevicePlace, DeviceStorageSocket } from './providers/device'
import type { BotStorageRouteDeps } from './routes'
import type { StorageSpace } from './types'
import type { AgentConversation } from '@/lib/agent/db'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const OWNER = `64b5f1c2e4b0a1d2c3e4${crypto.randomUUID().slice(0, 4)}`
const OTHER = '64b5f1c2e4b0a1d2c3e4f5a8'
const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const BOT = `bot-${crypto.randomUUID()}`
const MAC = 'mac-1'
const conversation = { sessionId: BOT, userId: OWNER, teamId: TEAM, avatar: 'a' }
let root = ''
let online = true
let announces = true
let viewer = OWNER
let runtimeId = localRuntimeId({ userId: OWNER, deviceId: MAC, provider: 'claude-code' })
const disk = new Map<string, Buffer>()
const reached: DevicePlace[] = []

useIdentity({ authenticateToken: async () => ({ user: { id: viewer }, sessionId: 'sign-in' }) })
useAgentDb({
  getReadableConversation: async (sessionId: string, who: string) =>
    sessionId === BOT && who === conversation.userId ? (conversation as AgentConversation) : null,
})

/** The owner's computer, on or off. It answers as the Desktop does. */
function open(place: DevicePlace): DeviceStorageSocket {
  const listeners = new Map<string, ((event: { data?: unknown }) => void)[]>()
  const emit = (type: string, data?: unknown) => {
    for (const listener of listeners.get(type) ?? []) listener({ data })
  }
  const reply = (answer: object) => emit('message', JSON.stringify(answer))
  let writing: { key: string; parts: Buffer[] } | undefined

  reached.push(place)

  return {
    addEventListener: (type, listener) =>
      listeners.set(type, [...(listeners.get(type) ?? []), listener]),
    send: (raw) => {
      const message = JSON.parse(raw) as Record<string, string>

      if (message.op === 'write') writing = { key: message.key!, parts: [] }
      if (message.op === 'piece') writing!.parts.push(Buffer.from(message.data!, 'base64'))
      if (message.op === 'end') {
        disk.set(writing!.key, Buffer.concat(writing!.parts))
        reply({ ok: true, size: disk.get(writing!.key)!.length })
      }
      if (message.op === 'read') {
        const bytes = disk.get(message.key!)

        if (!bytes) return reply({ error: 'missing' })
        reply({ size: bytes.length })
        reply({ data: bytes.toString('base64') })
        reply({ end: true })
      }
      if (message.op === 'remove')
        reply(disk.delete(message.key!) ? { ok: true } : { error: 'missing' })
    },
    close: () => undefined,
    connect: () => queueMicrotask(() => emit(online ? 'open' : 'close')),
  }
}

const device: DeviceDeps = {
  bot: async (sessionId) => (sessionId === BOT ? { ...conversation, runtimeId, bot: true } : null),
  supports: async (userId, deviceId) => announces && userId === OWNER && deviceId === MAC,
  open,
}
const settings = (): MexericaBotStorageSettings => ({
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
  freeBytes: 0,
  alertBytes: null,
  device: true,
})
const deps = (): Partial<BotStorageRouteDeps> => ({
  settings,
  context: (current) => ({
    provider: new LocalDiskProvider(root),
    providers: async (location) =>
      deviceProvider(location as Parameters<typeof deviceProvider>[0], 64, device),
    place: (space, session) => placeFile(current, space, session, device),
    maxFileBytes: current.maxFileBytes,
    trashDays: current.trashDays,
  }),
})
const app = new Hono()
  .route('/mexerica-storage', createBotStorageObjectRoutes(deps()))
  .route('/agent', new Hono().use('*', requireAuth).route('/', createBotStorageRoutes(deps())))
  .onError(errorHandler)

const call = (path: string, method = 'GET', body?: unknown) =>
  app.request(`/agent/bots/${BOT}/mexerica-storage/${path}`, {
    method,
    headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

async function upload(name: string, text: string) {
  const created = await call('files', 'POST', {
    folder: 'gerados',
    name,
    size: Buffer.byteLength(text),
    contentType: 'text/plain',
  })
  const { file, upload: target } = (await created.json()) as {
    file: { id: string }
    upload: { url: string }
  }
  const put = await app.request(new URL(target.url).pathname, { method: 'PUT', body: text })

  return { id: file.id, put }
}

async function download(id: string) {
  const link = (await (await call(`files/${id}/download`)).json()) as { url: string }

  return app.request(new URL(link.url).pathname)
}

describe.skipIf(!mongoEnabled)('a bot’s files on its owner’s computer', () => {
  beforeAll(async () => {
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'bot-storage-device-'))
  })

  beforeEach(() => {
    viewer = OWNER
    conversation.userId = OWNER
    online = true
    announces = true
    runtimeId = localRuntimeId({ userId: OWNER, deviceId: MAC, provider: 'claude-code' })
  })

  afterAll(async () => {
    await storageFiles().deleteMany({ teamId: TEAM })
    await storageSpaces().deleteMany({ teamId: TEAM })
    await storageUsage().deleteOne({ _id: OWNER })
    await db()
      .collection<{ _id: string }>('mexerica_data_erasures')
      .deleteOne({ _id: `team:${TEAM}` })
    await rm(root, { recursive: true, force: true })
    await closeDb()
  })

  test('kept on the computer, not counted, and only out of reach while it is off', async () => {
    const { id, put } = await upload('nota.txt', 'oi do mac')

    expect(put.status).toBe(200)
    const stored = await storageFiles().findOne({ _id: id })

    expect(stored?.location).toEqual({
      provider: 'device',
      teamId: TEAM,
      spaceId: stored!.spaceId,
      userId: OWNER,
      deviceId: MAC,
    })
    expect(disk.get(stored!.objectKey)?.toString()).toBe('oi do mac')
    // The computer is the person's: its files take no room of theirs.
    expect((await storageUsage().findOne({ _id: OWNER }))?.bytes ?? 0).toBe(0)
    expect(await (await download(id)).text()).toBe('oi do mac')

    online = false
    const listed = (await (await call('files?folder=gerados')).json()) as {
      files: { id: string; state: string }[]
    }

    expect(listed.files).toContainEqual(expect.objectContaining({ id, state: 'ready' }))
    const off = await download(id)

    expect(off.status).toBe(503)
    expect(((await off.json()) as { error?: { code?: string } }).error?.code ?? '').toContain(
      'storage_unavailable',
    )
    expect((await storageFiles().findOne({ _id: id }))?.state).toBe('ready')
    expect((await storageFiles().findOne({ _id: id }))?.trashedAt).toBeUndefined()
    expect(reached.every((place) => place.userId === OWNER && place.deviceId === MAC)).toBe(true)
  })

  test('a computer that never announced it, or someone else’s, is never chosen', async () => {
    announces = false
    const old = await upload('velho.txt', 'a')

    expect((await storageFiles().findOne({ _id: old.id }))?.location).toEqual({ provider: 'local' })

    announces = true
    runtimeId = localRuntimeId({ userId: OTHER, deviceId: MAC, provider: 'claude-code' })
    const other = await upload('outro.txt', 'b')

    expect((await storageFiles().findOne({ _id: other.id }))?.location).toEqual({
      provider: 'local',
    })
  })

  test('only a bot’s private space, and only for its owner in its own team', async () => {
    const space = (overrides: Partial<StorageSpace>): StorageSpace => ({
      _id: 's',
      teamId: TEAM,
      kind: 'bot',
      ref: BOT,
      payerUserId: OWNER,
      location: { provider: 'local' },
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    })

    expect(await devicePlace(space({}), device)).toMatchObject({ provider: 'device' })
    expect(await devicePlace(space({ kind: 'group' }), device)).toBeNull()
    expect(await devicePlace(space({ kind: 'team', ref: TEAM }), device)).toBeNull()
    expect(await devicePlace(space({ teamId: 'another-team' }), device)).toBeNull()
    expect(await devicePlace(space({ payerUserId: OTHER }), device)).toBeNull()
    // The operator's bucket, or the option off, come first.
    const managed = { endpoint: 'https://r2.example', bucket: 'b', region: 'auto' }

    expect(
      await placeFile(
        { ...settings(), managed: { ...managed, accessKeyId: 'k', secretAccessKey: 's' } },
        space({}),
        undefined,
        device,
      ),
    ).toEqual({ provider: 'managed', ...managed })
    expect(await placeFile({ ...settings(), device: false }, space({}), undefined, device)).toEqual(
      {
        provider: 'local',
      },
    )
  })

  test('after the bot changes hands, its files stay on the old owner’s computer, untouched', async () => {
    const kept = await upload('meu.txt', 'do dono antigo')
    const trashed = await upload('lixo.txt', 'na lixeira')

    expect((await call(`files/${trashed.id}/trash`, 'POST')).status).toBe(200)
    const before = await storageFiles()
      .find({ _id: { $in: [kept.id, trashed.id] } })
      .toArray()

    conversation.userId = OTHER
    viewer = OTHER
    const seen = reached.length
    const unavailable = async (response: Response) => {
      expect(response.status).toBe(503)
      expect(((await response.json()) as { error?: { code?: string } }).error?.code).toBe(
        'storage_unavailable',
      )
    }

    await unavailable(await download(kept.id))
    await unavailable(await call(`files/${kept.id}/trash`, 'POST'))
    await unavailable(await call(`files/${trashed.id}`, 'DELETE'))
    // The bot still runs on the old owner's computer: the new owner's files go elsewhere.
    const fresh = await upload('novo.txt', 'do dono novo')

    expect((await storageFiles().findOne({ _id: fresh.id }))?.location.provider).not.toBe('device')
    expect(reached).toHaveLength(seen)
    expect(
      await storageFiles()
        .find({ _id: { $in: [kept.id, trashed.id] } })
        .toArray(),
    ).toEqual(before)
    expect(disk.has(before[0]!.objectKey) && disk.has(before[1]!.objectKey)).toBe(true)
  })

  test('an erasure deletes on a computer that is on and never waits on one that is off', async () => {
    const files = await storageFiles()
      .find({ teamId: TEAM, 'location.provider': 'device' })
      .toArray()

    expect(files.length).toBeGreaterThan(0)
    expect(await dropDeviceFiles({ _id: files[0]!._id }, 64, device)).toBe(0)
    expect(disk.has(files[0]!.objectKey)).toBe(false)

    await upload('mais.txt', 'c')
    online = false
    // The live tunnel: this computer is not connected anywhere, so it reads as off.
    await storageFiles().deleteMany({ teamId: TEAM, 'location.provider': 'local' })
    await eraseTeamStorage(TEAM)
    expect(await storageFiles().countDocuments({ teamId: TEAM })).toBe(0)
    expect(await storageSpaces().countDocuments({ teamId: TEAM })).toBe(0)
    const receipt = await db()
      .collection<{ _id: string; notes?: string[] }>('mexerica_data_erasures')
      .findOne({ _id: `team:${TEAM}` })

    expect(receipt?.notes).toContain(DEVICE_FILES_KEPT_BY_OWNER)
  })

  test('an erasure cut short after the records went still ends with the note', async () => {
    await db()
      .collection<{ _id: string }>('mexerica_data_erasures')
      .deleteOne({ _id: `team:${TEAM}` })
    const ids = [(await upload('a.txt', 'a')).id, (await upload('b.txt', 'b')).id]
    const deleteOne = Object.getOwnPropertyDescriptor(Collection.prototype, 'deleteOne')!
      .value as Collection['deleteOne']
    let gone = 0
    // The process dies right after the last of the team's records on the computer went.
    const crash = spyOn(Collection.prototype, 'deleteOne').mockImplementation(async function (
      this: Collection,
      ...args: Parameters<Collection['deleteOne']>
    ) {
      const result = await deleteOne.apply(this, args)

      if (ids.includes(String((args[0] as { _id?: unknown })._id)) && ++gone === ids.length)
        throw new Error('the process stopped')

      return result
    })

    online = false
    await expect(eraseTeamStorage(TEAM)).rejects.toThrow('the process stopped')
    crash.mockRestore()
    expect(await storageFiles().countDocuments({ _id: { $in: ids } })).toBe(0)
    expect(await storageSpaces().countDocuments({ teamId: TEAM })).toBeGreaterThan(0)

    await eraseTeamStorage(TEAM)
    expect(await storageSpaces().countDocuments({ teamId: TEAM })).toBe(0)
    const receipt = await db()
      .collection<{ _id: string; notes?: string[] }>('mexerica_data_erasures')
      .findOne({ _id: `team:${TEAM}` })

    expect(receipt?.notes).toContain(DEVICE_FILES_KEPT_BY_OWNER)
  })

  test('a file written after the note was taken waits for the next batch and its own note', async () => {
    const erasures = db().collection<{ _id: string; notes?: string[] }>('mexerica_data_erasures')

    await erasures.deleteOne({ _id: `team:${TEAM}` })
    const first = await upload('c.txt', 'c')
    const late = `late-${crypto.randomUUID()}`
    const events: string[] = []
    const original = (name: 'updateOne' | 'deleteOne') =>
      Object.getOwnPropertyDescriptor(Collection.prototype, name)!.value as (
        ...args: unknown[]
      ) => Promise<unknown>
    const updateOne = original('updateOne')
    const deleteOne = original('deleteOne')
    // Right after the first note, a new record on the computer lands in the team.
    const noting = spyOn(Collection.prototype, 'updateOne').mockImplementation(async function (
      this: Collection,
      ...args: unknown[]
    ) {
      const result = await updateOne.apply(this, args)

      if (JSON.stringify(args[1]).includes(DEVICE_FILES_KEPT_BY_OWNER)) {
        events.push('note')
        if (events.length === 1) {
          const record = (await storageFiles().findOne({ _id: first.id }))!

          await storageFiles().insertOne({
            ...record,
            _id: late,
            objectKey: `${record.objectKey}-2`,
          })
        }
      }

      return result
    } as never)
    const deleting = spyOn(Collection.prototype, 'deleteOne').mockImplementation(async function (
      this: Collection,
      ...args: unknown[]
    ) {
      const id = String((args[0] as { _id?: unknown } | undefined)?._id)

      if (id === first.id || id === late) events.push(id === late ? 'late' : 'first')

      return deleteOne.apply(this, args)
    } as never)

    online = false
    try {
      await eraseTeamStorage(TEAM)
    } finally {
      noting.mockRestore()
      deleting.mockRestore()
    }
    expect(events).toEqual(['note', 'first', 'note', 'late'])
    expect(await storageFiles().countDocuments({ teamId: TEAM })).toBe(0)
    expect((await erasures.findOne({ _id: `team:${TEAM}` }))?.notes).toContain(
      DEVICE_FILES_KEPT_BY_OWNER,
    )
  })
})
