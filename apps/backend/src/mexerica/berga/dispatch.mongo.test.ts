// BERGA delegation against a real MongoDB, through the native Task and report paths.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations } from '@/lib/agent/db/shared'
import { deliverTaskReport } from '@/lib/agent/task-report-delivery'
import { taskReports } from '@/lib/agent/task-reports'
import { mergeToolHandlers } from '@/lib/claude-code-preview/preview-tool-context'
import { closeDb, connectDb, db } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useMemoryAudience } from '@/lib/test/doubles/memory-audience'
import { useRedis } from '@/lib/test/doubles/redis'
import { useThreadRuntime } from '@/lib/test/doubles/thread-runtime'
import { BERGA_TEAM_DATA } from '@/mexerica/team-data/berga-data'

import { entries } from '../notebooks/store'
import { deliverables } from '../projects/deliverables/store'
import { projects } from '../projects/store'

import { freshHandoff } from './autonomy-handoff'
import { defaultGateDeps } from './autopilot-gate'
import {
  bergaDispatchDeps,
  dispatchBerga,
  listBergaRequests,
  recoverBergaDispatch,
  setupBergaDispatch,
  stopBerga,
} from './dispatch'
import { recheckCeilings, startOverCeiling } from './dispatch-ceiling'
import { claimStep } from './dispatch-claims'
import { recheckMethod, requiredMethodRead } from './dispatch-method'
import { pauseBerga, resumePausedBerga, readBergaPause } from './dispatch-pause'
import { checkProgress, ingestReport, startStep } from './dispatch-step'
import { stopBergaStep } from './dispatch-stop'
import { bergaRequests, LIMITS } from './dispatch-store'
import { proposals } from './proposal-store'
import { confirmReviewerExecution } from './reviewer-evidence'
import { routePolicies } from './routing-policy'
import { refuse } from './routing-text'
import { answerBergaProposal, proposeBerga } from './proposals'
import { registerBerga } from './routes'
import { leaderTools } from './tools'

import type { BergaStep } from './dispatch'
import type { AgentConversation } from '@/lib/agent/db'
import type { TaskStatus } from '@/lib/agent/task-reports'

const id = () => new ObjectId().toHexString()
const USER = id()
const OTHER = id()
const TEAM = id()
const BERGA = id()
const INBOX = id()
const AGENDA = id()
const actor = { userId: USER, teamId: TEAM, sessionId: BERGA, locale: 'pt-BR' }
const scope = { teamId: TEAM, userId: USER }

let redisOn = true
let members = new Set([USER])
const turns: { sessionId: string; messageId: string; text: string; speaksIn?: string }[] = []
const started: { botId: string; taskId: string; prompt: string }[] = []
const wakeMarks: { messageId: string; bergaWake: unknown }[] = []
const stopped: string[] = []
const routes: { botId: string; key: string; locale: string }[] = []
const released: string[] = []
const real = { ...bergaDispatchDeps }

useMemoryAudience({ memoryAudience: () => Promise.resolve('private') })
useRedis({ redisEnabled: () => redisOn })
useIdentity({
  getTeamMembership: (userId: string) =>
    Promise.resolve(members.has(userId) ? { role: 'MEMBER' } : null),
})
useAgentRunStore({
  getActiveAgentRunForSession: () => Promise.resolve(null),
  readRunChannels: () => Promise.resolve([]),
})
useThreadRuntime({
  assertThreadRuntime: () => Promise.resolve(undefined),
  currentPick: () => ({}),
  setThreadModel: () => Promise.resolve({}),
})
useConversationTurn({
  executeConversationTurn: (data, _target, text, _source, metadata) => {
    wakeMarks.push({
      messageId: data.messageId,
      bergaWake: (metadata as { bergaWake?: unknown } | undefined)?.bergaWake,
    })
    turns.push({
      ...(data.speaksIn ? { speaksIn: data.speaksIn } : {}),
      sessionId: data.targetSessionId,
      messageId: data.messageId,
      text,
    })

    return Promise.resolve()
  },
})

const conversation = (sessionId: string, extra: Partial<AgentConversation> = {}) => ({
  sessionId,
  userId: USER,
  teamId: TEAM,
  title: 'Chat',
  firstMessage: '',
  messageCount: 0,
  createdAt: new Date(),
  lastActiveAt: new Date(),
  ...extra,
})
const bot = (sessionId: string, title: string, extra: Partial<AgentConversation> = {}) =>
  conversation(sessionId, {
    title,
    avatar: '05-rembrandt',
    instructions: `${title} rules`,
    agentRuntime: 'claude-code',
    runtimeId: 'runtime-1',
    ...extra,
  })

const steps: BergaStep[] = [
  { botId: INBOX, title: 'Check the contract', prompt: 'Find the signed contract.' },
  { botId: AGENDA, title: 'Book the meeting', prompt: 'Book it after the check.', dependsOn: [0] },
]

const one = (botId: string) => [{ botId, title: 'x', prompt: 'y' }]
const requestOf = async () => (await bergaRequests().findOne({ userId: USER }))!

/** What report_task records for a Task under a Bot, as the native tool does. */
async function report(taskId: string, botId: string, status: TaskStatus, summary: string) {
  const reportId = id()
  const data =
    status === 'done' ? { outcome: 'done', evidence: 'Checked the original source.' } : undefined

  await taskReports().insertOne({
    _id: reportId,
    userId: USER,
    teamId: TEAM,
    sessionId: taskId,
    parentSessionId: botId,
    reportId,
    status,
    summary,
    ...(data ? { data } : {}),
    createdAt: new Date(),
  })
  await agentConversations().updateOne(
    { sessionId: taskId },
    {
      $set: {
        taskReport: { id: reportId, status, summary, ...(data ? { data } : {}), at: new Date() },
      },
    },
  )

  return reportId
}

async function park(turn: string) {
  const request = await dispatchBerga(actor, turn, steps)
  const task = started.at(-1)!.taskId

  await pauseBerga(scope, request.id, 0)
  expect((await bergaRequests().findOne({ _id: request.id }))?.slot).toBeDefined()
  await deliverTaskReport(await report(task, INBOX, 'done', 'Saved'))

  return request.id
}

const occupied = () =>
  bergaRequests().countDocuments({ ...scope, status: 'running', slot: { $exists: true } })

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA dispatch', () => {
  beforeAll(async () => {
    registerBerga()
    await connectDb()
    await setupBergaDispatch()
  })

  afterAll(async () => {
    for (const name of ['agent_conversations', 'agent_task_reports', 'auto_mode_authorizations'])
      await db()
        .collection(name)
        .deleteMany({ userId: { $in: [USER, OTHER] } })
    await bergaRequests().deleteMany({ userId: USER })
    await routePolicies().deleteMany({ userId: USER })
    Object.assign(bergaDispatchDeps, real)
    await closeDb()
  })

  beforeEach(async () => {
    redisOn = true
    members = new Set([USER])
    for (const list of [turns, wakeMarks, started, stopped, routes, released]) list.length = 0
    for (const name of ['agent_conversations', 'agent_task_reports', 'auto_mode_authorizations'])
      await db()
        .collection(name)
        .deleteMany({ userId: { $in: [USER, OTHER] } })
    await bergaRequests().deleteMany({ userId: USER })
    await agentConversations().insertMany([
      conversation(BERGA, { title: 'BERGA', metadata: { source: 'agent.berga' } }),
      bot(INBOX, 'Inbox'),
      bot(AGENDA, 'Agenda'),
    ])
    Object.assign(bergaDispatchDeps, real, {
      startTurn: (data: { sessionId: string; targetSessionId: string; prompt: string }) => {
        started.push({ botId: data.sessionId, taskId: data.targetSessionId, prompt: data.prompt })

        return Promise.resolve()
      },
      stopThread: (_actor: unknown, threadId: string) => {
        stopped.push(threadId)

        return Promise.resolve()
      },
      pickRoute: (
        _scope: unknown,
        target: AgentConversation,
        _step: unknown,
        opts: { key: string; locale: string },
      ) => {
        routes.push({ botId: target.sessionId, ...opts })

        return Promise.resolve({ reason: 'Bot machine' })
      },
      releaseRoute: (_scope: unknown, _botId: string, key: string) => {
        released.push(key)

        return Promise.resolve()
      },
    })
  })

  test('a request keeps the name Berga gave it, and a repeated turn never conflicts over it', async () => {
    const { berga_delegate: delegate } = await mergeToolHandlers(leaderTools(), {
      ...actor,
      turnKey: 'named',
      ownerRequestId: 'named',
      turnOrigin: 'user',
      bergaRole: 'leader',
    })
    const named = (await delegate!({ title: 'Contract and meeting', steps })).structuredContent

    expect(named).toMatchObject({ title: 'Contract and meeting' })
    expect((await requestOf()).title).toBe('Contract and meeting')

    const again = (await delegate!({ title: 'Another name', steps })).structuredContent

    expect(again).toMatchObject({
      id: (await requestOf())._id,
      title: 'Contract and meeting',
    })
    expect((await delegate!({ title: 'x'.repeat(61), steps })).isError).toBe(true)
    expect(await dispatchBerga(actor, 'unnamed', steps)).toMatchObject({
      title: 'Check the contract (+1)',
    })
  })

  test('a ceiling holds a step without failing it, and only the person starts it over the ceiling', async () => {
    const overs: boolean[] = []

    bergaDispatchDeps.pickRoute = (_scope, _bot, _step, opts) => {
      overs.push(opts.overCeiling === true)

      return opts.overCeiling
        ? Promise.resolve({ reason: 'Over the ceiling' })
        : Promise.reject(refuse('spend_unmeasured', 'One run reported no cost.'))
    }
    const request = await dispatchBerga(actor, 'ceiling', steps)

    expect(request.status).toBe('running')
    expect(request.steps[0]).toMatchObject({
      status: 'waiting',
      reason: 'One run reported no cost.',
    })
    // Berga reads why, never the receipt that would let it start the step.
    expect(JSON.stringify(request)).not.toContain('receipt')
    await recoverBergaDispatch()
    expect(started).toHaveLength(0)
    expect(overs).toEqual([false])
    const [view] = await listBergaRequests(scope)
    const receipt = view!.steps[0]!.ceiling!.receipt
    const start = { requestId: request.id, index: 0, receipt }

    expect(view!.steps[0]!.ceiling).toEqual({ kind: 'unmeasured', receipt })
    await expect(startOverCeiling({ teamId: TEAM, userId: OTHER }, start)).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      startOverCeiling(scope, { ...start, receipt: randomUUID() }),
    ).rejects.toMatchObject({ status: 409 })
    const clicks = await Promise.allSettled([
      startOverCeiling(scope, start),
      startOverCeiling(scope, start),
    ])

    expect(clicks.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
    expect(started.map(({ botId }) => botId)).toEqual([INBOX])
    expect((await requestOf()).steps[0]).toMatchObject({ status: 'running' })
    // The next step is a new automatic start: the person's choice does not cover it.
    await deliverTaskReport(await report(started[0]!.taskId, INBOX, 'done', 'Checked.'))
    const next = (await requestOf()).steps[1]!

    expect(next.status).toBe('waiting')
    expect(started).toHaveLength(1)
    expect(turns.map(({ messageId }) => messageId)).toEqual([
      `berga-ceiling-${next.ceilingWait!.receipt}`,
    ])
  })

  test('a new rule measures the held steps again, and time ends one that never started as skipped', async () => {
    let room = false

    bergaDispatchDeps.pickRoute = () =>
      room
        ? Promise.resolve({ reason: 'Inside the ceiling' })
        : Promise.reject(refuse('spend_ceiling', 'The ceiling was reached.'))
    const request = await dispatchBerga(actor, 'ceiling-rule', steps.slice(0, 1))

    await recheckCeilings(scope, INBOX)
    expect((await requestOf()).steps[0]).toMatchObject({ status: 'waiting' })
    expect(started).toHaveLength(0)
    room = true
    await recheckCeilings(scope, AGENDA)
    expect(started).toHaveLength(0)
    await recheckCeilings(scope, INBOX)
    expect(started).toHaveLength(1)
    expect((await requestOf()).steps[0]).toMatchObject({ status: 'running' })
    await stopBerga(scope, request.id)
    room = false
    await dispatchBerga(actor, 'ceiling-late', steps.slice(0, 1))
    await bergaRequests().updateOne(
      { turnKey: 'ceiling-late' },
      { $set: { deadlineAt: new Date(Date.now() - 1) } },
    )
    await recoverBergaDispatch()
    expect((await bergaRequests().findOne({ turnKey: 'ceiling-late' }))?.steps[0]?.status).toBe(
      'skipped',
    )
  })

  test('an unavailable required connection holds one step across recovery and concurrent rechecks', async () => {
    const method = { packageId: 'billing', skill: 'prepare-invoices' }
    const pin = { revision: 1, packageVersion: '1.0.0', skillVersion: '1.0.0' }
    let granting = false
    const checked: string[] = []

    bergaDispatchDeps.checkMethod = async (target) => {
      checked.push(target.botId)

      return granting
        ? { pin }
        : { pin, problem: { kind: 'connection_missing', missing: ['gmail'] } }
    }
    const request = await dispatchBerga(actor, 'methods', [
      { ...steps[0]!, method },
      { ...steps[1]!, dependsOn: [] },
    ])
    const receipt = request.steps[0]?.methodWait?.receipt

    expect(receipt).toBeDefined()
    expect(request.steps[0]).toMatchObject({
      status: 'waiting',
      reason: expect.stringContaining('gmail'),
    })
    expect(request.steps[0]?.sessionId).toBeUndefined()
    expect(started.map(({ botId }) => botId)).toEqual([AGENDA])
    expect(routes.map(({ botId }) => botId)).toEqual([AGENDA])
    expect(checked).toEqual([INBOX])
    await recoverBergaDispatch()
    expect(turns).toHaveLength(0)
    await expect(
      recheckMethod(
        { ...actor, userId: OTHER },
        { requestId: request.id, receipt: receipt!, step: 0 },
      ),
    ).rejects.toMatchObject({ status: 404 })
    granting = true
    const recheck = { requestId: request.id, receipt: receipt!, step: 0 }

    await Promise.all([recheckMethod(actor, recheck), recheckMethod(actor, recheck)])
    await recheckMethod(actor, recheck)
    expect(started.map(({ botId }) => botId)).toEqual([AGENDA, INBOX])
    expect(started.at(-1)?.prompt).toContain('prepare-invoices')
    expect((await requestOf()).steps[0]).toMatchObject({ status: 'running', methodPin: pin })
  })

  test.each([[false], [true]])(
    'a dependent step held after dispatch notifies the original chat once (prepared: %s)',
    async (prepared) => {
      const method = { packageId: 'billing', skill: 'prepare-invoices' }
      const pin = { revision: 1, packageVersion: '1.0.0', skillVersion: '1.0.0' }
      let allowed = true

      bergaDispatchDeps.checkMethod = async () =>
        allowed ? { pin } : { pin, problem: { kind: 'connection_missing', missing: ['gmail'] } }
      const request = await dispatchBerga(actor, 'dependent-method', [
        steps[0]!,
        { ...steps[1]!, method },
      ])

      expect(request.steps[1]?.status).toBe('pending')
      expect(turns).toHaveLength(0)
      if (prepared) {
        const prepare = bergaDispatchDeps.prepareThread

        bergaDispatchDeps.prepareThread = async (...args) => {
          const task = await prepare(...args)

          allowed = false

          return task
        }
      } else allowed = false
      const reportId = await report(started[0]!.taskId, INBOX, 'ready', 'Contract checked.')

      await Promise.all([deliverTaskReport(reportId), recoverBergaDispatch()])
      await recoverBergaDispatch()
      const held = (await requestOf()).steps[1]!

      expect(held.status).toBe('waiting')
      expect(Boolean(held.prepared)).toBe(prepared)
      expect(started.map(({ botId }) => botId)).toEqual([INBOX])
      expect(stopped).toHaveLength(0)
      expect(turns).toEqual([
        expect.objectContaining({
          sessionId: BERGA,
          messageId: `berga-method-${held.methodWait!.receipt}`,
          text: expect.stringContaining('gmail'),
        }),
      ])
      expect(turns[0]!.text).toContain(steps[1]!.title)
    },
  )

  test.each([[false], [true]])(
    'a method lost during initial dispatch stays in the tool reply (started: %s)',
    async (afterStart) => {
      const method = { packageId: 'billing', skill: 'prepare-invoices' }
      const pin = { revision: 1, packageVersion: '1.0.0', skillVersion: '1.0.0' }
      let checks = 0

      bergaDispatchDeps.checkMethod = async () =>
        ++checks <= (afterStart ? 3 : 1)
          ? { pin }
          : { pin, problem: { kind: 'connection_missing', missing: ['gmail'] } }
      const request = await dispatchBerga(actor, 'inline-method', [{ ...steps[0]!, method }])

      expect(request.steps[0]).toMatchObject({
        status: 'waiting',
        reason: expect.stringContaining('gmail'),
      })
      await recoverBergaDispatch()
      expect(turns).toHaveLength(0)
      expect(started).toHaveLength(afterStart ? 1 : 0)
      expect(stopped).toHaveLength(afterStart ? 1 : 0)
    },
  )

  test('the Task cannot read a removed method and resumes in the same conversation after explicit revision confirmation', async () => {
    const method = { packageId: 'billing', skill: 'prepare-invoices' }
    const pin = { revision: 1, packageVersion: '1.0.0', skillVersion: '1.0.0' }
    const replacement = { revision: 2, packageVersion: '2.0.0', skillVersion: '2.0.0' }
    let present = true
    let changed = false

    bergaDispatchDeps.checkMethod = async (_target, _method, expected) => {
      if (!present) return { problem: { kind: 'package_missing' } }
      if (!changed) return { pin }
      if (expected?.revision === 2) return { pin: replacement }

      return { problem: { kind: 'method_changed', current: replacement } }
    }
    const request = await dispatchBerga(actor, 'revoked-method', [{ ...steps[0]!, method }])
    const step = (await requestOf()).steps[0]!
    const task = { ...scope, sessionId: step.sessionId, botId: INBOX, key: step.key }

    present = false
    expect(await requiredMethodRead(task, pin)).toContain('unavailable')
    expect(stopped).toEqual([step.sessionId])
    expect((await requestOf()).steps[0]?.status).toBe('waiting')
    await deliverTaskReport(await report(step.sessionId, INBOX, 'done', 'Old report'))
    expect((await requestOf()).steps[0]?.status).toBe('waiting')
    present = true
    changed = true
    const first = (await requestOf()).steps[0]!.methodWait!.receipt
    const updated = await recheckMethod(actor, { requestId: request.id, receipt: first, step: 0 })
    const second = updated.steps[0]!.methodWait!.receipt

    expect(updated.steps[0]?.reason).toContain('2.0.0')
    await recheckMethod(actor, {
      requestId: request.id,
      receipt: first,
      step: 0,
      acceptRevision: 2,
    })
    expect(started).toHaveLength(1)
    await recheckMethod(actor, {
      requestId: request.id,
      receipt: second,
      step: 0,
      acceptRevision: 2,
    })
    expect(started.map(({ taskId }) => taskId)).toEqual([step.sessionId, step.sessionId])
    expect(started.at(-1)?.prompt).toContain('Berga rechecked the required method')
    expect((await requestOf()).steps[0]).toMatchObject({
      status: 'running',
      methodPin: replacement,
    })
  })

  test.each([[false], [true]])(
    'reports on a stale step cannot cross a method resume (structured outcomes: %s)',
    async (outcomes) => {
      const method = { packageId: 'billing', skill: 'prepare-invoices' }
      const pin = { revision: 1, packageVersion: '1.0.0', skillVersion: '1.0.0' }
      const flag = config.mexericaBergaOutcomes
      let allowed = true

      config.mexericaBergaOutcomes = outcomes
      bergaDispatchDeps.checkMethod = async () =>
        allowed ? { pin } : { pin, problem: { kind: 'connection_missing', missing: ['gmail'] } }

      try {
        const { id: requestId } = await dispatchBerga(actor, 'resume-report', [
          { ...steps[0]!, method },
        ])
        const oldDoc = await requestOf()
        const oldStep = oldDoc.steps[0]!
        const oldReport = {
          id: id(),
          status: 'done' as const,
          summary: 'Previous result.',
          data: { outcome: 'done', evidence: 'Checked the source.', remaining: '' },
          at: new Date(Date.now() - 1_000),
        }

        allowed = false
        await recoverBergaDispatch()
        const { receipt } = (await requestOf()).steps[0]!.methodWait!

        allowed = true
        await recheckMethod(actor, { step: 0, requestId, receipt })
        const resumed = (await requestOf()).steps[0]!
        const reportId = id()

        expect(resumed.status).toBe('running')
        expect(resumed.methodResumeAt!.getTime()).toBeGreaterThan(oldReport.at.getTime())
        expect(await ingestReport(oldDoc, oldStep, oldReport)).toBe(false)
        expect((await requestOf()).steps[0]?.reportId).toBeUndefined()
        expect(
          await ingestReport(oldDoc, oldStep, {
            ...oldReport,
            id: reportId,
            summary: 'New result.',
            at: resumed.methodResumeAt!,
          }),
        ).toBe(true)
        expect(await ingestReport(oldDoc, oldStep, oldReport)).toBe(false)
        const current = (await requestOf()).steps[0]!

        expect(current).toMatchObject({ status: 'done', reportId, summary: 'New result.' })
        expect(current.heldReport).toBeUndefined()
      } finally {
        config.mexericaBergaOutcomes = flag
      }
    },
  )

  test('a step sent before a restart is stopped while held and resumes without repeating', async () => {
    const method = { packageId: 'billing', skill: 'prepare-invoices' }
    const pin = { revision: 1, packageVersion: '1.0.0', skillVersion: '1.0.0' }
    const send = bergaDispatchDeps.startTurn
    let allowed = true

    bergaDispatchDeps.checkMethod = async () =>
      allowed ? { pin } : { pin, problem: { kind: 'connection_missing', missing: ['gmail'] } }
    bergaDispatchDeps.startTurn = async (data) => {
      await send(data)
      await agentConversations().updateOne(
        { sessionId: data.targetSessionId },
        { $inc: { messageCount: 1 } },
      )
    }
    const { id: requestId } = await dispatchBerga(actor, 'restart-method', [
      { ...steps[0]!, method },
    ])
    const { sessionId } = (await requestOf()).steps[0]!

    // The server stopped after sending the request and before marking the step as running.
    await bergaRequests().updateOne(
      { _id: requestId },
      {
        $set: {
          'steps.0.status': 'starting',
          'steps.0.startingAt': new Date(Date.now() - LIMITS.startLeaseMs - 1_000),
        },
        $unset: { 'steps.0.startedAt': '' },
      },
    )
    allowed = false
    await recoverBergaDispatch()

    expect(stopped).toEqual([sessionId!])
    allowed = true
    const { receipt } = (await requestOf()).steps[0]!.methodWait!

    await recheckMethod(actor, { requestId, step: 0, receipt })

    expect(started).toHaveLength(2)
    expect(started[1]!.prompt).toContain('Do not repeat anything with an outside effect')
  })

  test('a paused request still checks running methods and retries an unconfirmed stop', async () => {
    const method = { packageId: 'billing', skill: 'prepare-invoices' }
    const pin = { revision: 1, packageVersion: '1.0.0', skillVersion: '1.0.0' }
    let allowed = true

    bergaDispatchDeps.checkMethod = async () =>
      allowed ? { pin } : { pin, problem: { kind: 'connection_missing', missing: ['gmail'] } }
    bergaDispatchDeps.stopThread = async (_actor, taskId) => {
      stopped.push(taskId)
      if (stopped.length === 1) throw new Error('Could not reach the running task')
    }
    const request = await dispatchBerga(actor, 'paused-method', [
      { ...steps[0]!, method },
      { ...steps[1]!, dependsOn: [] },
      { ...steps[1]!, title: 'Review the meeting', dependsOn: [1] },
    ])
    const taskId = request.steps[0]!.sessionId

    if (!taskId) throw new Error('The first step must start a task before the pause')

    expect(await pauseBerga(scope, request.id, 0)).toMatchObject({
      state: 'pausing',
      pendingCount: 1,
    })
    allowed = false
    await recoverBergaDispatch()
    let current = await requestOf()

    expect(current.pausedAt).toBeInstanceOf(Date)
    expect(current.steps.map(({ status }) => status)).toEqual(['waiting', 'running', 'pending'])
    expect(current.steps[0]?.methodWait).toMatchObject({ stopPending: true })
    expect(stopped).toEqual([taskId])
    await bergaRequests().updateOne(
      { _id: request.id },
      {
        $set: {
          'steps.0.methodWait.stopClaimedAt': new Date(Date.now() - LIMITS.startLeaseMs - 1_000),
        },
      },
    )
    await recoverBergaDispatch()
    current = await requestOf()

    expect(current.steps[0]?.methodWait?.stopPending).toBeUndefined()
    expect(current.steps.map(({ status }) => status)).toEqual(['waiting', 'running', 'pending'])
    expect(stopped).toEqual([taskId, taskId])
    expect(started.map(({ botId }) => botId)).toEqual([INBOX, AGENDA])
  })

  test('uses the owner’s exact reviewer only for the authenticated turn', async () => {
    const requiredReviewer = { runtimeId: 'runtime-1', modelId: 'reviewer-b' }
    const turnKey = 'owner-message'
    const strictActor = { ...actor, callerTurnKey: 'live-execution' }
    const review = { ...one(INBOX)[0]!, runtimeId: 'runtime-1', model: 'reviewer-b' }

    await agentConversations().updateOne(
      { sessionId: BERGA },
      {
        $set: {
          claudeCodePreviewContext: {
            activeTurnKey: strictActor.callerTurnKey,
            activeTurnOrigin: 'user',
            activeTurnHuman: true,
            ownerRequestId: turnKey,
            requiredReviewer,
          },
        },
      },
    )
    await expect(dispatchBerga(actor, turnKey, [review])).rejects.toThrow('new message')
    await expect(dispatchBerga(strictActor, turnKey, one(INBOX))).rejects.toThrow('chosen model')
    await expect(dispatchBerga(strictActor, turnKey, [review, review])).rejects.toThrow(
      'one review',
    )
    await expect(
      dispatchBerga(strictActor, turnKey, [{ ...review, model: 'reviewer-a' }]),
    ).rejects.toThrow('chosen model')
    await expect(
      dispatchBerga(strictActor, turnKey, [
        {
          ...review,
          projectDeadline: { projectId: randomUUID(), decisionId: randomUUID(), version: 1 },
        },
      ]),
    ).rejects.toThrow('one review')
    bergaDispatchDeps.checkReviewerRuntime = () => Promise.reject(new Error('Computer is offline'))
    await expect(dispatchBerga(strictActor, turnKey, [review])).rejects.toThrow('offline')
    expect(await occupied()).toBe(0)
    expect(started).toHaveLength(0)

    bergaDispatchDeps.checkReviewerRuntime = () => Promise.resolve()
    bergaDispatchDeps.pickRoute = () =>
      Promise.resolve({ model: 'reviewer-b', runtimeId: 'runtime-1', reason: 'Owner choice' })
    const request = await dispatchBerga(strictActor, turnKey, [review])
    const doc = await requestOf()
    const step = doc.steps[0]!
    const task = await agentConversations().findOne({ sessionId: step.sessionId })

    expect(request.steps[0]?.reviewer).toEqual({
      requestedModel: 'reviewer-b',
      confirmedModel: null,
    })
    expect(task?.delegation?.requiredReviewer).toEqual(requiredReviewer)
    expect(step.requiredReviewer).toEqual(requiredReviewer)
    expect(started).toHaveLength(1)

    await confirmReviewerExecution({ scope, requestId: doc._id, key: step.key }, requiredReviewer, {
      stopReason: 'end_turn',
      quota: { model_usage: [{ model: 'reviewer-b', token_count: { outputTokens: 1 } }] },
    })
    await deliverTaskReport(await report(step.sessionId, INBOX, 'ready', 'Human check needed.'))
    expect(turns.at(-1)?.text).toContain('"confirmedModel":"reviewer-b"')

    await agentConversations().updateOne(
      { sessionId: BERGA },
      { $unset: { claudeCodePreviewContext: '' } },
    )
    bergaDispatchDeps.pickRoute = () => Promise.resolve({ reason: 'Bot machine' })
    const normal = await dispatchBerga(actor, 'next-message', one(INBOX))

    expect(normal.steps[0]?.reviewer).toBeUndefined()
  })

  test('Berga gives only the agreed field to the two authors and never repeats or guesses it', async () => {
    const projectId = randomUUID()
    const decisionId = randomUUID()
    const cutoff = '2027-02-05T18:00:00-03:00'
    const row = { projectId, decisionId, version: 1 }
    const request = [INBOX, AGENDA].map((botId, index) => ({
      botId,
      title: index ? 'Email' : 'Page',
      prompt: 'Check the draft.',
      projectDeadline: row,
    }))
    const human = { ...actor, ownerRequestId: 'owner' }
    const date = new Date()
    const pair = [randomUUID(), randomUUID()]
    const project = { teamId: TEAM, projectId }
    const team = new ObjectId(TEAM)

    try {
      await teams().insertOne({
        _id: team,
        ownerID: new ObjectId(USER),
        name: 'Two authors',
        avatarUrl: '',
        contactEmails: [],
        createdAt: date,
        updatedAt: date,
        members: [{ userId: new ObjectId(USER), role: 'EDITOR', joinedAt: date }],
      })
      await projects().insertOne({
        _id: projectId,
        teamId: TEAM,
        createdBy: USER,
        name: 'Internal only',
        folder: projectId,
        repos: [],
        instructions: 'Private rule',
        memberIds: [],
        visibility: 'private',
        revision: 1,
        createdAt: date,
        updatedAt: date,
      })
      await db()
        .collection<{ _id: string } & Record<string, unknown>>('mexerica_notebook_entries')
        .insertOne({
          _id: decisionId,
          ...project,
          target: 'project:' + projectId,
          audience: 'project',
          kind: 'decision',
          decisionSubject: 'internal sale',
          text: 'Private text',
          forgottenAt: null,
          version: 1,
          decision: {
            subject: 'Internal sale',
            conditions: [
              { key: 'limit', kind: 'text', label: 'private', value: 'Internal figure' },
              {
                key: 'deadline',
                kind: 'deadline',
                label: 'Deadline',
                value: { kind: 'instant', instant: cutoff, timeZone: 'America/Sao_Paulo' },
              },
            ],
          },
          deadlineCheck: {
            id: randomUUID(),
            approvedBy: USER,
            approvedAt: date,
            decisionVersion: 1,
            deliverableIds: pair,
            approvedRevisions: [1, 1],
          },
        })
      for (const [index, botId] of [INBOX, AGENDA].entries()) {
        await deliverables().insertOne({
          _id: pair[index]!,
          ...project,
          folder: '',
          kind: 'file',
          status: 'todo',
          title: 'Internal material',
          content: 'Private text',
          link: null,
          source: { by: 'bot', userId: USER, botId },
          revision: 1,
          createdAt: date,
          updatedAt: date,
        })
      }
      await expect(dispatchBerga(human, 'not-assigned', request)).rejects.toHaveProperty(
        'status',
        409,
      )
      await agentConversations().updateMany(
        { ...scope, sessionId: { $in: [INBOX, AGENDA] } },
        { $set: { mexericaProjectId: projectId } },
      )
      await expect(dispatchBerga(actor, 'missing-owner', request)).rejects.toHaveProperty(
        'status',
        403,
      )
      await expect(
        dispatchBerga(human, 'wrong-pair', [request[0]!, request[0]!]),
      ).rejects.toHaveProperty('status', 409)
      expect(started).toHaveLength(0)
      const first = await dispatchBerga(human, 'two-drafts', request)

      expect((await dispatchBerga(human, 'two-drafts', request)).id).toBe(first.id)
      expect(started).toHaveLength(2)
      expect(new Set(started.map((item) => item.botId))).toEqual(new Set([INBOX, AGENDA]))
      for (const { prompt } of started) {
        expect(prompt).toContain('Deadline: ' + cutoff)
        expect(prompt).not.toMatch(
          /Internal figure|Internal sale|Private rule|Private text|Internal material/,
        )
        expect(prompt).not.toContain(decisionId)
      }
      expect(JSON.stringify(first)).not.toContain(cutoff)
      await entries().updateOne({ ...project, _id: decisionId }, { $inc: { version: 1 } })
      await expect(dispatchBerga(human, 'superseded', request)).rejects.toHaveProperty(
        'status',
        409,
      )
      expect(started).toHaveLength(2)
    } finally {
      await Promise.all([
        deliverables().deleteMany(project),
        entries().deleteMany(project),
        projects().deleteOne({ _id: projectId }),
        teams().deleteOne({ _id: team }),
      ])
    }
  })

  test('pause wins before a stale worker claims a step; concurrent resumes advance once', async () => {
    const { id: requestId } = await dispatchBerga(actor, 'pause', steps)
    const doc = await requestOf()
    const barrier = Promise.withResolvers<undefined>()
    const stale = barrier.promise.then(() => startStep(doc, doc.steps[1]!))
    const pauses = await Promise.all([
      pauseBerga(scope, requestId, 0),
      pauseBerga(scope, requestId, 0),
    ])

    barrier.resolve(undefined)
    expect(await stale).toBe(false)
    expect(pauses[0]).toEqual(pauses[1])
    expect(pauses[0]).toEqual({
      id: requestId,
      revision: 1,
      state: 'pausing',
      pendingCount: 1,
      startingCount: 0,
      runningCount: 1,
      waitingCount: 0,
      uncertainCount: 0,
    })
    await deliverTaskReport(await report(started[0]!.taskId, INBOX, 'done', 'Evidence'))
    await dispatchBerga(actor, 'pause', steps)
    await recoverBergaDispatch()
    expect((await readBergaPause(scope, requestId)).state).toBe('paused')
    expect(started).toHaveLength(1)
    await Promise.all([
      resumePausedBerga(scope, requestId, 1),
      resumePausedBerga(scope, requestId, 1),
    ])
    expect(started).toHaveLength(2)
    expect(started[1]!.prompt).toContain(started[0]!.taskId)
    expect(started[1]!.prompt).not.toContain('Evidence')
    expect((await requestOf()).steps[0]!.summary).toBe('Evidence')
    expect((await pauseBerga(scope, requestId, 2)).state).toBe('nothing_to_pause')
    expect((await requestOf()).pauseRevision).toBe(2)
  })

  test('a reservation won before pause may finish; stop wins during pausing', async () => {
    const entered = Promise.withResolvers<undefined>()
    const release = Promise.withResolvers<undefined>()
    const prepare = bergaDispatchDeps.prepareThread

    bergaDispatchDeps.prepareThread = async (...args) => {
      entered.resolve(undefined)
      await release.promise

      return prepare(...args)
    }
    const work = dispatchBerga(actor, 'reserve', steps)

    await entered.promise
    const { _id } = await requestOf()

    expect(await pauseBerga(scope, _id, 0)).toMatchObject({ state: 'pausing', startingCount: 1 })
    release.resolve(undefined)
    await work
    expect(started).toHaveLength(1)
    await stopBerga(scope, _id)
    expect((await resumePausedBerga(scope, _id, 1)).state).toBe('stopped')
    expect(stopped).toHaveLength(1)
  })

  test('old resume, wrong scope, lost membership and archived origin cannot release a pause', async () => {
    const { id: requestId } = await dispatchBerga(actor, 'scope', steps)

    await pauseBerga(scope, requestId, 0)
    await resumePausedBerga(scope, requestId, 1)
    await pauseBerga(scope, requestId, 2)
    expect(await resumePausedBerga(scope, requestId, 1)).toMatchObject({
      revision: 3,
      state: 'pausing',
    })
    for (const other of [
      { ...scope, teamId: OTHER },
      { ...scope, userId: OTHER },
    ]) {
      members.add(OTHER)
      for (const action of [pauseBerga, resumePausedBerga])
        await expect(action(other, requestId, 3)).rejects.toMatchObject({ status: 404 })
    }
    members.delete(USER)
    await expect(resumePausedBerga(scope, requestId, 3)).rejects.toMatchObject({ status: 404 })
    members.add(USER)
    await agentConversations().updateOne({ sessionId: BERGA }, { $set: { archivedAt: new Date() } })
    await expect(resumePausedBerga(scope, requestId, 3)).rejects.toMatchObject({ status: 404 })
    expect((await requestOf()).pausedAt).toBeDefined()
  })

  test('a pause suspends the deadline and silence, including a stale retry and expired start', async () => {
    const { id: requestId } = await dispatchBerga(actor, 'quiet', steps)
    const old = new Date(Date.now() - LIMITS.deadlineMs * 2)

    await agentConversations().updateOne(
      { sessionId: started[0]!.taskId },
      { $set: { lastActiveAt: old } },
    )
    await bergaRequests().updateOne({ _id: requestId }, { $set: { 'steps.0.startedAt': old } })
    const stale = await requestOf()

    await pauseBerga(scope, requestId, 0)
    const paused = await requestOf()

    expect(await checkProgress(paused, paused.steps[0]!)).toBe(false)
    expect(await checkProgress(stale, stale.steps[0]!)).toBe(false)
    expect((await requestOf()).steps[0]!.retriedAt).toBeUndefined()
    await bergaRequests().updateOne(
      { _id: requestId },
      {
        $set: {
          pausedAt: old,
          deadlineAt: new Date(old.getTime() + 60000),
          'steps.0.retriedAt': old,
        },
      },
    )
    await recoverBergaDispatch()
    expect(await checkProgress(stale, { ...stale.steps[0]!, retriedAt: old })).toBe(false)
    expect((await requestOf()).steps[0]!.status).toBe('running')
    await resumePausedBerga(scope, requestId, 1)
    const left = (await requestOf()).deadlineAt.getTime() - Date.now()

    expect(left).toBeGreaterThan(55000)
    expect(left).toBeLessThanOrEqual(60000)
    await pauseBerga(scope, requestId, 2)
    await bergaRequests().updateOne(
      { _id: requestId },
      { $set: { 'steps.0.status': 'starting', 'steps.0.startingAt': old } },
    )
    const interrupted = await requestOf()

    expect(await claimStep(interrupted, interrupted.steps[0]!)).toBeNull()
    expect(await startStep(interrupted, interrupted.steps[0]!)).toBe(false)
    await recoverBergaDispatch()
    expect((await readBergaPause(scope, requestId)).uncertainCount).toBe(1)
    await resumePausedBerga(scope, requestId, 3)
    expect(started).toHaveLength(1)
    expect(stopped).toHaveLength(0)
  })

  test('owner handoff and automatic scans do not resume, and cancellation preserves evidence', async () => {
    const { id: requestId } = await dispatchBerga(actor, 'automatic', steps)

    await pauseBerga(scope, requestId, 0)
    expect(await freshHandoff({ ...actor, ownerRequestId: 'automatic' }, 'automatic')).toBeTruthy()
    await dispatchBerga(actor, 'automatic', steps)
    const candidates = await defaultGateDeps.findIdleCandidates(scope, new Date(0), new Date())

    expect(candidates.map((c) => c.sessionId)).not.toContain(started[0]!.taskId)
    await deliverTaskReport(await report(started[0]!.taskId, INBOX, 'done', 'Kept'))
    expect((await readBergaPause(scope, requestId)).state).toBe('paused')
    await stopBerga(scope, requestId)
    expect((await resumePausedBerga(scope, requestId, 1)).state).toBe('stopped')
    expect((await requestOf()).steps[0]!.summary).toBe('Kept')
    expect(started).toHaveLength(1)
  })

  test('a deadline claim excludes pause and concurrent expiry stops the Task once', async () => {
    const { id: requestId } = await dispatchBerga(actor, 'expire', steps)
    const entered = Promise.withResolvers<undefined>()
    const release = Promise.withResolvers<undefined>()
    const stop = bergaDispatchDeps.stopThread

    bergaDispatchDeps.stopThread = async (...args) => {
      entered.resolve(undefined)
      await release.promise

      return stop(...args)
    }
    await bergaRequests().updateOne({ _id: requestId }, { $set: { deadlineAt: new Date(1) } })
    const expiry = recoverBergaDispatch()

    await entered.promise
    expect((await pauseBerga(scope, requestId, 0)).state).toBe('running')
    await recoverBergaDispatch()
    release.resolve(undefined)
    await expiry
    expect(stopped).toHaveLength(1)
    expect((await requestOf()).status).toBe('failed')
  })

  test('over 100 older pauses do not starve recovery or automatically expire', async () => {
    const { id: requestId } = await dispatchBerga(actor, 'active', steps)
    const doc = await requestOf()
    const week = 7 * 86400000
    const now = Date.now()
    const old = new Date(now - week - 1)
    const paused = Array.from({ length: 101 }, (_, i) => ({
      ...doc,
      _id: `${requestId}-${String(i)}`,
      slot: i + 10,
      updatedAt: old,
      pausedAt: old,
      pauseRevision: 1,
    }))

    await bergaRequests().insertMany(paused)
    await bergaRequests().updateOne({ _id: requestId }, { $set: { deadlineAt: new Date(1) } })
    await recoverBergaDispatch()
    expect((await bergaRequests().findOne({ _id: requestId }))?.status).toBe('failed')
    const due = (at: number) =>
      bergaRequests().countDocuments({
        ...scope,
        status: 'running',
        pausedAt: { $lte: new Date(at - week) },
      })

    expect(await due(now - 2)).toBe(0)
    expect(await due(now)).toBe(101)
    expect(stopped).toHaveLength(1)
  })

  test('two paused requests compete for the last slot without automatic resumption', async () => {
    const requests = [await park('first'), await park('second')]

    expect(await occupied()).toBe(0)
    const active = await Promise.all(
      Array.from({ length: 4 }, (_, i) => dispatchBerga(actor, String(i), steps)),
    )
    const resumes = await Promise.all(requests.map((key) => resumePausedBerga(scope, key, 1)))

    expect(resumes.map((r) => r.state)).toEqual(expect.arrayContaining(['no_slot', 'running']))
    expect(await occupied()).toBe(5)
    const loser = resumes.find((r) => r.state === 'no_slot')!

    await stopBerga(scope, active[0]!.id)
    await recoverBergaDispatch()
    expect(await readBergaPause(scope, loser.id)).toMatchObject({ state: 'paused', revision: 1 })
    expect((await resumePausedBerga(scope, loser.id, 1)).state).toBe('running')
    expect(await occupied()).toBe(5)
  })

  test('creation and explicit resume share the same last slot', async () => {
    const parked = await park('parked')

    await Promise.all(Array.from({ length: 4 }, (_, i) => dispatchBerga(actor, String(i), steps)))
    const [created, resumed] = await Promise.all([
      dispatchBerga(actor, 'new', steps).catch((e: unknown) => (e as { code: string }).code),
      resumePausedBerga(scope, parked, 1),
    ])

    expect(await occupied()).toBe(5)
    if (resumed.state === 'running') expect(created).toBe('berga_requests_limit')
    else {
      expect(resumed.state).toBe('no_slot')
      expect(created).toMatchObject({ status: 'running' })
    }
  })

  test('bounded parking retains the sixth slot and never parks waiting work', async () => {
    for (let i = 0; i < 4; i++) await park(String(i))
    const waiting = await dispatchBerga(actor, 'waiting', steps)

    await pauseBerga(scope, waiting.id, 0)
    await deliverTaskReport(await report(started.at(-1)!.taskId, INBOX, 'waiting', 'Question'))
    expect((await readBergaPause(scope, waiting.id)).state).toBe('pausing')
    expect(await occupied()).toBe(1)
    const last = await Promise.all(
      ['fifth', 'sixth'].map(async (turn) => {
        const request = await dispatchBerga(actor, turn, steps)

        await pauseBerga(scope, request.id, 0)

        return report(request.steps[0]!.sessionId!, INBOX, 'done', 'Saved')
      }),
    )

    await Promise.all(last.map((key) => deliverTaskReport(key)))
    expect(await bergaRequests().countDocuments({ ...scope, parkedSlot: { $exists: true } })).toBe(
      5,
    )
    expect(await occupied()).toBe(2)
  })

  test('a parked request never becomes active through an old consumer or a late waiting report', async () => {
    const parked = await park('legacy-parked')
    const doc = await requestOf()

    expect(doc.slot).toBeUndefined()
    expect(doc.status).toBe('running')
    expect(await bergaRequests().countDocuments({ ...scope, status: 'running' })).toBe(1)
    await deliverTaskReport(await report(started[0]!.taskId, INBOX, 'waiting', 'Late'))
    await dispatchBerga(actor, 'legacy-parked', steps)
    expect((await readBergaPause(scope, parked)).state).toBe('paused')
    expect(started).toHaveLength(1)
    expect((await requestOf()).steps[0]!.summary).toBe('Saved')
    await Promise.all(Array.from({ length: 5 }, (_, i) => dispatchBerga(actor, String(i), steps)))
    expect(await occupied()).toBe(5)
    expect(await bergaRequests().countDocuments({ ...scope, status: 'running' })).toBe(6)
    expect((await listBergaRequests(scope)).find((r) => r.id === parked)?.canStop).toBe(true)
    await stopBerga(scope, parked)
    expect((await resumePausedBerga(scope, parked, 1)).state).toBe('stopped')
  })

  test('parked data stays private and is erased with the team', async () => {
    const parked = await park('retention')
    const since = (await requestOf()).pausedAt!.getTime()

    await bergaRequests().updateOne(
      { _id: parked },
      { $set: { pausedAt: new Date(since - 31 * 86400000) } },
    )
    await recoverBergaDispatch()
    expect((await readBergaPause(scope, parked)).state).toBe('paused')
    const entry = BERGA_TEAM_DATA.find((item) => item.collection === 'mexerica_berga_requests')!

    expect(entry.exported).toBe(false)
    await entry.eraseTeam!(TEAM)
    expect(await bergaRequests().countDocuments(scope)).toBe(0)
    await park('account')
    await entry.eraseAccount!(USER)
    expect(await bergaRequests().countDocuments(scope)).toBe(0)
  })

  test('a native Task report still wakes its own parent', async () => {
    const parent = id()
    const child = id()

    await agentConversations().insertMany([
      conversation(parent, { title: 'Coordinator' }),
      conversation(child, { title: 'Worker', parentSessionId: parent }),
    ])
    const reportId = await report(child, parent, 'done', 'Shipped.')

    await deliverTaskReport(reportId)
    expect(turns).toEqual([
      expect.objectContaining({ sessionId: parent, messageId: `task-report-${reportId}` }),
    ])
    expect((await taskReports().findOne({ _id: reportId }))?.deliveredAt).toBeInstanceOf(Date)
  })

  test('steps run as Tasks under each specialist, in order, and answer the origin once', async () => {
    await agentConversations().updateOne(
      { sessionId: INBOX },
      { $set: { generalAccess: 'view', participantIds: [OTHER] } },
    )
    const view = await dispatchBerga(actor, 'turn-1', steps)
    const doc = await requestOf()

    expect(view.status).toBe('running')
    expect(view.steps.map((step) => step.status)).toEqual(['running', 'pending'])
    expect(doc.steps.every((step) => step.sessionId)).toBe(true)
    expect(routes).toEqual([{ botId: INBOX, key: doc.steps[0]!.key, locale: 'pt-BR' }])
    expect(started).toHaveLength(1)
    expect(started[0]).toMatchObject({ botId: INBOX, taskId: doc.steps[0]!.sessionId })
    expect(started[0]!.prompt).toContain('Inbox rules')
    expect(started[0]!.prompt).toContain('Find the signed contract.')

    const task = (await agentConversations().findOne({ sessionId: doc.steps[0]!.sessionId }))!

    expect(task.parentSessionId).toBe(INBOX)
    expect(task.generalAccess).toBe('none')
    expect(task.participantIds).toBeUndefined()
    expect(task.delegation?.requestId).toBe(doc.steps[0]!.key)
    expect((await dispatchBerga(actor, 'turn-1', steps)).id).toBe(view.id)
    expect(started).toHaveLength(1)
    await expect(dispatchBerga(actor, 'turn-1', steps.slice(0, 1))).rejects.toThrow(
      'different steps',
    )

    await deliverTaskReport(
      await report(task.sessionId, INBOX, 'done', 'Contract signed in March.'),
    )
    expect(turns).toHaveLength(0)
    expect(started).toHaveLength(2)
    expect(started[1]!.botId).toBe(AGENDA)
    expect(started[1]!.prompt).toContain(task.sessionId)
    expect(started[1]!.prompt).not.toContain('Contract signed in March.')

    const second = (await requestOf()).steps[1]!.sessionId
    const last = await report(second, AGENDA, 'done', 'Meeting booked.')

    await deliverTaskReport(last)
    await deliverTaskReport(last)
    await recoverBergaDispatch()
    expect(turns).toEqual([
      expect.objectContaining({ sessionId: BERGA, messageId: `berga-result-${view.id}` }),
    ])
    expect(turns[0]!.text).toContain('Meeting booked.')
    expect((await requestOf()).status).toBe('done')
  })

  test('a result must be told, a done late step may be quiet, and a wait carries no mark', async () => {
    const outcomes = config.mexericaBergaOutcomes

    try {
      // With outcomes off, a new report on a finished step wakes the chat again.
      config.mexericaBergaOutcomes = false
      await dispatchBerga(actor, 'marks', steps.slice(0, 1))
      const { taskId } = started[0]!

      await deliverTaskReport(await report(taskId, INBOX, 'done', 'Checked.'))
      await deliverTaskReport(await report(taskId, INBOX, 'done', 'Checked again.'))
      await deliverTaskReport(await report(taskId, INBOX, 'failed', 'It broke.'))
      expect(wakeMarks.map(({ bergaWake }) => bergaWake)).toEqual(['tell', 'quiet', 'tell'])
      expect(turns[1]!.text).toContain('answer exactly (no response)')
      expect(turns[2]!.text).not.toContain('(no response)')

      wakeMarks.length = 0
      await dispatchBerga(actor, 'marks-wait', steps)
      bergaDispatchDeps.pickRoute = () =>
        Promise.reject(refuse('spend_ceiling', 'The ceiling was reached.'))
      await deliverTaskReport(await report(started.at(-1)!.taskId, INBOX, 'done', 'Checked.'))
      expect(wakeMarks).toHaveLength(1)
      expect(wakeMarks[0]!.messageId).toStartWith('berga-ceiling-')
      expect(wakeMarks[0]!.bergaWake).toBeUndefined()
    } finally {
      config.mexericaBergaOutcomes = outcomes
    }
  })

  test('a standard Full Access Bot takes a step without passing that mode to its Task or descendants', async () => {
    await db()
      .collection('auto_mode_authorizations')
      .insertOne({ conversationId: INBOX, userId: USER, bypass: true })
    const view = await dispatchBerga(actor, 'default-bot', steps.slice(0, 1))
    const [task] = (await requestOf()).steps
    const child = id()

    expect(view.steps[0]?.status).toBe('running')
    await agentConversations().insertOne(conversation(child, { parentSessionId: task!.sessionId }))
    expect(await getSessionBypass(INBOX, USER)).toBe(true)
    expect(await getSessionBypass(task!.sessionId, USER)).toBe(false)
    expect(await getSessionBypass(child, USER)).toBe(false)
  })

  test('concurrent requests cannot exceed the limit and stopping frees a slot', async () => {
    const all = await Promise.allSettled(
      Array.from({ length: LIMITS.openRequests + 2 }, (_, i) =>
        dispatchBerga(actor, `limit-${String(i)}`, one(INBOX)),
      ),
    )
    const open = await listBergaRequests(scope)

    expect(open).toHaveLength(LIMITS.openRequests)
    expect(all.filter((result) => result.status === 'rejected')).toHaveLength(2)
    await stopBerga(scope, open[0]!.id)
    expect((await dispatchBerga(actor, 'another', one(INBOX))).status).toBe('running')
  })

  test('Full Access enabled on the Bot later does not authorize an existing BERGA Task', async () => {
    await dispatchBerga(actor, 'no-upgrade', steps.slice(0, 1))
    const [task] = (await requestOf()).steps

    await db()
      .collection('auto_mode_authorizations')
      .insertOne({ conversationId: INBOX, userId: USER, bypass: true })
    expect(await getSessionBypass(INBOX, USER)).toBe(true)
    expect(await getSessionBypass(task!.sessionId, USER)).toBe(false)
  })

  test('refuses what BERGA may not delegate, before anything is stored', async () => {
    const other = id()
    const archived = id()

    await agentConversations().insertMany([
      bot(other, 'Teammate bot', { userId: OTHER }),
      bot(archived, 'Old', { archivedAt: new Date() }),
    ])

    await expect(dispatchBerga(actor, 'a', one(other))).rejects.toThrow('only your own Bots')
    await expect(dispatchBerga(actor, 'b', one(archived))).rejects.toThrow('archived')
    await expect(dispatchBerga(actor, 'd', one(BERGA))).rejects.toThrow('only your own Bots')
    await expect(dispatchBerga({ ...actor, sessionId: INBOX }, 'e', one(INBOX))).rejects.toThrow(
      'not to the chat',
    )
    await expect(dispatchBerga(actor, 'f', [{ ...steps[0]!, dependsOn: [0] }])).rejects.toThrow(
      'earlier steps',
    )
    await expect(
      dispatchBerga(
        actor,
        'g',
        Array.from({ length: LIMITS.steps + 1 }, () => steps[0]!),
      ),
    ).rejects.toThrow('steps')
    await expect(dispatchBerga({ ...actor, userId: OTHER }, 'h', steps)).rejects.toThrow()
    redisOn = false
    await expect(dispatchBerga(actor, 'i', steps)).rejects.toThrow('Redis')
    expect(await bergaRequests().countDocuments({ userId: USER })).toBe(0)
    expect(started).toHaveLength(0)
  })

  test('a Bot origin delegates to another Bot; a chat with a parent cannot', async () => {
    const view = await dispatchBerga({ ...actor, sessionId: INBOX }, 'proposal-1', [
      { botId: AGENDA, title: 'Ask Agenda', prompt: 'Free slots?' },
    ])

    expect(view.originSessionId).toBe(INBOX)
    const child = id()

    await agentConversations().insertOne(conversation(child, { parentSessionId: BERGA }))
    await expect(dispatchBerga({ ...actor, sessionId: child }, 'x', steps)).rejects.toThrow(
      'private chat',
    )
  })

  test('returns a consultation to the same private bot chat and refuses a changed audience', async () => {
    const chat = id()

    await agentConversations().insertOne(
      conversation(chat, { kind: 'channel', generalAccess: 'none', agentSessionIds: [INBOX] }),
    )
    const source = { ...actor, sessionId: INBOX, originChannelId: chat }
    const work = [{ botId: AGENDA, title: 'Ask Agenda', prompt: 'Free slots?' }]
    const first = await dispatchBerga(source, 'channel-1', work)

    await report(first.steps[0]!.sessionId!, AGENDA, 'done', 'Available tomorrow.')
    await recoverBergaDispatch()
    expect(turns[0]?.speaksIn).toBe(chat)
    expect(turns[0]?.text).toContain('channel_post')
    const second = await dispatchBerga(source, 'channel-2', work)

    await agentConversations().updateOne({ sessionId: chat }, { $set: { participantIds: [OTHER] } })
    await report(second.steps[0]!.sessionId!, AGENDA, 'done', 'Private result.')
    await recoverBergaDispatch()
    expect(turns).toHaveLength(1)
    await expect(dispatchBerga(source, 'channel-3', work)).rejects.toThrow('private chat changed')
  })

  test('stop halts new steps, stops live Tasks, and later reports wake no one', async () => {
    const view = await dispatchBerga(actor, 'turn-stop', steps)
    const task = (await requestOf()).steps[0]!.sessionId
    const result = await stopBerga(scope, view.id)

    expect(result.status).toBe('stopped')
    expect(result.canStop).toBe(false)
    expect(result.steps.map((step) => step.status)).toEqual(['stopped', 'stopped'])
    expect(stopped).toEqual([task])
    await deliverTaskReport(await report(task, INBOX, 'done', 'Late.'))
    await recoverBergaDispatch()
    expect(turns).toHaveLength(0)
    expect(started).toHaveLength(1)
    await expect(stopBerga({ ...scope, userId: OTHER }, view.id)).rejects.toThrow()
  })

  test('stopping one step leaves the others going and skips only what depends on it', async () => {
    const view = await dispatchBerga(actor, 'turn-stop-one', [
      ...steps,
      { botId: AGENDA, title: 'Draft the agenda', prompt: 'Write it.' },
    ])
    const before = (await requestOf()).steps

    expect((await listBergaRequests(scope))[0]?.steps.map((step) => step.canStop)).toEqual([
      true,
      true,
      true,
    ])
    const result = await stopBergaStep(scope, view.id, 0)

    expect(result.status).toBe('running')
    expect(result.steps.map((step) => step.status)).toEqual(['stopped', 'skipped', 'running'])
    expect(result.steps.map((step) => step.canStop)).toEqual([undefined, undefined, true])
    expect(stopped).toEqual([before[0]!.sessionId])
    await stopBergaStep(scope, view.id, 0)
    expect(stopped).toHaveLength(1)
    await expect(stopBergaStep({ ...scope, userId: OTHER }, view.id, 2)).rejects.toThrow()
    await deliverTaskReport(await report(before[2]!.sessionId, AGENDA, 'done', 'Drafted.'))
    expect((await requestOf()).steps[2]?.status).toBe('done')
    expect(turns).toHaveLength(1)
  })

  test('a step stopped while it starts does not stay at work', async () => {
    const start = bergaDispatchDeps.startTurn

    bergaDispatchDeps.startTurn = async (data) => {
      await start(data)
      await stopBergaStep(scope, (await requestOf())._id, 0)
    }
    await dispatchBerga(actor, 'stop-one-during-start', steps.slice(0, 1))
    const [step] = (await requestOf()).steps

    expect(step?.status).toBe('stopped')
    expect(new Set(stopped)).toEqual(new Set([step!.sessionId]))
  })

  test('stop during preparation prevents launch and releases the reservation', async () => {
    bergaDispatchDeps.prepareThread = async (...args) => {
      const prepared = await real.prepareThread(...args)
      const pending = await requestOf()

      await stopBerga(scope, pending._id)

      return prepared
    }
    await dispatchBerga(actor, 'stop-during-prepare', steps.slice(0, 1))
    expect(started).toHaveLength(0)
    expect((await requestOf()).status).toBe('stopped')
    expect(released.length).toBeGreaterThan(0)
  })

  test('a failed start is explicit, frees its route, and skips what depends on it', async () => {
    bergaDispatchDeps.startTurn = () =>
      Promise.reject(new Error('The target thread cannot run: computer offline.'))
    const view = await dispatchBerga(actor, 'turn-fail', steps)

    expect(view.status).toBe('failed')
    expect(view.steps[0]).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('offline'),
    })
    expect(view.steps[1]).toMatchObject({ status: 'skipped' })
    expect(released).toEqual([(await requestOf()).steps[0]!.key])
    // The tool result already told the chat; no second turn.
    await recoverBergaDispatch()
    expect(turns).toHaveLength(0)
  })

  test('recovery resumes an interrupted start and reads a report the queue never carried', async () => {
    bergaDispatchDeps.startTurn = () => Promise.reject(new Error('crash'))
    bergaDispatchDeps.prepareThread = () => Promise.reject(new Error('process died'))
    await dispatchBerga(actor, 'turn-crash', steps.slice(0, 1))
    // As if the process died mid-start: the step is left starting, long ago.
    await bergaRequests().updateOne(
      { userId: USER },
      {
        $set: {
          status: 'running',
          'steps.0.status': 'starting',
          'steps.0.startingAt': new Date(Date.now() - LIMITS.startLeaseMs - 1000),
          delivery: {},
        },
        $unset: { 'steps.0.reason': '' },
      },
    )
    bergaDispatchDeps.prepareThread = real.prepareThread
    bergaDispatchDeps.startTurn = (data) => {
      started.push({ botId: data.sessionId, taskId: data.targetSessionId, prompt: data.prompt })

      return Promise.resolve()
    }
    await recoverBergaDispatch()
    const task = (await requestOf()).steps[0]!

    expect(routes).toHaveLength(2)
    expect(task.status).toBe('running')
    expect(started).toHaveLength(1)
    await report(task.sessionId, INBOX, 'done', 'Found it.')
    await recoverBergaDispatch()
    await recoverBergaDispatch()
    expect((await requestOf()).status).toBe('done')
    expect(turns).toHaveLength(1)
    expect(turns[0]!.text).toContain('Found it.')
  })

  test('the list is the person’s own and carries no prompt, brief, summary or key', async () => {
    await dispatchBerga(actor, 'turn-list', steps)
    const [listed] = await listBergaRequests(scope)
    const text = JSON.stringify(listed)

    expect(listed?.steps[0]).toMatchObject({ botId: INBOX, title: 'Check the contract' })
    expect(listed?.steps[0]?.sessionId).toBeString()
    expect(listed?.steps[1]?.sessionId).toBeUndefined()
    for (const secret of ['Find the signed contract.', 'Inbox rules', 'berga:'])
      expect(text).not.toContain(secret)
    members.add(OTHER)
    expect(await listBergaRequests({ ...scope, userId: OTHER })).toEqual([])
  })

  test('an open question keeps the request alive overnight, and its answer unblocks dependent work', async () => {
    await dispatchBerga(actor, 'overnight', steps)
    const [task] = (await requestOf()).steps
    const filter = { sessionId: task!.sessionId }
    const question = {
      id: 'q',
      category: 'approval',
      question: 'Proceed?',
      body: 'Confirm',
      askedAt: new Date(),
      status: 'open',
    } as const

    await agentConversations().updateOne(filter, { $set: { inputRequests: [question] } })
    await bergaRequests().updateOne({ userId: USER }, { $set: { deadlineAt: new Date(1) } })
    await recoverBergaDispatch()
    expect((await requestOf()).status).toBe('running')
    expect(stopped).toHaveLength(0)
    await agentConversations().updateOne(filter, { $unset: { inputRequests: '' } })
    await report(task!.sessionId, INBOX, 'done', 'Confirmed.')
    await recoverBergaDispatch()
    expect(started[1]?.botId).toBe(AGENDA)
  })

  describe('the owner’s stop points', () => {
    const handoff = {
      kind: 'handoff' as const,
      botId: INBOX,
      title: 'Contract',
      prompt: 'Send it.',
    }
    const under = (points: string[]) =>
      agentConversations().updateOne(
        { sessionId: BERGA },
        points.length
          ? { $set: { 'claudeCodePreviewContext.runStopPoints': points } }
          : { $unset: { claudeCodePreviewContext: '' } },
      )
    const pointsOf = async (sessionId: string) =>
      (await agentConversations().findOne({ sessionId }))?.jobStopPoints

    afterEach(async () => {
      await proposals().deleteMany({ userId: USER })
    })

    test('reach every step, also one that starts after the turn ended', async () => {
      await under(['sending'])
      await agentConversations().updateOne(
        { sessionId: AGENDA },
        { $set: { jobStopPoints: ['booking'] } },
      )
      await dispatchBerga(actor, 'points', steps)
      await under([])
      await deliverTaskReport(await report(started[0]!.taskId, INBOX, 'done', 'Found'))
      expect(await pointsOf(started[0]!.taskId)).toEqual(['sending'])
      expect(await pointsOf(started[1]!.taskId)).toEqual(['sending', 'booking'])
    })

    test('stay with a proposal the owner accepts later', async () => {
      await under(['sending'])
      const { id: proposalId } = await proposeBerga(actor, 'later', handoff)

      await under(['paying'])
      await proposeBerga(actor, 'later', handoff)
      await under(['of another run'])
      await answerBergaProposal(scope, proposalId, true)
      expect(await pointsOf(started[0]!.taskId)).toEqual(['sending', 'paying'])
    })

    test('are none for work asked without them', async () => {
      const { id: proposalId } = await proposeBerga(actor, 'plain', handoff)

      await answerBergaProposal(scope, proposalId, true)
      expect(await pointsOf(started[0]!.taskId)).toBeUndefined()
    })
  })

  test('a request past its deadline stops its live Tasks and fails explicitly', async () => {
    await dispatchBerga(actor, 'turn-late', steps)
    await bergaRequests().updateOne({ userId: USER }, { $set: { deadlineAt: new Date(1) } })
    await recoverBergaDispatch()
    const doc = await requestOf()

    expect(doc.status).toBe('failed')
    expect(doc.steps.map((step) => step.status)).toEqual(['failed', 'skipped'])
    expect(doc.steps[0]!.reason).toContain('Timed out')
    expect(stopped).toEqual([doc.steps[0]!.sessionId])
    expect(turns).toHaveLength(1)
  })
})
