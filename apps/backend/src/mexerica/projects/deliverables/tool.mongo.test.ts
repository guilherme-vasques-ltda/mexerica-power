import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { closeDb, connectDb } from '@/lib/db'

import { mongoProjectStore, projects } from '../store'

import { deliverableVersions } from './history'
import { deliverables } from './store'
import { DELIVERABLES_TOOL, projectDeliverablesToolModule } from './tool'

import type { ProjectDoc } from '../schema'
import type { ToolDeps } from './tool'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { NuphosTeamRole } from '@/lib/identity/types'

const database = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const at = new Date('2026-12-19T18:00:00Z')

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

async function bot(projectId: string, over: Record<string, unknown> = {}) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId: ana,
    teamId: team,
    title: 'Bot',
    firstMessage: '',
    messageCount: 0,
    avatar: '05-rembrandt',
    mexericaProjectId: projectId,
    ...over,
  } as never)

  return {
    userId: ana,
    teamId: team,
    sessionId,
    turnKey: 'turn',
    locale: 'pt-BR',
  } as PreviewToolContext
}

const deps = (role: NuphosTeamRole = 'EDITOR'): ToolDeps => ({
  enabled: () => true,
  audience: () => Promise.resolve('private'),
  role: () => Promise.resolve(role),
})

async function call(ctx: PreviewToolContext, args: Record<string, unknown>, role?: NuphosTeamRole) {
  const handler = (await projectDeliverablesToolModule(ctx, deps(role))).handlers(ctx)[
    DELIVERABLES_TOOL
  ]

  if (!handler) throw new Error('tool missing')

  return handler(args)
}

describe.skipIf(!database)('the deliverables tool in Mongo', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
  })

  afterAll(async () => {
    await projects().deleteMany({ teamId: team })
    await deliverables().deleteMany({ teamId: team })
    await deliverableVersions().deleteMany({ teamId: team })
    await agentConversations().deleteMany({ teamId: team })
    await closeDb()
  })

  test('writes into the conversation’s project as a Bot, never the one the model names', async () => {
    const own = await made()
    const elsewhere = await made()
    const ctx = await bot(own._id)
    const created = await call(ctx, {
      action: 'create',
      kind: 'walkthrough',
      title: 'Guia',
      projectId: elsewhere._id,
    })

    expect(created.isError).toBeUndefined()
    const rows = await deliverables().find({ teamId: team }).toArray()

    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      projectId: own._id,
      source: { by: 'bot', userId: ana, botId: ctx.sessionId, sessionId: ctx.sessionId },
    })
    const id = rows[0]!._id

    expect(
      (await call(ctx, { action: 'update', id, expectedRevision: 1, status: 'done' })).isError,
    ).toBeUndefined()
    const stale = await call(ctx, { action: 'update', id, expectedRevision: 1, title: 'Outro' })

    expect(stale.isError).toBe(true)
    expect(await deliverables().findOne({ _id: id })).toMatchObject({
      status: 'done',
      title: 'Guia',
      revision: 2,
    })
    expect(
      (await call(ctx, { action: 'create', kind: 'plan', title: 'P' }, 'VIEWER')).isError,
    ).toBe(true)
    expect(await deliverables().countDocuments({ teamId: team })).toBe(1)
  })

  test('a Task under a Bot writes with the Bot’s id and keeps its own conversation', async () => {
    const own = await made()
    const lume = await bot(own._id)
    const task = await bot(own._id, { avatar: undefined, parentSessionId: lume.sessionId })
    const author = {
      by: 'bot' as const,
      userId: ana,
      botId: lume.sessionId,
      sessionId: task.sessionId,
    }

    expect(
      (await call(task, { action: 'create', kind: 'plan', title: 'Plano' })).isError,
    ).toBeUndefined()
    const row = await deliverables().findOne({ teamId: team, title: 'Plano' })

    expect(row?.source).toEqual(author)
    await call(task, { action: 'update', id: row?._id, expectedRevision: 1, content: 'v2' })
    expect(
      (await deliverableVersions().find({ deliverableId: row?._id }).toArray()).map(
        (version) => version.author,
      ),
    ).toEqual([author, author])
  })

  test('a version saved through the Bot is the sender’s, and a Viewer saves none', async () => {
    const own = await made()
    const ctx = await bot(own._id)
    const roles: Record<string, NuphosTeamRole> = {
      [ana]: 'EDITOR',
      [bia]: 'EDITOR',
      vera: 'VIEWER',
    }
    const as = async (userId: string, args: Record<string, unknown>) => {
      const turn = { ...ctx, userId }
      const handler = (
        await projectDeliverablesToolModule(turn, {
          enabled: () => true,
          audience: () => Promise.resolve('team'),
          role: (id) => Promise.resolve(roles[id] ?? null),
        })
      ).handlers(turn)[DELIVERABLES_TOOL]

      if (!handler) throw new Error('tool missing')

      return handler(args)
    }

    expect(
      (await as(bia, { action: 'create', kind: 'plan', title: 'Da Bia' })).isError,
    ).toBeUndefined()
    const row = await deliverables().findOne({ teamId: team, title: 'Da Bia' })

    expect(row?.source).toMatchObject({ by: 'bot', userId: bia })
    expect(
      (await as(bia, { action: 'update', id: row?._id, expectedRevision: 1, content: 'v2' }))
        .isError,
    ).toBeUndefined()
    const update = { action: 'update', id: row?._id, expectedRevision: 2, content: 'v3' }

    expect((await as('vera', update)).isError).toBe(true)
    expect((await as('vera', { action: 'create', kind: 'plan', title: 'Da Vera' })).isError).toBe(
      true,
    )
    const versions = await deliverableVersions().find({ deliverableId: row?._id }).toArray()

    expect(versions.map((version) => version.author.userId)).toEqual([bia, bia])
    expect(await deliverables().findOne({ _id: row?._id })).toMatchObject({ content: 'v2' })
    expect(await deliverables().countDocuments({ teamId: team, title: 'Da Vera' })).toBe(0)
  })

  test('a Bot others talk to in a project not everyone sees gets no tool', async () => {
    const hidden = await made({ visibility: 'members', memberIds: [ana] })
    const shared = await bot(hidden._id, { participantIds: [bia] })
    const alone = await bot(hidden._id)

    expect((await projectDeliverablesToolModule(shared, deps())).definitions).toEqual([])
    expect((await projectDeliverablesToolModule(alone, deps())).definitions).toHaveLength(1)
  })
})
