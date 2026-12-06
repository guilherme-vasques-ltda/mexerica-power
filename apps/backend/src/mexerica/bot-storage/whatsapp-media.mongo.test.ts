import '@/routes/agent'

import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { MEDIA_REVISION_FEATURE, MEDIA_STAGED_FEATURE } from '@/mexerica/transcription/bridge-media'
import { BridgeError } from '@/mexerica/whatsapp/bridge-wire'
import { inboxContacts, inboxes, inboxMessages, mongoInbox } from '@/mexerica/whatsapp/inbox'
import { findTranscriptTarget } from '@/mexerica/whatsapp/inbox-transcript'
import { sessionSealKeys } from '@/mexerica/whatsapp/session-crypto'
import { requireAuth } from '@/middleware/auth'

import { placeFile } from './connections'
import { storageContext } from './context'
import { deviceProvider } from './device'
import { publicFile } from './files'
import { LocalDiskProvider } from './providers/local'
import { createBotStorageObjectRoutes, createBotStorageRoutes } from './routes'
import { storageFiles, storageSpaces, storageUsage } from './store'
import { whatsappMediaStore } from './whatsapp-media'
import { storedMediaSource } from './whatsapp-media-source'

import type { DeviceDeps } from './device'
import type { BotStorageContext } from './files'
import type { DevicePlace, DeviceStorageSocket } from './providers/device'
import type { BotStorageRouteDeps } from './routes'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { BridgeEvents } from '@/mexerica/whatsapp/bridge-client'
import type { BridgeMedia } from '@/mexerica/whatsapp/bridge-wire'
import type { WhatsappNumber } from '@/mexerica/whatsapp/numbers'

// Needs Mongo; the operator-bucket case also needs an S3-compatible server (see providers/s3.test.ts).
const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const endpoint = process.env.TEST_BOT_STORAGE_S3_ENDPOINT
const accessKeyId = process.env.TEST_BOT_STORAGE_S3_ACCESS_KEY_ID ?? ''
const secretAccessKey = process.env.TEST_BOT_STORAGE_S3_SECRET_ACCESS_KEY ?? ''
const OWNER = `64b5f1c2e4b0a1d2c3e6${crypto.randomUUID().slice(0, 4)}`
const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const BOT = `bot-${crypto.randomUUID()}`
const OTHER_BOT = `bot-${crypto.randomUUID()}`
const MAC = 'mac-1'
const CHAT = '5511987654321@s.whatsapp.net'
const keys = sessionSealKeys(randomBytes(32).toString('hex'))
const conversation = { sessionId: BOT, userId: OWNER, teamId: TEAM, avatar: 'a' }
const other = { sessionId: OTHER_BOT, userId: OWNER, teamId: TEAM, avatar: 'b' }
let root = ''
let online = true
let announces = false
let limit: number | null = null
let base: MexericaBotStorageSettings
const computer = new Map<string, Buffer>()

useIdentity({ authenticateToken: async () => ({ user: { id: OWNER }, sessionId: 'sign-in' }) })
useAgentDb({
  getReadableConversation: async (sessionId: string, who: string) =>
    who !== OWNER
      ? null
      : sessionId === BOT
        ? conversation
        : sessionId === OTHER_BOT
          ? other
          : null,
})

/** The owner's computer, on or off, answering as the Desktop does. */
function open(_place: DevicePlace): DeviceStorageSocket {
  const listeners = new Map<string, ((event: { data?: unknown }) => void)[]>()
  const emit = (type: string, data?: unknown) => {
    for (const listener of listeners.get(type) ?? []) listener({ data })
  }
  const reply = (answer: object) => emit('message', JSON.stringify(answer))
  let writing: { key: string; parts: Buffer[] } | undefined

  return {
    addEventListener: (type, listener) =>
      listeners.set(type, [...(listeners.get(type) ?? []), listener]),
    send: (raw) => {
      const message = JSON.parse(raw) as Record<string, string>

      if (message.op === 'write') writing = { key: message.key!, parts: [] }
      if (message.op === 'piece') writing!.parts.push(Buffer.from(message.data!, 'base64'))
      if (message.op === 'end') {
        computer.set(writing!.key, Buffer.concat(writing!.parts))
        reply({ ok: true, size: computer.get(writing!.key)!.length })
      }
      if (message.op === 'remove')
        reply(computer.delete(message.key!) ? { ok: true } : { error: 'missing' })
    },
    close: () => {},
    connect: () => queueMicrotask(() => emit(online ? 'open' : 'close')),
  }
}

const device: DeviceDeps = {
  bot: async (sessionId) =>
    sessionId === BOT || sessionId === OTHER_BOT
      ? {
          ...(sessionId === BOT ? conversation : other),
          runtimeId: localRuntimeId({ userId: OWNER, deviceId: MAC, provider: 'claude-code' }),
          bot: true,
        }
      : null,
  supports: async (userId, deviceId) => announces && userId === OWNER && deviceId === MAC,
  open,
}
const settings = (): MexericaBotStorageSettings => base
const context = (current: MexericaBotStorageSettings): BotStorageContext =>
  current.managed
    ? { ...storageContext(current), limit: async () => limit }
    : {
        provider: new LocalDiskProvider(root),
        providers: async (location) =>
          deviceProvider(location as Parameters<typeof deviceProvider>[0], 64, device),
        place: (space, session) => placeFile(current, space, session, device),
        limit: async () => limit,
        maxFileBytes: current.maxFileBytes,
        trashDays: current.trashDays,
      }
const deps: Partial<BotStorageRouteDeps> = { settings, context }
const app = new Hono()
  .route('/mexerica-storage', createBotStorageObjectRoutes(deps))
  .route('/agent', new Hono().use('*', requireAuth).route('/', createBotStorageRoutes(deps)))
  .onError(errorHandler)

const number = (botId = BOT): WhatsappNumber => ({
  botId,
  teamId: TEAM,
  ownerId: OWNER,
  state: 'connected',
  maskedNumber: null,
  pairedAt: null,
  pairingUntil: null,
  settings: {},
  risk: null,
  generation: 3,
  updatedAt: new Date(),
})

/** The bridge: it holds the media, then PUTs it to the link it is given. */
function bridge(bytes: string, features = [MEDIA_REVISION_FEATURE, MEDIA_STAGED_FEATURE]) {
  const calls: string[] = []

  return {
    calls,
    features: new Set(features),
    request: async (method: string, params?: unknown) => {
      calls.push(method)
      if (method === 'media.fetch') return { token: 't1', bytes: Buffer.byteLength(bytes) }
      if (method === 'media.drop') return null
      if (method !== 'media.put') throw new Error(`unexpected ${method}`)
      const { uploadUrl } = params as { uploadUrl: string }
      const put = await app.request(new URL(uploadUrl).pathname, { method: 'PUT', body: bytes })

      if (!put.ok) throw new Error(`put ${put.status}`)

      return { bytes: Buffer.byteLength(bytes) }
    },
  }
}

async function received(botId = BOT, type = 'audio', extra: Partial<BridgeMedia> = {}) {
  const id = `WA${randomBytes(4).toString('hex')}`
  const event: BridgeEvents['message.received'] = {
    account: botId,
    generation: 3,
    id,
    chat: CHAT,
    sender: CHAT,
    fromMe: false,
    group: false,
    kind: 'other',
    media: { type, seconds: 3, bytes: 5, mimetype: `${type}/ogg; codecs=opus`, ...extra },
    timestamp: Math.floor(Date.now() / 1000),
  }

  await mongoInbox(() => keys).receive(botId, event, new Date(), { generation: 3 })
  const target = await findTranscriptTarget(keys, botId, CHAT, id)

  return { event, target: target! }
}

async function store(
  talk: ReturnType<typeof bridge>,
  botId = BOT,
  type = 'audio',
  extra: Partial<BridgeMedia> = {},
) {
  const { event, target } = await received(botId, type, extra)

  await whatsappMediaStore({
    settings,
    context,
    keys: () => keys,
    bridge: () => talk,
    numbers: { get: async (id) => (id === botId ? number(botId) : null) },
  })(number(botId), event)

  return { target, message: await inboxMessages().findOne({ _id: target.messageId }) }
}

const remove = async (fileIds: string[], botId = BOT) =>
  app.request(`/agent/bots/${botId}/whatsapp/media/remove`, {
    method: 'POST',
    headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
    body: JSON.stringify({ fileIds }),
  })

describe.skipIf(!mongoEnabled)('WhatsApp media kept in the bot’s storage', () => {
  beforeAll(async () => {
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'bot-storage-whatsapp-'))
  })

  beforeEach(() => {
    base = {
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
    }
    online = true
    announces = false
    limit = null
  })

  afterAll(async () => {
    for (const botId of [BOT, OTHER_BOT]) {
      await inboxMessages().deleteMany({ botId })
      await inboxContacts().deleteMany({ botId })
      await inboxes().deleteMany({ botId })
    }
    await storageFiles().deleteMany({ teamId: TEAM })
    await storageSpaces().deleteMany({ teamId: TEAM })
    await storageUsage().deleteOne({ _id: OWNER })
    await rm(root, { recursive: true, force: true })
    await closeDb()
  })

  test('a received audio lands in whatsapp/, named by its time, and the message points to it', async () => {
    const talk = bridge('oi :)')
    const { target, message } = await store(talk)

    expect(talk.calls).toEqual(['media.fetch', 'media.put'])
    expect(message?.stored).toMatchObject({ state: 'saved', size: 5, contentType: 'audio/ogg' })
    const file = await storageFiles().findOne({ _id: message!.stored!.fileId! })

    expect(file).toMatchObject({ folder: 'whatsapp', state: 'ready', size: 5 })
    expect(file!.name).toMatch(/^audio \d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}\.ogg$/u)
    expect(publicFile(file!)).toMatchObject({
      origin: 'whatsapp',
      whatsapp: {
        messageId: target.messageId!.toHexString(),
        contactId: target.contactId.toHexString(),
        at: expect.any(String),
      },
    })
    expect(JSON.stringify(file)).not.toContain('5511987654321')
    // An older record, with only its message, still reads.
    expect(
      publicFile({ ...file!, origin: { kind: 'whatsapp', messageId: 'm1' } }).whatsapp,
    ).toEqual({ messageId: 'm1' })
  })

  test('a photo is named by its time, and a document keeps its own valid name', async () => {
    const photo = await store(bridge('foto!'), BOT, 'image', { seconds: 0, mimetype: 'image/jpeg' })
    const photoFile = await storageFiles().findOne({ _id: photo.message!.stored!.fileId! })

    expect(photoFile).toMatchObject({
      folder: 'whatsapp',
      state: 'ready',
      contentType: 'image/jpeg',
    })
    expect(photoFile!.name).toMatch(/^image \d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}\.jpg$/u)

    const doc = { seconds: 0, mimetype: 'application/pdf', name: 'Contrato final.pdf' }
    const first = await store(bridge('doc!'), BOT, 'document', doc)
    const again = await store(bridge('doc!'), BOT, 'document', doc)
    const names = await storageFiles()
      .find({ _id: { $in: [first, again].map(({ message }) => message!.stored!.fileId!) } })
      .map((file) => file.name)
      .toArray()

    expect(names.toSorted((a, b) => a.localeCompare(b))).toEqual([
      'Contrato final (2).pdf',
      'Contrato final.pdf',
    ])
  })

  test('a document whose name is not a valid file name is named by its time', async () => {
    for (const name of ['a:b?.pdf', 'fim.', ' espaço.pdf', '', undefined]) {
      const { message } = await store(bridge('doc!'), BOT, 'document', {
        seconds: 0,
        mimetype: 'application/pdf',
        ...(name === undefined ? {} : { name }),
      })
      const file = await storageFiles().findOne({ _id: message!.stored!.fileId! })

      expect(file!.name).toMatch(/^document \d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}( \(\d+\))?\.pdf$/u)
    }
  })

  test('a bridge busy with other media is waited for, up to ~30 s, then not saved', async () => {
    const busyFor = async (times: number, unpairedAfter = Infinity) => {
      const inner = bridge('foto!')
      let fetches = 0
      const talk = {
        ...inner,
        request: async (method: string, params?: unknown) => {
          if (method === 'media.fetch' && fetches++ < times) {
            inner.calls.push('busy')
            throw new BridgeError('busy', 'too many media transfers')
          }

          return inner.request(method, params)
        },
      }
      const waits: number[] = []
      const { event, target } = await received(BOT, 'image', { seconds: 0, mimetype: 'image/jpeg' })

      await whatsappMediaStore({
        settings,
        context,
        keys: () => keys,
        bridge: () => talk,
        numbers: {
          get: async (id) => (id === BOT && waits.length < unpairedAfter ? number(BOT) : null),
        },
        delay: async (ms) => {
          waits.push(ms)
        },
      })(number(BOT), event)

      return {
        waits,
        calls: inner.calls,
        stored: (await inboxMessages().findOne({ _id: target.messageId }))?.stored,
      }
    }

    const album = await busyFor(3)

    expect(album.waits).toEqual([1000, 2000, 4000])
    expect(album.calls).toEqual(['busy', 'busy', 'busy', 'media.fetch', 'media.put'])
    expect(album.stored).toMatchObject({ state: 'saved', contentType: 'image/jpeg' })

    const always = await busyFor(Infinity)

    expect(always.waits).toEqual([1000, 2000, 4000, 8000, 15_000])
    expect(always.calls).toEqual(Array(6).fill('busy'))
    expect(always.stored).toEqual({ state: 'not_saved' })

    // Unpaired while waiting: the bridge is not asked again.
    const unpaired = await busyFor(Infinity, 2)

    expect(unpaired.waits).toEqual([1000, 2000])
    expect(unpaired.calls).toEqual(['busy', 'busy'])
    expect(unpaired.stored).toEqual({ state: 'not_saved' })
  })

  test('a type the server does not know, like a sticker, is never fetched or kept', async () => {
    const talk = bridge('x')
    const { message } = await store(talk, BOT, 'sticker', { mimetype: 'image/webp' })

    expect(talk.calls).toEqual([])
    expect(message?.stored).toBeUndefined()
  })

  test('a place that is not there ends as not saved after one more try; the message stays', async () => {
    announces = true
    online = false
    const talk = bridge('oi :)')
    const { message } = await store(talk)

    expect(talk.calls).toEqual(['media.fetch', 'media.put', 'media.fetch', 'media.put'])
    expect(message?.stored).toEqual({ state: 'not_saved' })
    expect(message?.waId).toBeString()
    // A PUT that did not land is left to the upload clean-up, as any other upload.
    const left = await storageFiles()
      .find({ teamId: TEAM, state: { $ne: 'ready' } })
      .toArray()

    expect(left.map((file) => file.state)).toEqual(['discarding', 'discarding'])
  })

  test('no room left, a place that does not answer, or a media above the limit, is never fetched', async () => {
    limit = 3
    const full = bridge('oi :)')

    expect((await store(full)).message?.stored).toEqual({ state: 'not_saved' })
    // Left with the bridge, for the transcription to take.
    expect(full.calls).toEqual([])
    for (const [type, mimetype] of [
      ['image', 'image/jpeg'],
      ['document', 'application/pdf'],
    ] as const) {
      const file = bridge('oi :)')

      expect((await store(file, BOT, type, { seconds: 0, mimetype })).message?.stored).toEqual({
        state: 'not_saved',
      })
      expect(file.calls).toEqual([])
    }

    limit = null
    const away = bridge('oi :)')
    const { event, target } = await received()

    await whatsappMediaStore({
      settings,
      context: (current) => ({
        ...context(current),
        place: async (space) => ({ ...space.location, provider: 's3' }) as never,
        providers: () => Promise.reject(new Error('the bucket does not answer')),
      }),
      keys: () => keys,
      bridge: () => away,
      numbers: { get: async () => number() },
    })(number(), event)
    expect((await inboxMessages().findOne({ _id: target.messageId }))?.stored).toEqual({
      state: 'not_saved',
    })
    expect(away.calls).toEqual([])

    limit = null
    base = { ...base, maxFileBytes: 4 }
    const large = bridge('oi :)')

    expect((await store(large)).message?.stored).toEqual({ state: 'not_saved' })
    expect(large.calls).toEqual([])
  })

  test('a bridge without the media features, or the storage off, keeps nothing', async () => {
    const old = bridge('oi :)', [])
    const { message } = await store(old)

    expect(old.calls).toEqual([])
    expect(message?.stored).toBeUndefined()
    base = { ...base, enabled: false }
    const off = bridge('oi :)')

    expect((await store(off)).message?.stored).toBeUndefined()
    expect(off.calls).toEqual([])
  })

  test('removal deletes once, frees the room, skips other bots and keeps what is off', async () => {
    const mine = (await store(bridge('12345'))).message!.stored!.fileId!
    const theirs = (await store(bridge('abc'), OTHER_BOT)).message!.stored!.fileId!

    announces = true
    const onComputer = await store(bridge('xy'))
    const away = onComputer.message!.stored!.fileId!

    expect((await storageFiles().findOne({ _id: away }))?.location.provider).toBe('device')
    online = false
    const first = await remove([mine, theirs, away, 'nada'])

    expect(first.status).toBe(200)
    expect(await first.json()).toEqual({
      removed: [mine, theirs, 'nada'],
      failed: [away],
      freedBytes: 5,
    })
    expect(await storageFiles().countDocuments({ _id: mine })).toBe(0)
    expect(await storageFiles().countDocuments({ _id: theirs })).toBe(1)
    expect(await storageFiles().findOne({ _id: away })).toMatchObject({ state: 'ready' })
    expect((await storageFiles().findOne({ _id: away }))?.trashedAt).toBeUndefined()
    expect(
      (await inboxMessages().findOne({ botId: BOT, 'stored.fileId': away }))?.stored?.state,
    ).toBe('saved')

    online = true
    // Only the file that was still there counts; the one gone before adds nothing again.
    const again = await remove([mine, away])

    expect(await again.json()).toEqual({ removed: [mine, away], failed: [], freedBytes: 2 })
    expect(await inboxMessages().countDocuments({ _id: onComputer.target.messageId })).toBe(1)
    expect((await inboxMessages().findOne({ _id: onComputer.target.messageId }))?.stored).toEqual({
      state: 'removed',
    })
    expect((await remove([])).status).toBe(400)
  })

  test('a deletion already on its way is failed, and the message still points to the file', async () => {
    const { message } = await store(bridge('12345'))
    const fileId = message!.stored!.fileId!
    const at = new Date()

    // Another deletion holds the file: its outcome at the provider is not known yet.
    await storageFiles().updateOne(
      { _id: fileId },
      { $set: { trashedAt: at, purgeAfter: at, purgingAt: at } },
    )
    const answer = await remove([fileId])

    expect(await answer.json()).toEqual({ removed: [], failed: [fileId], freedBytes: 0 })
    expect(await storageFiles().countDocuments({ _id: fileId })).toBe(1)
    expect((await inboxMessages().findOne({ _id: message!._id }))?.stored).toMatchObject({
      state: 'saved',
      fileId,
    })
  })

  test('with transcription on too, the media is fetched once and read back from the file', async () => {
    const talk = bridge('voz salva')
    const { target, message } = await store(talk)
    const source = await storedMediaSource(context(base), target, new Date())

    expect(talk.calls.filter((call) => call === 'media.fetch')).toHaveLength(1)
    expect(source.kind).toBe('file')
    if (source.kind !== 'file') return
    expect(source.file.size).toBe(9)
    expect(await new Response(await source.file.open()).text()).toBe('voz salva')
    expect(await source.still()).toBe(true)

    await inboxMessages().updateOne(
      { _id: message!._id },
      { $set: { stored: { state: 'saving', since: new Date() } } },
    )
    expect(await source.still()).toBe(false)
    expect((await storedMediaSource(context(base), target, new Date())).kind).toBe('wait')
  })

  test('a media not saved, removed or never marked in time is not saved for the transcription', async () => {
    announces = true
    online = false
    const { target } = await store(bridge('oi :)'))
    const old = new Date(Date.now() - 16 * 60_000)

    expect((await storedMediaSource(context(base), target, new Date())).kind).toBe('not_saved')
    online = true
    announces = false
    const kept = await store(bridge('oi :)'))

    expect((await remove([kept.message!.stored!.fileId!])).status).toBe(200)
    expect((await storedMediaSource(context(base), kept.target, new Date())).kind).toBe('not_saved')
    const bare = await received()

    expect((await storedMediaSource(context(base), bare.target, new Date())).kind).toBe('wait')
    expect((await storedMediaSource(context(base), bare.target, old)).kind).toBe('not_saved')
  })

  test.skipIf(!endpoint)('on the operator’s bucket too, the bytes go straight to it', async () => {
    const bucket = `mexerica-wa-${randomBytes(4).toString('hex')}`

    await new S3Client({
      region: 'us-east-1',
      endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    }).send(new CreateBucketCommand({ Bucket: bucket }))
    base = {
      ...base,
      device: false,
      s3Endpoints: [new URL(endpoint!).origin],
      managed: { endpoint: endpoint!, bucket, region: 'us-east-1', accessKeyId, secretAccessKey },
    }
    const { message } = await store(bridge('video!'), BOT, 'video')
    const file = await storageFiles().findOne({ _id: message!.stored!.fileId! })

    expect(message?.stored?.state).toBe('saved')
    expect(file?.location).toMatchObject({ provider: 'managed', bucket })
  })
})
