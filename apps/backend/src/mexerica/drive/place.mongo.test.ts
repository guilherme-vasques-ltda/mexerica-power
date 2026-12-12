import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'

import { storageContext } from '../bot-storage/context'
import { createPendingFile, ensureSpace, receiveFile } from '../bot-storage/files'
import { documentHosts } from '../bot-storage/device'
import {
  storageConnectionHeads,
  storageConnections,
  storageFiles,
  storageSpaces,
} from '../bot-storage/store'

import { documentHost } from '../bot-storage/device'

import { placeDocument } from './place'
import { placeOf } from './place-view'
import { readContent } from './storage'

import type { DocumentHint } from './place'
import type { DeviceDeps, HostState } from '../bot-storage/device'
import type { BotStorageContext } from '../bot-storage/files'
import type { DevicePlace, DeviceStorageSocket } from '../bot-storage/providers/device'
import type { StorageConnection, StorageLocation, StorageSpace } from '../bot-storage/types'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const PAYER = `64b5f1c2e4b0a1d2c3e4${crypto.randomUUID().slice(0, 4)}`
const BOT = `bot-${crypto.randomUUID()}`
const disk = new Map<string, Buffer>()
let hosts: Record<string, HostState> = {}
let online = true
let member = true

/** The payer's computer, answering as the Desktop does. */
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
    },
    close: () => undefined,
    connect: () => queueMicrotask(() => emit(online ? 'open' : 'close')),
  }
}

const device: DeviceDeps = {
  bot: async (sessionId) =>
    sessionId === BOT
      ? {
          teamId: TEAM,
          userId: PAYER,
          bot: true,
          runtimeId: localRuntimeId({ userId: PAYER, deviceId: 'vps', provider: 'claude-code' }),
        }
      : null,
  documents: async (userId, deviceId) => (userId === PAYER ? (hosts[deviceId] ?? 'off') : 'off'),
  devices: async (userId) =>
    userId === PAYER ? Object.keys(hosts).map((id) => ({ id, label: `Mac ${id}` })) : [],
  member: async (userId) => userId === PAYER && member,
  open,
}
const settings = (more: Partial<MexericaBotStorageSettings> = {}): MexericaBotStorageSettings => ({
  enabled: true,
  shared: true,
  dir: '/nonexistent-mexerica-test',
  maxFileBytes: 1024,
  trashDays: 1,
  concurrentUploads: 2,
  s3: false,
  s3Endpoints: [],
  encryptionKeyId: 'v1',
  managed: null,
  freeBytes: null,
  alertBytes: null,
  device: true,
  ...more,
})
const managed = { endpoint: 'https://bucket.example', bucket: 'ours', region: 'auto' }
const space = (ref = crypto.randomUUID()) =>
  ensureSpace({ teamId: TEAM, kind: 'document', ref, payerUserId: PAYER })
const place = (target: StorageSpace, more?: Partial<MexericaBotStorageSettings>, bot?: string) =>
  placeDocument(settings(more), target, bot ? { bot } : {}, undefined, device)
const placeOn = (target: StorageSpace, host: string) =>
  placeDocument(settings(), target, { host }, undefined, device)
const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: { code?: string }) => error.code,
  )

async function revision(
  target: StorageSpace,
  ctx: BotStorageContext,
  text: string,
  hint: DocumentHint = {},
) {
  const bytes = new TextEncoder().encode(text)
  const pending = await createPendingFile({ ...ctx, place: ctx.documentPlace!(hint) }, target, {
    folder: target.ref,
    name: `${crypto.randomUUID()}.md`,
    size: bytes.length,
    contentType: 'text/markdown',
    origin: { kind: 'document' },
    createdBy: { userId: PAYER },
  })

  return receiveFile(ctx, pending._id, new Blob([bytes]).stream())
}

const revisionOf = (fileId: string) => ({
  version: 1,
  title: 't',
  author: PAYER,
  createdAt: new Date().toISOString(),
  fileId,
  folder: '',
  template: false,
})

describe.skipIf(!mongoEnabled)('where a document lives (MEP-427)', () => {
  beforeAll(connectDb)

  beforeEach(async () => {
    hosts = {}
    online = true
    member = true
    await storageFiles().deleteMany({ teamId: TEAM })
  })

  afterAll(async () => {
    await storageFiles().deleteMany({ teamId: TEAM })
    await storageSpaces().deleteMany({ teamId: TEAM })
    await storageConnections().deleteMany({ teamId: TEAM })
    await storageConnectionHeads().deleteMany({ teamId: TEAM })
    await closeDb()
  })

  test('with no own bucket and no computer, the server keeps nothing', async () => {
    const target = await space()

    expect(await code(place(target))).toBe('drive_no_place')
    // Not even when the operator has a bucket of their own, unless it was contracted.
    expect(
      await code(
        place(target, { managed: { ...managed, accessKeyId: 'a', secretAccessKey: 'b' } }),
      ),
    ).toBe('drive_no_place')
  })

  test("a payer who left the team gets no place at all, not even the operator's", async () => {
    const target = await space()

    hosts = { mac: 'ready' }
    member = false
    expect(await code(place(target))).toBe('drive_no_place')
    expect(await code(place(target, { driveServerDisk: true }))).toBe('drive_no_place')
  })

  test('the operator decides on its bucket and its disk; neither is a silent fallback', async () => {
    const target = await space()
    const bucket = { ...managed, accessKeyId: 'a', secretAccessKey: 'b' }

    expect(await place(target, { managed: bucket, driveManaged: true })).toEqual({
      provider: 'managed',
      ...managed,
    })
    expect(await place(target, { driveServerDisk: true })).toEqual({ provider: 'local' })
  })

  test("the payer's own bucket comes first, even over a computer", async () => {
    const target = await space()
    const connection = {
      _id: crypto.randomUUID(),
      teamId: TEAM,
      userId: PAYER,
      service: 'r2',
      bucket: 'theirs',
      region: 'auto',
      accessKeyIdTail: 'abcd',
      secret: {} as StorageConnection['secret'],
      state: 'ok',
      revision: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as StorageConnection

    hosts = { mac: 'ready' }
    await storageConnections().insertOne(connection)
    await storageConnectionHeads().insertOne({
      _id: `${TEAM}:${PAYER}`,
      teamId: TEAM,
      userId: PAYER,
      connectionId: connection._id,
      updatedAt: new Date(),
    })
    try {
      expect(await place(target, { s3: true })).toMatchObject({ provider: 's3', bucket: 'theirs' })
      // A bucket that needs reconnecting is not used, and nothing else is picked in secret.
      await storageConnections().updateOne(
        { _id: connection._id },
        { $set: { state: 'reconnect' } },
      )
      expect((await place(target, { s3: true })).provider).toBe('device')
    } finally {
      await storageConnectionHeads().deleteOne({ _id: `${TEAM}:${PAYER}` })
      await storageConnections().deleteOne({ _id: connection._id })
    }
  })

  test('one computer is used; two need a choice; an old or off one is never swapped', async () => {
    const target = await space()

    hosts = { mac: 'ready' }
    expect(await place(target)).toEqual({
      provider: 'device',
      teamId: TEAM,
      spaceId: target._id,
      userId: PAYER,
      deviceId: 'mac',
    })
    hosts = { mac: 'ready', vps: 'ready' }
    expect(await code(place(target))).toBe('drive_choose_host')
    hosts = { mac: 'outdated' }
    expect(await code(place(target))).toBe('drive_host_outdated')
    hosts = { mac: 'off' }
    expect(await code(place(target))).toBe('drive_host_offline')
  })

  test("a document stays on the payer's computer it already uses, even when another is on", async () => {
    const ctx = storageContext(settings(), { device })
    const first = await space()

    hosts = { mac: 'ready' }
    const kept = await revision(first, ctx, 'primeira versão')

    expect(kept.location).toMatchObject({ provider: 'device', deviceId: 'mac' })
    hosts = { mac: 'ready', vps: 'ready' }
    expect(await place(first)).toMatchObject({ deviceId: 'mac' })
    // A new document follows the payer's other documents in the team.
    expect(await place(await space())).toMatchObject({ deviceId: 'mac' })
    hosts = { mac: 'off', vps: 'ready' }
    expect(await code(place(first))).toBe('drive_host_offline')
  })

  test("a bot's document goes to the computer the bot runs on", async () => {
    const target = await space()

    hosts = { mac: 'ready', vps: 'ready' }
    expect(await place(target, {}, BOT)).toMatchObject({ provider: 'device', deviceId: 'vps' })
    hosts = { mac: 'ready', vps: 'off' }
    expect(await code(place(target, {}, BOT))).toBe('drive_host_offline')
    expect(await code(place(target, {}, 'not-a-bot'))).toBe('drive_no_place')
  })

  test("a Box is never the payer's computer, not even one of their own", async () => {
    const target = await space()
    const { devices: _fake, ...live } = device
    const at = new Date()

    hosts = { mac: 'ready', box: 'ready' }
    await agentDevices().insertMany([
      { userId: PAYER, deviceId: 'mac', label: 'Mac', createdAt: at, updatedAt: at },
      {
        userId: PAYER,
        deviceId: 'box',
        label: 'Box',
        box: { teamId: 'other' },
        createdAt: at,
        updatedAt: at,
      },
    ] as never[])
    try {
      expect(await documentHost(target, {}, live)).toMatchObject({ deviceId: 'mac' })
      // A revision already on that Box does not tie the document to it either.
      await storageFiles().insertOne({
        _id: crypto.randomUUID(),
        teamId: TEAM,
        spaceId: target._id,
        folder: target.ref,
        name: 'old.md',
        size: 1,
        contentType: 'text/markdown',
        origin: { kind: 'document' },
        createdBy: { userId: PAYER },
        location: {
          provider: 'device',
          teamId: TEAM,
          spaceId: target._id,
          userId: PAYER,
          deviceId: 'box',
        },
        objectKey: 'old',
        state: 'ready',
        createdAt: at,
        updatedAt: at,
      } as never)
      expect(await documentHost(target, {}, live)).toMatchObject({ deviceId: 'mac' })
      // With the Mac off, the Box that is on is still not used.
      hosts = { box: 'ready' }
      expect(await code(documentHost(target, {}, live))).toBe('drive_host_offline')
      // Not through a bot that runs on one either.
      expect(
        await code(
          documentHost(
            target,
            { bot: BOT },
            { ...live, devices: async () => [{ id: 'mac', label: 'Mac' }] },
          ),
        ),
      ).toBe('drive_host_offline')
    } finally {
      await agentDevices().deleteMany({ userId: PAYER })
    }
  })

  test('a revision on a computer that is off reads as off, not as lost', async () => {
    const ctx = storageContext(settings(), { device })
    const target = await space()

    hosts = { mac: 'ready' }
    const file = await revision(target, ctx, 'texto só no host')

    expect(disk.get(file.objectKey)?.toString()).toBe('texto só no host')
    expect(await readContent(ctx, TEAM, revisionOf(file._id))).toBe('texto só no host')
    online = false
    expect(await code(readContent(ctx, TEAM, revisionOf(file._id)))).toBe('drive_host_offline')
  })

  test('a first document goes to the computer its payer chose, and only while it is on', async () => {
    const ctx = storageContext(settings(), { device })
    const first = await space()

    hosts = { mac: 'ready', vps: 'ready' }
    expect(await code(place(first))).toBe('drive_choose_host')
    expect(await placeOn(first, 'vps')).toMatchObject({ provider: 'device', deviceId: 'vps' })
    hosts = { mac: 'ready', vps: 'off' }
    expect(await code(placeOn(first, 'vps'))).toBe('drive_host_offline')
    hosts = { mac: 'ready', vps: 'outdated' }
    expect(await code(placeOn(first, 'vps'))).toBe('drive_host_outdated')
    expect(await code(placeOn(first, 'someone-elses'))).toBe('drive_host_offline')
    // Once the payer keeps documents on a computer, a new choice does not split them.
    hosts = { mac: 'ready', vps: 'ready' }
    const kept = await revision(first, ctx, 'no mac', { host: 'mac' })

    expect(kept.location).toMatchObject({ deviceId: 'mac' })
    expect(await placeOn(await space(), 'vps')).toMatchObject({ deviceId: 'mac' })
  })

  test("a person's computers list with their names and whether each keeps documents", async () => {
    hosts = { mac: 'ready', vps: 'outdated', old: 'off' }
    expect(await documentHosts(PAYER, device)).toEqual([
      { id: 'mac', label: 'Mac mac', state: 'ready' },
      { id: 'vps', label: 'Mac vps', state: 'outdated' },
      { id: 'old', label: 'Mac old', state: 'off' },
    ])
    expect(await documentHosts('someone-else', device)).toEqual([])
  })

  test("a revision's place names the computer, never its ids", async () => {
    const ctx = storageContext(settings(), { device })
    const deviceId = `mac-${crypto.randomUUID()}`

    hosts = { [deviceId]: 'ready' }
    await agentDevices().insertOne({
      userId: PAYER,
      deviceId,
      label: 'MacBook da Ana',
      platform: 'darwin',
      allowLocalExec: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    try {
      const file = await revision(await space(), ctx, 'onde estou')

      expect(await placeOf(TEAM, revisionOf(file._id), PAYER)).toEqual({
        place: 'computer',
        placeLabel: 'MacBook da Ana',
        placeMine: true,
      })
      // Another reader learns only that it is on a computer, never which one.
      expect(await placeOf(TEAM, revisionOf(file._id), 'someone-else')).toEqual({
        place: 'computer',
      })
      expect(await placeOf(TEAM, revisionOf('missing'), PAYER)).toEqual({})
    } finally {
      await agentDevices().deleteOne({ userId: PAYER, deviceId })
    }
  })
})
