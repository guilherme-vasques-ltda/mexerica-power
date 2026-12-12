// Moving a document to its payer's place (MEP-427): real MongoDB, computers and a bucket faked.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { removeUserFromTeam } from '@/lib/identity/team-removal'
import { requireAuth } from '@/middleware/auth'

import { storageContext } from '../bot-storage/context'
import { createBotStorageObjectRoutes, createBotStorageRoutes } from '../bot-storage/routes'
import { storageFiles, storageSpaces, storageUsage } from '../bot-storage/store'

import { documents } from './storage'

import type { DriveAction, DriveDoc } from './contract'
import type { DeviceDeps, HostState } from '../bot-storage/device'
import type { BotStorageContext } from '../bot-storage/files'
import type { BotStorageProvider } from '../bot-storage/provider'
import type { DevicePlace, DeviceStorageSocket } from '../bot-storage/providers/device'
import type { StorageLocation } from '../bot-storage/types'

const id = () => new ObjectId().toHexString()
const team = id()
const owner = id()
const editor = id()
const viewer = id()
const people = [owner, editor, viewer]
const sessions = new Map<string, string>()
const docs = `/teams/${team}/drive/documents`
const fields = { title: 'Ata', content: 'Texto do grupo', folder: '', template: false }
const original = config.mexericaBotStorage
/** Each computer's files, by `user:device`. */
const disks = new Map<string, Map<string, Buffer>>()
const bucket = new Map<string, Buffer>()
let hosts: Record<string, Record<string, HostState>> = {}
let off = new Set<string>()
let bucketFirst = false
let ctx: BotStorageContext

const disk = (place: Pick<DevicePlace, 'userId' | 'deviceId'>) => {
  const key = `${place.userId}:${place.deviceId}`

  if (!disks.has(key)) disks.set(key, new Map())

  return disks.get(key)!
}

/** A person's computer, answering as the Desktop does. */
function open(place: DevicePlace): DeviceStorageSocket {
  const listeners = new Map<string, ((event: { data?: unknown }) => void)[]>()
  const emit = (type: string, data?: unknown) => {
    for (const listener of listeners.get(type) ?? []) listener({ data })
  }
  const reply = (answer: object) => emit('message', JSON.stringify(answer))
  const files = disk(place)
  let writing: { key: string; parts: Buffer[] } | undefined

  return {
    addEventListener: (type, listener) =>
      listeners.set(type, [...(listeners.get(type) ?? []), listener]),
    send: (raw) => {
      const message = JSON.parse(raw) as Record<string, string>

      if (message.op === 'write') writing = { key: message.key!, parts: [] }
      if (message.op === 'piece') writing!.parts.push(Buffer.from(message.data!, 'base64'))
      if (message.op === 'end') {
        files.set(writing!.key, Buffer.concat(writing!.parts))
        reply({ ok: true, size: files.get(writing!.key)!.length })
      }
      if (message.op === 'remove') {
        files.delete(message.key!)
        reply({ ok: true })
      }
      if (message.op === 'read') {
        const bytes = files.get(message.key!)

        if (!bytes) return reply({ error: 'missing' })
        reply({ size: bytes.length })
        reply({ data: bytes.toString('base64') })
        reply({ end: true })
      }
    },
    close: () => undefined,
    connect: () =>
      queueMicrotask(() => emit(off.has(`${place.userId}:${place.deviceId}`) ? 'close' : 'open')),
  }
}

const device: DeviceDeps = {
  documents: async (userId, deviceId) => hosts[userId]?.[deviceId] ?? 'off',
  devices: async (userId) => Object.keys(hosts[userId] ?? {}).map((id) => ({ id, label: id })),
  open,
}

/** The person's own bucket, in memory. */
const memory: BotStorageProvider = {
  kind: 's3',
  write: async (key, body) => {
    const bytes = Buffer.from(await new Response(body).arrayBuffer())

    bucket.set(key, bytes)

    return { sha256: new Bun.CryptoHasher('sha256').update(bytes).digest('hex') }
  },
  read: async (key) => {
    const bytes = bucket.get(key)

    return bytes ? { body: new Blob([bytes]).stream(), size: bytes.length } : null
  },
  remove: async (key) => {
    bucket.delete(key)
  },
}
const theirs: StorageLocation = { provider: 's3', connectionId: 'c1', bucket: 'b', region: 'auto' }

const app = new Hono()
  .route('/mexerica-storage', createBotStorageObjectRoutes({ context: () => ctx }))
  .route(
    '/agent',
    new Hono().use('*', requireAuth).route('/', createBotStorageRoutes({ context: () => ctx })),
  )
  .onError(errorHandler)

async function call(user: string, path: string, method = 'GET', body?: unknown) {
  const res = await app.request(`/agent${path}`, {
    method,
    headers: { Authorization: `Bearer ${sessions.get(user)}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

async function ok<T>(request: Promise<{ status: number; body: unknown }>, status = 200) {
  const res = await request

  expect(res.status, JSON.stringify(res.body)).toBe(status)

  return res.body as T
}

async function fails(
  request: Promise<{ status: number; body: unknown }>,
  status: number,
  code: string,
) {
  const res = await request

  expect(res.status, JSON.stringify(res.body)).toBe(status)
  expect(res.body).toMatchObject({ error: { code } })
}

const create = (user: string, input: object = {}) =>
  ok<DriveDoc>(call(user, docs, 'POST', { scope: 'personal', ...fields, ...input }), 201)
const read = (user: string, key: string) => ok<DriveDoc>(call(user, `${docs}/${key}`))
const sequence = async (key: string) => (await documents().findOne({ _id: key }))!.sequence
const move = async (user: string, key: string, confirm = false) =>
  call(user, `${docs}/${key}/move${confirm ? '/confirm' : ''}`, 'POST', {
    expectedSequence: await sequence(key),
  })
const patch = (user: string, key: string, version: number, change: DriveAction) =>
  call(user, `${docs}/${key}`, 'PATCH', { version, change })
const locations = async (key: string) =>
  (await storageFiles().find({ teamId: team, folder: key }).toArray()).map((file) => file.location)

describe.skipIf(!process.env.TEST_MONGODB_URI)('moving a document to its payer (MEP-427)', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use the test Mongo URI and a test database')
    await connectDb()
    const now = new Date()

    for (const user of people) {
      await users().insertOne({
        _id: new ObjectId(user),
        name: user,
        username: user,
        email: `${user}@example.invalid`,
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
      sessions.set(user, await createUserSession(user))
    }
    await teams().insertOne({
      _id: new ObjectId(team),
      name: 'Drive',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [
        { userId: new ObjectId(owner), role: 'ADMINISTRATOR', joinedAt: now },
        { userId: new ObjectId(editor), role: 'EDITOR', joinedAt: now },
        { userId: new ObjectId(viewer), role: 'EDITOR', joinedAt: now },
      ],
    })
  })

  beforeEach(() => {
    hosts = {}
    off = new Set()
    bucketFirst = false
    disks.clear()
    bucket.clear()
    config.mexericaBotStorage = {
      ...original,
      enabled: true,
      shared: true,
      dir: '/nonexistent-mexerica-test',
      maxFileBytes: 1024,
      freeBytes: null,
      device: true,
      managed: null,
      s3: false,
      driveServerDisk: false,
    }
    const base = storageContext(config.mexericaBotStorage, { device })

    ctx = {
      ...base,
      providers: async (location) =>
        location.provider === 's3' ? memory : base.providers!(location),
      documentPlace: (hint) => async (space, session) =>
        bucketFirst ? theirs : base.documentPlace!(hint)(space, session),
    }
  })

  afterEach(async () => {
    config.mexericaBotStorage = original
    await documents().deleteMany({ teamId: team })
    await agentConversations().deleteMany({ teamId: team })
    await storageFiles().deleteMany({ teamId: team })
    await storageSpaces().deleteMany({ teamId: team })
    await storageUsage().deleteMany({ _id: { $in: people } })
    await teams().updateOne(
      { _id: new ObjectId(team), 'members.userId': new ObjectId(editor) },
      { $unset: { 'members.$.deletedAt': '' } },
    )
  })

  afterAll(async () => {
    await teams().deleteOne({ _id: new ObjectId(team) })
    await userSessions().deleteMany({ userId: { $in: people } })
    await users().deleteMany({ _id: { $in: people.map((user) => new ObjectId(user)) } })
    await closeDb()
  })

  test('a group whose owner left moves to the team owner, writes again and never reaches the one who left', async () => {
    const ref = crypto.randomUUID()

    hosts = { [editor]: { mac: 'ready' }, [owner]: { pc: 'ready' } }
    await agentConversations().insertOne({
      sessionId: ref,
      teamId: team,
      userId: editor,
      title: ref,
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      // A private channel: the team owner is not in it.
      generalAccess: 'none',
      kind: 'channel',
      group: true,
      participantIds: [viewer],
    } as never)
    const { id: key } = await create(editor, { scope: 'group', ref })

    await ok(patch(viewer, key, 1, { action: 'comment', text: 'ok' }))
    const leaver = disk({ userId: editor, deviceId: 'mac' })

    expect(leaver.size).toBe(2)
    expect(await removeUserFromTeam(team, editor, owner)).toBe('removed')
    expect(await read(viewer, key)).toMatchObject({ payerLeft: true, canEdit: false })
    expect((await read(viewer, key)).canMove).toBeUndefined()
    // Outside the channel, the team owner sees the title and the move button, never the text.
    expect(await read(owner, key)).toMatchObject({
      title: fields.title,
      payerLeft: true,
      canMove: true,
      titleOnly: true,
      content: '',
      comments: [],
      versions: [],
    })
    expect((await read(owner, `${key}?version=1`)).content).toBe('')
    // Only the payer moves: here the team owner.
    await fails(move(viewer, key), 403, 'drive_forbidden')
    await fails(
      call(owner, `${docs}/${key}/move`, 'POST', { expectedSequence: 99 }),
      409,
      'drive_version_conflict',
    )
    expect(await ok<{ sequence: number; leftovers: number }>(move(owner, key))).toEqual({
      sequence: 3,
      leftovers: 2,
    })
    const moved = await read(viewer, key)

    expect(moved).toMatchObject({ content: fields.content, canEdit: true })
    expect(moved.payerLeft).toBeUndefined()
    expect(moved.comments).toMatchObject([{ text: 'ok' }])
    expect(disk({ userId: owner, deviceId: 'pc' }).size).toBe(2)
    // The members write again, paid by the team owner, and nothing new reaches the one who left.
    await ok(patch(viewer, key, 1, { action: 'edit', ...fields, content: 'depois' }))
    await ok(patch(viewer, key, 2, { action: 'comment', text: 'mais um' }))
    expect(leaver.size).toBe(2)
    expect(disk({ userId: owner, deviceId: 'pc' }).size).toBe(4)
    expect((await storageSpaces().findOne({ teamId: team, ref: key }))?.payerUserId).toBe(owner)
    // The old copies go only with the payer's yes, from the computer of the one who left too.
    expect(await read(owner, key)).toMatchObject({ leftovers: 2 })
    await fails(move(viewer, key, true), 403, 'drive_forbidden')
    expect(leaver.size).toBe(2)
    expect(await ok(move(owner, key, true))).toMatchObject({ leftovers: 0 })
    expect(leaver.size).toBe(0)
    expect((await read(owner, key)).leftovers).toBeUndefined()
    expect(await read(owner, key)).toMatchObject({ content: 'depois' })
    expect((await read(owner, key)).titleOnly).toBeUndefined()
    expect(
      (await locations(key)).every((at) => at.provider === 'device' && at.userId === owner),
    ).toBe(true)
  })

  test("a document in the payer's old bucket moves to their computer", async () => {
    bucketFirst = true
    const { id: key } = await create(viewer, { content: 'no bucket' })

    expect(bucket.size).toBe(1)
    bucketFirst = false
    hosts = { [viewer]: { mac: 'ready' } }
    expect(await ok(move(viewer, key))).toMatchObject({ leftovers: 1 })
    expect(await read(viewer, key)).toMatchObject({ content: 'no bucket', leftovers: 1 })
    expect(disk({ userId: viewer, deviceId: 'mac' }).size).toBe(1)
    // Kept until the yes.
    expect(bucket.size).toBe(1)
    await ok(move(viewer, key, true))
    expect(bucket.size).toBe(0)
    expect(await read(viewer, key)).toMatchObject({ content: 'no bucket' })
  })

  test('a source computer that is off answers drive_host_offline and nothing changes', async () => {
    hosts = { [viewer]: { mac: 'ready' } }
    const { id: key } = await create(viewer)
    const before = await documents().findOne({ _id: key })

    off.add(`${viewer}:mac`)
    bucketFirst = true
    await fails(move(viewer, key), 503, 'drive_host_offline')
    expect(await documents().findOne({ _id: key })).toEqual(before)
    expect(bucket.size).toBe(0)
    expect(await storageFiles().countDocuments({ teamId: team, folder: key })).toBe(1)
  })

  test('only the payer moves a document; an editor does not', async () => {
    hosts = { [owner]: { pc: 'ready' } }
    const { id: key } = await create(editor, { scope: 'team' })

    expect((await read(editor, key)).canMove).toBeUndefined()
    await fails(move(editor, key), 403, 'drive_forbidden')
    await fails(move(editor, key, true), 403, 'drive_forbidden')
    // Already at the payer's place: nothing to copy, nothing left over.
    expect(await ok(move(owner, key))).toMatchObject({ leftovers: 0 })
  })
})
