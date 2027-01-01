import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

import { missing, providers } from '../plugins/contract'
import { perform, respond } from '../plugins/routes'
import { mongoStore, pluginConnections } from '../plugins/store'
import { PROJECT_AREA_TEAM_DATA } from '../team-data/projects-data'

import { AREA_LIMITS, projectGroups, projectPlacements } from './area'
import { placeNewTask } from './conversation'
import { createProjectRoutes } from './routes'
import { dropAreaOnDeparture } from './sealed-departure'
import { mongoProjectStore, projects } from './store'

import type { ProjectDoc } from './schema'
import type { Adapter } from '../plugins/adapter'
import type { Snapshot } from '../plugins/contract'
import type { Services } from '../plugins/service'
import type { TeamAuthVariables } from '@/middleware/auth'

const database = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const elsewhere = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const at = new Date('2026-12-13T18:00:00Z')
const opening = { messages: [{ id: 'm1', role: 'user' as const, parts: [] }] }
const oldKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const oldConfigKey = config.byos.linear.encryptionKey
const oldArea = config.projectsArea

function project(over: Partial<ProjectDoc> = {}): ProjectDoc {
  return {
    _id: randomUUID(),
    teamId: team,
    name: 'Power',
    folder: `power-${randomUUID().slice(0, 8)}`,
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
}

async function conversation(over: Record<string, unknown> = {}) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId: ana,
    teamId: team,
    title: 't',
    firstMessage: '',
    messageCount: 0,
    generalAccess: 'none',
    ...over,
  } as never)

  return sessionId
}

type Who = { userId: string; cli?: 'agent' | 'personal'; agentRun?: boolean }

function harness() {
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  let who: Who = { userId: ana }

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', team)
    c.set('userId', who.userId)
    c.set('teamRole', 'EDITOR')
    if (who.cli) c.set('cliToken', { id: 't1', kind: who.cli, name: 'cli' })
    if (who.agentRun) c.set('agentRun', true)
    await next()
  })
  app.route(
    '/',
    createProjectRoutes({
      memberIds: async () => [ana, bia],
      now: () => at,
      notes: () => false,
      area: () => config.projectsArea,
      management: () => false,
      deliverables: () => false,
      workflows: () => false,
      wiki: () => false,
      vault: () => false,
      owns: async (_scope, _connection, thread) => thread !== 'thread_elsewhere',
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

const chatCalls: unknown[][] = []

function plugins(userId = ana) {
  const adapter: Adapter = {
    validate() {},
    verify: async () => 'Verified',
    launch: async () => ({ id: 'x', status: 'running' }),
    status: async (_, __, remote) => remote,
    overview: async () => ({ threads: [], archived: 0, more: false }),
    thread: async () => {
      throw new Error('unused')
    },
    captains: async () => [{ id: 'captain_1', name: 'Powers', status: 'idle', needsYou: false }],
    captainMessages: async () => ({ messages: [], older: null, newer: null }),
    captainSend: async (_t, _k, captain, text) => {
      chatCalls.push(['send', captain, text])

      return { deduped: false }
    },
    captainStop: async (_t, _k, captain) => {
      chatCalls.push(['stop', captain])
    },
  }
  const plain = {
    ...adapter,
    overview: undefined,
    thread: undefined,
    captains: undefined,
    captainMessages: undefined,
    captainSend: undefined,
    captainStop: undefined,
  }
  const deps: Services = {
    store: mongoStore,
    adapters: {
      capy: adapter,
      devin: plain,
      cursor: plain,
      paradev: plain,
      t3: plain,
      cloudroom: plain,
    },
    available: () => [...providers],
    identify: async () => {
      throw missing()
    },
    notify: async () => {},
    audience: async () => 'owner',
    connectQuota: async () => 'allowed',
  }
  const scope = { teamId: team, userId }
  const send = (op: unknown) => respond(deps, scope, op) as Promise<Snapshot>
  const connect = async (provider = 'capy', name = `Checkout ${randomUUID().slice(0, 6)}`) => {
    const snapshot = await send({
      kind: 'connect',
      name,
      target: { provider, project: 'project_1' },
      token: 'only-in-the-test-vault',
      grants: {},
    })

    return snapshot.destinations.find((d) => d.name === name)!.id
  }

  return { send, connect }
}

const json = async (res: Response) => (await res.json()) as Record<string, unknown>

describe.skipIf(!database)('Projects • personal area (MEP-620)', () => {
  const open = project()
  const other = project()
  const hidden = project({ visibility: 'private', createdBy: bia })

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'aa'.repeat(32)
    config.byos.linear.encryptionKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    await connectDb()
    for (const doc of [open, other, hidden]) await mongoProjectStore.insert(doc)
  })
  beforeEach(async () => {
    config.projectsArea = true
    await projectGroups().deleteMany({ teamId: team })
    await projectPlacements().deleteMany({ teamId: team })
  })
  afterAll(async () => {
    config.projectsArea = oldArea
    if (oldKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = oldKey
    config.byos.linear.encryptionKey = oldConfigKey
    await projects().deleteMany({ teamId: team })
    await agentConversations().deleteMany({ teamId: { $in: [team, elsewhere] } })
    await projectGroups().deleteMany({ teamId: team })
    await projectPlacements().deleteMany({ teamId: team })
    await pluginConnections().deleteMany({ teamId: team })
    await closeDb()
  })

  test('the area and project rule capabilities are announced only while the area is on', async () => {
    const { call } = harness()

    config.projectsArea = false
    expect(await json(await call('GET', '/capabilities'))).toEqual({
      projects: 1,
      botProjects: 1,
      reposForBots: 1,
      projectCategories: 1,
      projectIssues: 1,
      projectIssueSplit: 1,
    })
    expect((await call('GET', `/${open._id}/area`)).status).toBe(404)
    expect((await call('POST', `/${open._id}/area/groups`, { name: 'A' })).status).toBe(404)
    const id = randomUUID()

    expect((await call('PATCH', `/${open._id}/area/groups/${id}`, { name: 'B' })).status).toBe(404)
    expect((await call('DELETE', `/${open._id}/area/groups/${id}`)).status).toBe(404)
    expect(
      (await call('PUT', `/${open._id}/area/placements`, { ref: 'task:x', groupId: null })).status,
    ).toBe(404)
    expect(await projectGroups().countDocuments({ teamId: team })).toBe(0)
    config.projectsArea = true
    expect(await json(await call('GET', '/capabilities'))).toEqual({
      projects: 1,
      botProjects: 1,
      reposForBots: 1,
      projectCategories: 1,
      projectIssues: 1,
      projectIssueSplit: 1,
      projectsArea: 1,
      projectBot: 1,
      projectAgents: 1,
      projectRules: 1,
      projectRuleExpiry: 1,
      projectRuleReceipt: 1,
    })
  })

  test('groups are made, renamed, ordered and deleted by their person', async () => {
    const { call } = harness()
    const base = `/${open._id}/area`
    const made = await call('POST', `${base}/groups`, { name: '  Lançamento  ' })

    expect(made.status).toBe(201)
    expect(made.headers.get('cache-control')).toContain('no-store')
    const first = await json(made)

    expect(first).toEqual({ id: expect.any(String), name: 'Lançamento', order: 0 })
    const second = await json(await call('POST', `${base}/groups`, { name: 'Bugs' }))

    expect(second.order).toBe(1)
    for (const name of ['', '   ', 'a\u0007b', 'x'.repeat(81), 'linha\nnova'])
      expect((await call('POST', `${base}/groups`, { name })).status).toBe(400)
    expect((await call('POST', `${base}/groups`, { name: 'A', extra: 1 })).status).toBe(400)
    const renamed = await call('PATCH', `${base}/groups/${String(first.id)}`, {
      name: 'Release',
      order: 5,
    })

    expect(await json(renamed)).toEqual({ id: first.id, name: 'Release', order: 5 })
    expect((await call('PATCH', `${base}/groups/${randomUUID()}`, { name: 'X' })).status).toBe(404)
    expect((await call('PATCH', `${base}/groups/not-a-uuid`, { name: 'X' })).status).toBe(400)
    const area = await json(await call('GET', base))

    expect(area).toEqual({
      groups: [
        { id: second.id, name: 'Bugs', order: 1 },
        { id: first.id, name: 'Release', order: 5 },
      ],
      placements: [],
    })
    expect((await call('DELETE', `${base}/groups/${String(second.id)}`)).status).toBe(204)
    expect((await call('DELETE', `${base}/groups/${String(second.id)}`)).status).toBe(404)
    expect((await json(await call('GET', base))).groups as unknown[]).toHaveLength(1)
  })

  test('at most 50 groups and 2000 placements per person and project', async () => {
    const { call } = harness()
    const base = `/${open._id}/area`
    const docs = Array.from({ length: AREA_LIMITS.groups - 1 }, (_, n) => ({
      _id: randomUUID(),
      teamId: team,
      userId: ana,
      projectId: open._id,
      name: `G${String(n)}`,
      order: n,
      createdAt: at,
      updatedAt: at,
    }))

    await projectGroups().insertMany(docs)
    const last = await json(await call('POST', `${base}/groups`, { name: 'Last' }))

    expect(last.order).toBe(AREA_LIMITS.groups - 1)
    expect((await call('POST', `${base}/groups`, { name: 'Over' })).status).toBe(409)
    expect(await projectGroups().countDocuments({ teamId: team, userId: ana })).toBe(
      AREA_LIMITS.groups,
    )
    // Another project keeps its own count.
    expect((await call('POST', `/${other._id}/area/groups`, { name: 'Ok' })).status).toBe(201)

    await projectPlacements().insertMany(
      Array.from({ length: AREA_LIMITS.placements }, (_, n) => ({
        _id: randomUUID(),
        teamId: team,
        userId: ana,
        projectId: open._id,
        ref: `task:filler-${String(n)}`,
        groupId: String(last.id),
        updatedAt: at,
      })),
    )
    const task = await conversation({ mexericaProjectId: open._id })
    const res = await call('PUT', `${base}/placements`, { ref: `task:${task}`, groupId: last.id })

    expect(res.status).toBe(409)
    expect(await projectPlacements().countDocuments({ teamId: team, ref: `task:${task}` })).toBe(0)
  })

  test('work moves between groups and back to Soltas; deleting a group keeps the task', async () => {
    const { call } = harness()
    const base = `/${open._id}/area`
    const a = await json(await call('POST', `${base}/groups`, { name: 'A' }))
    const b = await json(await call('POST', `${base}/groups`, { name: 'B' }))
    const task = await conversation({ mexericaProjectId: open._id, title: 'Keep me' })
    const ref = `task:${task}`
    const put = (groupId: unknown) => call('PUT', `${base}/placements`, { ref, groupId })
    const placements = async () => (await json(await call('GET', base))).placements

    expect((await put(a.id)).status).toBe(204)
    expect(await placements()).toEqual([{ ref, groupId: a.id }])
    expect((await put(b.id)).status).toBe(204)
    expect(await placements()).toEqual([{ ref, groupId: b.id }])
    expect((await put(null)).status).toBe(204)
    expect(await placements()).toEqual([])
    expect((await put(a.id)).status).toBe(204)
    expect((await call('DELETE', `${base}/groups/${String(a.id)}`)).status).toBe(204)
    expect(await placements()).toEqual([])
    expect(await projectPlacements().countDocuments({ teamId: team })).toBe(0)
    const kept = await agentConversations().findOne({ sessionId: task })

    expect(kept?.mexericaProjectId).toBe(open._id)
    expect(kept?.title).toBe('Keep me')
    // A placement left by a group deleted meanwhile reads as Soltas.
    await projectPlacements().insertOne({
      _id: randomUUID(),
      teamId: team,
      userId: ana,
      projectId: open._id,
      ref,
      groupId: randomUUID(),
      updatedAt: at,
    })
    expect(await placements()).toEqual([])
  })

  test('the area answers only with refs the person may still file there', async () => {
    const { call } = harness()
    const base = `/${open._id}/area`
    const a = await json(await call('POST', `${base}/groups`, { name: 'Kept' }))
    const task = await conversation({ mexericaProjectId: open._id })
    const ref = `task:${task}`

    expect((await call('PUT', `${base}/placements`, { ref, groupId: a.id })).status).toBe(204)
    expect((await json(await call('GET', base))).placements).toEqual([{ ref, groupId: a.id }])
    // The task left the project: its old placement is not handed back.
    await agentConversations().updateOne(
      { sessionId: task },
      { $set: { mexericaProjectId: randomUUID() } },
    )
    expect((await json(await call('GET', base))).placements).toEqual([])
  })

  test('only refs of this person, team and project are filed', async () => {
    const { call } = harness()
    const base = `/${open._id}/area`
    const group = await json(await call('POST', `${base}/groups`, { name: 'A' }))
    const put = (ref: unknown, groupId: unknown = group.id) =>
      call('PUT', `${base}/placements`, { ref, groupId })
    const otherProject = await conversation({ mexericaProjectId: other._id })
    const biaPrivate = await conversation({ userId: bia, mexericaProjectId: open._id })
    const biaShared = await conversation({
      userId: bia,
      mexericaProjectId: open._id,
      generalAccess: 'read',
    })
    const otherTeam = await conversation({ teamId: elsewhere, mexericaProjectId: open._id })
    const loose = await conversation()

    for (const id of [otherProject, biaPrivate, otherTeam, loose, 'missing'])
      expect((await put(`task:${id}`)).status).toBe(404)
    // A teammate's conversation the person may read is theirs to file.
    expect((await put(`task:${biaShared}`)).status).toBe(204)
    for (const ref of [
      'task:',
      'task:a/b',
      `task:${'a'.repeat(129)}`,
      'thread:abc',
      'capy:abc:thread_1',
      `capy:${randomUUID()}:`,
      `capy:${randomUUID()}:-bad`,
      `capy:${randomUUID()}:a:b`,
      { $ne: 1 },
      42,
    ])
      expect((await put(ref)).status).toBe(400)
    // A Capy connection that is not linked to this project is refused.
    const owner = plugins()
    const capy = await owner.connect()

    expect((await put(`capy:${capy}:thread_1`)).status).toBe(404)
    await owner.send({ kind: 'linkProject', id: capy, projectId: other._id })
    expect((await put(`capy:${capy}:thread_1`)).status).toBe(404)
    await owner.send({ kind: 'linkProject', id: capy, projectId: open._id })
    expect((await put(`capy:${capy}:thread_1`)).status).toBe(204)
    // A conversation the service says is of another project is refused.
    expect((await put(`capy:${capy}:thread_elsewhere`)).status).toBe(404)
    // Another person's connection, even linked to the same project, is not.
    const theirs = plugins(bia)
    const biaCapy = await theirs.connect()

    await theirs.send({ kind: 'linkProject', id: biaCapy, projectId: open._id })
    expect((await put(`capy:${biaCapy}:thread_1`)).status).toBe(404)
    // A group of another project, or of nobody, is refused.
    const elsewhereGroup = await json(
      await call('POST', `/${other._id}/area/groups`, { name: 'Other' }),
    )
    const task = await conversation({ mexericaProjectId: open._id })

    expect((await put(`task:${task}`, elsewhereGroup.id)).status).toBe(404)
    expect((await put(`task:${task}`, randomUUID())).status).toBe(404)
    expect((await put(`task:${task}`, 'nope')).status).toBe(400)
  })

  test('each person sees and changes only their own groups, in projects they see', async () => {
    const h = harness()
    const base = `/${open._id}/area`
    const mine = await json(await h.call('POST', `${base}/groups`, { name: 'Ana' }))

    h.as({ userId: bia })
    expect(await json(await h.call('GET', base))).toEqual({ groups: [], placements: [] })
    expect(
      (await h.call('PATCH', `${base}/groups/${String(mine.id)}`, { name: 'Bia' })).status,
    ).toBe(404)
    expect((await h.call('DELETE', `${base}/groups/${String(mine.id)}`)).status).toBe(404)
    const task = await conversation({ mexericaProjectId: open._id, generalAccess: 'read' })

    expect(
      (await h.call('PUT', `${base}/placements`, { ref: `task:${task}`, groupId: mine.id })).status,
    ).toBe(404)
    h.as({ userId: ana })
    expect((await h.call('GET', `/${hidden._id}/area`)).status).toBe(404)
    expect((await h.call('POST', `/${hidden._id}/area/groups`, { name: 'X' })).status).toBe(404)
    for (const who of [
      { userId: ana, cli: 'agent' as const },
      { userId: ana, cli: 'personal' as const },
      { userId: ana, agentRun: true },
    ]) {
      h.as(who)
      expect((await h.call('GET', base)).status).toBe(403)
      expect((await h.call('POST', `${base}/groups`, { name: 'X' })).status).toBe(403)
    }
    expect(await projectGroups().countDocuments({ teamId: team })).toBe(1)
  })

  test('a task opened from a group lands in it; a bad group leaves it in Soltas', async () => {
    const { call } = harness()
    const group = await json(await call('POST', `/${open._id}/area/groups`, { name: 'A' }))
    const theirs = await projectGroups().insertOne({
      _id: randomUUID(),
      teamId: team,
      userId: bia,
      projectId: open._id,
      name: 'Bia',
      order: 0,
      createdAt: at,
      updatedAt: at,
    })
    const start = (sessionId: string, groupId: unknown) =>
      placeNewTask(
        { ...opening, mexericaProjectId: open._id, mexericaProjectGroupId: groupId as string },
        { sessionId, teamId: team, userId: ana, actor: ana },
      )
    const placementOf = async (sessionId: string) =>
      (await projectPlacements().findOne({ teamId: team, ref: `task:${sessionId}` }))?.groupId

    const good = await conversation()

    expect(await start(good, group.id)).toBe(true)
    expect(await placementOf(good)).toBe(String(group.id))
    for (const bad of [randomUUID(), theirs.insertedId, 'nope', { $ne: 1 }]) {
      const task = await conversation()

      expect(await start(task, bad)).toBe(true)
      expect((await agentConversations().findOne({ sessionId: task }))?.mexericaProjectId).toBe(
        open._id,
      )
      expect(await placementOf(task)).toBeUndefined()
    }
    config.projectsArea = false
    const off = await conversation()

    expect(await start(off, group.id)).toBe(true)
    expect(await placementOf(off)).toBeUndefined()
  })

  test('linking a Capy connection to a project is the owner’s, for a project they see', async () => {
    const owner = plugins()
    const id = await owner.connect()
    const devin = await owner.connect('devin')

    config.projectsArea = false
    expect((await owner.send({ kind: 'list' })).features).toEqual(['overview'])
    await expect(
      owner.send({ kind: 'linkProject', id, projectId: open._id }),
    ).rejects.toMatchObject({ status: 404 })
    config.projectsArea = true
    const linked = await owner.send({ kind: 'linkProject', id, projectId: open._id })

    expect(linked.features).toEqual(['overview', 'projectLink', 'captainChat'])
    expect(linked.destinations.find((d) => d.id === id)?.mexericaProjectId).toBe(open._id)
    expect(linked.destinations.find((d) => d.id === devin)?.mexericaProjectId).toBeUndefined()
    await expect(
      owner.send({ kind: 'linkProject', id, projectId: hidden._id }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      owner.send({ kind: 'linkProject', id, projectId: randomUUID() }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      owner.send({ kind: 'linkProject', id: devin, projectId: open._id }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      owner.send({ kind: 'linkProject', id, projectId: 'not-a-project' }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      plugins(bia).send({ kind: 'linkProject', id, projectId: open._id }),
    ).rejects.toMatchObject({ status: 404 })
    const unchanged = await owner.send({ kind: 'list' })

    expect(unchanged.destinations.find((d) => d.id === id)?.mexericaProjectId).toBe(open._id)
  })

  test('unlinking or disconnecting takes the connection’s conversations out of every group', async () => {
    const { call } = harness()
    const base = `/${open._id}/area`
    const group = await json(await call('POST', `${base}/groups`, { name: 'A' }))
    const owner = plugins()
    const id = await owner.connect()
    const keep = await owner.connect()
    const task = await conversation({ mexericaProjectId: open._id })

    for (const conn of [id, keep])
      await owner.send({ kind: 'linkProject', id: conn, projectId: open._id })
    for (const ref of [`capy:${id}:t1`, `capy:${id}:t2`, `capy:${keep}:t1`, `task:${task}`])
      expect((await call('PUT', `${base}/placements`, { ref, groupId: group.id })).status).toBe(204)
    const refs = async () =>
      ((await json(await call('GET', base))).placements as { ref: string }[])
        .map((p) => p.ref)
        .sort((a, b) => a.localeCompare(b))

    const unlinked = await owner.send({ kind: 'linkProject', id, projectId: null })

    expect(unlinked.destinations.find((d) => d.id === id)?.mexericaProjectId).toBeUndefined()
    expect(await refs()).toEqual(
      [`capy:${keep}:t1`, `task:${task}`].sort((a, b) => a.localeCompare(b)),
    )
    await owner.send({ kind: 'disconnect', id: keep })
    expect(await refs()).toEqual([`task:${task}`])
  })

  test('who stops seeing a project, or leaves the team, loses their layout of it', async () => {
    const h = harness()
    const shared = project()

    await mongoProjectStore.insert(shared)
    const base = `/${shared._id}/area`

    await h.call('POST', `${base}/groups`, { name: 'Ana' })
    h.as({ userId: bia })
    await h.call('POST', `${base}/groups`, { name: 'Bia' })
    h.as({ userId: ana })
    const narrowed = await h.call('PATCH', `/${shared._id}`, {
      visibility: 'members',
      memberIds: [],
      expectedRevision: shared.revision,
    })

    expect(narrowed.status).toBe(200)
    expect(await projectGroups().distinct('userId', { projectId: shared._id })).toEqual([ana])
    await dropAreaOnDeparture(team, ana)
    expect(await projectGroups().countDocuments({ projectId: shared._id })).toBe(0)
  })

  test('the side chat with a captain is the person’s own, on a connection linked to a project', async () => {
    const owner = plugins()
    const id = await owner.connect()
    const chat = (op: Record<string, unknown>, who = owner) =>
      who.send({
        id,
        ...(op.kind === 'captains' ? {} : { captain: 'captain_1' }),
        ...op,
      }) as Promise<unknown>

    chatCalls.length = 0
    // Not linked to a Mexerica project yet: nothing is read or sent.
    await expect(chat({ kind: 'captains' })).rejects.toMatchObject({
      status: 404,
    })
    await owner.send({ kind: 'linkProject', id, projectId: open._id })
    expect(await chat({ kind: 'captains' })).toMatchObject({
      captains: [{ id: 'captain_1', name: 'Powers', status: 'idle', needsYou: false }],
    })
    expect(await chat({ kind: 'captainMessages' })).toMatchObject({
      messages: [],
      older: null,
      newer: null,
    })
    await chat({ kind: 'captainSend', text: '  Go on  ', clientKey: 'k'.repeat(16) })
    await chat({ kind: 'captainStop' })
    expect(chatCalls).toEqual([
      ['send', 'captain_1', 'Go on'],
      ['stop', 'captain_1'],
    ])
    // Another person, a bad captain id, both cursors, or no text: refused before any call.
    await expect(chat({ kind: 'captainStop' }, plugins(bia))).rejects.toMatchObject({
      status: 404,
    })
    for (const op of [
      { kind: 'captainStop', captain: '../x' },
      { kind: 'captainMessages', before: '0000000000000001', after: '0000000000000002' },
      { kind: 'captainSend', text: '   ', clientKey: 'k'.repeat(16) },
      { kind: 'captainSend', text: 'hi', clientKey: 'short' },
    ])
      await expect(chat(op)).rejects.toMatchObject({ status: 400 })
    expect(chatCalls).toHaveLength(2)
    // With the area off, the chat is not there either: the same 404, and nothing reaches Capy.
    config.projectsArea = false
    await expect(chat({ kind: 'captains' })).rejects.toMatchObject({ status: 404 })
    await expect(chat({ kind: 'captainStop' })).rejects.toMatchObject({ status: 404 })
    config.projectsArea = true
    expect(chatCalls).toHaveLength(2)
    // The chat never runs through the path a Bot's tools or the snapshot use.
    await expect(
      perform({} as never, { teamId: team, userId: ana }, { kind: 'captains', id }),
    ).rejects.toMatchObject({ status: 400 })
  })

  test('the registry erases the area by account and by team', async () => {
    const { call } = harness()
    const group = await json(await call('POST', `/${open._id}/area/groups`, { name: 'A' }))
    const task = await conversation({ mexericaProjectId: open._id })

    await call('PUT', `/${open._id}/area/placements`, { ref: `task:${task}`, groupId: group.id })
    const [groups, placements] = PROJECT_AREA_TEAM_DATA

    expect(PROJECT_AREA_TEAM_DATA.map((entry) => entry.collection)).toEqual([
      'mexerica_project_groups',
      'mexerica_project_placements',
    ])
    await groups!.eraseAccount!(ana)
    await placements!.eraseAccount!(ana)
    expect(await projectGroups().countDocuments({ teamId: team })).toBe(0)
    expect(await projectPlacements().countDocuments({ teamId: team })).toBe(0)
    const again = await json(await call('POST', `/${open._id}/area/groups`, { name: 'B' }))

    await call('PUT', `/${open._id}/area/placements`, { ref: `task:${task}`, groupId: again.id })
    await groups!.eraseTeam!(team)
    await placements!.eraseTeam!(team)
    expect(await projectGroups().countDocuments({ teamId: team })).toBe(0)
    expect(await projectPlacements().countDocuments({ teamId: team })).toBe(0)
  })
})
