import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { DELIVERABLE_CORRECTIONS_TEAM_DATA } from '@/mexerica/team-data/deliverable-corrections-data'

import { mongoProjectStore, projects } from '../../store'
import { deliverableComments } from '../comments/store'
import { deliverableVersions } from '../history'
import { createDeliverableRoutes } from '../routes'
import { deliverables, mongoDeliverableStore } from '../store'

import { suggestFromBot } from './service'
import { corrections } from './store'

import type { NuphosTeamRole } from '@/lib/identity/types'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { ProjectDoc } from '../../schema'
import type { correctionView } from './service'

const database = Boolean(process.env.TEST_MONGODB_URI)
const loja = new ObjectId().toHexString()
const agencia = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const now = new Date('2026-12-19T18:00:00Z')

type Who = { teamId: string; userId: string; role?: NuphosTeamRole }
type Correction = ReturnType<typeof correctionView>
type Answer = { status: number; code?: string; item: Correction }

const anaLoja = { teamId: loja, userId: ana }
const biaLoja = { teamId: loja, userId: bia }

function harness(on: (teamId: string) => boolean = () => true) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', c.req.header('x-team') ?? '')
    c.set('userId', c.req.header('x-user') ?? '')
    c.set('teamRole', (c.req.header('x-role') ?? 'EDITOR') as NuphosTeamRole)
    if (c.req.header('x-agent')) c.set('agentRun', true as never)
    await next()
  })
  app.route('/', createDeliverableRoutes({ enabled: () => true, now: () => now, corrections: on }))

  return (who: Who, method: string, path: string, body?: unknown, agent = false) =>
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
}

const call = harness()

async function project(over: Partial<ProjectDoc> = {}) {
  const doc: ProjectDoc = {
    _id: randomUUID(),
    teamId: loja,
    name: 'Vitrine de verão',
    folder: `p-${randomUUID().slice(0, 8)}`,
    repos: [],
    instructions: '',
    visibility: 'team',
    memberIds: [],
    createdBy: ana,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    ...over,
  }

  await mongoProjectStore.insert(doc)

  return doc._id
}

async function make(projectId: string) {
  const res = await call(anaLoja, 'POST', `/${projectId}`, {
    kind: 'plan',
    title: 'Tabela de frete',
    content: 'Sul em até 9 dias.',
  })

  return ((await res.json()) as { item: { id: string } }).item.id
}

const save = (projectId: string, id: string, expectedRevision: number, body: object) =>
  call(anaLoja, 'PATCH', `/${projectId}/${id}`, { expectedRevision, ...body })

const post = async (who: Who, path: string, body: object): Promise<Answer> => {
  const res = await call(who, 'POST', path, body)
  const answer = (await res.json()) as { item: Correction; error?: { code: string } }

  return { item: answer.item, code: answer.error?.code, status: res.status }
}

const list = async (who: Who, path: string) => {
  const res = await call(who, 'GET', `${path}/corrections`)

  return (await res.json()) as { items: Correction[]; canReport: boolean; canConfirm: boolean }
}

async function wipe() {
  const teamId = { $in: [loja, agencia] }

  await corrections().deleteMany({ teamId })
  await deliverableComments().deleteMany({ teamId })
  await deliverableVersions().deleteMany({ teamId })
  await deliverables().deleteMany({ teamId })
  await projects().deleteMany({ teamId })
}

describe.skipIf(!database)('corrections of deliverables in Mongo', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
  })
  beforeEach(wipe)
  afterAll(async () => {
    await wipe()
    await closeDb()
  })

  const start = async (over: Partial<ProjectDoc> = {}) => {
    const projectId = await project(over)
    const id = await make(projectId)

    return { projectId, id, path: `/${projectId}/${id}` }
  }
  const report = (path: string, who: Who = anaLoja, text = 'O prazo do Sul está errado.') =>
    post(who, `${path}/corrections`, { id: randomUUID(), text })

  test('a new version, an approval and a resolved comment leave it open', async () => {
    const { projectId, id, path } = await start()
    const comment = await post(biaLoja, `${path}/comments`, {
      quote: 'Sul em até 9 dias.',
      prefix: '',
      suffix: '',
      body: 'São 7 dias.',
    })
    const from = { id: randomUUID(), commentId: comment.item.id }
    const [one, two] = await Promise.all([
      post(biaLoja, `${path}/corrections`, from),
      post(anaLoja, `${path}/corrections`, { ...from, id: randomUUID() }),
    ])

    expect([one.status, two.status]).toEqual([200, 200])
    expect(one.item.id).toBe(two.item.id)
    expect(one.item).toMatchObject({ text: 'São 7 dias.', status: 'open', openedRevision: 1 })
    await save(projectId, id, 1, { content: 'Sul em até 7 dias.' })
    await call(anaLoja, 'POST', `${path}/versions/2/approval`, { expectedApproval: null })
    await call(anaLoja, 'PATCH', `${path}/comments/${comment.item.id}`, { status: 'resolved' })
    expect((await list(anaLoja, path)).items).toMatchObject([{ status: 'open', candidate: null }])
  })

  test('a person confirms the version they read, and reopening keeps the record', async () => {
    const { projectId, id, path } = await start()
    const { item } = await report(path)
    const at = `${path}/corrections/${item.id}`

    await save(projectId, id, 1, { content: 'Sul em até 7 dias.' })
    await save(projectId, id, 2, { title: 'Frete 2027' })
    const done = await post(anaLoja, `${at}/confirm`, { revision: 2, expectedSequence: 1 })

    expect(done.item).toMatchObject({
      status: 'confirmed',
      confirmation: { revision: 2, userId: ana, at: now.toISOString() },
    })
    const again = await post(anaLoja, `${at}/confirm`, { revision: 3, expectedSequence: 1 })

    expect([again.status, again.code]).toEqual([409, 'correction_changed'])
    expect((await list(anaLoja, path)).items[0]?.confirmation?.revision).toBe(2)
    const back = await post(anaLoja, `${at}/reopen`, { expectedSequence: 2 })

    expect(back.item).toMatchObject({ status: 'open', confirmation: null, candidate: null })
    expect(back.item.history.map((event) => [event.action, event.revision])).toEqual([
      ['opened', 1],
      ['confirmed', 2],
      ['reopened', 3],
    ])
    // Reopened on version 3: an earlier one no longer proves that it is fixed.
    const old = await post(anaLoja, `${at}/confirm`, { revision: 2, expectedSequence: 3 })

    expect(old.code).toBe('version_before_problem')
    expect(
      (await post(anaLoja, `${at}/confirm`, { revision: 3, expectedSequence: 3 })).status,
    ).toBe(200)
  })

  test('of decisions made at once, one counts', async () => {
    const { projectId, id, path } = await start()
    const { item } = await report(path)

    await save(projectId, id, 1, { content: 'Sul em até 7 dias.' })
    const answers = await Promise.all(
      [1, 2, 1, 2].map((revision) =>
        post(anaLoja, `${path}/corrections/${item.id}/confirm`, { revision, expectedSequence: 1 }),
      ),
    )

    expect(answers.map((answer) => answer.status).toSorted((a, b) => a - b)).toEqual([
      200, 409, 409, 409,
    ])
    expect((await list(anaLoja, path)).items[0]?.history).toHaveLength(2)
  })

  test('a Bot suggests a version and closes nothing', async () => {
    const { projectId, id, path } = await start()
    const { item } = await report(path)

    await save(projectId, id, 1, { content: 'Sul em até 7 dias.' })
    await suggestFromBot(
      { projects: mongoProjectStore, store: mongoDeliverableStore, now: () => now },
      { ...anaLoja, role: 'EDITOR' },
      { projectId, deliverableId: id },
      2,
      { botId: 'bot', sessionId: 'conversa' },
    )
    const [row] = (await list(anaLoja, path)).items

    expect(row).toMatchObject({ status: 'open', candidate: { revision: 2, by: { by: 'bot' } } })
    expect(row?.sequence).toBe(1)
    const agent = await call(
      anaLoja,
      'POST',
      `${path}/corrections/${item.id}/confirm`,
      { revision: 2, expectedSequence: 1 },
      true,
    )

    expect(agent.status).toBe(403)
  })

  test('a version that is gone, or older than the problem, is not confirmed', async () => {
    const { projectId, id, path } = await start()

    await save(projectId, id, 1, { content: 'Sul em até 8 dias.' })
    const { item } = await report(path)
    const confirm = (revision: number) =>
      post(anaLoja, `${path}/corrections/${item.id}/confirm`, { revision, expectedSequence: 1 })

    expect((await confirm(1)).code).toBe('version_before_problem')
    expect((await confirm(9)).code).toBe('version_unavailable')
    await save(projectId, id, 2, { content: 'Sul em até 7 dias.' })
    await deliverableVersions().deleteOne({ deliverableId: id, revision: 2 })
    expect((await confirm(2)).code).toBe('version_unavailable')
    // A deliverable saved before the history existed has no version row, and is still readable.
    await deliverableVersions().deleteMany({ deliverableId: id })
    expect((await confirm(3)).status).toBe(200)
  })

  test('a viewer reads, a teammate reports, and who changes it confirms', async () => {
    const { path } = await start()
    const viewer = { ...biaLoja, role: 'VIEWER' as const }

    expect((await report(path, viewer)).status).toBe(403)
    const { item } = await report(path, biaLoja)
    const at = `${path}/corrections/${item.id}`

    expect((await post(biaLoja, `${at}/candidate`, { revision: 1 })).status).toBe(200)
    expect(
      (await post(biaLoja, `${at}/confirm`, { revision: 1, expectedSequence: 1 })).status,
    ).toBe(403)
    expect(await list(viewer, path)).toMatchObject({ canReport: false, canConfirm: false })
    expect(await list(biaLoja, path)).toMatchObject({ canReport: true, canConfirm: false })
    expect(await list(anaLoja, path)).toMatchObject({ canReport: true, canConfirm: true })
  })

  test('the count follows access and the trash', async () => {
    const { projectId, id, path } = await start({ visibility: 'members', memberIds: [bia] })
    const count = async (who: Who) => {
      const res = await call(who, 'GET', `/${projectId}/corrections`)

      return res.status === 200 ? ((await res.json()) as { items: unknown[] }).items : res.status
    }

    await report(path)
    await report(path, biaLoja, 'Falta o prazo do Norte.')
    expect(await count(biaLoja)).toEqual([{ deliverableId: id, open: 2 }])
    expect(await count({ teamId: agencia, userId: ana })).toBe(404)
    await projects().updateOne({ _id: projectId }, { $set: { memberIds: [] } })
    expect(await count(biaLoja)).toBe(404)
    const hidden = await call(biaLoja, 'GET', `${path}/corrections`)
    const invented = await call(biaLoja, 'GET', `/${randomUUID()}/${randomUUID()}/corrections`)

    expect([hidden.status, await hidden.json()]).toEqual([404, await invented.json()])
    await call(anaLoja, 'DELETE', `${path}?expectedRevision=1`)
    expect(await count(anaLoja)).toEqual([])
    expect((await call(anaLoja, 'GET', `${path}/corrections`)).status).toBe(404)
    await call(anaLoja, 'POST', `/${projectId}/trash/${id}/restore`)
    expect(await count(anaLoja)).toEqual([{ deliverableId: id, open: 2 }])
    await call(anaLoja, 'DELETE', `${path}?expectedRevision=1`)
    await call(anaLoja, 'DELETE', `/${projectId}/trash/${id}`)
    expect(await corrections().countDocuments({ teamId: loja })).toBe(0)
  })

  test('off, the routes are not there and the data stays', async () => {
    const { projectId, path } = await start()

    await report(path)
    const off = harness((teamId) => teamId === agencia)

    expect((await off(anaLoja, 'GET', `/${projectId}/corrections`)).status).toBe(404)
    expect((await off(anaLoja, 'GET', `${path}/corrections`)).status).toBe(404)
    expect((await list(anaLoja, path)).items).toHaveLength(1)
  })

  test('deleting an account takes the name, and a team takes the rows', async () => {
    const { path } = await start()
    const { item } = await report(path, biaLoja)

    await post(biaLoja, `${path}/corrections/${item.id}/candidate`, { revision: 1 })
    await DELIVERABLE_CORRECTIONS_TEAM_DATA.eraseAccount?.(bia)
    expect(JSON.stringify(await list(anaLoja, path))).not.toContain(bia)
    await DELIVERABLE_CORRECTIONS_TEAM_DATA.eraseTeam?.(loja)
    expect(await corrections().countDocuments({ teamId: loja })).toBe(0)
  })
})
