import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { DELIVERABLE_SHORTCUTS_TEAM_DATA } from '@/mexerica/team-data/deliverable-shortcuts-data'

import { mongoProjectStore, projects } from '../store'

import { deliverableVersions } from './history'
import { createDeliverableRoutes } from './routes'
import { deliverableShortcuts } from './shortcuts'
import { deliverables } from './store'

import type { ProjectDoc } from '../schema'
import type { NuphosTeamRole } from '@/lib/identity/types'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const database = Boolean(process.env.TEST_MONGODB_URI)
const loja = new ObjectId().toHexString()
const agencia = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
let clock = new Date('2026-12-19T18:00:00Z')

type Who = { teamId: string; userId: string; role?: NuphosTeamRole }
type Item = {
  id: string
  revision: number
  title: string
  updatedAt: string
  textChangedAt: string
}
type Shortcut = {
  id: string
  available: boolean
  project?: { id: string; name: string }
  item?: Item & { folder: string }
}

async function project(teamId: string, over: Partial<ProjectDoc> = {}) {
  const doc: ProjectDoc = {
    _id: randomUUID(),
    teamId,
    name: 'Vitrine de verão',
    folder: `p-${randomUUID().slice(0, 8)}`,
    repos: [],
    instructions: '',
    visibility: 'team',
    memberIds: [],
    createdBy: ana,
    revision: 1,
    createdAt: clock,
    updatedAt: clock,
    ...over,
  }

  await mongoProjectStore.insert(doc)

  return doc
}

function harness(shortcuts: (teamId: string) => boolean = () => true) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', c.req.header('x-team') ?? '')
    c.set('userId', c.req.header('x-user') ?? '')
    c.set('teamRole', (c.req.header('x-role') ?? 'EDITOR') as NuphosTeamRole)
    if (c.req.header('x-agent')) c.set('agentRun', true as never)
    await next()
  })
  app.route('/', createDeliverableRoutes({ enabled: () => true, now: () => clock, shortcuts }))
  const call = (who: Who, method: string, path: string, body?: unknown, agent = false) =>
    app.request(path, {
      method,
      headers: {
        'x-team': who.teamId,
        'x-user': who.userId,
        'x-role': who.role ?? 'EDITOR',
        ...(agent ? { 'x-agent': '1' } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const read = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T

  return {
    call,
    make: async (who: Who, projectId: string, body: object = {}) =>
      (
        await read<{ item: Item }>(
          call(who, 'POST', `/${projectId}`, { kind: 'plan', title: 'Tabela de frete', ...body }),
        )
      ).item,
    change: async (who: Who, projectId: string, item: Item, body: object) =>
      (
        await read<{ item: Item }>(
          call(who, 'PATCH', `/${projectId}/${item.id}`, {
            expectedRevision: item.revision,
            ...body,
          }),
        )
      ).item,
    add: (who: Who, projectId: string, id: string) =>
      call(who, 'PUT', `/${projectId}/${id}/shortcut`),
    list: async (who: Who) =>
      (await read<{ items: Shortcut[] }>(call(who, 'GET', '/shortcuts'))).items,
  }
}

const anaLoja = { teamId: loja, userId: ana }
const biaLoja = { teamId: loja, userId: bia }
const wipe = async () => {
  const teamId = { $in: [loja, agencia] }

  await deliverableShortcuts().deleteMany({ teamId })
  await deliverableVersions().deleteMany({ teamId })
  await deliverables().deleteMany({ teamId })
  await projects().deleteMany({ teamId })
}

describe.skipIf(!database)('shortcuts to deliverables in Mongo', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
  })
  afterAll(async () => {
    await wipe()
    await closeDb()
  })

  test('two tabs make one shortcut, private to the person and the team', async () => {
    await wipe()
    const h = harness()
    const vitrine = await project(loja)
    const item = await h.make(anaLoja, vitrine._id)
    const answers = await Promise.all(
      Array.from({ length: 6 }, () => h.add(anaLoja, vitrine._id, item.id)),
    )
    const ids = await Promise.all(answers.map(async (res) => ((await res.json()) as Shortcut).id))

    expect(answers.map((res) => res.status)).toEqual([200, 200, 200, 200, 200, 200])
    expect(new Set(ids).size).toBe(1)
    expect(await deliverableShortcuts().countDocuments({ teamId: loja })).toBe(1)
    expect(await h.list(biaLoja)).toEqual([])
    expect(await h.list({ teamId: agencia, userId: ana })).toEqual([])
    // Another person's removal, or one from another team, leaves it where it is.
    await h.call(biaLoja, 'DELETE', `/shortcuts/${ids[0]}`)
    await h.call({ teamId: agencia, userId: ana }, 'DELETE', `/shortcuts/${ids[0]}`)
    expect(await h.list(anaLoja)).toHaveLength(1)
  })

  test('it follows the title, folder and version, and keeps none of them', async () => {
    await wipe()
    const h = harness()
    const vitrine = await project(loja)
    const item = await h.make(anaLoja, vitrine._id, { folder: 'Preços' })

    await h.add(anaLoja, vitrine._id, item.id)
    await h.change(anaLoja, vitrine._id, item, { title: 'Frete 2027', folder: 'Envios' })
    const [shown] = await h.list(anaLoja)

    expect(shown).toMatchObject({
      available: true,
      project: { id: vitrine._id, name: 'Vitrine de verão' },
      item: { id: item.id, title: 'Frete 2027', folder: 'Envios', revision: 2 },
    })
    expect(shown?.item).not.toHaveProperty('content')
    const saved = await deliverableShortcuts().findOne({ teamId: loja })

    expect(new Set(Object.keys(saved ?? {}))).toEqual(
      new Set(['_id', 'createdAt', 'deliverableId', 'projectId', 'teamId', 'userId']),
    )
  })

  test('lost access, the trash and a deleted project all read the same, and access brings it back', async () => {
    await wipe()
    const h = harness()
    const privado = await project(loja, { visibility: 'members', memberIds: [bia] })
    const aberto = await project(loja)
    const one = await h.make(anaLoja, privado._id)
    const two = await h.make(anaLoja, aberto._id)

    expect((await h.add(biaLoja, privado._id, one.id)).status).toBe(200)
    expect((await h.add(biaLoja, aberto._id, two.id)).status).toBe(200)
    await projects().updateOne({ _id: privado._id }, { $set: { memberIds: [] } })
    await h.call(anaLoja, 'DELETE', `/${aberto._id}/${two.id}?expectedRevision=1`)
    const hidden = await h.list(biaLoja)

    expect(hidden).toEqual(hidden.map(({ id }) => ({ id, available: false })))
    expect(hidden).toHaveLength(2)
    await projects().updateOne({ _id: privado._id }, { $set: { memberIds: [bia] } })
    await h.call(anaLoja, 'POST', `/${aberto._id}/trash/${two.id}/restore`)
    expect((await h.list(biaLoja)).every((row) => row.available)).toBe(true)
    await projects().deleteOne({ _id: aberto._id })
    expect((await h.list(biaLoja)).filter((row) => !row.available)).toHaveLength(1)
  })

  test('someone without access gets the same answer for a real and an invented target', async () => {
    await wipe()
    const h = harness()
    const privado = await project(loja, { visibility: 'private' })
    const item = await h.make(anaLoja, privado._id)
    const real = await h.add(biaLoja, privado._id, item.id)
    const invented = await h.add(biaLoja, randomUUID(), randomUUID())
    const elsewhere = await h.add({ teamId: agencia, userId: ana }, privado._id, item.id)

    expect([real.status, invented.status, elsewhere.status]).toEqual([404, 404, 404])
    expect(await real.json()).toEqual(await invented.json())
    expect(await deliverableShortcuts().countDocuments({})).toBe(0)
  })

  test('removing it keeps the deliverable, its versions and its approval', async () => {
    await wipe()
    const h = harness()
    const vitrine = await project(loja)
    const item = await h.make(anaLoja, vitrine._id, { content: 'Sul em até 7 dias.' })
    const path = `/${vitrine._id}/${item.id}`

    await h.call(anaLoja, 'POST', `${path}/versions/1/approval`, { expectedApproval: null })
    const { id } = (await (await h.add(anaLoja, vitrine._id, item.id)).json()) as Shortcut

    expect((await h.call(anaLoja, 'DELETE', `/shortcuts/${id}`)).status).toBe(204)
    expect(await h.list(anaLoja)).toEqual([])
    expect((await h.call(anaLoja, 'GET', path)).status).toBe(200)
    // Bringing the approved text back makes a new version, without the approval.
    await h.change(anaLoja, vitrine._id, item, { content: 'Sul em até 5 dias.' })
    await h.call(anaLoja, 'POST', `${path}/versions/1/restore`, { expectedRevision: 2 })
    const rows = await deliverableVersions()
      .find({ deliverableId: item.id })
      .sort({ revision: 1 })
      .toArray()

    expect(rows.map((row) => [row.revision, row.content, Boolean(row.approval)])).toEqual([
      [1, 'Sul em até 7 dias.', true],
      [2, 'Sul em até 5 dias.', false],
      [3, 'Sul em até 7 dias.', false],
    ])
  })

  test('off, or outside the pilot, the routes are not there and the data stays', async () => {
    await wipe()
    const vitrine = await project(loja)
    const h = harness()
    const item = await h.make(anaLoja, vitrine._id)

    await h.add(anaLoja, vitrine._id, item.id)
    const off = harness((teamId) => teamId === agencia)

    expect((await off.call(anaLoja, 'GET', '/shortcuts')).status).toBe(404)
    expect((await off.add(anaLoja, vitrine._id, item.id)).status).toBe(404)
    expect((await off.call({ teamId: agencia, userId: ana }, 'GET', '/shortcuts')).status).toBe(200)
    expect(await h.list(anaLoja)).toHaveLength(1)
    expect((await h.call(anaLoja, 'GET', '/shortcuts', undefined, true)).status).toBe(403)
  })

  test('the date of the text moves with title and text only', async () => {
    await wipe()
    const h = harness()
    const vitrine = await project(loja)
    const start = clock
    const item = await h.make(anaLoja, vitrine._id, { content: 'v1' })

    clock = new Date(start.getTime() + 60_000)
    const done = await h.change(anaLoja, vitrine._id, item, { status: 'done', title: item.title })

    expect(done).toMatchObject({
      updatedAt: clock.toISOString(),
      textChangedAt: start.toISOString(),
    })
    // A row saved before the field existed starts from its last save.
    await deliverables().updateOne({ _id: item.id }, { $unset: { textChangedAt: '' } })
    const before = clock

    clock = new Date(start.getTime() + 120_000)
    const moved = await h.change(anaLoja, vitrine._id, done, { folder: 'Envios' })

    expect(moved.textChangedAt).toBe(before.toISOString())
    const written = await h.change(anaLoja, vitrine._id, moved, { content: 'v2' })

    expect(written.textChangedAt).toBe(clock.toISOString())
    clock = start
  })

  test('deleting an account or a team takes its shortcuts', async () => {
    await wipe()
    const h = harness()
    const vitrine = await project(loja)
    const item = await h.make(anaLoja, vitrine._id)

    await h.add(anaLoja, vitrine._id, item.id)
    await h.add(biaLoja, vitrine._id, item.id)
    await DELIVERABLE_SHORTCUTS_TEAM_DATA.eraseAccount?.(bia)
    expect(await deliverableShortcuts().countDocuments({ teamId: loja })).toBe(1)
    await DELIVERABLE_SHORTCUTS_TEAM_DATA.eraseTeam?.(loja)
    expect(await deliverableShortcuts().countDocuments({ teamId: loja })).toBe(0)
  })
})
