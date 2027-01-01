import { createHash, randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

import { PROJECT_FOLDERS_TEAM_DATA } from '../team-data/projects-data'

import { keepFoldersOfViewers, projectFolders, repoNamesOn } from './folders'
import { projectBlock, renderProjectBlock } from './prompt'
import { createProjectRoutes } from './routes'
import { mongoProjectStore, projects } from './store'

import type { ProjectDoc } from './schema'
import type { TeamAuthVariables } from '@/middleware/auth'

const database = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const at = new Date('2026-12-19T18:00:00Z')
const notebook = 'a'.repeat(32)
const desktop = 'b'.repeat(32)

function project(over: Partial<ProjectDoc> = {}): ProjectDoc {
  return {
    _id: randomUUID(),
    teamId: team,
    name: 'Loja',
    folder: `loja-${randomUUID().slice(0, 8)}`,
    repos: [
      { fullName: 'acme/site', branch: 'main' },
      { fullName: 'acme/api', branch: 'main' },
    ],
    instructions: '',
    visibility: 'team',
    memberIds: [],
    createdBy: ana,
    revision: 1,
    createdAt: at,
    updatedAt: at,
    ...over,
  }
}

type Who = { userId: string; cli?: 'agent' | 'personal'; session?: string }

function harness(on = true) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  let who: Who = { userId: ana }

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', team)
    c.set('userId', who.userId)
    c.set('teamRole', 'EDITOR')
    if (who.session) c.set('sessionId', who.session)
    if (who.cli) c.set('cliToken', { id: 't1', kind: who.cli, name: 'cli' })
    await next()
  })
  app.route(
    '/',
    createProjectRoutes({
      memberIds: async () => [ana, bia],
      now: () => at,
      notes: () => false,
      area: () => false,
      management: () => on,
    }),
  )
  const call = (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
    })

  return {
    call,
    as: (next: Who) => {
      who = next
    },
  }
}

const report = {
  label: 'Notebook da Ana',
  folder: 'chosen',
  repos: [
    { fullName: 'acme/site', state: 'ready' },
    { fullName: 'acme/api', state: 'missing' },
  ],
}

describe.skipIf(!database)('Projects • folders on each computer', () => {
  const open = project()
  const hidden = project({ visibility: 'private', createdBy: bia })

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
    for (const doc of [open, hidden]) await mongoProjectStore.insert(doc)
  })
  beforeEach(async () => {
    await projectFolders().deleteMany({ teamId: team })
  })
  afterAll(async () => {
    await projects().deleteMany({ teamId: team })
    await projectFolders().deleteMany({ teamId: team })
    await closeDb()
  })

  test('where the reserved Bots work is told to the project’s only person, in the app, about a computer of theirs', async () => {
    const { call, as } = harness()
    const own = project({ visibility: 'private' })
    const bot = randomUUID()
    const placed = (sessionId: string, userId: string, path: string, more = {}) => ({
      sessionId,
      teamId: team,
      userId,
      title: 'x',
      workspace: {
        path,
        runtimeId: localRuntimeId({ userId, deviceId: 'mesa', provider: 'claude-code' }),
      },
      ...more,
    })
    const ask = (id: string) => call('GET', `/${id}/reserved-folders/mesa`)

    await mongoProjectStore.insert(own)
    await agentConversations().insertMany([
      placed(bot, ana, '/casa/reservado', { reservedFromBots: true }),
      placed(randomUUID(), ana, '/casa/comum'),
      placed(randomUUID(), bia, '/casa/da-bia', { reservedFromBots: true }),
    ] as never)
    try {
      as({ userId: ana, session: 's' })
      expect(await (await ask(own._id)).json()).toEqual({ apart: ['/casa/reservado'] })
      expect((await ask(open._id)).status).toBe(404)
      as({ userId: bia, session: 's' })
      expect((await ask(own._id)).status).toBe(404)
      as({ userId: ana })
      expect((await ask(own._id)).status).toBe(404)
      as({ userId: ana, session: 's', cli: 'personal' })
      expect((await ask(own._id)).status).toBe(404)
      as({ userId: ana, session: 's', cli: 'agent' })
      expect((await ask(own._id)).status).toBe(403)
    } finally {
      await agentConversations().deleteMany({ teamId: team })
    }
  })

  test('each computer reports its own state; a person reads only their own computers', async () => {
    const { call, as } = harness()

    expect((await call('PUT', `/${open._id}/folders/${notebook}`, report)).status).toBe(200)
    await call('PUT', `/${open._id}/folders/${desktop}`, {
      ...report,
      label: 'Mesa',
      folder: 'moved',
    })
    await call('PUT', `/${open._id}/folders/${notebook}`, { ...report, label: 'Notebook' })
    const read = (await (await call('GET', `/${open._id}/folders`)).json()) as {
      computers: { device: string; label: string; folder: string; repos: unknown[] }[]
    }

    expect(read.computers.map((item) => [item.device, item.label, item.folder])).toEqual([
      [notebook, 'Notebook', 'chosen'],
      [desktop, 'Mesa', 'moved'],
    ])
    expect(read.computers[0]?.repos).toEqual(report.repos)
    expect(Object.keys(read.computers[0] ?? {}).sort((a, b) => a.localeCompare(b))).toEqual([
      'device',
      'folder',
      'label',
      'repos',
      'updatedAt',
    ])
    as({ userId: bia })
    expect(await (await call('GET', `/${open._id}/folders`)).json()).toEqual({ computers: [] })
  })

  test('repositories not in the project are dropped, and a path never fits', async () => {
    const { call } = harness()
    const saved = await call('PUT', `/${open._id}/folders/${notebook}`, {
      ...report,
      repos: [...report.repos, { fullName: 'other/secret', state: 'ready' }],
    })

    expect(((await saved.json()) as { repos: unknown[] }).repos).toEqual(report.repos)
    for (const bad of [
      { ...report, path: '/Users/ana/loja' },
      { ...report, repos: [{ fullName: '/Users/ana/loja', state: 'ready' }] },
      { ...report, folder: 'somewhere' },
      { ...report, label: '' },
    ])
      expect((await call('PUT', `/${open._id}/folders/${notebook}`, bad)).status).toBe(400)
    expect((await call('PUT', `/${open._id}/folders/not-a-ref`, report)).status).toBe(400)
  })

  test('the Agent is told the name a linked repository has on the computer it runs on, never where it is', async () => {
    const { call } = harness()
    const device = 'notebook-da-ana'
    const ref = createHash('sha256')
      .update(`mexerica-project-folders\0${device}`)
      .digest('hex')
      .slice(0, 32)
    const put = (name: string) =>
      call('PUT', `/${open._id}/folders/${ref}`, {
        ...report,
        repos: [{ fullName: 'acme/site', state: 'ready', name }, report.repos[1]],
      })
    const runtimeId = localRuntimeId({ userId: ana, deviceId: device, provider: 'claude-code' })

    for (const bad of ['../site', '/Users/ana/site', 'site`', 'a b', '.', ''])
      expect((await put(bad)).status).toBe(400)
    expect((await put('site-2')).status).toBe(200)
    const names = await repoNamesOn(open, runtimeId)

    expect([...names]).toEqual([['acme/site', 'site-2']])
    const told = renderProjectBlock(open, '/x', [], [], false, '', names)

    expect(told).toContain('`./site-2`, or `./site` when that one is not there')
    expect(told).toContain('→ `./api`')
    // The project's own Agent has no folder of its own, only the computer it runs on.
    for (const place of [
      { runtimeId },
      { workspace: { kind: 'folder' as const, path: '/x', runtimeId } },
    ])
      expect(
        await projectBlock({ teamId: team, userId: ana, mexericaProjectId: open._id, ...place }),
      ).toContain('/site-2`')
    for (const other of [
      undefined,
      'not-a-local-runtime',
      localRuntimeId({ userId: ana, deviceId: 'mesa', provider: 'claude-code' }),
      localRuntimeId({ userId: bia, deviceId: device, provider: 'claude-code' }),
    ])
      expect((await repoNamesOn(open, other)).size).toBe(0)
  })

  test('a project the person does not see answers as missing, and nothing is kept', async () => {
    const { call } = harness()

    expect((await call('PUT', `/${hidden._id}/folders/${notebook}`, report)).status).toBe(404)
    expect((await call('GET', `/${hidden._id}/folders`)).status).toBe(404)
    expect(await projectFolders().countDocuments({ teamId: team })).toBe(0)
  })

  test('off, or from an agent, every folder route is refused', async () => {
    const off = harness(false)

    expect((await off.call('GET', `/${open._id}/folders`)).status).toBe(404)
    const { call, as } = harness()

    as({ userId: ana, cli: 'agent' })
    expect((await call('PUT', `/${open._id}/folders/${notebook}`, report)).status).toBe(403)
  })

  test('forgetting a computer, losing sight of the project and deleting it clear the states', async () => {
    const { call, as } = harness()
    const shared = project({ visibility: 'members', memberIds: [bia] })

    await mongoProjectStore.insert(shared)
    await call('PUT', `/${shared._id}/folders/${notebook}`, report)
    await call('PUT', `/${shared._id}/folders/${desktop}`, report)
    expect((await call('DELETE', `/${shared._id}/folders/${desktop}`)).status).toBe(204)
    as({ userId: bia })
    await call('PUT', `/${shared._id}/folders/${notebook}`, report)
    expect(await projectFolders().countDocuments({ projectId: shared._id })).toBe(2)
    await keepFoldersOfViewers({ ...shared, memberIds: [] })
    expect(
      (await projectFolders().find({ projectId: shared._id }).toArray()).map((doc) => doc.userId),
    ).toEqual([ana])
    as({ userId: ana })
    expect((await call('DELETE', `/${shared._id}`)).status).toBe(204)
    expect(await projectFolders().countDocuments({ projectId: shared._id })).toBe(0)
  })

  test('the registry erases them by account and by team', async () => {
    const { call, as } = harness()

    await call('PUT', `/${open._id}/folders/${notebook}`, report)
    as({ userId: bia })
    await call('PUT', `/${open._id}/folders/${notebook}`, report)
    await PROJECT_FOLDERS_TEAM_DATA.eraseAccount?.(ana)
    expect(
      (await projectFolders().find({ teamId: team }).toArray()).map((doc) => doc.userId),
    ).toEqual([bia])
    await PROJECT_FOLDERS_TEAM_DATA.eraseTeam?.(team)
    expect(await projectFolders().countDocuments({ teamId: team })).toBe(0)
  })
})
