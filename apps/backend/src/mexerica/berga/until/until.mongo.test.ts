// A step that repeats until a pull request's checks pass, against a real MongoDB.
// Runs when TEST_MONGODB_URI is set. GitHub, usage and the turns are replaced.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useThreadRuntime } from '@/lib/test/doubles/thread-runtime'
import { cancelPause, continuePause, reassignPause } from '@/mexerica/turn-pause/actions'
import { installPauseEnded } from '@/mexerica/turn-pause/ended'
import { arbitrateStopWithPause } from '@/mexerica/turn-pause/stop'
import { openTurnPause, turnPauses } from '@/mexerica/turn-pause/store'

import {
  bergaDispatchDeps,
  dispatchBerga,
  listBergaRequests,
  recoverBergaDispatch,
  setupBergaDispatch,
  stopBerga,
} from '../dispatch'
import { recheckMethod } from '../dispatch-method'
import { ingestReport } from '../dispatch-report'
import { bergaRequests, LIMITS } from '../dispatch-store'
import { noteBergaRunEnd } from '../run-crash-hook'

import { cancelRepeat } from './cancel'
import { untilRequestDeps } from './request'
import { untilDeps } from './run'
import { UNTIL_LIMITS } from './types'

import type { PauseActionDeps } from '@/mexerica/turn-pause/actions'
import type { CheckReading } from './types'
import type { AgentConversation } from '@/lib/agent/db'

const id = () => new ObjectId().toHexString()
const USER = id()
const TEAM = id()
const BERGA = id()
const BOT = id()
const actor = { userId: USER, teamId: TEAM, sessionId: BERGA, locale: 'pt-BR' }
const scope = { teamId: TEAM, userId: USER }
const until = {
  pullRequest: 'https://github.com/acme/site/pull/12',
  maxAttempts: 3,
  maxMinutes: 60,
  maxCostUsd: 5,
}

let activeRun = false
let checks: CheckReading | Error
let reads = 0
let cost = { knownUsd: 0, complete: true }
let reported = true
let failSend: Error | undefined
const started: { messageId: string; prompt: string }[] = []
const stopped: string[] = []
const real = { ...bergaDispatchDeps }
const realUntil = { ...untilDeps }
const realRequest = { ...untilRequestDeps }
const flag = config.mexericaBergaUntil
const pausesOn = config.mexericaTurnPause.enabled

useRedis({ redisEnabled: () => true })
useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'MEMBER' }) })
useAgentRunStore({
  getActiveAgentRunForSession: () =>
    Promise.resolve(
      activeRun ? { streamId: 's', startedAt: null, actorUserId: null, runtimeOwned: false } : null,
    ),
  getActiveAgentRunsForSessions: (sessions) => Promise.resolve(sessions.map(() => null)),
  readRunChannels: () => Promise.resolve([]),
})
useThreadRuntime({
  assertThreadRuntime: () => Promise.resolve(undefined),
  currentPick: () => ({}),
})
useConversationTurn({ executeConversationTurn: () => Promise.resolve() })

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

const reading = (state: CheckReading['state'], sha = 'a1'): CheckReading => ({
  id: `${state}-${sha}`,
  state,
  sha,
  failed: state === 'failed' ? ['unit tests'] : [],
})
const requestOf = async () => (await bergaRequests().findOne({ userId: USER }))!
const stepOf = async () => (await requestOf()).steps[0]!
const set = (fields: Record<string, unknown>) =>
  bergaRequests().updateOne({ userId: USER }, { $set: fields })
const sweep = () => recoverBergaDispatch()

const dispatch = (extra: Partial<typeof until> = {}) =>
  dispatchBerga(actor, id(), [
    { botId: BOT, title: 'Fix it', prompt: 'Fix the tests.', until: { ...until, ...extra } },
  ])

/** What report_task leaves on the Task. */
async function report(
  status: 'done' | 'blocked' | 'waiting' = 'done',
  outcome: 'done' | 'blocked' | 'incomplete' = 'done',
) {
  const { sessionId } = await stepOf()

  await Bun.sleep(2)
  await agentConversations().updateOne(
    { sessionId },
    {
      $set: {
        taskReport: {
          id: id(),
          status,
          summary: 'All tests pass.',
          data: {
            outcome,
            evidence: 'I ran them.',
            remaining: outcome === 'done' ? '' : 'Ask the owner.',
          },
          at: new Date(),
        },
      },
    },
  )
}

/** Two readings, each the minimum gap apart from the last. */
async function readTwice() {
  for (let i = 0; i < 2; i++) {
    const step = await stepOf()
    const old = new Date(Date.now() - UNTIL_LIMITS.readGapMs - 1000)

    if (step.repeat?.reading) await set({ 'steps.0.repeat.reading.at': old })
    if (step.repeat?.missedAt) await set({ 'steps.0.repeat.missedAt': old })
    await sweep()
  }
}

async function attempt(state: CheckReading['state'], sha: string) {
  checks = reading(state, sha)
  await report()
  await sweep()
  await readTwice()
}

/** A turn a person typed in the Task looped, and its card waits for them (MEP-1574). */
async function pauseTask() {
  const { sessionId } = await stepOf()
  const old = new Date(Date.now() - LIMITS.stallMs - 1000)

  await agentConversations().updateOne({ sessionId }, { $set: { lastActiveAt: old } })
  await set({ 'steps.0.startedAt': old, 'steps.0.repeat.attempts.0.startedAt': old })
  const pause = await openTurnPause({
    teamId: TEAM,
    sessionId,
    ownerUserId: USER,
    turnKey: id(),
    streamId: 's',
    code: 'repeat',
    count: 12,
    tool: 'Read',
    summary: { steps: 12, failed: 0, tools: [] },
    channelId: 'group',
    pausedAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
  })

  if (!pause) throw new Error('pause not opened')

  return { pause, task: (await agentConversations().findOne({ sessionId }))! }
}

const pauseNotes: string[] = []
const pauseDeps: PauseActionDeps = {
  stop: () => Promise.resolve(),
  startTurn: (data) => {
    pauseNotes.push(data.messageId)

    return Promise.resolve()
  },
  candidates: () => Promise.resolve([{ sessionId: BOT, title: 'Dev' }]),
  released: () => {},
  readTarget: () => agentConversations().findOne({ sessionId: BOT }),
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a step that repeats until checks pass', () => {
  beforeAll(async () => {
    await connectDb()
    await setupBergaDispatch()
    installPauseEnded((task) => {
      noteBergaRunEnd(task, 'cancelled')
    })
  })

  afterAll(async () => {
    await db().collection('agent_conversations').deleteMany({ userId: USER })
    await bergaRequests().deleteMany({ userId: USER })
    await turnPauses().deleteMany({ teamId: TEAM })
    Object.assign(bergaDispatchDeps, real)
    Object.assign(untilDeps, realUntil)
    Object.assign(untilRequestDeps, realRequest)
    config.mexericaBergaUntil = flag
    config.mexericaTurnPause.enabled = pausesOn
    installPauseEnded(null)
    await closeDb()
  })

  beforeEach(async () => {
    config.mexericaBergaUntil = true
    config.mexericaTurnPause.enabled = true
    pauseNotes.length = 0
    activeRun = false
    checks = reading('pending')
    reads = 0
    cost = { knownUsd: 0.5, complete: true }
    reported = true
    failSend = undefined
    started.length = 0
    stopped.length = 0
    await db().collection('agent_conversations').deleteMany({ userId: USER })
    await bergaRequests().deleteMany({ userId: USER })
    await agentConversations().insertMany([
      conversation(BERGA, { title: 'BERGA', metadata: { source: 'agent.berga' } }),
      conversation(BOT, {
        title: 'Dev',
        avatar: '05-rembrandt',
        agentRuntime: 'claude-code',
        runtimeId: 'runtime-1',
      }),
    ])
    Object.assign(bergaDispatchDeps, real, {
      startTurn: (data: { messageId: string; prompt: string }) => {
        if (failSend) return Promise.reject(failSend)
        started.push({ messageId: data.messageId, prompt: data.prompt })

        return Promise.resolve()
      },
      stopThread: (_actor: unknown, threadId: string) => {
        stopped.push(threadId)

        return Promise.resolve()
      },
      pickRoute: () => Promise.resolve({ reason: 'Bot machine' }),
      releaseRoute: () => Promise.resolve(),
    })
    Object.assign(untilRequestDeps, { findConnection: () => Promise.resolve(77) })
    Object.assign(untilDeps, {
      mayRead: () => Promise.resolve(true),
      readChecks: () => {
        reads++

        return checks instanceof Error ? Promise.reject(checks) : Promise.resolve(checks)
      },
      estimatedCost: () => Promise.resolve(cost),
      usageSince: () => Promise.resolve(reported),
    })
  })

  test('refuses a condition when the option is off, a limit is missing or GitHub cannot be read', async () => {
    const { maxCostUsd: _, ...noCost } = until
    const incomplete = [
      { botId: BOT, title: 'Fix it', prompt: 'Fix.', until: noCost as typeof until },
    ]

    await expect(dispatchBerga(actor, id(), incomplete)).rejects.toMatchObject({
      code: 'berga_steps_invalid',
    })
    untilRequestDeps.findConnection = () => Promise.resolve(null)
    await expect(dispatch()).rejects.toMatchObject({ code: 'berga_until_unreadable' })
    config.mexericaBergaUntil = false
    await expect(dispatch()).rejects.toMatchObject({ code: 'berga_until_unavailable' })
    expect(await bergaRequests().countDocuments({ userId: USER })).toBe(0)
  })

  test('a Bot saying it is done never finishes the step while the checks are pending or failing', async () => {
    await dispatch()
    await attempt('pending', 'a1')
    await readTwice()
    expect(await stepOf()).toMatchObject({ status: 'running', repeat: { phase: 'verifying' } })
    expect(started).toHaveLength(1)
    checks = reading('failed', 'a1')
    await readTwice()
    expect((await stepOf()).status).toBe('running')
    expect(started).toHaveLength(2)
  })

  test('rechecking a required method resumes the checks of the same attempt', async () => {
    const method = { packageId: 'delivery', skill: 'fix-checks' }
    const pin = { revision: 1, packageVersion: '1.0.0', skillVersion: '1.0.0' }
    let allowed = true

    bergaDispatchDeps.checkMethod = async () =>
      allowed ? { pin } : { pin, problem: { kind: 'connection_missing', missing: ['github'] } }
    const request = await dispatchBerga(actor, id(), [
      { botId: BOT, title: 'Fix it', prompt: 'Fix the tests.', until, method },
    ])

    await report()
    await sweep()
    const verifying = await requestOf()
    const step = verifying.steps[0]!

    expect(step.repeat).toMatchObject({ phase: 'verifying', outcome: { kind: 'done' } })
    allowed = false
    await sweep()
    const held = await stepOf()

    expect(held.status).toBe('waiting')
    allowed = true
    await recheckMethod(actor, {
      requestId: request.id,
      step: 0,
      receipt: held.methodWait!.receipt,
    })
    const resumed = await stepOf()

    expect(resumed.status).toBe('running')
    expect(resumed.repeat).toEqual(step.repeat!)
    expect(resumed.methodResumeAt!.getTime()).toBeGreaterThan(step.reportedAt!.getTime())
    expect(started).toHaveLength(1)
    for (const status of ['waiting', 'failed', 'done'] as const)
      expect(
        await ingestReport(verifying, step, {
          id: id(),
          status,
          summary: 'A stale report for this attempt.',
          at: step.reportedAt!,
        }),
      ).toBe(false)
    expect(await stepOf()).toEqual(resumed)
    checks = reading('passed')
    await readTwice()
    expect(await stepOf()).toMatchObject({ status: 'done', repeat: { end: 'met' } })
    expect(started).toHaveLength(1)
  })

  test('finishes only after two equal passing readings, with the history of each attempt', async () => {
    await dispatch()
    await attempt('failed', 'a1')
    const { sessionId } = await stepOf()

    expect(started[1]!.messageId).toBe(`delegation-${sessionId}-attempt-2`)
    expect(started[1]!.prompt).toContain('unit tests')
    cost = { knownUsd: 1.25, complete: true }
    checks = reading('passed', 'b2')
    await report()
    await sweep()
    await sweep()
    await sweep()
    expect((await stepOf()).status).toBe('running')
    await readTwice()
    const step = await stepOf()

    expect(step).toMatchObject({
      status: 'done',
      outcome: { kind: 'done' },
      repeat: { end: 'met', attempts: [{ check: { sha: 'a1' } }, { check: { sha: 'b2' } }] },
    })
    expect((await requestOf()).status).toBe('done')
    const [listed] = await listBergaRequests(scope)

    expect(listed?.steps[0]?.until).toMatchObject({
      attempt: 2,
      end: 'met',
      costUsd: 1.25,
      attempts: [
        { costUsd: 0.5, check: { state: 'failed', failed: ['unit tests'] } },
        { costUsd: 0.75, check: { state: 'passed' } },
      ],
    })
  })

  test('a result that changes between readings decides nothing', async () => {
    await dispatch()
    checks = reading('passed', 'a1')
    await report()
    await sweep()
    await sweep()
    checks = reading('failed', 'a1')
    await set({ 'steps.0.repeat.reading.at': new Date(0) })
    await sweep()
    expect(await stepOf()).toMatchObject({ status: 'running', repeat: { phase: 'verifying' } })
    expect(started).toHaveLength(1)
  })

  test('the attempt limit ends it', async () => {
    await dispatch({ maxAttempts: 2 })
    await attempt('failed', 'a1')
    await attempt('failed', 'b2')
    expect(await stepOf()).toMatchObject({ status: 'blocked', repeat: { end: 'attempts' } })
    await readTwice()
    expect(started).toHaveLength(2)
  })

  test('the time limit ends it and stops the Task, paused or not', async () => {
    for (const paused of [false, true]) {
      await bergaRequests().deleteMany({ userId: USER })
      stopped.length = 0
      activeRun = true
      await dispatch()
      const { sessionId } = await stepOf()

      await set({
        'steps.0.repeat.deadlineAt': new Date(0),
        ...(paused ? { pausedAt: new Date(), pauseRevision: 1 } : {}),
      })
      await sweep()
      expect(await stepOf()).toMatchObject({ status: 'blocked', repeat: { end: 'time' } })
      expect(stopped).toEqual([sessionId])
    }
  })

  test('the cost limit stops an attempt under way, and an unknown cost starts no other', async () => {
    activeRun = true
    await dispatch()
    cost = { knownUsd: 5, complete: false }
    await sweep()
    expect(await stepOf()).toMatchObject({ status: 'blocked', repeat: { end: 'cost' } })
    expect(stopped).toHaveLength(1)

    await bergaRequests().deleteMany({ userId: USER })
    activeRun = false
    cost = { knownUsd: 0, complete: true }
    reported = false
    started.length = 0
    await dispatch()
    await attempt('failed', 'a1')
    expect(await stepOf()).toMatchObject({ status: 'blocked', repeat: { end: 'cost_unknown' } })
    expect(started).toHaveLength(1)
  })

  test('checks that cannot be read end it, and never count as passing', async () => {
    await dispatch()
    checks = new Error('GitHub answered 403')
    await report()
    await sweep()
    for (let i = 0; i < UNTIL_LIMITS.misses; i++) await readTwice()
    expect(await stepOf()).toMatchObject({ status: 'blocked', repeat: { end: 'unreadable' } })
    expect(reads).toBe(UNTIL_LIMITS.misses)
  })

  test('a Bot that needs the person stops the repetition', async () => {
    await dispatch()
    await report('blocked', 'blocked')
    await sweep()
    expect(await stepOf()).toMatchObject({ status: 'blocked', repeat: { end: 'gave_up' } })
    await readTwice()
    expect(reads).toBe(0)
  })

  test('a Stop and a cancelled turn are final', async () => {
    const request = await dispatch()

    await stopBerga(scope, request.id)
    await report()
    await readTwice()
    expect((await stepOf()).status).toBe('stopped')

    await bergaRequests().deleteMany({ userId: USER })
    started.length = 0
    await dispatch()
    const { sessionId } = await stepOf()

    noteBergaRunEnd({ userId: USER, teamId: TEAM, sessionId }, 'cancelled')
    for (let i = 0; i < 100 && (await stepOf()).status !== 'stopped'; i++) await Bun.sleep(10)
    expect(await stepOf()).toMatchObject({ status: 'stopped', repeat: { end: 'cancelled' } })
    checks = reading('failed')
    await report()
    await readTwice()
    expect(started).toHaveLength(1)
    expect(await cancelRepeat({ userId: USER, teamId: TEAM, sessionId })).toBe(false)
  })

  test('many workers start one attempt', async () => {
    await dispatch()
    checks = reading('failed', 'a1')
    await report()
    await sweep()
    await sweep()
    await set({ 'steps.0.repeat.reading.at': new Date(0) })
    await Promise.all(Array.from({ length: 8 }, () => sweep()))
    expect(started).toHaveLength(2)
    expect((await stepOf()).repeat?.attempts).toHaveLength(2)
  })

  test('an attempt left half sent is sent again with the same id, or not at all if it runs', async () => {
    await dispatch()
    await attempt('failed', 'a1')
    const old = new Date(Date.now() - LIMITS.startLeaseMs - 1000)

    await set({ 'steps.0.repeat.phase': 'sending', 'steps.0.repeat.sentAt': old })
    await sweep()
    expect(started).toHaveLength(3)
    expect(started[2]!.messageId).toBe(started[1]!.messageId)
    expect((await stepOf()).repeat).toMatchObject({ phase: 'working' })

    activeRun = true
    await set({ 'steps.0.repeat.phase': 'sending', 'steps.0.repeat.sentAt': old })
    await sweep()
    expect(started).toHaveLength(3)
    expect((await stepOf()).repeat).toMatchObject({ phase: 'working' })
    expect((await stepOf()).repeat?.attempts).toHaveLength(2)
  })

  test('a pause holds the next attempt until it is resumed', async () => {
    await dispatch()
    await report()
    await sweep()
    await set({ pausedAt: new Date(), pauseRevision: 1 })
    checks = reading('failed', 'a1')
    await readTwice()
    await readTwice()
    expect(started).toHaveLength(1)
    await bergaRequests().updateOne({ userId: USER }, { $unset: { pausedAt: '' } })
    await readTwice()
    expect(started).toHaveLength(2)
  })

  test('a paused turn in the Task ends no attempt, and Continue goes on with the same one', async () => {
    await dispatch()
    const { pause, task } = await pauseTask()

    checks = reading('failed', 'a1')
    await readTwice()
    await readTwice()
    expect(started).toHaveLength(1)
    expect(reads).toBe(0)
    expect(await stepOf()).toMatchObject({ status: 'running', repeat: { phase: 'working' } })

    expect(await continuePause(task, pause._id, USER, pauseDeps)).toMatchObject({ kind: 'done' })
    expect(pauseNotes).toEqual([`turn-pause-${pause._id}-continue`])
    await Bun.sleep(50)
    expect((await stepOf()).status).toBe('running')
    await attempt('passed', 'a2')
    expect(await stepOf()).toMatchObject({ status: 'done', repeat: { end: 'met' } })
    expect((await stepOf()).repeat?.attempts).toHaveLength(1)
    expect(started).toHaveLength(1)
  })

  test('Cancel, Reassign and a Stop on the card end the repetition for good', async () => {
    const ways = {
      cancel: (task: AgentConversation, pauseId: string) =>
        cancelPause(task, pauseId, USER, pauseDeps),
      reassign: (task: AgentConversation, pauseId: string) =>
        reassignPause(task, pauseId, BOT, USER, pauseDeps),
      stop: async (task: AgentConversation) =>
        (await arbitrateStopWithPause(task, { actorUserId: USER, human: true })).done(),
    }

    for (const decide of Object.values(ways)) {
      await bergaRequests().deleteMany({ userId: USER })
      started.length = 0
      await dispatch()
      const { pause, task } = await pauseTask()

      await decide(task, pause._id)
      for (let i = 0; i < 100 && (await stepOf()).status !== 'stopped'; i++) await Bun.sleep(10)
      expect(await stepOf()).toMatchObject({ status: 'stopped', repeat: { end: 'cancelled' } })
      checks = reading('failed')
      await report()
      await readTwice()
      expect(started).toHaveLength(1)
    }
  })

  test('the limits and the request’s own Stop still hold while the Task’s turn is paused', async () => {
    await dispatch()
    const { task } = await pauseTask()

    await set({ 'steps.0.repeat.deadlineAt': new Date(0) })
    await sweep()
    expect(await stepOf()).toMatchObject({ status: 'blocked', repeat: { end: 'time' } })
    expect(stopped).toEqual([task.sessionId])

    await bergaRequests().deleteMany({ userId: USER })
    started.length = 0
    const request = await dispatch()

    await pauseTask()
    await stopBerga(scope, request.id)
    checks = reading('failed')
    await readTwice()
    expect((await stepOf()).status).toBe('stopped')
    expect(started).toHaveLength(1)
  })

  test('an attempt that cannot start fails the step instead of trying forever', async () => {
    await dispatch()
    failSend = new Error('The computer is offline.')
    await attempt('failed', 'a1')
    expect(await stepOf()).toMatchObject({ status: 'failed', reason: 'The computer is offline.' })
  })
})
