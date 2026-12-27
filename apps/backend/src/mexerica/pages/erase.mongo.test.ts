import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { prototypes } from '../prototypes/store'

import { eraseAccountPages, eraseTeamPages } from './erase'

import type { Prototype } from '../prototypes/store'

const run = crypto.randomUUID().slice(0, 8)
const [ANA, BIA] = [`ana-${run}`, `bia-${run}`]
const [TEAM, OTHER] = [`team-${run}`, `other-${run}`]
let online: { id: string; owner: string; source: string }[] = []
let down = false

const gateway = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(request) {
    const body = (await request.json()) as { owner: string; offset: number; id: string }

    if (down) return Response.json({ error: 'failed' }, { status: 503 })
    if (request.url.endsWith('/list'))
      return Response.json({
        result: {
          stats: { used: 1, limit: 10 },
          pages: online
            .filter((page) => page.owner === body.owner)
            .slice(body.offset, body.offset + 50)
            .map((page) => ({ ...page, version: 1, expiresAt: 1 })),
        },
      })
    online = online.filter((page) => page.id !== body.id || page.owner !== body.owner)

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
})
