import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { LocalDiskProvider } from '../bot-storage/providers/local'
import { storageFiles, storageSpaces, storageUsage } from '../bot-storage/store'
import { handPrototype } from '../prototypes/hand'
import { savePrototype } from '../prototypes/save'
import { prototypes } from '../prototypes/store'

import { deletePage } from './delete'
import { publicationsOf } from './publish'

import type { BotStorageContext } from '../bot-storage/files'
import type { PublishedPage } from './gateway'

const run = crypto.randomUUID()
const owner = `person-${run}`
const teamId = `team-${run}`
const otherTeam = `other-${run}`
const bot = { teamId, userId: owner, sessionId: 'bot-a' }
const next = { ...bot, sessionId: 'bot-b' }
let root = ''
let storage: BotStorageContext
let published: PublishedPage[] = []
let calls = 0
let down = false

const gateway = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(request) {
    const body = (await request.json()) as { owner: string; id: string; action: string }

    if (body.owner !== owner) return Response.json({ error: 'failed' }, { status: 503 })
    if (request.url.endsWith('/list'))
      return Response.json({
        result: { stats: { used: 1, limit: 10, purges: true }, pages: published },
      })
    if (body.action !== 'purge') return Response.json({ error: 'invalid' }, { status: 409 })
    if (down) return Response.json({ error: 'failed' }, { status: 503 })
    calls++
    published = published.filter(({ id }) => id !== body.id)

    return Response.json({ result: { id: body.id } })
  },
})
const settings = { url: `http://127.0.0.1:${String(gateway.port)}`, key: 'synthetic' }
const file = (artifactId: string, n: number) => ({
  artifactId,
  title: artifactId,
  content: `<p>${String(n)}</p>`,
})
const publishLine = async (artifactId: string) => {
  const line = await prototypes().findOne({ userId: owner, artifactId })
  const page: PublishedPage = {
    id: crypto.randomUUID(),
    source: line!._id,
    title: artifactId,
    slug: artifactId,
    bytes: 10,
    visibility: 'link',
    version: 1,
    updated: 1,
    expiresAt: 2,
  }

  published = [page]

  return page
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('permanent deletion of a page', () => {
  beforeAll(async () => {
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'page-delete-'))
    storage = { provider: new LocalDiskProvider(root), maxFileBytes: 2000, trashDays: 30 }
  })
  afterAll(async () => {
    const teams = { teamId: { $in: [teamId, otherTeam] } }

    await prototypes().deleteMany(teams)
    await storageFiles().deleteMany(teams)
    await storageSpaces().deleteMany(teams)
    await storageUsage().deleteOne({ _id: owner })
    await closeDb()
    await rm(root, { recursive: true, force: true })
    await gateway.stop(true)
  })

  test('removes linked versions from both Bots, not another page, Bot or team; retry is a no-op', async () => {
    const first = await savePrototype(storage, bot, file('purge', 1))
    const second = await savePrototype(storage, bot, file('purge', 2))
    const otherPage = await savePrototype(storage, bot, file('leave-a', 1))
    const otherBot = await savePrototype(storage, next, file('leave-b', 1))
    const unrelated = await savePrototype(
      storage,
      { ...bot, teamId: otherTeam },
      file('purge-other', 1),
    )
    const page = await publishLine('purge')
    const copy = await handPrototype(storage, bot, next, 'purge')
    const third = await savePrototype(storage, next, file(copy.artifactId, 3))
    const ids = [first.fileId, second.fileId, copy.fileId, third.fileId]
    const before = await storageFiles()
      .find({ _id: { $in: ids } })
      .toArray()

    await deletePage(settings, owner, page.id, 1, () => storage)
    const count = calls

    await deletePage(settings, owner, page.id, 1, () => storage)
    expect(calls).toBe(count)
    expect(await prototypes().findOne({ _id: page.source })).toBeNull()
    expect(await storageFiles().countDocuments({ _id: { $in: ids } })).toBe(0)
    for (const row of before) expect(await storage.provider.read(row.objectKey)).toBeNull()
    const others = [otherPage.fileId, otherBot.fileId, unrelated.fileId]

    expect(await storageFiles().countDocuments({ _id: { $in: others } })).toBe(3)
  })

  test('a duplicate publication source, or a file claimed by another page, stops deletion before writes', async () => {
    const version = await savePrototype(storage, bot, file('shared', 1))
    const unrelated = await savePrototype(storage, bot, file('another', 2))
    const page = await publishLine('shared')
    const count = calls
    const erase = () => deletePage(settings, owner, page.id, 1, () => storage)

    published.push({ ...page, id: crypto.randomUUID() })
    await expect(erase()).rejects.toMatchObject({ code: 'pages_conflict' })
    published.pop()
    await prototypes().updateOne(
      { userId: owner, artifactId: 'another' },
      { $push: { versions: version } },
    )
    await expect(erase()).rejects.toMatchObject({ code: 'pages_conflict' })
    expect(calls).toBe(count)
    expect(
      await storageFiles().countDocuments({ _id: { $in: [version.fileId, unrelated.fileId] } }),
    ).toBe(2)
  })

  test('a failed Drive removal leaves an offline row to retry with the same confirmation', async () => {
    const version = await savePrototype(storage, bot, file('retry', 1))
    const page = await publishLine('retry')
    const remove = storage.provider.remove.bind(storage.provider)

    storage.provider.remove = async () => {
      throw new Error('storage unavailable')
    }
    try {
      await expect(deletePage(settings, owner, page.id, 1, () => storage)).rejects.toThrow(
        'storage unavailable',
      )
    } finally {
      storage.provider.remove = remove
    }
    expect(published).toHaveLength(0)
    const { pages } = await publicationsOf(settings, owner)

    expect(pages).toEqual([expect.objectContaining({ id: page.id, deleting: true })])
    expect(pages[0]).not.toHaveProperty('stillOnline')
    await deletePage(settings, owner, page.id, 1, () => storage)
    expect(await storageFiles().findOne({ _id: version.fileId })).toBeNull()
    expect((await publicationsOf(settings, owner)).pages).toHaveLength(0)
  })

  test('a page the service could not remove says that its address still opens', async () => {
    await savePrototype(storage, bot, file('unreachable', 1))
    const page = await publishLine('unreachable')
    const erase = () => deletePage(settings, owner, page.id, 1, () => storage)

    down = true
    try {
      await expect(erase()).rejects.toMatchObject({ code: 'pages_unreachable' })
    } finally {
      down = false
    }
    expect((await publicationsOf(settings, owner)).pages).toEqual([
      expect.objectContaining({ id: page.id, deleting: true, stillOnline: true }),
    ])
    await erase()
    expect((await publicationsOf(settings, owner)).pages).toHaveLength(0)
  })
})
