import { createWriteStream } from 'node:fs'
import { chmod, mkdir, mkdtemp, readFile, rename, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { fileTransferGroups, fileTransferItems } from '@/models'

import { LocalDiskProvider } from './providers/local'
import {
  ensureBotStorageIndexes,
  storageFiles,
  storageSpaces,
  storageTransferSweeps,
  storageUsage,
} from './store'
import { createPendingFile, ensureSpace, receiveFile } from './files'
import { discardUpload, dropLateBytes, failUpload, finishUpload, removeTrashed } from './quota'
import { deleteForever, restoreFile } from './trash'
import { dropAbandonedPartials, dropStaleUploads } from './stale-uploads'
import { sweepTransfers } from './sweeper'

import type { WriteStream } from 'node:fs'
import type { BotStorageProvider } from './provider'
import type { SweepDeps } from './sweeper'
import type { AgentConversation } from '@/lib/agent/db'
import type { StorageProvider } from '@/lib/storage'
import type { FileTransferGroup } from '@/models'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId()
const TEAM = team.toHexString()
const OWNER = `owner-${crypto.randomUUID()}`
const OTHER = `other-${crypto.randomUUID()}`
const BOT = `bot-${crypto.randomUUID()}`
const CHAT = `chat-${crypto.randomUUID()}`
const PLAIN = `plain-${crypto.randomUUID()}`
const GROUP = `group-${crypto.randomUUID()}`
const MEMBER = `member-${crypto.randomUUID()}`
const READER = `reader-${crypto.randomUUID()}`
const READONLY = `readonly-${crypto.randomUUID()}`
const LEFT = `left-${crypto.randomUUID()}`
const conversations: Record<string, AgentConversation> = {
  [BOT]: { sessionId: BOT, userId: OWNER, teamId: TEAM, avatar: 'a' } as AgentConversation,
  [CHAT]: {
    sessionId: CHAT,
    userId: OWNER,
    teamId: TEAM,
    kind: 'channel',
    agentSessionIds: [BOT],
    participantIds: [OWNER],
  } as AgentConversation,
  [PLAIN]: { sessionId: PLAIN, userId: OWNER, teamId: TEAM } as AgentConversation,
  [GROUP]: {
    sessionId: GROUP,
    userId: OWNER,
    teamId: TEAM,
    kind: 'channel',
    title: 'Equipe',
    generalAccess: 'none',
    agentSessionIds: [BOT],
    participantIds: [OWNER, MEMBER, LEFT],
  } as AgentConversation,
  [READONLY]: {
    sessionId: READONLY,
    userId: OWNER,
    teamId: TEAM,
    kind: 'channel',
    title: 'Avisos',
    generalAccess: 'view',
    agentSessionIds: [BOT],
    participantIds: [OWNER],
  } as AgentConversation,
}
const objects = new Map<string, string>()
let root = ''

useAgentDb({
  getConversationBySessionId: (id: string) => Promise.resolve(conversations[id] ?? null),
})
useIdentity({
  getTeamMembership: (userId: string, teamId: string) =>
    Promise.resolve(teamId === TEAM && userId !== LEFT ? ({ role: 'member' } as never) : null),
})

const source = {
  id: 's3',
  bucket: 'b',
  region: 'r',
  presignDownload: (ref: { key: string }) =>
    Promise.resolve({ url: `https://store.test/${ref.key}`, expiresAt: new Date() }),
} as unknown as StorageProvider
const deps = (): SweepDeps => ({
  context: {
    provider: new LocalDiskProvider(root),
    limit: () => Promise.resolve(null),
    maxFileBytes: 64,
    trashDays: 1,
  },
  source: () => source,
  fetch: ((url: string) => {
    const text = objects.get(decodeURIComponent(new URL(url).pathname.slice(1)))

    return Promise.resolve(
      text === undefined ? new Response('gone', { status: 404 }) : new Response(text),
    )
  }) as unknown as typeof fetch,
})

// Route transfer copies to a managed location so they count against quota.
// The test bucket writes bytes only in this suite's temporary directory.
function transferDeps(limit: number | null = null): SweepDeps {
  const sweep = deps()

  return {
    ...sweep,
    context: {
      ...sweep.context,
      limit: () => Promise.resolve(limit),
      place: async () => ({ provider: 'managed' as const, bucket: 'test', region: 'test' }),
      providers: async () => sweep.context.provider,
    },
  }
}

const utcDay = (at: Date) => at.toISOString().slice(0, 10).replaceAll('-', '/')

async function batch(
  sessionId: string,
  direction: 'upload' | 'download',
  files: Record<string, string>,
  userId = OWNER,
  createdAt = new Date(),
) {
  const group: FileTransferGroup = {
    _id: new ObjectId(),
    teamId: team,
    userId,
    sessionId,
    direction,
    status: 'ready',
    storageProvider: 's3',
    createdAt,
    expiresAt: new Date(createdAt.getTime() + 86_400_000),
  }

  await fileTransferGroups().insertOne(group)
  for (const [name, text] of Object.entries(files)) {
    const key = `transfers/${TEAM}/${group._id.toHexString()}/${name}`

    objects.set(key, text)
    await fileTransferItems().insertOne({
      _id: new ObjectId(),
      groupId: group._id,
      teamId: team,
      fileName: name,
      declaredSize: Buffer.byteLength(text),
      contentType: 'text/plain',
      storageProvider: 's3',
      bucket: 'b',
      region: 'r',
      objectKey: key,
      status: 'ready',
      createdAt,
      expiresAt: group.expiresAt,
    })
  }

  return group
}

const copies = (group: FileTransferGroup) =>
  storageFiles().find({ 'origin.transferGroupId': group._id.toHexString() }).toArray()

describe.skipIf(!mongoEnabled)('keeping a bot’s chat files', () => {
  beforeAll(async () => {
    await connectDb()
    await ensureBotStorageIndexes()
    root = await mkdtemp(join(tmpdir(), 'bot-storage-sweep-'))
  })

  afterAll(async () => {
    const groups = await fileTransferGroups().find({ teamId: team }).toArray()

    await storageTransferSweeps().deleteMany({
      _id: { $in: groups.map((g) => g._id.toHexString()) },
    })
    await fileTransferItems().deleteMany({ teamId: team })
    await fileTransferGroups().deleteMany({ teamId: team })
    await storageFiles().deleteMany({ teamId: TEAM })
    await storageSpaces().deleteMany({ teamId: TEAM })
    await storageUsage().deleteOne({ _id: OWNER })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })

  test('without bucket placement the temporary transfer remains the only copy', async () => {
    const sent = await batch(BOT, 'upload', { 'temporary.txt': 'temp' })
    const before = await storageUsage().findOne({ _id: OWNER })

    await sweepTransfers(deps())
    expect(await copies(sent)).toHaveLength(0)
    expect(await storageUsage().findOne({ _id: OWNER })).toEqual(before)
    expect(await storageTransferSweeps().findOne({ _id: sent._id.toHexString() })).toMatchObject({
      copiedItemIds: [],
    })
    expect(await fileTransferItems().countDocuments({ groupId: sent._id, status: 'ready' })).toBe(1)
  })

  test('uploads land in dated midias and agent deliveries in dated artifacts', async () => {
    const sent = await batch(CHAT, 'upload', { 'foto.png': 'png' })
    const made = await batch(BOT, 'download', { 'relatório.pdf': 'pdf!' })

    await sweepTransfers(transferDeps())
    const uploads = await copies(sent)
    const deliveries = await copies(made)

    expect(uploads).toHaveLength(1)
    expect(deliveries).toHaveLength(1)
    expect(uploads.map((f) => [f.folder, f.name, f.state, f.createdBy])).toEqual([
      [`midias/${utcDay(uploads[0]!.createdAt)}`, 'foto.png', 'ready', { userId: OWNER }],
    ])
    expect(deliveries.map((f) => [f.folder, f.name, f.state, f.createdBy])).toEqual([
      [
        `artifacts/${utcDay(deliveries[0]!.createdAt)}`,
        'relatório.pdf',
        'ready',
        { botSessionId: BOT },
      ],
    ])
    expect((await storageUsage().findOne({ _id: OWNER }))?.bytes).toBe(7)
  })

  test('a batch whose items are not all settled yet is not done', async () => {
    const early = await batch(BOT, 'upload', { 'a.txt': 'a', 'b.txt': 'b' })

    await fileTransferItems().updateOne(
      { groupId: early._id, fileName: 'b.txt' },
      { $set: { status: 'pending' } },
    )
    await sweepTransfers(transferDeps())
    expect((await copies(early)).map((f) => f.name)).toEqual(['a.txt'])
    const sweep = await storageTransferSweeps().findOne({ _id: early._id.toHexString() })

    expect(sweep?.retryAfter).toBeDate()
    await fileTransferItems().updateOne(
      { groupId: early._id, fileName: 'b.txt' },
      { $set: { status: 'ready' } },
    )
    await sweepTransfers({ ...transferDeps(), now: () => new Date(Date.now() + 3 * 60_000) })
    expect((await copies(early)).map((f) => f.name).toSorted((x, y) => x.localeCompare(y))).toEqual(
      ['a.txt', 'b.txt'],
    )
  })

  test('a batch with no items yet is not done', async () => {
    const empty = await batch(BOT, 'upload', {})

    await sweepTransfers(transferDeps())
    expect(
      (await storageTransferSweeps().findOne({ _id: empty._id.toHexString() }))?.retryAfter,
    ).toBeDate()
  })

  test('a batch is copied once, however many sweeps run', async () => {
    const sent = await batch(BOT, 'upload', { 'a.txt': 'a' })

    await Promise.all([sweepTransfers(transferDeps()), sweepTransfers(transferDeps())])
    await sweepTransfers(transferDeps())
    expect(await copies(sent)).toHaveLength(1)
  })

  test('a conversation that is not a bot, or a batch by someone else, is left alone', async () => {
    const plain = await batch(PLAIN, 'upload', { 'x.txt': 'x' })
    const foreign = await batch(BOT, 'upload', { 'y.txt': 'y' }, OTHER)

    await sweepTransfers(transferDeps())
    expect(await copies(plain)).toHaveLength(0)
    expect(await copies(foreign)).toHaveLength(0)
  })

  test('a copy that fails is tried again later, and an old batch is past saving', async () => {
    const flaky = await batch(BOT, 'upload', { 'z.txt': 'z' })
    const key = `transfers/${TEAM}/${flaky._id.toHexString()}/z.txt`
    const old = await batch(
      BOT,
      'upload',
      { 'old.txt': 'o' },
      OWNER,
      new Date(Date.now() - 25 * 3_600_000),
    )

    objects.delete(key)
    await sweepTransfers(transferDeps())
    expect(await copies(flaky)).toHaveLength(0)
    objects.set(key, 'z')
    await sweepTransfers(transferDeps())
    expect(await copies(flaky)).toHaveLength(0)
    await sweepTransfers({ ...transferDeps(), now: () => new Date(Date.now() + 3 * 60_000) })
    expect(await copies(flaky)).toHaveLength(1)
    expect(await copies(old)).toHaveLength(0)
  })

  test('batches already copied do not use up the limit of a sweep', async () => {
    const fresh = await batch(BOT, 'upload', { 'novo.txt': 'n' })

    await sweepTransfers(transferDeps(), 1)
    expect(await copies(fresh)).toHaveLength(1)
  })

  test('batches whose copy keeps failing do not hold back the ones behind them', async () => {
    const broken = await batch(BOT, 'upload', { 'q.txt': 'q' })

    objects.delete(`transfers/${TEAM}/${broken._id.toHexString()}/q.txt`)
    await sweepTransfers(transferDeps(), 1)
    const behind = await batch(BOT, 'upload', { 'atras.txt': 'a' })

    await sweepTransfers(transferDeps(), 1)
    expect(await copies(behind)).toHaveLength(1)
  })

  test('an item another sweep holds counts only once its copy is in', async () => {
    const held = await batch(BOT, 'upload', { 'h.txt': 'h' })
    const item = await fileTransferItems().findOne({ groupId: held._id })
    const at = new Date()
    const space = await storageSpaces().findOne({ teamId: TEAM, kind: 'bot', ref: BOT })

    await storageFiles().insertOne({
      _id: crypto.randomUUID(),
      spaceId: space!._id,
      teamId: TEAM,
      folder: `midias/${utcDay(at)}`,
      name: 'h.txt',
      size: 1,
      contentType: 'text/plain',
      origin: {
        kind: 'transfer',
        transferGroupId: held._id.toHexString(),
        transferItemId: item!._id.toHexString(),
      },
      createdBy: { userId: OWNER },
      location: { provider: 'local' },
      objectKey: 'mexerica/v1/x/bot/y/z',
      state: 'uploading',
      createdAt: at,
      updatedAt: at,
    })
    await sweepTransfers(transferDeps())
    expect(
      (await storageTransferSweeps().findOne({ _id: held._id.toHexString() }))?.retryAfter,
    ).toBeDate()
  })

  test('a group’s files go to the group’s space when group spaces are on', async () => {
    const sent = await batch(GROUP, 'upload', { 'ata.txt': 'ata' }, MEMBER)
    const stranger = await batch(GROUP, 'upload', { 'x.txt': 'x' }, OTHER)

    await sweepTransfers(transferDeps())
    expect(await copies(sent)).toHaveLength(0)
    await storageTransferSweeps().deleteMany({
      _id: { $in: [sent._id.toHexString(), stranger._id.toHexString()] },
    })
    await sweepTransfers({ ...transferDeps(), shared: true })
    const [copy] = await copies(sent)
    const space = await storageSpaces().findOne({ _id: copy!.spaceId })

    expect(space).toMatchObject({ kind: 'group', ref: GROUP, payerUserId: OWNER })
    expect([copy!.folder, copy!.name, copy!.createdBy]).toEqual([
      `midias/${utcDay(copy!.createdAt)}`,
      'ata.txt',
      { userId: MEMBER },
    ])
    expect(await copies(stranger)).toHaveLength(0)
    const gone = await batch(GROUP, 'upload', { 'saiu.txt': 's' }, LEFT)

    await sweepTransfers({ ...transferDeps(), shared: true })
    expect(await copies(gone)).toHaveLength(0)
    const read = await batch(READONLY, 'upload', { 'r.txt': 'r' }, READER)

    await sweepTransfers({ ...transferDeps(), shared: true })
    expect(await copies(read)).toHaveLength(0)
  })

  test('an upload that never arrived is dropped after an hour', async () => {
    const [space] = await storageSpaces().find({ teamId: TEAM }).toArray()
    const now = new Date()

    await storageFiles().insertOne({
      _id: `stale-${crypto.randomUUID()}`,
      spaceId: space?._id ?? '',
      teamId: TEAM,
      folder: 'gerados',
      name: 'nunca.txt',
      size: 1,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
      location: { provider: 'local' },
      objectKey: 'mexerica/v1/t/bot/s/stale',
      state: 'pending',
      createdAt: new Date(now.getTime() - 2 * 3_600_000),
      updatedAt: new Date(now.getTime() - 2 * 3_600_000),
    })
    expect(await dropStaleUploads(deps().context)).toBe(1)
    expect(await storageFiles().countDocuments({ teamId: TEAM, state: 'pending' })).toBe(0)
  })

  test('an upload that never started is dropped once a removal that failed is retried', async () => {
    const [space] = await storageSpaces().find({ teamId: TEAM }).toArray()
    const disk = new LocalDiskProvider(root)
    const old = new Date(Date.now() - 7 * 3_600_000)
    const id = `unstarted-${crypto.randomUUID()}`
    let fails = 1
    const once = (removal: (key: string) => Promise<void>) => async (key: string) => {
      if (fails-- > 0) throw new Error('disk busy')
      await removal(key)
    }
    const flaky = Object.assign(Object.create(disk) as LocalDiskProvider, {
      remove: once((key) => disk.remove(key)),
      removeFenced: once((key) => disk.removeFenced(key)),
    })

    await storageFiles().insertOne({
      _id: id,
      spaceId: space?._id ?? '',
      teamId: TEAM,
      folder: 'gerados',
      name: 'nunca-comecou.txt',
      size: 1,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
      location: { provider: 'local' },
      objectKey: `mexerica/v1/t/bot/s/${id}`,
      state: 'pending',
      sending: true,
      createdAt: old,
      updatedAt: old,
    })
    const pass = (hours: number) =>
      dropStaleUploads({
        ...deps().context,
        provider: flaky,
        now: () => new Date(Date.now() + hours * 3_600_000),
      })

    expect(await pass(0)).toBe(0)
    expect((await storageFiles().findOne({ _id: id }))?.state).toBe('discarding')
    expect(await pass(2)).toBe(1)
    expect(await storageFiles().findOne({ _id: id })).toBeNull()
    // No writer ever held it, so nothing was fenced on the disk.
    const target = join(root, 'mexerica/v1/t/bot/s', id)

    expect(await stat(target).catch(() => null)).toBeNull()
    expect(
      await stat(join(root, 'mexerica/v1/t/bot/s', `.${id}.partial`)).catch(() => null),
    ).toBeNull()
  })

  test('a file that lands while its space changes hands counts for the new payer', async () => {
    const before = `antes-${crypto.randomUUID()}`
    const after = `depois-${crypto.randomUUID()}`
    const key = { teamId: TEAM, kind: 'group' as const, ref: `troca-${crypto.randomUUID()}` }
    const space = await ensureSpace({ ...key, payerUserId: before })
    const disk = new LocalDiskProvider(root)
    let open = () => {}
    let entered = () => {}
    const gate = new Promise<void>((resolve) => {
      open = resolve
    })
    const writing = new Promise<void>((resolve) => {
      entered = resolve
    })
    const slow = Object.assign(Object.create(disk) as LocalDiskProvider, {
      write: async (...args: Parameters<LocalDiskProvider['write']>) => {
        entered()
        await gate

        return await disk.write(...args)
      },
    })
    const ctx = { ...deps().context, provider: slow }
    const file = await createPendingFile(ctx, space, {
      folder: 'gerados',
      name: 'troca.txt',
      size: 5,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: before },
    })
    const upload = receiveFile(ctx, file._id, new Blob(['troca']).stream())

    await writing
    await ensureSpace({ ...key, payerUserId: after })
    open()
    await upload
    const bytes = async (userId: string) => (await storageUsage().findOne({ _id: userId }))?.bytes

    expect(await bytes(after)).toBe(5)
    expect((await bytes(before)) ?? 0).toBe(0)
  })

  test('finishing an upload always writes its space, even within the same millisecond', async () => {
    const key = { teamId: TEAM, kind: 'group' as const, ref: `mesmo-${crypto.randomUUID()}` }
    const space = await ensureSpace({ ...key, payerUserId: OWNER })
    const file = await createPendingFile(deps().context, space, {
      folder: 'gerados',
      name: 'mesmo.txt',
      size: 1,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
    })

    await storageFiles().updateOne({ _id: file._id }, { $set: { state: 'uploading' } })
    const before = await storageSpaces().findOne({ _id: space._id })

    expect(await finishUpload(file._id, 'abc', before!.updatedAt)).not.toBeNull()
    const after = await storageSpaces().findOne({ _id: space._id })

    expect(after?.revision ?? 0).toBe((before?.revision ?? 0) + 1)
  })

  test('a new file’s place and room follow the payer read when it is recorded', async () => {
    const before = `velho-${crypto.randomUUID()}`
    const after = `novo-${crypto.randomUUID()}`
    const key = { teamId: TEAM, kind: 'group' as const, ref: `lugar-${crypto.randomUUID()}` }
    const stale = await ensureSpace({ ...key, payerUserId: before })
    let placedFor = ''

    await ensureSpace({ ...key, payerUserId: after })
    const file = await createPendingFile(
      {
        ...deps().context,
        place: (space) => {
          placedFor = space.payerUserId

          return Promise.resolve(space.location)
        },
        limit: () => Promise.resolve(100),
      },
      stale,
      {
        folder: 'gerados',
        name: 'lugar.txt',
        size: 3,
        contentType: 'text/plain',
        origin: { kind: 'upload' },
        createdBy: { userId: before },
      },
    )
    const held = async (userId: string) =>
      (await storageUsage().findOne({ _id: userId }))?.reserved ?? 0

    expect(placedFor).toBe(after)
    expect(file.reserved).toBe(true)
    expect(await held(after)).toBe(3)
    expect(await held(before)).toBe(0)
  })

  test('deleting a trashed file for good takes its bytes off the payer and writes its space', async () => {
    const payer = `lixo-${crypto.randomUUID()}`
    const key = { teamId: TEAM, kind: 'group' as const, ref: `lixo-${crypto.randomUUID()}` }
    const space = await ensureSpace({ ...key, payerUserId: payer })
    const file = await createPendingFile(deps().context, space, {
      folder: 'gerados',
      name: 'lixo.txt',
      size: 4,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: payer },
    })

    await receiveFile(deps().context, file._id, new Blob(['lixo']).stream())
    await storageFiles().updateOne({ _id: file._id }, { $set: { trashedAt: new Date() } })
    const before = await storageSpaces().findOne({ _id: space._id })

    await removeTrashed(file._id, new Date())
    expect((await storageUsage().findOne({ _id: payer }))?.bytes).toBe(0)
    expect((await storageSpaces().findOne({ _id: space._id }))?.revision).toBe(
      (before?.revision ?? 0) + 1,
    )
  })

  test('deleting a trashed upload that never finished gives its room back', async () => {
    const payer = `pendente-${crypto.randomUUID()}`
    const key = { teamId: TEAM, kind: 'group' as const, ref: `pendente-${crypto.randomUUID()}` }
    const space = await ensureSpace({ ...key, payerUserId: payer })
    const file = await createPendingFile(deps().context, space, {
      folder: 'gerados',
      name: 'pendente.txt',
      size: 5,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: payer },
    })

    expect((await storageUsage().findOne({ _id: payer }))?.reserved).toBe(5)
    await storageFiles().updateOne({ _id: file._id }, { $set: { trashedAt: new Date() } })
    await removeTrashed(file._id, new Date())
    expect(await storageFiles().countDocuments({ _id: file._id })).toBe(0)
    expect(await storageUsage().findOne({ _id: payer })).toMatchObject({ bytes: 0, reserved: 0 })
  })

  test('an upload on its way in is not deleted from the trash until it settles', async () => {
    const payer = `chegando-${crypto.randomUUID()}`
    const key = { teamId: TEAM, kind: 'group' as const, ref: `chegando-${crypto.randomUUID()}` }
    const space = await ensureSpace({ ...key, payerUserId: payer })
    const file = await createPendingFile(deps().context, space, {
      folder: 'gerados',
      name: 'chegando.txt',
      size: 5,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: payer },
    })

    await storageFiles().updateOne(
      { _id: file._id },
      { $set: { state: 'uploading', trashedAt: new Date() } },
    )
    const trashed = (await storageFiles().findOne({ _id: file._id }))!

    await expect(deleteForever(deps().context, trashed)).rejects.toMatchObject({ status: 409 })
    await removeTrashed(file._id, new Date())
    expect(await storageFiles().countDocuments({ _id: file._id })).toBe(1)
  })

  test('bytes the clean-up still has to confirm gone are not purged from the trash', async () => {
    const payer = `descartando-${crypto.randomUUID()}`
    const key = { teamId: TEAM, kind: 'group' as const, ref: `descartando-${crypto.randomUUID()}` }
    const space = await ensureSpace({ ...key, payerUserId: payer })
    const file = await createPendingFile(deps().context, space, {
      folder: 'gerados',
      name: 'descartando.txt',
      size: 5,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: payer },
    })

    await storageFiles().updateOne(
      { _id: file._id },
      { $set: { state: 'discarding', trashedAt: new Date() } },
    )
    const trashed = (await storageFiles().findOne({ _id: file._id }))!

    await expect(deleteForever(deps().context, trashed)).rejects.toMatchObject({ status: 409 })
    await expect(restoreFile(deps().context, trashed)).rejects.toMatchObject({ status: 409 })
    await removeTrashed(file._id, new Date())
    expect(await storageFiles().findOne({ _id: file._id })).toMatchObject({
      state: 'discarding',
      trashedAt: expect.any(Date),
    })
    await storageFiles().deleteOne({ _id: file._id })
  })

  test('a file in the trash takes no upload, so none lands after its purge', async () => {
    const payer = `lixeira-${crypto.randomUUID()}`
    const key = { teamId: TEAM, kind: 'group' as const, ref: `lixeira-${crypto.randomUUID()}` }
    const space = await ensureSpace({ ...key, payerUserId: payer })
    const file = await createPendingFile(deps().context, space, {
      folder: 'gerados',
      name: 'lixeira.txt',
      size: 5,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: payer },
    })

    await storageFiles().updateOne({ _id: file._id }, { $set: { trashedAt: new Date() } })
    await expect(
      receiveFile(deps().context, file._id, new Blob(['tarde']).stream()),
    ).rejects.toMatchObject({ status: 409 })
    expect((await storageFiles().findOne({ _id: file._id }))?.state).toBe('pending')
  })

  test('bytes that land after their upload was dropped and will not go leave a record to retry', async () => {
    const [space] = await storageSpaces().find({ teamId: TEAM }).toArray()
    const disk = new LocalDiskProvider(root)
    let open = () => {}
    let entered = () => {}
    let landed = false
    const gate = new Promise<void>((resolve) => {
      open = resolve
    })
    const writing = new Promise<void>((resolve) => {
      entered = resolve
    })
    const slow = Object.assign(Object.create(disk) as LocalDiskProvider, {
      write: async (...args: Parameters<LocalDiskProvider['write']>) => {
        entered()
        await gate
        // A server that already took the whole body stores it late, past the writer's own checks.
        const written = await disk.write(args[0], new Blob(['tardio']).stream(), args[2])

        landed = true

        return written
      },
      remove: async (key: string) => {
        if (landed) throw new Error('bucket down')
        await disk.remove(key)
      },
    })
    const ctx = { ...deps().context, provider: slow }
    const file = await createPendingFile(ctx, space!, {
      folder: 'gerados',
      name: 'tardio.txt',
      size: 6,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
    })
    const upload = receiveFile(ctx, file._id, new Blob(['tardio']).stream())

    await writing
    await dropStaleUploads({ ...ctx, now: () => new Date(Date.now() + 2 * 3_600_000) })
    open()
    await expect(upload).rejects.toMatchObject({ status: 409 })
    const left = await storageFiles().findOne({ objectKey: file.objectKey })

    expect(left?.state).toBe('discarding')
    const pastWriter = { ...deps().context, now: () => new Date(Date.now() + 8 * 3_600_000) }

    expect(await dropStaleUploads(pastWriter)).toBeGreaterThanOrEqual(1)
    expect(await disk.read(file.objectKey)).toBeNull()
    expect(await storageFiles().findOne({ objectKey: file.objectKey })).toBeNull()
  })

  test('an upload whose writer still runs is not dropped, however long it takes', async () => {
    const space = await ensureSpace({
      teamId: TEAM,
      kind: 'group',
      ref: `demorado-${crypto.randomUUID()}`,
      payerUserId: OWNER,
    })
    const disk = new LocalDiskProvider(root)
    let open = () => {}
    let entered = () => {}
    const gate = new Promise<void>((resolve) => {
      open = resolve
    })
    const writing = new Promise<void>((resolve) => {
      entered = resolve
    })
    const slow = Object.assign(Object.create(disk) as LocalDiskProvider, {
      write: async (...args: Parameters<LocalDiskProvider['write']>) => {
        entered()
        await gate

        return disk.write(...args)
      },
    })
    let clock = Date.now()
    const ctx = { ...deps().context, provider: slow, now: () => new Date(clock), uploadBeatMs: 10 }
    const file = await createPendingFile(ctx, space!, {
      folder: 'gerados',
      name: 'demorado.txt',
      size: 8,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
    })
    const upload = receiveFile(ctx, file._id, new Blob(['demorado']).stream())

    await writing
    clock += 2 * 3_600_000
    await Bun.sleep(60)
    await dropStaleUploads(ctx)
    expect((await storageFiles().findOne({ _id: file._id }))?.state).toBe('uploading')
    open()
    expect((await upload).state).toBe('ready')
  })

  test('an upload that can no longer say it is alive stops before its bytes are published', async () => {
    const space = await ensureSpace({
      teamId: TEAM,
      kind: 'group',
      ref: `perdido-${crypto.randomUUID()}`,
      payerUserId: OWNER,
    })
    const file = await createPendingFile(deps().context, space!, {
      folder: 'gerados',
      name: 'perdido.txt',
      size: 8,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
    })
    let send = (_: Uint8Array) => {}
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        send = (chunk) => controller.enqueue(chunk)
      },
    })
    const failed = receiveFile({ ...deps().context, uploadBeatMs: 10 }, file._id, body).then(
      () => null,
      (error: unknown) => error,
    )

    send(new TextEncoder().encode('perd'))
    await Bun.sleep(30)
    // The clean-up took the record while this writer could not reach it.
    await storageFiles().updateOne({ _id: file._id }, { $set: { state: 'discarding' } })
    await Bun.sleep(60)
    expect(await failed).toBeInstanceOf(Error)
    expect(await new LocalDiskProvider(root).read(file.objectKey)).toBeNull()
    await storageFiles().deleteOne({ _id: file._id })
  })

  test('a short body whose partial the disk will not let go keeps the record and the receipt', async () => {
    const [space] = await storageSpaces().find({ teamId: TEAM }).toArray()
    const file = await createPendingFile(deps().context, space!, {
      folder: 'gerados',
      name: 'curto.txt',
      size: 10,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
    })
    const folder = join(root, ...file.objectKey.split('/').slice(0, -1))
    const partial = join(folder, `.${file.objectKey.split('/').at(-1)}.partial`)
    let sent = false
    // Short of its size, and the disk stops letting anything in its folder go once it is open.
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (sent) {
          while ((await stat(partial).catch(() => null))?.size !== 5) await Bun.sleep(5)
          await chmod(folder, 0o500)

          return controller.close()
        }
        sent = true
        controller.enqueue(new TextEncoder().encode('curto'))
      },
    })

    try {
      await expect(receiveFile(deps().context, file._id, body)).rejects.not.toMatchObject({
        code: 'storage_size_mismatch',
      })
      expect(await readFile(partial, 'utf8')).toBe('curto')
    } finally {
      await chmod(folder, 0o700)
    }
    // Its bytes still have a name, so the record stays and is removed by the clean-up, not dropped.
    expect((await storageFiles().findOne({ _id: file._id }))?.state).toBe('discarding')
    await storageFiles().updateOne(
      { _id: file._id },
      { $set: { updatedAt: new Date(Date.now() - 2 * 3_600_000) } },
    )
    await dropStaleUploads(deps().context)
    expect((await storageFiles().findOne({ _id: file._id }))?.state).toBe('discarding')
    expect((await stat(partial).catch(() => null))?.isFile()).toBeFalsy()
    await storageFiles().deleteOne({ _id: file._id })
  })

  test('a write that failed once its bytes went out waits for the clean-up to remove them', async () => {
    const space = await ensureSpace({
      teamId: TEAM,
      kind: 'group',
      ref: `incerto-${crypto.randomUUID()}`,
      payerUserId: OWNER,
    })
    const disk = new LocalDiskProvider(root)
    const failing = Object.assign(Object.create(disk) as LocalDiskProvider, {
      write: () => Promise.reject(new Error('connection reset')),
    })
    const ctx = { ...deps().context, provider: failing }
    const file = await createPendingFile(ctx, space, {
      folder: 'gerados',
      name: 'incerto.txt',
      size: 5,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
    })

    await expect(receiveFile(ctx, file._id, new Blob(['tarde']).stream())).rejects.toThrow()
    expect((await storageFiles().findOne({ _id: file._id }))?.state).toBe('discarding')
    // Nothing that only drops pending uploads takes it before its bytes are confirmed gone.
    await discardUpload(file, { state: 'pending' })
    expect(await storageFiles().countDocuments({ _id: file._id })).toBe(1)
    await storageFiles().deleteOne({ _id: file._id })
  })

  test('a copy that fails or finds no room keeps no room held and stops no other batch', async () => {
    const held = async () => (await storageUsage().findOne({ _id: OWNER }))?.reserved ?? 0
    const before = await held()
    const failing = await batch(BOT, 'upload', { 'falha.txt': 'f' })

    objects.delete(`transfers/${TEAM}/${failing._id.toHexString()}/falha.txt`)
    await sweepTransfers(transferDeps())
    expect(await held()).toBe(before)
    const full = await batch(BOT, 'upload', { 'cheio.txt': 'c' })
    const result = await sweepTransfers(transferDeps(0))

    expect(result.retry).toBeGreaterThan(0)
    expect(await copies(full)).toHaveLength(0)
    expect(await held()).toBe(before)
  })

  test('a late upload cannot finish once claimed, and one stuck file holds back no other', async () => {
    const [space] = await storageSpaces().find({ teamId: TEAM }).toArray()
    const old = new Date(Date.now() - 2 * 3_600_000)
    // Made long enough ago that no writer of theirs can still publish.
    const made = new Date(Date.now() - 7 * 3_600_000)
    const stale = (id: string, state: 'pending' | 'uploading') => ({
      _id: id,
      spaceId: space?._id ?? '',
      teamId: TEAM,
      folder: 'gerados',
      name: `${id}.txt`,
      size: 1,
      contentType: 'text/plain',
      origin: { kind: 'upload' as const },
      createdBy: { userId: OWNER },
      location: { provider: 'local' as const },
      objectKey: `mexerica/v1/t/bot/s/${id}`,
      state,
      ...(state === 'uploading' ? { guarded: true as const } : {}),
      createdAt: made,
      updatedAt: old,
    })
    const late = `late-${crypto.randomUUID()}`
    const stuck = `stuck-${crypto.randomUUID()}`
    const disk = new LocalDiskProvider(root)
    let finished: unknown = 'not tried'

    await storageFiles().insertMany([stale(stuck, 'pending'), stale(late, 'uploading')])
    const racing = async (key: string, removal: (key: string) => Promise<void>) => {
      if (key.endsWith(stuck)) throw new Error('bucket down')
      finished = await finishUpload(late, 'abc', new Date())
      await removal(key)
    }
    const provider = Object.assign(Object.create(disk) as LocalDiskProvider, {
      remove: (key: string) => racing(key, (k) => disk.remove(k)),
      removeFenced: (key: string) => racing(key, (k) => disk.removeFenced(k)),
    })

    expect(await dropStaleUploads({ ...deps().context, provider })).toBe(1)
    expect(finished).toBeNull()
    expect(await storageFiles().findOne({ _id: late })).toBeNull()
    expect((await storageFiles().findOne({ _id: stuck }))?.state).toBe('discarding')
    await storageFiles().deleteOne({ _id: stuck })
  })

  test('bytes that land after their upload was dropped do not stay behind', async () => {
    const [space] = await storageSpaces().find({ teamId: TEAM }).toArray()
    const disk = new LocalDiskProvider(root)
    let open = () => {}
    let entered = () => {}
    const gate = new Promise<void>((resolve) => {
      open = resolve
    })
    const writing = new Promise<void>((resolve) => {
      entered = resolve
    })
    const slow = Object.assign(Object.create(disk) as LocalDiskProvider, {
      write: async (...args: Parameters<LocalDiskProvider['write']>) => {
        entered()
        await gate

        // A server that already took the whole body stores it late, past the writer's own checks.
        return await disk.write(args[0], new Blob(['lento']).stream(), args[2])
      },
    })
    const ctx = { ...deps().context, provider: slow }
    const file = await createPendingFile(ctx, space!, {
      folder: 'gerados',
      name: 'lento.txt',
      size: 5,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
    })
    const upload = receiveFile(ctx, file._id, new Blob(['lento']).stream())

    await writing
    await dropStaleUploads({ ...ctx, now: () => new Date(Date.now() + 2 * 3_600_000) })
    open()
    await expect(upload).rejects.toMatchObject({ status: 409 })
    expect(await disk.read(file.objectKey)).toBeNull()
    // The record, and the receipt with it, waits for a last removal past the writer's deadline.
    expect((await storageFiles().findOne({ _id: file._id }))?.state).toBe('discarding')
    await dropStaleUploads({ ...ctx, now: () => new Date(Date.now() + 8 * 3_600_000) })
    expect(await storageFiles().findOne({ _id: file._id })).toBeNull()
  })

  test('a writer that publishes late and dies leaves nothing once the receipt is given', async () => {
    const [space] = await storageSpaces().find({ teamId: TEAM }).toArray()
    const disk = new LocalDiskProvider(root)
    const file = await createPendingFile(deps().context, space!, {
      folder: 'gerados',
      name: 'morto.txt',
      size: 5,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
    })
    const at = (hours: number) => ({
      ...deps().context,
      now: () => new Date(file.createdAt.getTime() + hours * 3_600_000),
    })

    // Its writer took the upload and then stopped beating, as a paused process does.
    await storageFiles().updateOne(
      { _id: file._id },
      { $set: { state: 'uploading', guarded: true } },
    )
    await dropStaleUploads(at(2))
    expect((await storageFiles().findOne({ _id: file._id }))?.state).toBe('discarding')
    // It wakes, publishes after the clean-up removed its bytes, and dies.
    await disk.write(file.objectKey, new Blob(['morto']).stream(), 5)
    await dropStaleUploads(at(4))
    expect((await storageFiles().findOne({ _id: file._id }))?.state).toBe('discarding')
    await disk.write(file.objectKey, new Blob(['morto']).stream(), 5)
    // Past the writer's deadline, the last removal takes the bytes and only then the record.
    await dropStaleUploads(at(7))
    expect(await disk.read(file.objectKey)).toBeNull()
    expect(await storageFiles().findOne({ _id: file._id })).toBeNull()
  })

  test('a disk write scheduled before the last removal and landing after it, by a writer that dies, does not stay', async () => {
    const [space] = await storageSpaces().find({ teamId: TEAM }).toArray()
    const file = await createPendingFile(deps().context, space!, {
      folder: 'gerados',
      name: 'agendado.txt',
      size: 5,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
    })
    const at = (hours: number) => ({
      ...deps().context,
      now: () => new Date(file.createdAt.getTime() + hours * 3_600_000),
    })
    const target = join(root, ...file.objectKey.split('/'))
    const folder = join(target, '..')
    const partial = join(folder, `.${file.objectKey.split('/').at(-1)}.partial`)
    const opened = (path: string) =>
      new Promise<WriteStream>((resolve, reject) => {
        const stream = createWriteStream(path, { flags: 'w' })

        stream.once('open', () => resolve(stream)).once('error', reject)
      })
    // Bytes left under the file's name or its partial's, whatever the writer did.
    const named = async () => {
      const bytes: string[] = []

      for (const path of [target, partial])
        if ((await stat(path).catch(() => null))?.isFile()) bytes.push(await readFile(path, 'utf8'))

      return bytes
    }

    // Its writer took the upload, opened its partial and wrote, then stopped as a paused process does.
    await storageFiles().updateOne(
      { _id: file._id },
      { $set: { state: 'uploading', guarded: true } },
    )
    await mkdir(folder, { recursive: true })
    const early = await opened(partial)

    await new Promise((done) => early.write('mei', done))
    for (const hours of [2, 5]) {
      await dropStaleUploads(at(hours))
      // The record, and with it the receipt, stays while the writer can still put bytes there.
      expect((await storageFiles().findOne({ _id: file._id }))?.state).toBe('discarding')
    }
    // Past its deadline, the last removal shuts the writer's disk out, and only then the record goes.
    await dropStaleUploads(at(7))
    expect(await storageFiles().findOne({ _id: file._id })).toBeNull()
    // The write it had scheduled lands, it publishes, a second open lands, and the writer dies.
    await new Promise((done) => early.write('o', done))
    await rename(partial, target).catch(() => {})
    await expect(opened(partial)).rejects.toThrow()
    early.destroy()
    expect(await new LocalDiskProvider(root).read(file.objectKey)).toBeNull()
    expect(await named()).toEqual([])
    expect(
      await dropAbandonedPartials({
        ...deps().context,
        now: () => new Date(Date.now() + 8 * 3_600_000),
      }),
    ).toBe(0)
  })

  test('a server that got the whole body and may still store it keeps the record and the receipt', async () => {
    const [space] = await storageSpaces().find({ teamId: TEAM }).toArray()
    const disk = new LocalDiskProvider(root)
    // A bucket that reads the whole body, as a server that took it all, and never answers: its
    // writer dies.
    const swallowed: BotStorageProvider = {
      kind: 's3',
      write: async (_key: string, body: ReadableStream<Uint8Array>) => {
        await new Response(body).arrayBuffer()

        return new Promise(() => {})
      },
      read: (key) => disk.read(key),
      remove: (key) => disk.remove(key),
    }
    const file = await createPendingFile(deps().context, space!, {
      folder: 'gerados',
      name: 'engolido.txt',
      size: 8,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
    })
    const at = (hours: number) => ({
      ...deps().context,
      provider: swallowed,
      now: () => new Date(file.createdAt.getTime() + hours * 3_600_000),
    })

    void receiveFile(
      { ...deps().context, provider: swallowed },
      file._id,
      new Blob(['engolido']).stream(),
    )
    await Bun.sleep(50)
    expect(await storageFiles().findOne({ _id: file._id })).toMatchObject({ sending: true })
    await storageFiles().updateOne({ _id: file._id }, { $set: { updatedAt: file.createdAt } })
    for (const hours of [2, 7, 30]) {
      await dropStaleUploads(at(hours))
      expect((await storageFiles().findOne({ _id: file._id }))?.state).toBe('discarding')
    }
    // The server stores it at last: the next pass still takes the bytes, and the record stays.
    await disk.write(file.objectKey, new Blob(['engolido']).stream(), 8)
    await dropStaleUploads(at(32))
    expect(await disk.read(file.objectKey)).toBeNull()
    expect((await storageFiles().findOne({ _id: file._id }))?.state).toBe('discarding')
    await storageFiles().deleteOne({ _id: file._id })
  })

  test('on the server’s own disk, a writer that died after sending its last bytes holds the receipt only until its deadline', async () => {
    const [space] = await storageSpaces().find({ teamId: TEAM }).toArray()
    const disk = new LocalDiskProvider(root)
    const file = await createPendingFile(deps().context, space!, {
      folder: 'gerados',
      name: 'enviado.txt',
      size: 7,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
    })
    const at = (hours: number) => ({
      ...deps().context,
      now: () => new Date(file.createdAt.getTime() + hours * 3_600_000),
    })

    await storageFiles().updateOne(
      { _id: file._id },
      { $set: { state: 'uploading', guarded: true, sending: true } },
    )
    await disk.write(file.objectKey, new Blob(['enviado']).stream(), 7)
    await dropStaleUploads(at(2))
    expect((await storageFiles().findOne({ _id: file._id }))?.state).toBe('discarding')
    await dropStaleUploads(at(7))
    expect(await disk.read(file.objectKey)).toBeNull()
    expect(await storageFiles().findOne({ _id: file._id })).toBeNull()
    await expect(disk.write(file.objectKey, new Blob(['enviado']).stream(), 7)).rejects.toThrow()
    expect(await disk.read(file.objectKey)).toBeNull()
  })

  test('an upload whose bytes were seen stored waits only for their removal, however its record failed', async () => {
    const [space] = await storageSpaces().find({ teamId: TEAM }).toArray()
    const steps = ['before', 'sent', 'stored'] as const
    const files = await Promise.all(
      steps.map((step) =>
        createPendingFile(deps().context, space!, {
          folder: 'gerados',
          name: `${step}.txt`,
          size: 1,
          contentType: 'text/plain',
          origin: { kind: 'upload' },
          createdBy: { userId: OWNER },
        }),
      ),
    )
    const ids = files.map((file) => file._id)

    await storageFiles().updateMany(
      { _id: { $in: ids } },
      { $set: { state: 'uploading', guarded: true, sending: true } },
    )
    for (const [index, step] of steps.entries()) await failUpload(ids[index]!, new Date(), step)
    const after = await Promise.all(ids.map((id) => storageFiles().findOne({ _id: id })))

    expect(after.map((file) => [file?.state, file?.sending])).toEqual([
      ['pending', undefined],
      ['discarding', true],
      ['discarding', undefined],
    ])
    // One the clean-up took first is known as well once its writer saw the outcome; a ready one is untouched.
    await storageFiles().updateOne({ _id: ids[2] }, { $set: { sending: true } })
    await failUpload(ids[2]!, new Date(), 'before')
    expect(await storageFiles().findOne({ _id: ids[2] })).toMatchObject({ state: 'discarding' })
    expect((await storageFiles().findOne({ _id: ids[2] }))?.sending).toBeUndefined()
    await storageFiles().updateOne({ _id: ids[1] }, { $set: { sending: true } })
    await storageFiles().updateOne({ _id: ids[0] }, { $set: { state: 'ready', sending: true } })
    await failUpload(ids[1]!, new Date(), 'stored')
    await failUpload(ids[0]!, new Date(), 'stored')
    expect((await storageFiles().findOne({ _id: ids[1] }))?.sending).toBeUndefined()
    expect(await storageFiles().findOne({ _id: ids[0] })).toMatchObject({
      state: 'ready',
      sending: true,
    })
    await storageFiles().deleteMany({ _id: { $in: ids } })
  })

  test('an attempt that failed before sending never touches the next attempt’s mark', async () => {
    const [space] = await storageSpaces().find({ teamId: TEAM }).toArray()
    const file = await createPendingFile(deps().context, space!, {
      folder: 'gerados',
      name: 'duas-vezes.txt',
      size: 1,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
    })

    // The first attempt sends nothing and gives the upload back in one write.
    await storageFiles().updateOne(
      { _id: file._id },
      { $set: { state: 'uploading', guarded: true, sending: true } },
    )
    await failUpload(file._id, new Date(), 'before')
    expect(await storageFiles().findOne({ _id: file._id })).toMatchObject({ state: 'pending' })
    // The next one takes it, lets its last bytes go and loses the answer.
    await storageFiles().updateOne(
      { _id: file._id, state: 'pending' },
      { $set: { state: 'uploading', sending: true } },
    )
    await failUpload(file._id, new Date(), 'sent')
    expect(await storageFiles().findOne({ _id: file._id })).toMatchObject({
      state: 'discarding',
      sending: true,
    })
    await storageFiles().deleteOne({ _id: file._id })
  })

  test('bytes that landed on a disk the clean-up already fenced leave no record behind', async () => {
    const [space] = await storageSpaces().find({ teamId: TEAM }).toArray()
    const disk = new LocalDiskProvider(root)
    const file = await createPendingFile(deps().context, space!, {
      folder: 'gerados',
      name: 'cercado.txt',
      size: 7,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
    })

    // The writer published, then the clean-up fenced the file and let its record go.
    await disk.write(file.objectKey, new Blob(['cercado']).stream(), 7)
    await disk.removeFenced(file.objectKey)
    await storageFiles().deleteOne({ _id: file._id })
    await dropLateBytes(disk, file)
    expect(await storageFiles().countDocuments({ objectKey: file.objectKey })).toBe(0)
    expect(await disk.read(file.objectKey)).toBeNull()
  })

  test('an upload whose writer predates the mark is of unknown outcome and holds the receipt', async () => {
    const [space] = await storageSpaces().find({ teamId: TEAM }).toArray()
    const disk = new LocalDiskProvider(root)
    const file = await createPendingFile(deps().context, space!, {
      folder: 'gerados',
      name: 'antigo.txt',
      size: 6,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
    })
    const at = (hours: number) => ({
      ...deps().context,
      now: () => new Date(file.createdAt.getTime() + hours * 3_600_000),
    })

    // Claimed by a writer from before the mark: it could not say whether its last bytes went.
    await storageFiles().updateOne({ _id: file._id }, { $set: { state: 'uploading' } })
    for (const hours of [2, 7, 30]) {
      await dropStaleUploads(at(hours))
      expect((await storageFiles().findOne({ _id: file._id }))?.state).toBe('discarding')
    }
    await disk.write(file.objectKey, new Blob(['antigo']).stream(), 6)
    await dropStaleUploads(at(32))
    expect(await disk.read(file.objectKey)).toBeNull()
    expect(await storageFiles().countDocuments({ _id: file._id })).toBe(1)
    await storageFiles().deleteOne({ _id: file._id })
  })

  test('a writer past its deadline publishes nothing, even when its process wakes late', async () => {
    const [space] = await storageSpaces().find({ teamId: TEAM }).toArray()
    const disk = new LocalDiskProvider(root)
    const file = await createPendingFile(deps().context, space!, {
      folder: 'gerados',
      name: 'acordou.txt',
      size: 7,
      contentType: 'text/plain',
      origin: { kind: 'upload' },
      createdBy: { userId: OWNER },
    })
    let clock = file.createdAt.getTime()
    const ctx = { ...deps().context, provider: disk, now: () => new Date(clock) }
    let send = (_: string) => {}
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        send = (text) => {
          controller.enqueue(new TextEncoder().encode(text))
          if (text.endsWith('u')) controller.close()
        }
      },
    })
    const upload = receiveFile(ctx, file._id, body).then(
      () => null,
      (error: unknown) => error,
    )

    send('acor')
    await Bun.sleep(30)
    // The process sleeps past the deadline, with no beat in between, then sends the rest.
    clock += 6 * 3_600_000 + 1
    send('dou')
    expect(await upload).toBeInstanceOf(Error)
    expect(await disk.read(file.objectKey)).toBeNull()
    await storageFiles().deleteOne({ _id: file._id })
  })
})
