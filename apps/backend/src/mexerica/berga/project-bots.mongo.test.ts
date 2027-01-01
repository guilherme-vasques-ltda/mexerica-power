// Berga and the projects' own Agents (MEP-2778): who sees which project, who may give its Agent work,
// and where that work shows. Real stores in an isolated MongoDB; only the turn itself is replaced.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { createBot } from '@/lib/agent/bots'
import { agentConversations } from '@/lib/agent/db/shared'
import { deliverTaskReport } from '@/lib/agent/task-report-delivery'
import { taskReports } from '@/lib/agent/task-reports'
import { closeDb, connectDb } from '@/lib/db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useThreadRuntime } from '@/lib/test/doubles/thread-runtime'

import { openProjectBot } from '../projects/bot'
import { observerMayReach } from '../reserved-bots/boundary'
import { createProject, deleteProject, updateProject } from '../projects/service'
import { mongoProjectStore, projects } from '../projects/store'

import { taskFor } from './decision/watch'
import {
  bergaDispatchDeps,
  dispatchBerga,
  listBergaRequests,
  recoverBergaDispatch,
  setupBergaDispatch,
} from './dispatch'
import { correctionStep } from './dispatch-corrections'
import { eligibleBot } from './dispatch-deps'
import { bergaRequests } from './dispatch-store'
import { bergaProjects } from './project-bots'
import { bergaInstructions } from './prompt'
import { catalogBerga, pickBergaRoute } from './routing'
import { registerBerga } from './routes'
import { towerPage } from './tower'

import type { ProjectActor, ProjectDeps } from '../projects/service'
import type { AgentConversation } from '@/lib/agent/db/shared'

const id = () => new ObjectId().toHexString()
const TEAM = id()
const ANA = id()
const BIA = id()
const BERGA = { [ANA]: id(), [BIA]: id() }
const INBOX = id()
const ana = { teamId: TEAM, userId: ANA }
const bia = { teamId: TEAM, userId: BIA }
const turns: { sessionId: string; text: string }[] = []
const started: { taskId: string; prompt: string }[] = []
const real = { ...bergaDispatchDeps }
const flags = { berga: config.mexericaBergaProjects, area: config.projectsArea }

useRedis({ redisEnabled: () => true })
useIdentity({
  getTeamMembership: () => Promise.resolve({ role: 'MEMBER' } as never),
  getTeamMembers: () => Promise.resolve([]),
})
useAgentRunStore({
  getActiveAgentRunForSession: () => Promise.resolve(null),
  getActiveAgentRunsForSessions: (rows: unknown[]) => Promise.resolve(rows.map(() => null)),
  readRunChannels: () => Promise.resolve([]),
} as never)
useThreadRuntime({
  assertThreadRuntime: () => Promise.resolve(undefined),
  currentPick: () => ({}),
  setThreadModel: () => Promise.resolve({}),
})
useConversationTurn({
  executeConversationTurn: (data, _target, text) => {
    turns.push({ sessionId: data.targetSessionId, text })

    return Promise.resolve()
  },
})

const live: ProjectDeps = {
  store: mongoProjectStore,
  memberIds: async () => [ANA, BIA],
  now: () => new Date(),
}
const as = (userId: string): ProjectActor => ({ teamId: TEAM, userId, role: 'ADMINISTRATOR' })
const make: typeof createBot = (userId, teamId, bypass, bot, sessionId) =>
  createBot(userId, teamId, bypass, { ...bot, agentRuntime: 'claude-code' }, sessionId)

async function project(name: string, userId = ANA, visibility: 'private' | 'team' = 'private') {
  return createProject(live, as(userId), {
    name,
    repos: [],
    instructions: '',
    visibility,
    memberIds: [],
  })
}
const open = async (projectId: string, userId = ANA) =>
  (await openProjectBot(live, as(userId), projectId, 'pt-BR', { create: make })).sessionId

const row = (sessionId: string, userId: string, extra: Partial<AgentConversation>) => ({
  sessionId,
  userId,
  teamId: TEAM,
  title: 'Chat',
  firstMessage: '',
  messageCount: 0,
  createdAt: new Date(),
  lastActiveAt: new Date(),
  ...extra,
})
const asks = (userId: string, sessionId = BERGA[userId]!) => ({
  userId,
  teamId: TEAM,
  sessionId,
  locale: 'pt-BR',
})
const step = (botId: string, extra: { dependsOn?: number[] } = {}) => ({
  botId,
  title: 'Corrigir o preço',
  prompt: 'Corrija o preço do vaso azul.',
  ...extra,
})
const clean = async () => {
  await agentConversations().deleteMany({ teamId: TEAM })
  await projects().deleteMany({ teamId: TEAM })
  await bergaRequests().deleteMany({ teamId: TEAM })
  await taskReports().deleteMany({ teamId: TEAM })
}

async function finish(taskId: string, botId: string) {
  const reportId = id()
  const data = { outcome: 'done', evidence: 'Li o preço na página.' }

  await taskReports().insertOne({
    _id: reportId,
    userId: ANA,
    teamId: TEAM,
    sessionId: taskId,
    parentSessionId: botId,
    reportId,
    status: 'done',
    summary: 'O vaso azul custa R$ 80.',
    data,
    createdAt: new Date(),
  })
  await agentConversations().updateOne(
    { sessionId: taskId },
    {
      $set: {
        taskReport: { id: reportId, status: 'done', summary: 'Pronto', data, at: new Date() },
      },
    },
  )
  await deliverTaskReport(reportId)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Berga and the projects’ Agents', () => {
  beforeAll(async () => {
    registerBerga()
    await connectDb()
    await setupBergaDispatch()
  }, 60_000)
  afterAll(async () => {
    await clean()
    Object.assign(bergaDispatchDeps, real)
    config.mexericaBergaProjects = flags.berga
    config.projectsArea = flags.area
    await closeDb()
  })
  beforeEach(async () => {
    await clean()
    turns.length = 0
    started.length = 0
    config.mexericaBergaProjects = true
    config.projectsArea = true
    await agentConversations().insertMany([
      row(BERGA[ANA]!, ANA, { title: 'Berga', metadata: { source: 'agent.berga' } as never }),
      row(BERGA[BIA]!, BIA, { title: 'Berga', metadata: { source: 'agent.berga' } as never }),
      row(INBOX, ANA, { title: 'Inbox', avatar: 'base', agentRuntime: 'claude-code' }),
    ] as never)
    Object.assign(bergaDispatchDeps, real, {
      startTurn: (data: { targetSessionId: string; prompt: string }) => {
        started.push({ taskId: data.targetSessionId, prompt: data.prompt })

        return Promise.resolve()
      },
      stopThread: () => Promise.resolve(),
      pickRoute: () => Promise.resolve({ reason: 'Bot machine' }),
      releaseRoute: () => Promise.resolve(),
    })
  })

  test('each person’s Berga lists only the projects that person sees, with why one takes no work', async () => {
    const shop = await project('Loja Aurora')
    const fair = await project('Feira')
    const team = await project('Campanha', BIA, 'team')
    const bot = await open(shop._id)

    expect(await bergaProjects(ana)).toEqual({
      projects: [
        { id: team._id, name: 'Campanha', unavailable: 'shared' },
        { id: fair._id, name: 'Feira', unavailable: 'not_opened' },
        { id: shop._id, name: 'Loja Aurora', botId: bot },
      ],
    })
    expect(JSON.stringify(await bergaProjects(bia))).not.toMatch(/Aurora|Feira/u)
    // The list of Bots stays as it was: a project's Agent is offered with its project only.
    expect(JSON.stringify(await catalogBerga(ana))).not.toContain(bot)
    expect(bergaInstructions()).toContain('not_opened')
  })

  test('a request reaches the project’s Agent, shows in both places alike and comes back', async () => {
    const shop = await project('Loja Aurora')
    const bot = await open(shop._id)
    const request = await dispatchBerga(asks(ANA), 'turn-1', [step(bot)])
    const place = { id: shop._id, name: 'Loja Aurora' }

    expect(request.steps[0]).toMatchObject({ botId: bot, project: place, status: 'running' })
    const taskId = started[0]!.taskId

    expect(await agentConversations().findOne({ sessionId: taskId })).toMatchObject({
      userId: ANA,
      parentSessionId: bot,
      mexericaProjectId: shop._id,
      projectBotId: bot,
    })
    // Berga follows the step it gave, though it writes nothing in it.
    const doc = (await bergaRequests().findOne({ teamId: TEAM }))!

    expect(await correctionStep(doc, doc.steps[0]!)).toMatchObject({ sessionId: taskId })
    expect(
      await taskFor({ ...asks(ANA), originSessionId: BERGA[ANA]! } as never, taskId),
    ).toMatchObject({ sessionId: taskId })
    await finish(taskId, bot)
    const [view] = await listBergaRequests(ana)

    expect(view).toMatchObject({ status: 'done', steps: [{ status: 'done', project: place }] })
    const item = (await towerPage(ana)).items.find((one) => one.sessionId === taskId)

    expect(item).toMatchObject({ status: 'done', project: place })
    expect(turns.map(({ sessionId }) => sessionId)).toEqual([BERGA[ANA]!])
    expect(turns[0]!.text).toContain('R$ 80')
    // The teammate reads none of it, and the Agent itself still reaches nothing outside its project.
    expect(JSON.stringify(await listBergaRequests(bia))).toBe('[]')
    expect(JSON.stringify(await towerPage(bia))).not.toMatch(/Aurora|preço/u)
    expect(await observerMayReach(taskId, INBOX)).toBe(false)
  })

  test('nobody else gets through: a teammate, another Bot, a borrowed chat or a switch that is off', async () => {
    const shop = await project('Loja Aurora')
    const bot = await open(shop._id)

    await expect(dispatchBerga(asks(BIA), 'bia', [step(bot)])).rejects.toMatchObject({
      status: 409,
    })
    await expect(dispatchBerga(asks(ANA, INBOX), 'inbox', [step(bot)])).rejects.toThrow(
      'a project’s Bot',
    )
    await expect(eligibleBot(ana, bot, BERGA[BIA]!)).rejects.toThrow('a project’s Bot')
    for (const flag of ['mexericaBergaProjects', 'projectsArea'] as const) {
      config[flag] = false
      expect(await bergaProjects(ana)).toBeUndefined()
      expect(bergaInstructions()).not.toContain('not_opened')
      await expect(dispatchBerga(asks(ANA), flag, [step(bot)])).rejects.toThrow('a project’s Bot')
      config[flag] = true
    }
    const target = (await agentConversations().findOne({ sessionId: bot }))!

    config.mexericaBergaProjects = false
    await expect(pickBergaRoute(ana, target, step(bot))).rejects.toMatchObject({
      details: { reason: 'not_a_bot' },
    })
    expect(started).toHaveLength(0)
    expect(await bergaRequests().countDocuments({ teamId: TEAM })).toBe(0)
  })

  test('a reserved project’s Agent is neither offered nor given work', async () => {
    const shop = await project('Loja Aurora')
    const bot = await open(shop._id)

    await agentConversations().updateOne({ sessionId: bot }, { $set: { reservedFromBots: true } })
    expect((await bergaProjects(ana))?.projects[0]?.botId).toBeUndefined()
    await expect(eligibleBot(ana, bot, BERGA[ANA]!)).rejects.toThrow('a project’s Bot')
  })

  test('access is read again before each step: a project shared or deleted meanwhile starts nothing more', async () => {
    for (const change of ['share', 'delete'] as const) {
      const shop = await project('Loja Aurora')
      const bot = await open(shop._id)

      started.length = 0
      await dispatchBerga(asks(ANA), change, [step(bot), step(bot, { dependsOn: [0] })])
      expect(started).toHaveLength(1)
      if (change === 'share')
        await updateProject(live, as(ANA), shop._id, {
          expectedRevision: shop.revision,
          visibility: 'team',
        })
      else await deleteProject(live, as(ANA), shop._id)
      await finish(started[0]!.taskId, bot)
      await recoverBergaDispatch()
      expect(started).toHaveLength(1)
      expect((await bergaRequests().findOne({ turnKey: change }))?.steps[1]?.status).toBe('failed')
    }
  })

  test('a project’s Agent waits only on its own steps', async () => {
    const shop = await project('Loja Aurora')
    const bot = await open(shop._id)

    await expect(
      dispatchBerga(asks(ANA), 'mixed', [step(INBOX), step(bot, { dependsOn: [0] })]),
    ).rejects.toMatchObject({ code: 'berga_steps_invalid' })
    await dispatchBerga(asks(ANA), 'apart', [step(INBOX), step(bot)])
    expect(started).toHaveLength(2)
  })
})
