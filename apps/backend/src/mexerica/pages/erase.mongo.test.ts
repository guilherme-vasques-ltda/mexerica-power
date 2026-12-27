import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { botSpace, createPendingFile, receiveFile } from '../bot-storage/files'
import { LocalDiskProvider } from '../bot-storage/providers/local'
import { storageFiles, storageSpaces, storageUsage } from '../bot-storage/store'
import { deleteForever, trashFile } from '../bot-storage/trash'
import { handPrototype } from '../prototypes/hand'
import { savePrototype } from '../prototypes/save'
import { prototypes } from '../prototypes/store'

import { deletePage } from './delete'
import { eraseAccountPages, eraseTeamPages } from './erase'
import { markAccountPages } from './erase-account-drive'

import type { Prototype } from '../prototypes/store'

const run = crypto.randomUUID().slice(0, 8)
const [ANA, BIA] = [`ana-${run}`, `bia-${run}`]
const [TEAM, OTHER] = [`team-${run}`, `other-${run}`]
let online: { id: string; owner: string; source: string; expiresAt?: number }[] = []
let down = false
let purges = false
let removals: string[] = []

const gateway = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(request) {
    const body = (await request.json()) as {
      owner: string
      offset: number
      id: string
      action: string
    }

    if (down) return Response.json({ error: 'failed' }, { status: 503 })
    if (request.url.endsWith('/list'))
      return Response.json({
        result: {
          stats: { used: 1, limit: 10, purges },
          pages: online
            .filter((page) => page.owner === body.owner)
            .slice(body.offset, body.offset + 50)
            .map((page) => ({ version: 1, expiresAt: 1, ...page })),
        },
      })
    online = online.filter((page) => page.id !== body.id || page.owner !== body.owner)
    removals.push(body.action)

    return Response.json({ result: { id: body.id } })
  },
})
const settings = { url: `http://127.0.0.1:${String(gateway.port)}`, key: 'k' }
const line = (userId: string, teamId: string, published: boolean): Prototype => {
  const _id = crypto.randomUUID()
  const at = new Date()

  if (published) online.push({ id: `page-${_id}`, owner: userId, source: _id })

  return {
    _id,
    teamId,
    userId,
    botId: `bot-${_id}`,
    artifactId: 'painel',
    title: 'Painel',
    folder: 'artifacts/Painel',
    last: 1,
    versions: [],
    ...(published ? { online: { pageId: `page-${_id}`, pageVersion: 1, version: 1 } } : {}),
    createdAt: at,
    updatedAt: at,
  }
}
const left = async () =>
  (
    await prototypes()
      .find({ userId: { $in: [ANA, BIA] } })
      .toArray()
  ).map((row) => row.userId)

describe.skipIf(!process.env.TEST_MONGODB_URI)('published pages and erasure', () => {
  beforeAll(connectDb)
  beforeEach(async () => {
    online = []
    down = false
    purges = false
    removals = []
    await prototypes().deleteMany({ userId: { $in: [ANA, BIA] } })
    await prototypes().insertMany([
      line(ANA, TEAM, true),
      line(ANA, OTHER, true),
      line(BIA, TEAM, true),
      line(BIA, TEAM, false),
    ])
  })
  afterAll(async () => {
    await prototypes().deleteMany({ userId: { $in: [ANA, BIA] } })
    await closeDb()
    await gateway.stop(true)
  })

  test('an erased account has nothing online, even a page whose Bot is gone', async () => {
    for (let n = 0; n < 60; n++) online.push({ id: `gone-${String(n)}`, owner: ANA, source: 'x' })
    await eraseAccountPages(ANA, settings)

    expect(online.map((page) => page.owner)).toEqual([BIA])
    expect(await left()).toEqual([BIA, BIA])
  })

  test('an erased team takes down only the pages made in it', async () => {
    await eraseTeamPages(TEAM.toUpperCase(), settings)

    expect(online.map((page) => page.owner)).toEqual([ANA])
    expect(await left()).toEqual([ANA])
  })

  test('while a page cannot be taken down, the erasure fails and keeps what it needs', async () => {
    down = true
    await expect(eraseAccountPages(ANA, settings)).rejects.toThrow()
    await expect(eraseTeamPages(TEAM, settings)).rejects.toThrow()
    await expect(eraseAccountPages(ANA, null)).rejects.toThrow('may still be online')
    expect(await left()).toHaveLength(4)
    expect(online).toHaveLength(3)
  })

  test('a server that never published erases as before', async () => {
    await prototypes().updateMany({ userId: BIA }, { $unset: { online: '' } })
    await eraseAccountPages(BIA, null)

    expect(await left()).toEqual([ANA, ANA])
  })

  test('account erasure resumes after a failed file removal, without crossing Bot spaces', async () => {
    const root = await mkdtemp(join(tmpdir(), 'erase-account-pages-'))
    const provider = new LocalDiskProvider(root)
    const storage = { provider, maxFileBytes: 2000, trashDays: 30 }
    const original = { teamId: TEAM, userId: ANA, sessionId: 'account-original' }
    const successor = { ...original, sessionId: 'account-successor' }
    const save = (bot: typeof original, artifactId: string) =>
      savePrototype(storage, bot, {
        artifactId,
        title: artifactId,
        content: `<p>${artifactId}</p>`,
      })

    try {
      await prototypes().deleteMany({ userId: { $in: [ANA, BIA] } })
      purges = true
      online = []
      const expired = await save(original, 'expired')
      const copy = await handPrototype(storage, original, successor, 'expired')
      const active = await save(successor, 'active')
      const same = await save({ ...original, userId: BIA, sessionId: 'account-control' }, 'expired')
      const other = await save(
        { ...original, teamId: OTHER, userId: BIA, sessionId: 'account-other-team' },
        'active',
      )

      for (const page of await prototypes()
        .find({ userId: { $in: [ANA, BIA] } })
        .toArray())
        online.push({
          id: `page-${page._id}`,
          owner: page.userId,
          source: page._id,
          expiresAt: page.artifactId === 'expired' ? 1 : 4_000_000_000,
        })

      const eraseIds = [expired.fileId, copy.fileId, active.fileId]
      const keepIds = [same.fileId, other.fileId]
      const files = await storageFiles()
        .find({ _id: { $in: [...eraseIds, ...keepIds] } })
        .toArray()
      const owned = files.filter(({ _id }) => eraseIds.includes(_id))
      const spaceIds = [...new Set(owned.map(({ spaceId }) => spaceId))]
      const page = online.find(({ owner, expiresAt }) => owner === ANA && expiresAt === 1)!
      const deleteOne = () => deletePage(settings, ANA, page.id, 1, () => storage)

      const remove = provider.remove.bind(provider)
      let attempts = 0

      provider.remove = async (key) => {
        if (++attempts === 2) throw new Error('fixture removal failed')
        await remove(key)
      }
      await markAccountPages(ANA)
      await expect(deleteOne()).rejects.toMatchObject({ code: 'pages_conflict' })
      expect(attempts).toBe(0)
      expect(removals).toEqual([])

      await expect(eraseAccountPages(ANA, settings, () => storage)).rejects.toThrow(
        'fixture removal failed',
      )
      expect(online.map(({ owner }) => owner)).toEqual([BIA, BIA])
      expect(removals).toEqual(['purge', 'purge'])
      expect(await storageFiles().countDocuments({ _id: { $in: eraseIds } })).toBe(2)
      const pending = await prototypes().find({ userId: ANA }).toArray()

      expect(pending).toHaveLength(2)
      expect(pending.every((page) => page.erasingAccountSpaces !== undefined)).toBe(true)
      expect(pending.some((page) => page.erasingAccountSpaces?.length)).toBe(true)
      expect(await deleteOne()).toEqual({ id: page.id })
      expect(attempts).toBe(2)
      expect(removals).toEqual(['purge', 'purge'])

      provider.remove = remove
      const unrelated = await createPendingFile(storage, await botSpace(successor), {
        folder: 'artifacts',
        name: 'unlinked.txt',
        size: 5,
        contentType: 'text/plain',
        origin: { kind: 'agent' },
        createdBy: { botSessionId: successor.sessionId },
      })
      const kept = await receiveFile(storage, unrelated._id, new Blob(['other']).stream())

      await expect(eraseAccountPages(ANA, settings, () => storage)).rejects.toThrow(
        'A linked Bot space still holds files',
      )
      expect(await provider.read(kept.objectKey)).not.toBeNull()
      expect(await storageFiles().countDocuments({ _id: { $in: eraseIds } })).toBe(0)
      await deleteForever(storage, await trashFile(storage, kept))
      await eraseAccountPages(ANA, settings, () => storage)
      await eraseAccountPages(ANA, settings, () => storage)
      expect(removals).toEqual(['purge', 'purge'])
      expect(await left()).toEqual([BIA, BIA])
      expect(await storageSpaces().countDocuments({ _id: { $in: spaceIds } })).toBe(0)
      expect(await storageFiles().countDocuments({ _id: { $in: eraseIds } })).toBe(0)
      expect(await storageFiles().countDocuments({ _id: { $in: keepIds } })).toBe(2)
      for (const file of files)
        expect(Boolean(await provider.read(file.objectKey))).toBe(keepIds.includes(file._id))
    } finally {
      const teams = { teamId: { $in: [TEAM, OTHER] } }

      await storageFiles().deleteMany(teams)
      await storageSpaces().deleteMany(teams)
      await storageUsage().deleteMany({ _id: { $in: [ANA, BIA] } })
      await rm(root, { recursive: true, force: true })
    }
  })
})
