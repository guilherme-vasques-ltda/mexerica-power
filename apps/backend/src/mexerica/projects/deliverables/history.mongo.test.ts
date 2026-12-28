import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { DELIVERABLE_VERSIONS_TEAM_DATA } from '@/mexerica/team-data/deliverable-versions-data'
import { DELIVERABLES_TEAM_DATA } from '@/mexerica/team-data/project-deliverables-data'

import { mongoProjectStore, projects } from '../store'

import { deliverableComments } from './comments/store'
import { deliverableVersions } from './history'
import { createDeliverableRoutes } from './routes'
import { DELIVERABLE_HISTORY, DELIVERABLE_LIMITS } from './schema'
import { deliverables, mongoDeliverableStore, purgeExpiredDeliverables } from './store'

import type { ProjectDoc } from '../schema'
import type { DeliverableDoc, DeliverableSource } from './schema'
import type { NuphosTeamRole } from '@/lib/identity/types'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const database = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const caio = new ObjectId().toHexString()
const at = new Date('2026-12-19T18:00:00Z')
const bot: DeliverableSource = { by: 'bot', userId: ana, botId: 's1', sessionId: 's1' }

async function made(over: Partial<ProjectDoc> = {}) {
  const doc: ProjectDoc = {
    _id: randomUUID(),
    teamId: team,
    name: 'Loja',
    folder: `loja-${randomUUID().slice(0, 8)}`,
    repos: [],
    instructions: '',
    visibility: 'team',
    memberIds: [],
    createdBy: ana,
    revision: 1,
    createdAt: at,
    updatedAt: at,
    ...over,
  }

  await mongoProjectStore.insert(doc)

  return doc
}

type Who = { userId: string; role?: NuphosTeamRole }
type Item = { id: string; revision: number; title: string; content?: string }
type Version = { revision: number; title: string; content?: string; author: DeliverableSource }

function harness() {
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  const who: Who = { userId: ana }

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', team)
    c.set('userId', who.userId)
    c.set('teamRole', who.role ?? 'EDITOR')
    await next()
  })
  app.route('/', createDeliverableRoutes({ enabled: () => true, now: () => at }))
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
    })

    return { status: res.status, body: (res.status === 204 ? {} : await res.json()) as never }
  }

  return { call, as: (next: Who) => Object.assign(who, { role: undefined }, next) }
}

async function create(h: ReturnType<typeof harness>, projectId: string, title = 'Plano') {
  const res = await h.call('POST', `/${projectId}`, { kind: 'plan', title, content: 'v1' })

  expect(res.status).toBe(201)

  return (res.body as { item: Item }).item
}

const versionsOf = async (h: ReturnType<typeof harness>, path: string) =>
  ((await h.call('GET', `${path}/versions`)).body as { items: Version[] }).items

describe.skipIf(!database)('deliverable history and trash in Mongo', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
  })

  afterAll(async () => {
    await projects().deleteMany({ teamId: team })
    await deliverables().deleteMany({ teamId: team })
    await deliverableVersions().deleteMany({ teamId: team })
    await closeDb()
  })

  test('approvals follow immutable versions, never a restore, stale decision or viewer', async () => {
    const h = harness()
    const project = await made()
    const item = await create(h, project._id)
    const path = `/${project._id}/${item.id}`
    const url = `${path}/versions/2/approval`
    const approved = async () =>
      (
        (await h.call('GET', `/${project._id}/approvals`)).body as {
          items: { approval: { id: string } }[]
        }
      ).items

    await h.call('PATCH', path, { expectedRevision: 1, content: 'v2' })
    h.as({ userId: bia, role: 'VIEWER' })
    expect((await h.call('POST', url, { expectedApproval: null })).status).toBe(403)
    h.as({ userId: ana })
    expect((await h.call('POST', url, { expectedApproval: null })).status).toBe(200)
    expect((await h.call('POST', url, { expectedApproval: null })).status).toBe(409)
    await h.call('PATCH', path, { expectedRevision: 2, content: 'v3' })
    await h.call('POST', `${path}/versions/2/restore`, { expectedRevision: 3 })
    const rows = await approved()

    expect(rows).toMatchObject([{ revision: 2, approval: { userId: ana, at: at.toISOString() } }])
    expect(rows[0]).not.toHaveProperty('content')
    const expectedApproval = rows[0]!.approval.id

    expect((await h.call('POST', url, { expectedApproval })).status).toBe(200)
    expect(await approved()).toEqual([])
    await h.call('POST', url, { expectedApproval: null })
    expect((await h.call('POST', url, { expectedApproval })).status).toBe(409)
    expect(await approved()).toHaveLength(1)
  })

  test('every save is a version with its author, and restoring one adds a new revision on top', async () => {
    const h = harness()
    const loja = await made()
    const item = await create(h, loja._id)
    const path = `/${loja._id}/${item.id}`

    h.as({ userId: bia, role: 'ADMINISTRATOR' })
    await h.call('PATCH', path, { expectedRevision: 1, title: 'Plano 2', content: 'v2' })
    await mongoDeliverableStore.update(team, loja._id, item.id, 2, { content: 'v3' }, at, bot)
    const rows = await versionsOf(h, path)

    expect(rows.map((row) => [row.revision, row.author])).toEqual([
      [3, bot],
      [2, { by: 'person', userId: bia }],
      [1, { by: 'person', userId: ana }],
    ])
    expect(rows.every((row) => !('content' in row))).toBe(true)
    const first = (await h.call('GET', `${path}/versions/1`)).body as { item: Version }

    expect(first.item).toMatchObject({ revision: 1, title: 'Plano', content: 'v1' })
    expect(
      (await h.call('POST', `${path}/versions/1/restore`, { expectedRevision: 2 })).status,
    ).toBe(409)
    const back = await h.call('POST', `${path}/versions/1/restore`, { expectedRevision: 3 })

    expect(back.status).toBe(200)
    expect((back.body as { item: Item }).item).toMatchObject({
      revision: 4,
      title: 'Plano',
      content: 'v1',
    })
    expect((await versionsOf(h, path)).map((row) => row.revision)).toEqual([4, 3, 2, 1])
    expect((await h.call('GET', `${path}/versions/9`)).status).toBe(404)
  })

  test('the history keeps at most its limit of versions, always the newest', async () => {
    const h = harness()
    const loja = await made()
    const item = await create(h, loja._id)

    for (let n = 1; n <= DELIVERABLE_HISTORY.versions + 2; n += 1)
      await mongoDeliverableStore.update(team, loja._id, item.id, n, { content: `v${n}` }, at, {
        by: 'person',
        userId: ana,
      })
    const rows = await versionsOf(h, `/${loja._id}/${item.id}`)

    expect(rows).toHaveLength(DELIVERABLE_HISTORY.versions)
    expect(rows[0]?.revision).toBe(DELIVERABLE_HISTORY.versions + 3)
  })

  test('a viewer or someone who may not change it never restores or purges; a private project hides it all', async () => {
    const h = harness()
    const loja = await made()
    const item = await create(h, loja._id)
    const gone = await create(h, loja._id, 'Apagado')
    const path = `/${loja._id}/${item.id}`

    expect((await h.call('DELETE', `/${loja._id}/${gone.id}?expectedRevision=1`)).status).toBe(204)
    for (const who of [{ userId: caio, role: 'VIEWER' as const }, { userId: bia }]) {
      h.as(who)
      expect((await h.call('GET', `${path}/versions`)).status).toBe(200)
      expect((await h.call('GET', `/${loja._id}/trash`)).status).toBe(200)
      expect(
        (await h.call('POST', `${path}/versions/1/restore`, { expectedRevision: 1 })).status,
      ).toBe(403)
      expect((await h.call('POST', `/${loja._id}/trash/${gone.id}/restore`)).status).toBe(403)
      expect((await h.call('DELETE', `/${loja._id}/trash/${gone.id}`)).status).toBe(403)
    }

    h.as({ userId: ana })
    const secret = await made({ visibility: 'private' })
    const hidden = await create(h, secret._id)

    await h.call('DELETE', `/${secret._id}/${hidden.id}?expectedRevision=1`)
    h.as({ userId: bia, role: 'ADMINISTRATOR' })
    for (const [method, url] of [
      ['GET', `/${secret._id}/trash`],
      ['POST', `/${secret._id}/trash/${hidden.id}/restore`],
      ['DELETE', `/${secret._id}/trash/${hidden.id}`],
      ['GET', `/${secret._id}/${hidden.id}/versions`],
    ] as const)
      expect((await h.call(method, url)).status).toBe(404)
  })

  test('the trash keeps comments and versions, stays out of the limit, and gives back or purges', async () => {
    const h = harness()
    const loja = await made()
    const item = await create(h, loja._id)
    const path = `/${loja._id}/${item.id}`

    await deliverableComments().insertOne({
      _id: randomUUID(),
      teamId: team,
      projectId: loja._id,
      deliverableId: item.id,
    } as never)
    expect((await h.call('DELETE', `${path}?expectedRevision=1`)).status).toBe(204)
    expect((await h.call('GET', path)).status).toBe(404)
    expect((await h.call('GET', `${path}/versions`)).status).toBe(404)
    const trash = (await h.call('GET', `/${loja._id}/trash`)).body as {
      items: { id: string; deletedBy: string; purgeAfter: string }[]
    }

    const purgeAfter = '2027-01-18T18:00:00.000Z'

    expect(trash.items).toEqual([
      expect.objectContaining({ id: item.id, deletedBy: ana, purgeAfter }),
    ])
    expect(await deliverableComments().countDocuments({ deliverableId: item.id })).toBe(1)
    expect(await deliverableVersions().countDocuments({ deliverableId: item.id })).toBe(1)

    const rows: DeliverableDoc[] = Array.from(
      { length: DELIVERABLE_LIMITS.perProject },
      (_, n) => ({
        _id: randomUUID(),
        teamId: team,
        projectId: loja._id,
        folder: '',
        kind: 'task',
        title: `Tarefa ${String(n)}`,
        status: 'todo',
        content: '',
        link: null,
        source: { by: 'person', userId: ana },
        revision: 1,
        createdAt: at,
        updatedAt: at,
      }),
    )

    await deliverables().insertMany(rows.slice(1))
    expect((await h.call('POST', `/${loja._id}`, { kind: 'plan', title: 'Cabe' })).status).toBe(201)
    expect((await h.call('POST', `/${loja._id}/trash/${item.id}/restore`)).status).toBe(409)
    await deliverables().deleteOne({ _id: rows[1]?._id })
    const back = await h.call('POST', `/${loja._id}/trash/${item.id}/restore`)

    expect(back.status).toBe(200)
    expect((await h.call('GET', path)).status).toBe(200)
    expect((await h.call('DELETE', `${path}?expectedRevision=1`)).status).toBe(204)
    expect((await h.call('DELETE', `/${loja._id}/trash/${item.id}`)).status).toBe(204)
    expect(await deliverables().countDocuments({ _id: item.id })).toBe(0)
    expect(await deliverableComments().countDocuments({ deliverableId: item.id })).toBe(0)
    expect(await deliverableVersions().countDocuments({ deliverableId: item.id })).toBe(0)
    expect((await h.call('DELETE', `/${loja._id}/trash/${item.id}`)).status).toBe(404)
  })

  test('what waited its time in the trash goes for good on the sweep, and nothing else', async () => {
    const h = harness()
    const loja = await made()
    const old = await create(h, loja._id, 'Velho')
    const fresh = await create(h, loja._id, 'Novo')
    const kept = await create(h, loja._id, 'Vivo')

    await mongoDeliverableStore.trash(team, loja._id, old.id, 1, ana, new Date('2026-11-01'))
    await mongoDeliverableStore.trash(team, loja._id, fresh.id, 1, ana, at)
    await DELIVERABLES_TEAM_DATA.sweep?.(new Date(0))
    await purgeExpiredDeliverables(at)

    expect(await deliverables().countDocuments({ _id: old.id })).toBe(0)
    expect(await deliverableVersions().countDocuments({ deliverableId: old.id })).toBe(0)
    expect(await deliverables().countDocuments({ _id: { $in: [fresh.id, kept.id] } })).toBe(2)
  })

  test("erasing a person drops their private projects' versions and their name from the rest", async () => {
    const h = harness()
    const shared = await made()
    const mine = await made({ visibility: 'private' })
    const a = await create(h, shared._id)
    const b = await create(h, mine._id)

    h.as({ userId: bia, role: 'ADMINISTRATOR' })
    await h.call('PATCH', `/${shared._id}/${a.id}`, { expectedRevision: 1, title: 'Dela' })
    await DELIVERABLE_VERSIONS_TEAM_DATA.eraseAccount?.(ana)

    expect(await deliverableVersions().countDocuments({ deliverableId: b.id })).toBe(0)
    expect(await deliverableVersions().countDocuments({ 'author.userId': ana })).toBe(0)
    expect(
      await deliverableVersions().countDocuments({ deliverableId: a.id, 'author.userId': bia }),
    ).toBe(1)
    await DELIVERABLE_VERSIONS_TEAM_DATA.eraseTeam?.(team)
    expect(await deliverableVersions().countDocuments({ teamId: team })).toBe(0)
  })
})
