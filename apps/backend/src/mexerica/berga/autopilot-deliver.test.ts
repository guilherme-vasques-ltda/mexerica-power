// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler } from '@/lib/errors'

import {
  AUTOPILOT_ASSISTED_SENDER_ID,
  autopilotMessageId,
  deliverAutopilotReply,
  MAX_REPLY_CHARS,
} from './autopilot-deliver'
import { autopilotProposalId } from './autopilot-store'
import { createBergaRoutes } from './routes'

import type { RecordAutopilotAuditInput } from './autopilot-audit'
import type { DeliverDeps } from './autopilot-deliver'
import type { AutopilotProposalDoc } from './autopilot-store'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db'
import type { TriggerRunParams } from '@/lib/agent/turn-runner'
import type { TeamAuthVariables } from '@/middleware/auth'

const scope = { teamId: 'team-1', userId: 'user-1' }
const idleAt = new Date('2026-12-13T11:45:00Z')
const analyzedAt = new Date('2026-12-13T11:55:00Z')
const now = new Date('2026-12-13T12:00:00Z')
const proposalId = autopilotProposalId(scope, 'sess-1', 'h-1')
const postJson = (body: unknown) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

const ownerMeta = {
  version: 1 as const,
  sender: { type: 'user' as const, id: scope.userId, displayName: 'Owner' },
  source: 'nuphos' as const,
  sentAt: idleAt.toISOString(),
}

const baseProposal = (): AutopilotProposalDoc => ({
  _id: proposalId,
  ...scope,
  sessionId: 'sess-1',
  lastHumanMessageId: 'h-1',
  taskTitle: 'Fix auth tests',
  status: 'sending',
  verdict: 'nudge',
  reasonCode: 'awaiting_confirmation',
  summary: 'Task asked whether to run the test suite.',
  suggestedReply: 'Yes, run the tests.',
  confidence: 'high',
  analyzedAt,
  updatedAt: now,
  purgeAt: new Date(now.getTime() + 86_400_000),
  sendLeaseId: 'lease-1',
  sendLeaseUntil: new Date(now.getTime() + 120_000),
})

const baseConversation = (): AgentConversation => ({
  teamId: scope.teamId,
  userId: scope.userId,
  sessionId: 'sess-1',
  title: 'Fix auth tests',
  firstMessage: 'Fix the failing auth tests',
  messageCount: 2,
  generalAccess: 'none',
  metadata: { source: 'app', locale: 'pt-BR' },
  createdAt: idleAt,
  lastActiveAt: idleAt,
})

const baseMessages = (): AgentMessage[] => [
  {
    sessionId: 'sess-1',
    userId: scope.userId,
    messageId: 'h-1',
    index: 0,
    role: 'user',
    parts: [{ type: 'text', text: 'Fix the failing auth tests' }],
    metadata: ownerMeta,
    createdAt: idleAt,
    updatedAt: idleAt,
  },
  {
    sessionId: 'sess-1',
    userId: scope.userId,
    messageId: 'a-1',
    index: 1,
    role: 'assistant',
    parts: [{ type: 'text', text: 'Patch ready. Should I run the tests?' }],
    createdAt: idleAt,
    updatedAt: idleAt,
  },
]

function makeHarness(overrides: Partial<DeliverDeps> = {}) {
  const audits: RecordAutopilotAuditInput[] = []
  const releasedStatuses: ('open' | 'stale')[] = []
  const completedReceipts: { messageId: string; mode: string }[] = []
  const capturedTurns: TriggerRunParams[] = []
  let runClaimReleased = 0
  let finishTurn!: () => void
  const backgroundDone = new Promise<void>((resolve) => {
    finishTurn = resolve
  })
  const conv = baseConversation()
  const msgs = baseMessages()
  const deps: Partial<DeliverDeps> = {
    now: () => now,
    acceptTimeoutMs: 500,
    gate: {
      findConversation: () => Promise.resolve(conv),
      externalLinks: () => Promise.resolve(new Set()),
      hasFullAccess: () => Promise.resolve(false),
      activeRuns: () => Promise.resolve(['idle']),
      queueState: () => Promise.resolve('idle'),
      readRecentMessages: () => Promise.resolve(msgs),
    },
    claimSend: () => Promise.resolve({ proposal: baseProposal(), sendLeaseId: 'lease-1' }),
    completeSend: (_s, _id, _lease, receipt) => {
      completedReceipts.push(receipt)

      return Promise.resolve(true)
    },
    releaseSend: (_s, _id, _lease, nextStatus) => {
      releasedStatuses.push(nextStatus)

      return Promise.resolve()
    },
    recordAudit: (_s, input) => {
      audits.push(input)

      return Promise.resolve()
    },
    hasDeliveredMessage: () => Promise.resolve(false),
    claimSessionRun: () =>
      Promise.resolve(() => {
        runClaimReleased += 1
      }),
    readHistory: () => Promise.resolve({ conversation: conv, messages: msgs }),
    runTurn: async (params) => {
      capturedTurns.push(params)
      params.frameSink?.frame('data: {"type":"phase","phase":"connecting-model"}\n\n')
      await backgroundDone

      return { status: 'completed', finishReason: 'stop' }
    },
    signToken: () => 'signed-token',
    ...overrides,
  }

  return {
    deps,
    audits,
    releasedStatuses,
    completedReceipts,
    capturedTurns,
    finishTurn,
    runClaimReleased: () => runClaimReleased,
  }
}

describe('BERGA autopilot assisted delivery', () => {
  test('delivers exclusively on connecting-model acceptance with agent.resource attribution and holds run lock until turn ends', async () => {
    const h = makeHarness()
    const result = await deliverAutopilotReply(
      scope,
      proposalId,
      { reply: '  Yes, run auth tests only.  ' },
      h.deps,
    )

    expect(result).toEqual({
      ok: true,
      id: proposalId,
      sessionId: 'sess-1',
      messageId: autopilotMessageId(proposalId),
      sentAt: now.toISOString(),
      mode: 'assisted',
    })
    expect(h.capturedTurns).toHaveLength(1)
    const turn = h.capturedTurns[0]!

    expect(turn.source).toBe('agent.resource')
    expect(turn.origin).toBe('trigger')
    expect(turn.locale).toBe('pt-BR')
    const delivered = turn.messages.at(-1)!

    expect(delivered.id).toBe(autopilotMessageId(proposalId))
    expect(delivered.parts).toEqual([{ type: 'text', text: 'Yes, run auth tests only.' }])
    expect(delivered.metadata).toMatchObject({
      version: 1,
      source: 'agent.resource',
      sender: { type: 'system', id: AUTOPILOT_ASSISTED_SENDER_ID, displayName: 'BERGA Autopilot' },
    })
    expect(h.completedReceipts).toEqual([
      { messageId: autopilotMessageId(proposalId), mode: 'assisted' },
    ])
    expect(h.audits).toMatchObject([
      { outcome: 'sent_assisted', mode: 'assisted', messageId: autopilotMessageId(proposalId) },
    ])
    // Exclusive run claim remains held while background turn is in flight.
    expect(h.runClaimReleased()).toBe(0)
    h.finishTurn()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(h.runClaimReleased()).toBe(1)
  })

  test('refuses immediately without enqueueing when busy, queued, or Redis state is unavailable', async () => {
    for (const scenario of [
      {
        label: 'active run busy',
        overrides: {
          gate: {
            ...makeHarness().deps.gate,
            activeRuns: () => Promise.resolve(['busy' as const]),
          },
        },
        status: 409,
        code: 'berga_autopilot_busy',
        outcome: 'refused_busy',
      },
      {
        label: 'queue busy',
        overrides: {
          gate: { ...makeHarness().deps.gate, queueState: () => Promise.resolve('busy' as const) },
        },
        status: 409,
        code: 'berga_autopilot_busy',
        outcome: 'refused_busy',
      },
      {
        label: 'claim returns null',
        overrides: { claimSessionRun: () => Promise.resolve(null) },
        status: 409,
        code: 'berga_autopilot_busy',
        outcome: 'refused_busy',
      },
      {
        label: 'redis unavailable',
        overrides: {
          gate: {
            ...makeHarness().deps.gate,
            activeRuns: () => Promise.resolve(['unavailable' as const]),
          },
        },
        status: 503,
        code: 'berga_autopilot_unavailable',
        outcome: 'refused_unavailable',
      },
    ]) {
      const h = makeHarness(scenario.overrides)

      await expect(deliverAutopilotReply(scope, proposalId, {}, h.deps)).rejects.toMatchObject({
        status: scenario.status,
        code: scenario.code,
      })
      expect(h.capturedTurns).toHaveLength(0)
      expect(h.releasedStatuses).toEqual(['open'])
      expect(h.audits).toMatchObject([{ outcome: scenario.outcome, detailCode: scenario.code }])
    }
  })

  test('refuses privacy flip or Full Access mid-flight (after claim) and marks proposal stale', async () => {
    let fullAccessChecks = 0
    const h = makeHarness({
      gate: {
        ...makeHarness().deps.gate,
        hasFullAccess: () => {
          fullAccessChecks += 1

          return Promise.resolve(fullAccessChecks > 1)
        },
      },
    })

    await expect(deliverAutopilotReply(scope, proposalId, {}, h.deps)).rejects.toMatchObject({
      status: 409,
      code: 'berga_autopilot_privacy_changed',
    })
    expect(h.capturedTurns).toHaveLength(0)
    expect(h.runClaimReleased()).toBe(1)
    expect(h.releasedStatuses).toEqual(['stale'])
    expect(h.audits).toMatchObject([{ outcome: 'refused_privacy' }])

    // Shared task refused before claim.
    const shared = makeHarness({
      gate: {
        ...makeHarness().deps.gate,
        findConversation: () => Promise.resolve({ ...baseConversation(), generalAccess: 'view' }),
      },
    })

    await expect(deliverAutopilotReply(scope, proposalId, {}, shared.deps)).rejects.toMatchObject({
      status: 409,
      code: 'berga_autopilot_privacy_changed',
    })
    expect(shared.releasedStatuses).toEqual(['stale'])
  })

  test('refuses stale tasks (open/snoozed question, newer activity, archived) and duplicates idempotently', async () => {
    const snoozed = makeHarness({
      gate: {
        ...makeHarness().deps.gate,
        findConversation: () =>
          Promise.resolve({
            ...baseConversation(),
            inputRequests: [
              {
                id: 'req-1',
                category: 'approval',
                question: 'Deploy?',
                status: 'open',
                askedAt: idleAt,
                snoozedUntil: new Date(now.getTime() + 60_000),
              },
            ],
          }),
      },
    })

    await expect(deliverAutopilotReply(scope, proposalId, {}, snoozed.deps)).rejects.toMatchObject({
      status: 409,
      code: 'berga_autopilot_stale',
    })
    expect(snoozed.releasedStatuses).toEqual(['stale'])
    expect(snoozed.audits).toMatchObject([{ outcome: 'refused_stale' }])

    const newerActivity = makeHarness({
      gate: {
        ...makeHarness().deps.gate,
        findConversation: () =>
          Promise.resolve({
            ...baseConversation(),
            lastActiveAt: new Date(analyzedAt.getTime() + 1000),
          }),
      },
    })

    await expect(
      deliverAutopilotReply(scope, proposalId, {}, newerActivity.deps),
    ).rejects.toMatchObject({ status: 409, code: 'berga_autopilot_stale' })

    const duplicate = makeHarness({ hasDeliveredMessage: () => Promise.resolve(true) })

    await expect(
      deliverAutopilotReply(scope, proposalId, {}, duplicate.deps),
    ).rejects.toMatchObject({ status: 409, code: 'berga_autopilot_already_sent' })
    expect(duplicate.capturedTurns).toHaveLength(0)
    expect(duplicate.completedReceipts).toHaveLength(1)
    expect(duplicate.audits).toMatchObject([{ outcome: 'refused_duplicate' }])
  })

  test('normalizes pre-acceptance runtime errors and handles timeout reconciliation cleanly', async () => {
    const offline = makeHarness({
      runTurn: () => Promise.reject(new AppError(409, 'runtime_offline', 'Computer offline')),
    })

    await expect(deliverAutopilotReply(scope, proposalId, {}, offline.deps)).rejects.toMatchObject({
      status: 409,
      code: 'berga_runtime_offline',
    })
    expect(offline.runClaimReleased()).toBe(1)
    expect(offline.releasedStatuses).toEqual(['open'])
    expect(offline.audits).toMatchObject([
      { outcome: 'failed_delivery', detailCode: 'berga_runtime_offline' },
    ])

    // Timeout followed by late connecting-model acceptance: marks sent right away, holds lock until turn ends.
    let emitLateAccept!: () => void
    let finishLateTurn!: () => void
    const lateTurnDone = new Promise<void>((resolve) => {
      finishLateTurn = resolve
    })
    const lateAccepted = makeHarness({
      acceptTimeoutMs: 40,
      runTurn: async (params) => {
        emitLateAccept = () =>
          params.frameSink?.frame('data: {"type":"phase","phase":"connecting-model"}\n\n')
        await lateTurnDone

        return { status: 'completed', finishReason: 'stop' }
      },
    })

    await expect(
      deliverAutopilotReply(scope, proposalId, {}, lateAccepted.deps),
    ).rejects.toMatchObject({
      status: 504,
      code: 'berga_autopilot_timeout',
    })
    expect(lateAccepted.runClaimReleased()).toBe(0)
    expect(lateAccepted.audits).toMatchObject([
      { outcome: 'timed_out', detailCode: 'berga_autopilot_timeout' },
    ])
    emitLateAccept()
    await new Promise((resolve) => setTimeout(resolve, 20))
    // Marked sent and audited immediately upon late acceptance, while lock stays held until turn ends.
    expect(lateAccepted.completedReceipts).toHaveLength(1)
    expect(lateAccepted.audits).toMatchObject([
      { outcome: 'timed_out', detailCode: 'berga_autopilot_timeout' },
      { outcome: 'sent_assisted', detailCode: 'accepted_after_timeout' },
    ])
    expect(lateAccepted.runClaimReleased()).toBe(0)
    finishLateTurn()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(lateAccepted.runClaimReleased()).toBe(1)

    // Timeout followed by turn ending without delivering: reopens proposal and audits failed_delivery.
    let settleUndelivered!: () => void
    const undeliveredDone = new Promise<void>((resolve) => {
      settleUndelivered = resolve
    })
    const timedOutUndelivered = makeHarness({
      acceptTimeoutMs: 40,
      hasDeliveredMessage: () => Promise.resolve(false),
      runTurn: async () => {
        await undeliveredDone

        return { status: 'completed', finishReason: 'stop' }
      },
    })

    await expect(
      deliverAutopilotReply(scope, proposalId, {}, timedOutUndelivered.deps),
    ).rejects.toMatchObject({ status: 504, code: 'berga_autopilot_timeout' })
    expect(timedOutUndelivered.runClaimReleased()).toBe(0)
    settleUndelivered()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(timedOutUndelivered.runClaimReleased()).toBe(1)
    expect(timedOutUndelivered.completedReceipts).toHaveLength(0)
    expect(timedOutUndelivered.releasedStatuses).toEqual(['open'])
    expect(timedOutUndelivered.audits).toMatchObject([
      { outcome: 'timed_out', detailCode: 'berga_autopilot_timeout' },
      { outcome: 'failed_delivery', detailCode: 'timeout_not_delivered' },
    ])
  })

  test('never leaks session run lock when accounting fails or turn launch throws synchronously', async () => {
    // Scenario A: completeSend fails after acceptance; lock stays held while turn runs and releases on settlement.
    const completeFail = makeHarness({
      completeSend: () => Promise.reject(new Error('mongo write error')),
    })

    await expect(
      deliverAutopilotReply(scope, proposalId, {}, completeFail.deps),
    ).rejects.toThrow('mongo write error')
    expect(completeFail.runClaimReleased()).toBe(0)
    completeFail.finishTurn()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(completeFail.runClaimReleased()).toBe(1)

    // Scenario B: turn rejects before acceptance AND releaseSend also fails (e.g. Mongo outage).
    const mongoOutage = makeHarness({
      runTurn: () => Promise.reject(new AppError(409, 'runtime_offline', 'Offline')),
      releaseSend: () => Promise.reject(new Error('mongo down')),
    })

    await expect(
      deliverAutopilotReply(scope, proposalId, {}, mongoOutage.deps),
    ).rejects.toMatchObject({ status: 409, code: 'berga_runtime_offline' })
    expect(mongoOutage.runClaimReleased()).toBe(1)

    // Scenario C: signToken throws synchronously before runTurn starts.
    const syncThrow = makeHarness({
      signToken: () => {
        throw new Error('missing jwt secret')
      },
    })

    await expect(deliverAutopilotReply(scope, proposalId, {}, syncThrow.deps)).rejects.toThrow(
      'missing jwt secret',
    )
    expect(syncThrow.runClaimReleased()).toBe(1)
    expect(syncThrow.releasedStatuses).toEqual(['open'])
    expect(syncThrow.audits).toMatchObject([{ outcome: 'failed_delivery' }])

    // Non-timeout failure AFTER message was persisted: marks sent and audits sent_assisted consistently.
    let checks = 0
    const failedAfterPersist = makeHarness({
      hasDeliveredMessage: () => {
        checks += 1

        // False during pre-launch checks (pre-claim + post-claim), true once turn persisted before failing.
        return Promise.resolve(checks >= 3)
      },
      runTurn: () => Promise.reject(new Error('stream dropped after persist')),
    })

    await expect(
      deliverAutopilotReply(scope, proposalId, {}, failedAfterPersist.deps),
    ).rejects.toThrow('stream dropped after persist')
    expect(failedAfterPersist.runClaimReleased()).toBe(1)
    expect(failedAfterPersist.completedReceipts).toHaveLength(1)
    expect(failedAfterPersist.audits).toMatchObject([
      { outcome: 'sent_assisted', detailCode: 'turn_failed_after_persist' },
    ])
  })

  test('validates reply text and enforces strict auth and body schemas on send and audit routes', async () => {
    const h = makeHarness()

    await expect(
      deliverAutopilotReply(scope, proposalId, { reply: '   ' }, h.deps),
    ).rejects.toMatchObject({ status: 400, code: 'berga_autopilot_invalid_reply' })
    await expect(
      deliverAutopilotReply(scope, proposalId, { reply: 'a\0b' }, h.deps),
    ).rejects.toMatchObject({ status: 400, code: 'berga_autopilot_invalid_reply' })
    await expect(
      deliverAutopilotReply(scope, proposalId, { reply: 'x'.repeat(MAX_REPLY_CHARS + 1) }, h.deps),
    ).rejects.toMatchObject({ status: 400, code: 'berga_autopilot_invalid_reply' })

    const appFor = (auth: Partial<TeamAuthVariables> = {}) => {
      const app = new Hono<{ Variables: TeamAuthVariables }>()

      app.onError(errorHandler)
      app.use('*', async (c, next) => {
        c.set('sessionId', 'human')
        c.set('userId', scope.userId)
        c.set('teamId', scope.teamId)
        for (const [k, v] of Object.entries(auth)) c.set(k as keyof TeamAuthVariables, v)
        await next()
      })
      app.route('/berga', createBergaRoutes({ autopilotDeliver: h.deps }))

      return app
    }

    for (const auth of [
      { sessionId: undefined },
      { agentRun: true as const },
      { previewConversationOwnerUserId: scope.userId },
    ]) {
      expect(
        (await appFor(auth).request(`/berga/autopilot/proposals/${proposalId}/send`, postJson({})))
          .status,
      ).toBe(403)
      expect((await appFor(auth).request('/berga/autopilot/audit')).status).toBe(403)
    }
    const app = appFor()

    expect(
      (await app.request('/berga/autopilot/proposals/not-a-digest/send', postJson({}))).status,
    ).toBe(400)
    expect(
      (await app.request(`/berga/autopilot/proposals/${proposalId}/send`, postJson({ extra: 1 })))
        .status,
    ).toBe(400)
    const sentRes = await app.request(
      `/berga/autopilot/proposals/${proposalId}/send`,
      postJson({ reply: 'Proceed please' }),
    )

    expect(sentRes.status).toBe(200)
    expect(await sentRes.json()).toMatchObject({ ok: true, id: proposalId, mode: 'assisted' })
    h.finishTurn()
  })
})
