// The cycle of a document, told once from end to end (MEP-2645, MEP-2646): a shop and its agency
// share a project; the agency keeps a shortcut and an approved copy, a problem is reported and
// confirmed on the version that fixes it, and then the agency leaves the project.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { requireAuth } from '@/middleware/auth'

import { storageContext } from '../bot-storage/context'
import { createBotStorageRoutes } from '../bot-storage/routes'
import { storageFiles, storageSpaces, storageUsage } from '../bot-storage/store'
import { suggestFromBot } from '../projects/deliverables/corrections/service'
import { corrections } from '../projects/deliverables/corrections/store'
import { deliverableVersions } from '../projects/deliverables/history'
import { createDeliverableRoutes } from '../projects/deliverables/routes'
import { deliverableShortcuts } from '../projects/deliverables/shortcuts'
import { deliverables, mongoDeliverableStore } from '../projects/deliverables/store'
import { mongoProjectStore, projects } from '../projects/store'

import { actorFor } from './access'
import { sourceOf } from './approved-source'
import { documents } from './storage'

import type { BotStorageContext } from '../bot-storage/files'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const id = () => new ObjectId().toHexString()
const team = id()
const loja = id()
const agencia = id()
const projectId = crypto.randomUUID()
const original = config.mexericaBotStorage
let root = ''
let ctx: BotStorageContext
let session = ''

const drive = new Hono()
  .route(
    '/agent',
    new Hono().use('*', requireAuth).route('/', createBotStorageRoutes({ context: () => ctx })),
  )
  .onError(errorHandler)
const project = new Hono<{ Variables: TeamAuthVariables }>()

project.onError(errorHandler)
project.use('*', async (c, next) => {
  c.set('teamId', team)
  c.set('userId', c.req.header('x-user') ?? '')
  c.set('teamRole', 'EDITOR')
  await next()
})
project.route(
  '/',
  createDeliverableRoutes({
    enabled: () => true,
    shortcuts: () => true,
    corrections: () => true,
  }),
)

const send = (method: string, body: unknown, headers: Record<string, string>) => ({
  method,
  headers: { ...headers, 'content-type': 'application/json' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
})
const inProject = (user: string, method: string, path: string, body?: unknown) =>
  project.request(path, send(method, body, { 'x-user': user }))
const inDrive = (method: string, path: string, body?: unknown) =>
  drive.request(
    `/agent/teams/${team}/drive/documents${path}`,
    send(method, body, { Authorization: `Bearer ${session}` }),
  )

async function ok<T>(request: Response | Promise<Response>) {
  const res = await request
  const text = await res.text()

  expect(res.ok, text).toBe(true)

  return (text ? JSON.parse(text) : null) as T
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('the cycle of a document on MongoDB', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use the test Mongo URI and a test database')
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'document-cycle-'))
    const now = new Date()

    for (const user of [loja, agencia])
      await users().insertOne({
        _id: new ObjectId(user),
        name: user,
        username: user,
        email: `${user}@example.invalid`,
        language: 'pt-BR',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
    session = await createUserSession(agencia)
    await teams().insertOne({
      _id: new ObjectId(team),
      name: 'Loja Aurora',
      avatarUrl: '',
      ownerID: new ObjectId(loja),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [
        { userId: new ObjectId(loja), role: 'ADMINISTRATOR', joinedAt: now },
        { userId: new ObjectId(agencia), role: 'EDITOR', joinedAt: now },
      ],
    })
    await mongoProjectStore.insert({
      _id: projectId,
      teamId: team,
      name: 'Vitrine de verão',
      folder: 'vitrine',
      repos: [],
      instructions: '',
      visibility: 'members',
      memberIds: [agencia],
      createdBy: loja,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })
    config.mexericaBotStorage = {
      ...original,
      enabled: true,
      shared: true,
      dir: root,
      maxFileBytes: 1024,
      freeBytes: null,
      device: false,
      managed: null,
      s3: false,
      driveServerDisk: true,
    }
    ctx = storageContext()
  })

  afterAll(async () => {
    config.mexericaBotStorage = original
    if (!root) return
    for (const rows of [
      corrections(),
      deliverableShortcuts(),
      deliverableVersions(),
      deliverables(),
      projects(),
      documents(),
      storageFiles(),
      storageSpaces(),
    ])
      await rows.deleteMany({ teamId: team } as never)
    await storageUsage().deleteMany({ _id: { $in: [loja, agencia] } })
    await teams().deleteMany({ _id: new ObjectId(team) })
    await userSessions().deleteMany({ userId: { $in: [loja, agencia] } })
    await users().deleteMany({ _id: { $in: [new ObjectId(loja), new ObjectId(agencia)] } })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })

  test('the original moves on, the copy stays, the problem is confirmed and access ends', async () => {
    type Item = { item: { id: string; revision: number } }
    const { item } = await ok<Item>(
      inProject(agencia, 'POST', `/${projectId}`, {
        kind: 'plan',
        title: 'Tabela de frete',
        content: 'Sul: 7 dias',
      }),
    )
    const path = `/${projectId}/${item.id}`
    const save = (expectedRevision: number, content: string) =>
      ok<Item>(inProject(agencia, 'PATCH', path, { expectedRevision, content }))
    const shortcuts = async () =>
      (await ok<{ items: Record<string, unknown>[] }>(inProject(agencia, 'GET', '/shortcuts')))
        .items

    // Used every week: a shortcut to the original.
    await ok(inProject(agencia, 'PUT', `${path}/shortcut`))
    // Version 2 is approved and kept as a copy.
    await save(1, 'Sul: 8 dias')
    await ok(inProject(agencia, 'POST', `${path}/versions/2/approval`, { expectedApproval: null }))
    const approved = await deliverableVersions().findOne({ deliverableId: item.id, revision: 2 })
    const copy = await ok<{ id: string }>(
      inDrive('POST', '', {
        scope: 'personal',
        title: 'Tabela de frete v2',
        content: 'Sul: 8 dias',
        folder: '',
        template: false,
        approvedSource: {
          projectId,
          deliverableId: item.id,
          revision: 2,
          receipt: approved?.approval?.id,
        },
      }),
    )

    // Version 3 says five days and the client asked for six.
    await save(2, 'Sul: 5 dias')
    expect(await shortcuts()).toMatchObject([{ available: true, item: { revision: 3 } }])
    const problem = await ok<{ item: { id: string } }>(
      inProject(loja, 'POST', `${path}/corrections`, {
        id: crypto.randomUUID(),
        text: 'O cliente pediu 6 dias.',
      }),
    )

    // The Agent prepares version 4. It suggests, and the problem stays open.
    await save(3, 'Sul: 6 dias')
    await suggestFromBot(
      { projects: mongoProjectStore, store: mongoDeliverableStore, now: () => new Date() },
      { teamId: team, userId: agencia, role: 'EDITOR' },
      { projectId, deliverableId: item.id },
      4,
      { botId: 'agente', sessionId: 'conversa' },
    )
    const read = () => ok<{ items: object[] }>(inProject(loja, 'GET', `${path}/corrections`))

    expect((await read()).items).toMatchObject([
      { status: 'open', openedRevision: 3, candidate: { revision: 4 } },
    ])
    await ok(
      inProject(loja, 'POST', `${path}/corrections/${problem.item.id}/confirm`, {
        revision: 4,
        expectedSequence: 1,
      }),
    )
    expect((await read()).items).toMatchObject([
      { status: 'confirmed', confirmation: { revision: 4, userId: loja } },
    ])
    const kept = () => ok<Record<string, unknown>>(inDrive('GET', `/${copy.id}`))
    const origin = async () => {
      const row = await documents().findOne({ _id: copy.id })

      return row && sourceOf(await actorFor(team, agencia), row, row.head)
    }
    const before = await kept()

    expect(before.content).toBe('Sul: 8 dias')
    expect(await origin()).toMatchObject({ revision: 2, approved: true, edited: false })
    // Confirming a correction approves nothing.
    expect(
      (await deliverableVersions().findOne({ deliverableId: item.id, revision: 4 }))?.approval,
    ).toBeUndefined()

    // The agency leaves the project.
    await projects().updateOne({ _id: projectId }, { $set: { memberIds: [] } })
    const hidden = await shortcuts()

    expect(hidden).toEqual([{ id: hidden[0]?.id, available: false }])
    for (const place of [path, `${path}/corrections`, `/${projectId}/corrections`])
      expect((await inProject(agencia, 'GET', place)).status).toBe(404)
    const after = await kept()

    expect(after.content).toBe('Sul: 8 dias')
    expect(await origin()).toBeUndefined()
    expect(JSON.stringify(after)).not.toContain(item.id)
  }, 30_000)
})
