import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { upsertConversationShell } from '@/lib/agent/db/conversations'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { items as vaultItems } from '@/lib/vault'

import { PROJECT_VAULT_TEAM_DATA } from '../../team-data/projects-data'
import { projectLimits } from '../held-limit'
import { createProjectRoutes } from '../routes'
import { mongoProjectStore, projects } from '../store'

import { projectAbove } from './above'
import { beginVaultChoices, chooseVaultItems, keepVaultOfViewers, vaultChoices } from './store'
import { listForProject, openForProject } from './tools'

import type { ProjectDoc } from '../schema'
import type { TeamAuthVariables } from '@/middleware/auth'

const database = Boolean(process.env.TEST_MONGODB_URI)
const teamId = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bruno = new ObjectId().toHexString()
const carla = new ObjectId().toHexString()
const long = new Date('2026-01-01T00:00:00Z')
const ABSENT = 'This item is not shared with this computer'
const SECRET = 'valor-que-nunca-aparece'

const project = (over: Partial<ProjectDoc> = {}): ProjectDoc => ({
  _id: randomUUID(),
  teamId,
  name: 'Loja',
  folder: `loja-${randomUUID().slice(0, 8)}`,
  repos: [],
  instructions: '',
  visibility: 'team',
  memberIds: [],
  createdBy: ana,
  revision: 1,
  createdAt: long,
  updatedAt: long,
  ...over,
})

async function talk(over: Record<string, unknown> = {}, asked = true) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    teamId,
    userId: ana,
    ...(asked
      ? {
          claudeCodePreviewContext: { activeTurnKey: 't1' },
          mexericaChromeAsks: [{ turnKey: 't1', at: new Date() }],
        }
      : {}),
    ...over,
  } as never)

  return sessionId
}

async function item(userId: string, name: string) {
  const _id = randomUUID()

  await vaultItems().insertOne({
    _id,
    userId,
    name,
    ciphertext: SECRET,
    keys: [],
    createdAt: long,
    updatedAt: long,
  })

  return _id
}

const shared = {
  vaults: [ana, bruno],
  items: [
    { userId: ana, name: 'Ana', item: 'LOJA' },
    { userId: ana, name: 'Ana', item: 'BANCO' },
    { userId: bruno, name: 'Bruno', item: 'DELE' },
  ],
}
const list = async (userId: string, sessionId: string) => {
  const got = await listForProject({ userId, teamId, sessionId }, async () => shared)

  return { ...got, items: got.items.map((one) => one.item) }
}
const open = (userId: string, sessionId: string, owner: string, name: string) =>
  openForProject(
    { userId, teamId, sessionId },
    { owner, item: name },
    async () => '/cofre/x',
  ).catch((error: Error) => error.message)

describe.skipIf(!database)('Projects • which Vault items a project may use', () => {
  let loja: ProjectDoc
  let chave: string

  const people = (rows: [string, Date][]) =>
    teams().updateOne(
      { _id: new ObjectId(teamId) },
      {
        $set: {
          members: rows.map(([id, joinedAt]) => ({
            userId: new ObjectId(id),
            role: 'EDITOR' as const,
            joinedAt,
          })),
        },
      },
      { upsert: true },
    )
  const restart = () => db().collection('mexerica_project_beginnings').deleteMany({})

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
  })
  const clean = async () => {
    await Promise.all([
      vaultChoices().deleteMany({}),
      projects().deleteMany({ teamId }),
      agentConversations().deleteMany({ teamId }),
      agentMessages().deleteMany({ userId: { $in: [ana, bruno] } }),
      projectLimits().deleteMany({ teamId }),
      vaultItems().deleteMany({ userId: { $in: [ana, bruno] } }),
      restart(),
    ])
  }

  beforeEach(async () => {
    await clean()
    await people([
      [ana, long],
      [bruno, long],
    ])
    loja = project()
    await mongoProjectStore.insert(loja)
    chave = await item(ana, 'LOJA')
    await item(ana, 'BANCO')
    await item(bruno, 'DELE')
  })
  afterAll(async () => {
    await clean()
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await closeDb()
  })

  const choose = (userId: string, items: string[], projectId = loja._id) =>
    chooseVaultItems({ teamId, projectId, userId }, items)

  test('outside a project nothing changes', async () => {
    const room = await talk()

    expect((await list(ana, room)).items).toEqual(['LOJA', 'BANCO', 'DELE'])
    expect(await open(bruno, room, ana, 'LOJA')).toBe('/cofre/x')
  })

  test('with no choice in a new project, none passes and no other vault is named', async () => {
    const room = await talk({ mexericaProjectId: loja._id })
    const got = await list(ana, room)

    expect(got.items).toEqual([])
    expect(got.vaults).toEqual([ana])
    expect(got.note).toContain('Project settings, Vault')
    expect(JSON.stringify(got)).not.toContain('BANCO')
    expect(await open(ana, room, bruno, 'DELE')).toBe(ABSENT)
    expect(await open(ana, room, bruno, 'NUNCA_EXISTIU')).toBe(ABSENT)
  })

  test('only what the person chose, and only in their own turn', async () => {
    await choose(ana, [chave])
    const room = await talk({ mexericaProjectId: loja._id })

    expect((await list(ana, room)).items).toEqual(['LOJA'])
    expect(await open(ana, room, ana, 'LOJA')).toBe('/cofre/x')
    expect(await open(ana, room, ana, 'BANCO')).toContain('Project settings, Vault')
    const his = await list(bruno, room)

    expect(his.items).toEqual([])
    expect(his.vaults).toEqual([bruno])
    expect(await open(bruno, room, ana, 'LOJA')).toBe(ABSENT)
  })

  test('a colleague’s key with the same name as a chosen one stays closed', async () => {
    await item(bruno, 'LOJA')
    await choose(ana, [chave])
    await choose(bruno, [])
    const room = await talk({ mexericaProjectId: loja._id })

    const both = {
      vaults: [ana, bruno],
      items: [ana, bruno].map((userId) => ({ userId, name: 'x', item: 'LOJA' })),
    }
    const got = await listForProject({ userId: ana, teamId, sessionId: room }, async () => both)

    expect(got.items.map((one) => one.userId)).toEqual([ana])
    expect(await open(ana, room, bruno, 'LOJA')).toBe(ABSENT)
  })

  test('a choice of none is a choice, and a key made again under the same name is another', async () => {
    const room = await talk({ mexericaProjectId: loja._id })

    await choose(ana, [chave])
    await vaultItems().deleteOne({ _id: chave })
    await item(ana, 'LOJA')
    expect((await list(ana, room)).items).toEqual([])
    await beginVaultChoices()
    await choose(ana, [])
    expect((await list(ana, room)).items).toEqual(['DELE'])
  })

  test('once a colleague joins the turn, between the list and the opening, what was chosen stops', async () => {
    await choose(ana, [chave])
    const chat = await talk({ kind: 'channel' }, false)
    const room = await talk({
      mexericaProjectId: loja._id,
      mexericaChromeAsks: [{ turnKey: 't1', at: new Date(), chats: [{ id: chat, from: 0 }] }],
    })
    const says = (index: number, id: string) =>
      agentMessages().insertOne({
        sessionId: chat,
        userId: ana,
        messageId: randomUUID(),
        index,
        role: 'user',
        parts: [],
        metadata: {
          version: 1,
          source: 'nuphos',
          sender: { type: 'user', id, displayName: 'x' },
          sentAt: long.toISOString(),
        },
      } as never)

    await says(0, ana)
    expect((await list(ana, room)).items).toEqual(['LOJA'])
    // He writes while the computer is opening it.
    const during = await openForProject(
      { userId: ana, teamId, sessionId: room },
      { owner: ana, item: 'LOJA' },
      async () => {
        await says(1, bruno)

        return '/cofre/x'
      },
    ).catch((error: Error) => error.message)

    expect(during).toContain('someone else wrote')
    expect((await list(ana, room)).items).toEqual([])
  })

  test('a turn nobody recorded, or none running, gives nothing that was chosen', async () => {
    await choose(ana, [chave])
    const idle = await talk({ mexericaProjectId: loja._id }, false)
    const unknown = await talk({
      mexericaProjectId: loja._id,
      mexericaChromeAsks: [{ turnKey: 'older', at: long }],
    })

    expect((await list(ana, idle)).items).toEqual([])
    expect((await list(ana, unknown)).items).toEqual([])
  })

  test('work under work keeps the project, with its parent gone; not with its parent moved', async () => {
    await choose(ana, [chave])
    const top = await talk({ mexericaProjectId: loja._id })
    const opened = async (parentSessionId: string) => {
      const sessionId = randomUUID()

      await upsertConversationShell({
        sessionId,
        userId: ana,
        teamId,
        firstMessage: 'x',
        locale: 'pt-BR',
        provider: 'claude-code',
        agentRuntime: 'claude-code',
        parentSessionId,
      } as never)
      await agentConversations().updateOne(
        { sessionId },
        {
          $set: {
            'claudeCodePreviewContext.activeTurnKey': 't1',
            mexericaChromeAsks: [{ turnKey: 't1', at: new Date() }],
          },
        },
      )

      return sessionId
    }
    const child = await opened(top)
    const grandchild = await opened(child)

    for (const room of [child, grandchild]) expect((await list(ana, room)).items).toEqual(['LOJA'])
    // Older work has no record of its own: it is read from above.
    await agentConversations().updateOne({ sessionId: child }, { $unset: { bornInProject: '' } })
    expect((await list(ana, child)).items).toEqual(['LOJA'])
    const other = project()

    await mongoProjectStore.insert(other)
    await agentConversations().updateOne(
      { sessionId: top },
      { $set: { mexericaProjectId: other._id } },
    )
    await choose(ana, [chave], other._id)
    await expect(list(ana, grandchild)).rejects.toThrow()
    await agentConversations().deleteOne({ sessionId: top })
    // Recorded, it stands; with no record and a parent missing, nothing can be told.
    expect(await projectAbove(grandchild, teamId)).toBe(loja._id)
    await expect(list(ana, child)).rejects.toThrow()
  })

  test('a project that cannot be read, is gone or is no longer seen gives nothing', async () => {
    await choose(ana, [chave])
    const room = await talk({ mexericaProjectId: loja._id })

    await projects().updateOne(
      { _id: loja._id },
      { $set: { visibility: 'private', createdBy: bruno } },
    )
    expect((await list(ana, room)).items).toEqual([])
    await projects().deleteOne({ _id: loja._id })
    expect((await list(ana, room)).items).toEqual([])
    const before = await talk({ mexericaProjectId: loja._id, teamId: 'outra' })

    await expect(list(ana, before)).rejects.toThrow()
    await agentConversations().deleteOne({ sessionId: before })
  })

  test('whoever was in a project goes on as before; who comes later, or comes back, starts with none', async () => {
    const own = project({ visibility: 'private', createdBy: bruno })

    await mongoProjectStore.insert(own)
    // Two servers at once, then a start again.
    await Promise.all([beginVaultChoices(), beginVaultChoices()])
    await beginVaultChoices()
    const room = await talk({ mexericaProjectId: loja._id })

    expect((await list(ana, room)).items).toEqual(['LOJA', 'BANCO', 'DELE'])
    expect((await list(bruno, room)).items).toEqual(['LOJA', 'BANCO', 'DELE'])
    // She does not see his project, so nothing of hers passes there.
    expect((await list(bruno, await talk({ mexericaProjectId: own._id }))).items).toEqual(['DELE'])
    expect(await vaultChoices().countDocuments({ teamId })).toBe(3)

    await people([
      [ana, long],
      [bruno, new Date()],
      [carla, new Date()],
    ])
    expect((await list(ana, room)).items).toEqual(['LOJA', 'BANCO'])
    const after = project({ createdAt: new Date(), updatedAt: new Date() })

    await mongoProjectStore.insert(after)
    await beginVaultChoices()
    expect((await list(ana, await talk({ mexericaProjectId: after._id }))).items).toEqual([])
  })

  test('interrupted, it goes on from the same moment and never over a choice', async () => {
    const at = new Date(Date.now() - 60_000)

    await db()
      .collection('mexerica_project_beginnings')
      .insertOne({ _id: 'vault_choices' as never, at })
    await choose(ana, [])
    await people([
      [ana, long],
      [bruno, new Date()],
    ])
    await beginVaultChoices()
    expect(
      (await vaultChoices().find({ teamId }).toArray()).map(({ userId, items }) => [userId, items]),
    ).toEqual([[ana, []]])
  })

  test('a project changed since that moment is left with none', async () => {
    await projects().updateOne({ _id: loja._id }, { $set: { updatedAt: new Date() } })
    await db()
      .collection('mexerica_project_beginnings')
      .insertOne({ _id: 'vault_choices' as never, at: new Date(Date.now() - 60_000) })
    await beginVaultChoices()
    expect(await vaultChoices().countDocuments({ teamId })).toBe(0)
  })

  test('a project of one that others come to see stops its person’s items until they choose', async () => {
    const own = project({ visibility: 'private' })

    await mongoProjectStore.insert(own)
    await beginVaultChoices()
    const room = await talk({ mexericaProjectId: own._id })

    expect((await list(ana, room)).items).toEqual(['LOJA', 'BANCO'])
    await projects().updateOne({ _id: own._id }, { $set: { visibility: 'team' } })
    // Even before the clean-up that follows the change.
    expect((await list(ana, room)).items).toEqual([])
    await keepVaultOfViewers({ ...own, visibility: 'team' })
    await projects().updateOne({ _id: own._id }, { $set: { visibility: 'private' } })
    expect((await list(ana, room)).items).toEqual([])
  })

  test('the registry erases them by account and by team', async () => {
    await choose(ana, [chave])
    await choose(bruno, [])
    await PROJECT_VAULT_TEAM_DATA.eraseAccount?.(ana)
    expect(await vaultChoices().countDocuments({ teamId })).toBe(1)
    await PROJECT_VAULT_TEAM_DATA.eraseTeam?.(teamId)
    expect(await vaultChoices().countDocuments({ teamId })).toBe(0)
  })

  test('each person reads and changes only their own choice, signed in to an app', async () => {
    let who: { userId: string; session?: string; cli?: 'agent' | 'personal'; run?: boolean } = {
      userId: ana,
      session: 's1',
    }
    let on = true
    const app = new Hono<{ Variables: TeamAuthVariables }>()

    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      c.set('teamId', teamId)
      c.set('userId', who.userId)
      c.set('teamRole', 'ADMINISTRATOR')
      if (who.session) c.set('sessionId', who.session)
      if (who.cli) c.set('cliToken', { id: 't1', kind: who.cli, name: 'cli' })
      if (who.run) c.set('agentRun', {} as never)
      await next()
    })
    app.route('/', createProjectRoutes({ notes: () => false, area: () => false, vault: () => on }))
    const path = `/${loja._id}/vault`
    const put = (items: string[]) =>
      app.request(path, {
        method: 'PUT',
        body: JSON.stringify({ items }),
        headers: { 'content-type': 'application/json' },
      })
    const his = (await vaultItems().findOne({ userId: bruno }))!._id

    await item(ana, 'mexerica.project-notes.k1')
    expect(await (await app.request(path)).json()).toEqual({
      before: false,
      items: [
        { id: expect.any(String), name: 'BANCO', on: false },
        { id: chave, name: 'LOJA', on: false },
      ],
      audience: { team: true, version: expect.any(String), people: ['', ''] },
      shared: [],
    })
    const saved = await (await put([chave, his, 'nada'])).text()

    expect(saved).not.toContain(SECRET)
    expect((await vaultChoices().findOne({ userId: ana }))?.items).toEqual([chave])
    who = { userId: bruno, session: 's2' }
    expect(await (await app.request(path)).text()).not.toContain('LOJA')

    for (const refused of [
      { userId: ana },
      { userId: ana, session: 's1', cli: 'personal' as const },
      { userId: ana, session: 's1', cli: 'agent' as const },
      { userId: ana, session: 's1', run: true },
    ]) {
      who = refused
      expect([403, 404]).toContain((await app.request(path)).status)
      expect([403, 404]).toContain((await put([])).status)
    }
    who = { userId: ana, session: 's1' }
    on = false
    expect((await app.request(path)).status).toBe(404)
    // Off hides the page; the choice still holds.
    const room = await talk({ mexericaProjectId: loja._id })

    expect((await list(ana, room)).items).toEqual(['LOJA'])
  })
})
