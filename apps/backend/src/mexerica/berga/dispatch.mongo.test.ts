// BERGA delegation against a real MongoDB, through the native Task and report paths.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations } from '@/lib/agent/db/shared'
import { deliverTaskReport } from '@/lib/agent/task-report-delivery'
import { taskReports } from '@/lib/agent/task-reports'
import { closeDb, connectDb, db } from '@/lib/db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useThreadRuntime } from '@/lib/test/doubles/thread-runtime'
import { BERGA_TEAM_DATA } from '@/mexerica/team-data/berga-data'
import { forwardingFor } from '@/mexerica/voice/relay/berga-delegate-voice'
import { voicePreferenceCollection } from '@/mexerica/voice/speech-voices'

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
import { claimStep } from './dispatch-claims'
import { pauseBerga, resumePausedBerga, readBergaPause } from './dispatch-pause'
import { checkProgress, startStep } from './dispatch-step'
import { bergaRequests, LIMITS } from './dispatch-store'
import { registerBerga } from './routes'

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
const stopped: string[] = []
const routes: { botId: string; key: string; locale: string }[] = []
const released: string[] = []
const real = { ...bergaDispatchDeps }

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
})
useConversationTurn({
  executeConversationTurn: (data, _target, text) => {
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

  await taskReports().insertOne({
    _id: reportId,
    userId: USER,
    teamId: TEAM,
    sessionId: taskId,
    parentSessionId: botId,
    reportId,
    status,
    summary,
    createdAt: new Date(),
  })
  await agentConversations().updateOne(
    { sessionId: taskId },
    { $set: { taskReport: { id: reportId, status, summary, at: new Date() } } },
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
    Object.assign(bergaDispatchDeps, real)
    await closeDb()
  })

  beforeEach(async () => {
    redisOn = true
    members = new Set([USER])
    for (const list of [turns, started, stopped, routes, released]) list.length = 0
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

  test('a request made while the chat that asks is held by a live call keeps that, and its Task is born held under a free Bot', async () => {
    // Asked from a chat on no voice turn: nothing is kept, and the Task is opened as always.
    await dispatchBerga(actor, 'typed', one(INBOX))
    expect((await requestOf()).voice).toBeUndefined()
    const plain = started.at(-1)!.taskId

    expect(await agentConversations().findOne({ sessionId: plain })).not.toHaveProperty('voiceBorn')
    await bergaRequests().deleteMany({ userId: USER })
    // The chat that asks is on a voice turn; the Bot that takes the step is not.
    await agentConversations().updateOne({ sessionId: BERGA }, {
      $set: { voiceTurn: { proven: true } },
    } as never)
    const allow = (callId: string, bots: string[]) =>
      voicePreferenceCollection().updateOne(
        { _id: USER },
        {
          $set: {
            bergaDrive: {
              version: 1,
              teamId: TEAM,
              bots,
              actions: ['task'],
              grantedAt: new Date(),
              expiresAt: new Date(Date.now() + 15 * 60_000),
              callId,
            },
          },
        } as never,
        { upsert: true },
      )

    const startedBefore = started.length
    const voiceWas = { ...config.mexericaVoice }
    const voiceOn = { berga: true, bergaActs: true, bergaActsFor: [`${TEAM}:${USER}`] }

    Object.assign(config.mexericaVoice, voiceOn)
    try {
      // Made inside what the person allowed for the call that is on: kept with that call.
      await allow('call-1', [AGENDA])
      // No call heard a yes for it: nothing is kept, whatever call holds the permission.
      await expect(dispatchBerga(actor, 'unsaid', one(AGENDA))).rejects.toThrow('yes of that call')
      expect(await bergaRequests().countDocuments({ userId: USER })).toBe(0)
      // The permission is another call's by the time it is kept: it stays tied to the call that
      // heard the yes, so no step starts under the other.
      await allow('call-2', [AGENDA])
      await forwardingFor('call-1', () => dispatchBerga(actor, 'moved', one(AGENDA)))
      expect(await requestOf()).toMatchObject({ voice: true, voiceCallId: 'call-1' })
      expect((await requestOf()).steps[0]?.status).toBe('failed')
      expect(started).toHaveLength(0 + startedBefore)
      await bergaRequests().deleteMany({ userId: USER })
      await allow('call-1', [AGENDA])
      await forwardingFor('call-1', () => dispatchBerga(actor, 'said', one(AGENDA)))
      expect(await requestOf()).toMatchObject({ voice: true, voiceCallId: 'call-1' })
      expect(started).toHaveLength(1 + startedBefore)
      const task = await agentConversations().findOne({ sessionId: started.at(-1)!.taskId })

      expect(task).toMatchObject({ parentSessionId: AGENDA, voiceBorn: true })
      expect(await agentConversations().findOne({ sessionId: AGENDA })).not.toHaveProperty(
        'voiceBorn',
      )
      // The chat is freed later: the request, made while it was held, stays as it was made.
      await agentConversations().updateOne({ sessionId: BERGA }, { $unset: { voiceTurn: '' } })
      expect((await requestOf()).voice).toBe(true)
      // The call ended, or the permission is another call's or for another Bot: no step starts.
      await agentConversations().updateOne({ sessionId: BERGA }, {
        $set: { voiceTurn: { proven: true } },
      } as never)
      for (const [turn, change] of [
        ['ended', () => voicePreferenceCollection().deleteOne({ _id: USER })],
        ['other-bot', () => allow('call-1', [INBOX])],
        // Taken off the list while the call is open: the permission is kept, and serves nothing.
        ['off-list', () => Object.assign(config.mexericaVoice, { bergaActsFor: [] })],
        ['switch-off', () => Object.assign(config.mexericaVoice, { bergaActs: false })],
      ] as const) {
        Object.assign(config.mexericaVoice, voiceOn)
        await bergaRequests().deleteMany({ userId: USER })
        await allow('call-1', [AGENDA])
        const before = started.length
        const made = spyOn(bergaDispatchDeps, 'pickRoute').mockImplementationOnce(async () => {
          // Between the request being kept and its step starting.
          await change()

          return { reason: 'never reached' }
        })

        await change()
        await forwardingFor('call-1', () => dispatchBerga(actor, turn, one(AGENDA)))
        made.mockRestore()
        const kept = await requestOf()

        expect([turn, kept.steps[0]?.status]).toEqual([turn, 'failed'])
        expect(kept.steps[0]?.reason).toContain('call')
        expect(started).toHaveLength(before)
        expect(
          await agentConversations().countDocuments({ sessionId: kept.steps[0]!.sessionId }),
        ).toBe(0)
      }
      // Taken back while the Task is being prepared: prepared, and never started.
      for (const [turn, change] of [
        ['ended-preparing', () => voicePreferenceCollection().deleteOne({ _id: USER })],
        ['moved-preparing', () => allow('call-2', [AGENDA])],
        ['off-list-preparing', () => Object.assign(config.mexericaVoice, { bergaActsFor: [] })],
      ] as const) {
        Object.assign(config.mexericaVoice, voiceOn)
        await bergaRequests().deleteMany({ userId: USER })
        await allow('call-1', [AGENDA])
        const before = started.length
        const prepare = bergaDispatchDeps.prepareThread
        let prepared = 0
        const preparing = spyOn(bergaDispatchDeps, 'prepareThread').mockImplementationOnce(
          async (...args) => {
            const made = await prepare(...args)

            prepared++
            await change()

            return made
          },
        )

        await forwardingFor('call-1', () => dispatchBerga(actor, turn, one(AGENDA)))
        preparing.mockRestore()
        const kept = await requestOf()

        expect([turn, prepared, started.length]).toEqual([turn, 1, before])
        expect([turn, kept.steps[0]?.status]).not.toEqual([turn, 'running'])
        expect(kept.steps[0]?.reason).toContain('call')
      }
    } finally {
      Object.assign(config.mexericaVoice, voiceWas)
      await voicePreferenceCollection().deleteOne({ _id: USER })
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

  test('lab only: warn before the seven-day limit, then cancel without losing prior reports', async () => {
    const { id: requestId } = await dispatchBerga(actor, 'limit', steps)

    await pauseBerga(scope, requestId, 0)
    await deliverTaskReport(await report(started[0]!.taskId, INBOX, 'done', 'Saved'))
    const day = 86400000
    const since = (await requestOf()).pausedAt!.getTime()
    const warned = new Set<string>()
    const simulate = async (now: number) => {
      const doc = await bergaRequests().findOne({
        ...scope,
        _id: requestId,
        status: 'running',
        pausedAt: { $lte: new Date(now - 6 * day) },
      })

      if (!doc?.pausedAt) return
      if (!warned.has(doc._id)) {
        warned.add(doc._id)

        return
      }
      if (doc.pausedAt.getTime() + 7 * day <= now) await stopBerga(scope, requestId)
    }

    await simulate(since + 6 * day)
    expect(warned.has(requestId)).toBe(true)
    expect((await readBergaPause(scope, requestId)).state).toBe('paused')
    await simulate(since + 7 * day)
    expect((await readBergaPause(scope, requestId)).state).toBe('stopped')
    expect((await requestOf()).steps[0]!.summary).toBe('Saved')
    expect(started).toHaveLength(1)
  })

  test('an old replica ignoring the pause could still reserve a step', async () => {
    const { id: requestId } = await dispatchBerga(actor, 'legacy', steps)

    await pauseBerga(scope, requestId, 0)
    const legacy = await bergaRequests().updateOne(
      { _id: requestId, status: 'running', 'steps.1.status': 'pending' },
      { $set: { 'steps.1.status': 'starting' } },
    )

    expect(legacy.modifiedCount).toBe(1)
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

  test('30 days is a lab boundary only; parked data stays private and is erased with the team', async () => {
    const parked = await park('retention')
    const day = 86400000
    const since = (await requestOf()).pausedAt!.getTime()
    const due = (now: number) =>
      bergaRequests().countDocuments({
        ...scope,
        status: 'running',
        slot: { $exists: false },
        pausedAt: { $lte: new Date(now - 30 * day) },
      })

    expect(await due(since + 29 * day)).toBe(0)
    expect(await due(since + 30 * day)).toBe(1)
    await bergaRequests().updateOne(
      { _id: parked },
      { $set: { pausedAt: new Date(since - 31 * day) } },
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

  test('a step under a Bot held as started from a live call: its Task is held, and what it reports goes on by reference only', async () => {
    const marked = (sessionId: string) =>
      agentConversations().countDocuments({
        sessionId,
        $or: [{ voiceBorn: true }, { voiceTurn: { $exists: true } }],
      } as never)

    // The specialist is held when the owner's typed request reaches it.
    await agentConversations().updateOne({ sessionId: INBOX }, {
      $set: { voiceBorn: true },
    } as never)
    const view = await dispatchBerga(actor, 'turn-1', steps)
    const first = (await requestOf()).steps[0]!.sessionId

    // Its Task is opened under the held Bot, so it is held from its first write.
    expect(await marked(first)).toBe(1)
    await deliverTaskReport(await report(first, INBOX, 'done', 'Contract signed in March.'))
    // The step that depends on it is told where that work is, never what it said:
    expect(started).toHaveLength(2)
    expect(started[1]!.botId).toBe(AGENDA)
    expect(started[1]!.prompt).toContain(first)
    expect(started[1]!.prompt).not.toContain('Contract signed in March.')
    // and it runs under its own Bot, which is not held, as any Task that reads another does.
    const second = (await requestOf()).steps[1]!.sessionId

    expect(await marked(second)).toBe(0)
    expect(await marked(AGENDA)).toBe(0)
    await deliverTaskReport(await report(second, AGENDA, 'done', 'Meeting booked.'))
    // The result is told once, to the coordinator that asked, as a system notice and not a request:
    expect(turns).toEqual([
      expect.objectContaining({ sessionId: BERGA, messageId: `berga-result-${view.id}` }),
    ])
    expect(turns[0]!.text).toContain('Contract signed in March.')
    // the coordinator is not held by it, and never runs in Full Access (permission-mode.ts).
    expect(await marked(BERGA)).toBe(0)
    expect(await getSessionBypass(BERGA, USER)).toBe(false)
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
