// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { Collection, ObjectId } from 'mongodb'

import { removeTestTeam, seedActiveTeam } from '@/lib/test/team-membership-fixture'
import { config } from '@/config'
import { mexericaBergaAutopilotConfig } from '@/config/mexerica-berga-autopilot'
import { setSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-metadata'
import { closeDb, connectDb, db } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'

import { BERGA_TEAM_DATA } from '../team-data/berga-data'

import { dismissAutopilot, listAutopilotProposals, runAutopilotDiagnostic } from './autopilot'
import {
  claimAutopilotSend,
  completeAutopilotSend,
  hasRecentAutoSend,
  listAutopilotAudit,
  recordAutopilotAudit,
  releaseAutopilotSend,
  setupAutopilotAudit,
} from './autopilot-audit'
import { runAutonomousNudges } from './autopilot-auto'
import { fixedAutoReply } from './autopilot-auto-policy'
import { autopilotMessageId, deliverAutopilotReply } from './autopilot-deliver'
import { scanDueAutopilot } from './autopilot-scheduler'
import {
  CLAIM_LEASE_MS,
  claimDueAutopilotSchedule,
  finishScheduledClaim,
} from './autopilot-scheduler-store'
import {
  autopilotSettings,
  readAutopilotSettings,
  recordAutoSendSuccess,
  refundAutoSendSlot,
  reserveAutoSendSlot,
  setupAutopilotSettings,
  updateAutopilotSettings,
} from './autopilot-settings'
import {
  abortAutopilotAnalysis,
  autopilotProposalId,
  autopilotProposals,
  claimAutopilotAnalysis,
  finishAutopilotAnalysis,
  listOpenAutopilotDocs,
  setupAutopilot,
} from './autopilot-store'
import { localDay, MINUTE } from './brief-policy'
import { briefPreferences } from './brief-store'
import { createBergaRoutes } from './routes'

import type { DeliverDeps } from './autopilot-deliver'
import type { AutopilotClassification } from './autopilot-store'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { TeamAuthVariables } from '@/middleware/auth'

const testToken = () => 'test'
const team = new ObjectId()
const owner = new ObjectId()
const otherOwner = new ObjectId()
const scope = { teamId: team.toHexString(), userId: owner.toHexString() }
const otherScope = { teamId: team.toHexString(), userId: otherOwner.toHexString() }
const idleAt = new Date(Date.now() - 15 * 60_000)

function privateTask(title: string, extra: Partial<AgentConversation> = {}): AgentConversation {
  return {
    teamId: scope.teamId,
    userId: scope.userId,
    sessionId: randomUUID(),
    title,
    firstMessage: 'hello',
    messageCount: 2,
    generalAccess: 'none',
    metadata: { source: 'app' },
    createdAt: idleAt,
    lastActiveAt: idleAt,
    ...extra,
  }
}

function ownerUserMessage(
  sessionId: string,
  messageId: string,
  index: number,
  text: string,
): AgentMessage {
  return {
    sessionId,
    userId: scope.userId,
    messageId,
    index,
    role: 'user',
    parts: [{ type: 'text', text }],
    metadata: {
      version: 1,
      sender: { type: 'user', id: scope.userId, displayName: 'Owner' },
      source: 'nuphos',
      sentAt: idleAt.toISOString(),
    },
    createdAt: idleAt,
    updatedAt: idleAt,
  }
}

function pair(sessionId: string, humanId: string, assistantText: string): AgentMessage[] {
  return [
    ownerUserMessage(sessionId, humanId, 0, 'Run the unit tests after patching.'),
    {
      sessionId,
      userId: scope.userId,
      messageId: `${humanId}-reply`,
      index: 1,
      role: 'assistant',
      parts: [{ type: 'text', text: assistantText }],
      createdAt: idleAt,
      updatedAt: idleAt,
    },
  ]
}

const sampleNudge: AutopilotClassification = {
  verdict: 'nudge',
  reasonCode: 'awaiting_confirmation',
  summary: 'Task paused asking whether to run tests.',
  suggestedReply: 'Yes, run the tests.',
  confidence: 'high',
}

async function openNudge(now: Date) {
  await seedActiveTeam(scope.teamId, scope.userId)
  const task = privateTask('Assisted delivery')
  const { sessionId } = task
  const lastHumanMessageId = randomUUID()

  await agentConversations().insertOne(task)
  await agentMessages().insertMany(pair(sessionId, lastHumanMessageId, 'Run the tests?'))
  const claim = await claimAutopilotAnalysis(
    scope,
    { sessionId, lastHumanMessageId, taskTitle: task.title },
    now,
  )

  if (!claim.claimed) throw new Error('Expected fresh analysis lease')
  expect(await finishAutopilotAnalysis(scope, claim.id, claim.leaseId, sampleNudge, now)).toBe(true)

  return { id: claim.id, sessionId, messageId: autopilotMessageId(claim.id) }
}

function sendRoute(deps: Partial<DeliverDeps>) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('sessionId', 'human')
    c.set('userId', scope.userId)
    c.set('teamId', scope.teamId)
    await next()
  })
  app.route('/berga', createBergaRoutes({ autopilotDeliver: deps }))

  return (id: string, reply: string) =>
    app.request(`/berga/autopilot/proposals/${id}/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reply }),
    })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA autopilot on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await setupAutopilot()
    await setupAutopilotAudit()
    await setupAutopilotSettings()
  })

  afterAll(closeDb)

  afterEach(async () => {
    await removeTestTeam(scope.teamId)
    await Promise.all(BERGA_TEAM_DATA.map((entry) => entry.eraseTeam?.(scope.teamId)))
    await agentConversations().deleteMany({ teamId: scope.teamId })
    await agentMessages().deleteMany({ userId: scope.userId })
    await db().collection('auto_mode_authorizations').deleteMany({ userId: scope.userId })
  })

  test('filters strictly, diagnoses once idempotently, dismisses concurrently and isolates users', async () => {
    const eligible = privateTask('Fix login')
    const legacyShared = privateTask('Legacy shared', { generalAccess: undefined })
    const fullAccess = privateTask('Full access task')
    const openQuestion = privateTask('Has open question', {
      inputRequests: [
        {
          id: 'q1',
          category: 'approval',
          question: 'Pick one',
          status: 'open',
          askedAt: idleAt,
          snoozedUntil: new Date(Date.now() + 3_600_000),
        },
      ],
    })

    await agentConversations().insertMany([eligible, legacyShared, fullAccess, openQuestion])
    await agentMessages().insertMany([
      ...pair(eligible.sessionId, 'h-eligible', 'Patch ready. Should I run tests?'),
      ...pair(legacyShared.sessionId, 'h-shared', 'Should I continue?'),
      ...pair(fullAccess.sessionId, 'h-bypass', 'Should I continue?'),
      ...pair(openQuestion.sessionId, 'h-question', 'Waiting for answer.'),
    ])
    await setSessionBypass(fullAccess.sessionId, scope.userId, true)

    let calls = 0
    const classify = (): Promise<AutopilotClassification> => {
      calls += 1

      return Promise.resolve(sampleNudge)
    }
    const first = await runAutopilotDiagnostic(scope, 'en', { classify })

    expect(calls).toBe(1)
    expect(first.checked).toBe(1)
    expect(first.created).toBe(1)
    expect(first.proposals).toHaveLength(1)
    expect(first.proposals[0]?.sessionId).toBe(eligible.sessionId)

    const second = await runAutopilotDiagnostic(scope, 'en', { classify })

    expect(calls).toBe(1)
    expect(second.checked).toBe(0)
    expect(second.proposals).toHaveLength(1)

    const proposalId = first.proposals[0]!.id

    // Another user in the same team cannot see or dismiss this proposal.
    expect(await listAutopilotProposals(otherScope)).toHaveLength(0)
    await expect(dismissAutopilot(otherScope, proposalId)).rejects.toMatchObject({ status: 404 })

    // Concurrent dismissal: exactly one succeeds and one gets 409.
    const settled = await Promise.allSettled([
      dismissAutopilot(scope, proposalId),
      dismissAutopilot(scope, proposalId),
    ])

    expect(settled.filter((entry) => entry.status === 'fulfilled')).toHaveLength(1)
    expect(settled.filter((entry) => entry.status === 'rejected')).toHaveLength(1)
    expect(await listAutopilotProposals(scope)).toHaveLength(0)
  })

  test('marks an open proposal stale when a new human reply arrives in the task', async () => {
    const task = privateTask('Stale on reply')

    await agentConversations().insertOne(task)
    await agentMessages().insertMany(pair(task.sessionId, 'h-turn-1', 'Want me to proceed?'))

    const first = await runAutopilotDiagnostic(scope, 'en', {
      classify: () => Promise.resolve(sampleNudge),
    })

    expect(first.proposals).toHaveLength(1)
    const proposalId = first.proposals[0]!.id

    // Owner replies in the task; listAutopilotProposals must mark the old proposal stale.
    await agentMessages().insertOne(ownerUserMessage(task.sessionId, 'h-turn-2', 2, 'Go ahead'))
    expect(await listAutopilotProposals(scope)).toHaveLength(0)
    const stored = await autopilotProposals().findOne({ _id: proposalId })

    expect(stored?.status).toBe('stale')
  })

  test('atomic lease ownership prevents a late worker from overwriting or aborting a reclaimed claim', async () => {
    const t0 = new Date()
    const tExpired = new Date(t0.getTime() + 300_000)
    const input = {
      sessionId: randomUUID(),
      lastHumanMessageId: 'turn-lease',
      taskTitle: 'Lease race',
    }
    const [a, aDup] = await Promise.all([
      claimAutopilotAnalysis(scope, input, t0),
      claimAutopilotAnalysis(scope, input, t0),
    ])
    const winnerA = a.claimed ? a : aDup

    expect([a.claimed, aDup.claimed].filter(Boolean)).toHaveLength(1)
    expect(winnerA.claimed).toBe(true)
    if (!winnerA.claimed) return

    // After lease expires, worker B reclaims with a fresh leaseId.
    const winnerB = await claimAutopilotAnalysis(scope, input, tExpired)

    expect(winnerB.claimed).toBe(true)
    if (!winnerB.claimed) return
    expect(winnerB.leaseId).not.toBe(winnerA.leaseId)

    // Late worker A cannot abort or finish worker B's claim.
    await abortAutopilotAnalysis(scope, winnerA.id, winnerA.leaseId)
    expect(
      await finishAutopilotAnalysis(scope, winnerA.id, winnerA.leaseId, sampleNudge, tExpired),
    ).toBe(false)

    // Worker B finishes cleanly.
    expect(
      await finishAutopilotAnalysis(scope, winnerB.id, winnerB.leaseId, sampleNudge, tExpired),
    ).toBe(true)
    const stored = await autopilotProposals().findOne({ _id: winnerB.id })

    expect(stored?.status).toBe('open')
    expect(stored?.leaseId).toBeUndefined()
  })

  test('send lease is mutually exclusive, rejects needs_user, and isolates audit records per member', async () => {
    const t0 = new Date()
    const tExpired = new Date(t0.getTime() + 300_000)
    const nudgeInput = {
      sessionId: randomUUID(),
      lastHumanMessageId: 'turn-send',
      taskTitle: 'Send lease test',
    }
    const nudgeClaim = await claimAutopilotAnalysis(scope, nudgeInput, t0)

    expect(nudgeClaim.claimed).toBe(true)
    if (!nudgeClaim.claimed) return
    await finishAutopilotAnalysis(scope, nudgeClaim.id, nudgeClaim.leaseId, sampleNudge, t0)

    const needsUserInput = {
      sessionId: randomUUID(),
      lastHumanMessageId: 'turn-needs-user',
      taskTitle: 'Decision test',
    }
    const decisionClaim = await claimAutopilotAnalysis(scope, needsUserInput, t0)

    if (!decisionClaim.claimed) return
    await finishAutopilotAnalysis(
      scope,
      decisionClaim.id,
      decisionClaim.leaseId,
      {
        verdict: 'needs_user',
        reasonCode: 'needs_decision',
        summary: 'Needs deploy confirmation.',
        confidence: 'high',
      },
      t0,
    )
    await expect(claimAutopilotSend(scope, decisionClaim.id, t0)).rejects.toMatchObject({
      status: 409,
      code: 'berga_autopilot_not_sendable',
    })
    await expect(claimAutopilotSend(otherScope, nudgeClaim.id, t0)).rejects.toMatchObject({
      status: 404,
      code: 'berga_autopilot_missing',
    })

    // Two concurrent send claims: exactly one wins, the other gets 409 sending.
    const raced = await Promise.allSettled([
      claimAutopilotSend(scope, nudgeClaim.id, t0),
      claimAutopilotSend(scope, nudgeClaim.id, t0),
    ])
    const won = raced.filter((entry) => entry.status === 'fulfilled')
    const lost = raced.filter((entry) => entry.status === 'rejected')

    expect(won).toHaveLength(1)
    expect(lost).toHaveLength(1)
    const firstLease = won[0]!.value.sendLeaseId

    // While send lease is active it is hidden from open listing; once expired it resurfaces cleanly.
    expect(await listOpenAutopilotDocs(scope, t0)).toHaveLength(1) // only decisionClaim is open
    const afterExpiry = await listOpenAutopilotDocs(scope, tExpired)

    expect(afterExpiry.map((doc) => doc._id)).toContain(nudgeClaim.id)

    // After lease expires, a retry reclaims and completes cleanly; stale lease cannot release it.
    const reclaimed = await claimAutopilotSend(scope, nudgeClaim.id, tExpired)

    expect(reclaimed.sendLeaseId).not.toBe(firstLease)
    await releaseAutopilotSend(scope, nudgeClaim.id, firstLease, 'open', tExpired)
    expect(
      await completeAutopilotSend(
        scope,
        nudgeClaim.id,
        reclaimed.sendLeaseId,
        { messageId: `berga-autopilot-${nudgeClaim.id}`, mode: 'assisted' },
        tExpired,
      ),
    ).toBe(true)
    await expect(claimAutopilotSend(scope, nudgeClaim.id, tExpired)).rejects.toMatchObject({
      status: 409,
      code: 'berga_autopilot_already_sent',
    })

    await recordAutopilotAudit(
      scope,
      {
        proposalId: nudgeClaim.id,
        sessionId: nudgeInput.sessionId,
        lastHumanMessageId: nudgeInput.lastHumanMessageId,
        taskTitle: nudgeInput.taskTitle,
        mode: 'assisted',
        outcome: 'sent_assisted',
        reasonCode: 'awaiting_confirmation',
        messageId: `berga-autopilot-${nudgeClaim.id}`,
        replyChars: 19,
      },
      tExpired,
    )
    expect(await listAutopilotAudit(scope, tExpired)).toMatchObject([
      { proposalId: nudgeClaim.id, outcome: 'sent_assisted', mode: 'assisted' },
    ])
    expect(await listAutopilotAudit(otherScope, tExpired)).toEqual([])
  })

  for (const entry of ['delivery', 'POST'] as const) {
    test(`two simultaneous ${entry} calls launch one turn and produce one receipt`, async () => {
      const { id, sessionId, messageId } = await openNudge(new Date())
      const accept = Promise.withResolvers<undefined>()
      const launched: string[] = []
      const deps: Partial<DeliverDeps> = {
        signToken: () => 'test-token',
        runTurn: async (params) => {
          const message = params.messages.at(-1)!
          const part = message.parts[0]

          launched.push(part?.type === 'text' ? part.text : '')
          await accept.promise
          params.frameSink?.frame('data: {"type":"phase","phase":"connecting-model"}\n\n')

          return { status: 'completed' }
        },
      }
      const post = sendRoute(deps)
      const send = async (reply: string) => {
        if (entry === 'POST') {
          const response = await post(id, reply)

          return { status: response.status, body: await response.json(), reply }
        }

        return deliverAutopilotReply(scope, id, { reply }, deps).then(
          (body) => ({ status: 200, body, reply }),
          (error: unknown) => {
            if (!(error instanceof AppError)) throw error

            return { status: error.status, body: { error }, reply }
          },
        )
      }
      const both = [send('Run A'), send('Run B')]
      // The winner cannot acknowledge until the other call has observed the live lease.
      const refused = await Promise.race(both).finally(() => accept.resolve(undefined))
      const results = await Promise.all(both)

      expect(refused).toMatchObject({
        status: 409,
        body: { error: { code: 'berga_autopilot_sending' } },
      })
      const winner = results.find((result) => result !== refused)!

      expect(winner).toMatchObject({
        status: 200,
        body: { ok: true, id, sessionId, messageId, mode: 'assisted' },
      })
      expect(launched).toEqual([winner.reply])
      expect(await autopilotProposals().findOne({ _id: id })).toMatchObject({
        status: 'sent',
        sentMessageId: messageId,
      })
      expect(await listAutopilotAudit(scope)).toMatchObject([
        { proposalId: id, outcome: 'sent_assisted', messageId },
      ])
    })
  }

  test('expired send lease with a persisted message reconciles without launching a second turn', async () => {
    const now = new Date()
    const { id, sessionId, messageId } = await openNudge(now)
    const { proposal } = await claimAutopilotSend(scope, id, now)
    const retryAt = new Date(proposal.sendLeaseUntil!.getTime() + 1)

    await agentMessages().insertOne({
      ...ownerUserMessage(sessionId, messageId, 2, 'First delivery'),
      metadata: systemSender('berga-autopilot:assisted', 'Berga Autopilot'),
    })
    let launches = 0
    const post = sendRoute({
      now: () => retryAt,
      runTurn: () => {
        launches += 1

        return Promise.resolve({ status: 'failed' })
      },
    })
    const response = await post(id, 'Retry with different text')

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ error: { code: 'berga_autopilot_already_sent' } })
    expect(launches).toBe(0)
    expect(await agentMessages().countDocuments({ sessionId, messageId })).toBe(1)
    const stored = await autopilotProposals().findOne({ _id: id })

    expect(stored).toMatchObject({
      status: 'sent',
      sentMessageId: messageId,
      deliveryMode: 'assisted',
    })
    expect(stored?.sendLeaseId).toBeUndefined()
    expect(await listAutopilotAudit(scope, retryAt)).toMatchObject([
      { proposalId: id, outcome: 'refused_duplicate', messageId },
    ])
  })

  const start = new Date('2026-12-13T14:00Z')
  const due = new Date('2026-12-13T16:00Z')
  const padded = {
    teamId: `  ${scope.teamId.toUpperCase()} `,
    userId: `\t${scope.userId.toUpperCase()}  `,
  }
  const enabled = { revision: 0, scheduleEnabled: true, intervalMinutes: 120, dailyScanLimit: 1 }

  test('simultaneous aliases have one winner per revision and share one tick and daily cap', async () => {
    const aliases = [
      scope,
      padded,
      { ...scope, teamId: padded.teamId },
      { ...scope, userId: padded.userId },
    ]

    for (const revision of [0, 1]) {
      const results = await Promise.allSettled(
        aliases.map((actor) => updateAutopilotSettings(actor, { ...enabled, revision }, start)),
      )

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
      for (const result of results) {
        if (result.status === 'rejected') {
          expect(result.reason).toMatchObject({
            status: 409,
            code: 'berga_autopilot_settings_conflict',
          })
        }
      }
    }
    expect(await autopilotSettings().countDocuments({})).toBe(1)
    expect(await autopilotSettings().findOne(scope)).toMatchObject({ revision: 2 })
    const diagnosed: (typeof scope)[] = []
    const tick = (now: Date) =>
      scanDueAutopilot({
        now: () => now,
        checkMembership: () => Promise.resolve('active'),
        runDiagnostic: (actor) => {
          diagnosed.push(actor)

          return Promise.resolve({ checked: 1, created: 0, failed: 0 })
        },
      })

    expect(await tick(due)).toBe(1)
    await updateAutopilotSettings(padded, { revision: 2, intervalMinutes: 15 }, due)
    const retry = new Date('2026-12-13T16:15Z')

    expect(await tick(retry)).toBe(1)
    expect(await tick(retry)).toBe(0)
    expect(diagnosed).toEqual([scope])
    for (const actor of aliases) {
      expect(await readAutopilotSettings(actor, retry)).toMatchObject({
        scansToday: 1,
        scansRemainingToday: 0,
        lastSkipReason: 'daily_limit',
        nextScanAt: '2026-12-14T03:01:00.000Z',
      })
    }
  })

  test.each([[true], [false]])(
    'claim immediately before PUT writes, keeping schedule enabled = %j',
    async (scheduleEnabled) => {
      await updateAutopilotSettings(scope, enabled, start)
      const original = Reflect.get(
        Collection.prototype,
        'findOneAndUpdate',
      ) as Collection['findOneAndUpdate']
      const leases: string[] = []
      let claiming = false
      const intercept = spyOn(Collection.prototype, 'findOneAndUpdate').mockImplementation(
        async function (this: Collection, ...args: Parameters<Collection['findOneAndUpdate']>) {
          if (this.collectionName === autopilotSettings().collectionName && !claiming) {
            claiming = true
            const claim = await claimDueAutopilotSchedule(due)

            if (claim) leases.push(claim.scanLeaseId)
          }

          return original.apply(this, args as never)
        } as never,
      )
      // A scheduler wins the lease immediately before the PUT writes.
      const putAt = new Date(due.getTime() - 1)

      try {
        await updateAutopilotSettings(padded, { revision: 1, scheduleEnabled }, putAt)
      } finally {
        intercept.mockRestore()
      }
      expect(leases).toHaveLength(1)
      const expiry = new Date(due.getTime() + CLAIM_LEASE_MS)

      expect(await claimDueAutopilotSchedule(expiry)).toBeNull()
      await finishScheduledClaim({
        scope: padded,
        scanLeaseId: leases[0]!,
        now: due,
        nextScanAt: expiry,
        scansDay: '2026-12-13',
        consumedBudget: true,
        scanned: true,
      })
      const doc = await autopilotSettings().findOne(scope)

      expect(doc).toMatchObject({ revision: 2, scheduleEnabled, scansToday: 1 })
      expect(doc?.scanLeaseId).toBeUndefined()
      expect(doc?.nextScanAt).toEqual(
        scheduleEnabled ? new Date(putAt.getTime() + 120 * MINUTE) : undefined,
      )
    },
  )

  test('empty prefilter and runtime backoff preserve the last check, unexpected failure spends it once', async () => {
    await updateAutopilotSettings(scope, { ...enabled, intervalMinutes: 15 }, start)
    let attempts = 0
    const tick = (minute: number) =>
      scanDueAutopilot({
        now: () => new Date(start.getTime() + minute * MINUTE),
        checkMembership: () => Promise.resolve('active'),
        runDiagnostic: () => {
          attempts += 1
          if (attempts === 1) return Promise.resolve({ checked: 0, created: 0, failed: 0 })
          if (attempts === 2)
            return Promise.reject(new AppError(409, 'berga_runtime_offline', 'Offline'))

          return Promise.reject(new Error('unexpected diagnostic error'))
        },
      })

    expect(await tick(15)).toBe(1)
    expect(await autopilotSettings().findOne(scope)).toMatchObject({ scansToday: 0 })
    expect(await tick(30)).toBe(1)
    expect(await autopilotSettings().findOne(scope)).toMatchObject({
      lastSkipReason: 'runtime_unavailable',
      scansToday: 0,
    })
    expect(await tick(59)).toBe(0)
    expect(await tick(60)).toBe(1)
    expect(await autopilotSettings().findOne(scope)).toMatchObject({
      lastSkipReason: 'scan_error',
      scansToday: 1,
    })
    expect(await tick(75)).toBe(1)
    expect(await autopilotSettings().findOne(scope)).toMatchObject({
      lastSkipReason: 'daily_limit',
      scansToday: 1,
    })
    expect(attempts).toBe(3)
  })

  test('late spend from yesterday cannot reopen an exhausted new local day', async () => {
    await updateAutopilotSettings(scope, enabled, start)
    const yesterday = await claimDueAutopilotSchedule(due)
    const midnight = new Date('2026-12-14T03:00Z')
    const today = await claimDueAutopilotSchedule(midnight)
    const nextScanAt = new Date('2026-12-14T05:00Z')
    const spend = { scope, nextScanAt, consumedBudget: true, scanned: true }

    await finishScheduledClaim({
      ...spend,
      scanLeaseId: today!.scanLeaseId,
      scansDay: '2026-12-14',
      now: midnight,
    })
    await finishScheduledClaim({
      ...spend,
      scanLeaseId: yesterday!.scanLeaseId,
      scansDay: '2026-12-13',
      now: due,
    })
    expect(await readAutopilotSettings(scope, midnight)).toMatchObject({
      scansRemainingToday: 0,
      scansToday: 1,
      lastScanAt: midnight.toISOString(),
    })
  })

  test('real membership fails closed for missing team, disables departed user, and only creates proposals for active owner', async () => {
    await updateAutopilotSettings(scope, enabled, start)
    await updateAutopilotSettings(otherScope, enabled, start)
    const task = privateTask('Scheduled check')
    const messages = pair(task.sessionId, 'scheduled', 'Should I run the tests?')

    await agentConversations().insertOne(task)
    await agentMessages().insertMany(messages)
    const diagnosed: (typeof scope)[] = []
    const tick = (now: Date) =>
      scanDueAutopilot({
        now: () => now,
        runDiagnostic: (actor, locale) => {
          diagnosed.push(actor)

          return runAutopilotDiagnostic(actor, locale, {
            classify: () => Promise.resolve(sampleNudge),
          })
        },
      })

    expect(await tick(due)).toBe(2)
    expect(diagnosed).toEqual([])
    expect(await autopilotSettings().findOne(scope)).toMatchObject({
      scheduleEnabled: true,
      scansToday: 0,
    })
    await db()
      .collection('teams')
      .insertOne({
        _id: team,
        members: [{ userId: owner }, { userId: otherOwner, deletedAt: start }],
      })
    try {
      expect(await tick(new Date('2026-12-13T18:00Z'))).toBe(2)
      expect(diagnosed).toEqual([scope])
      const ended = await autopilotSettings().findOne(otherScope)

      expect(ended).toMatchObject({ scheduleEnabled: false, scansToday: 0 })
      expect(ended?.scanLeaseId).toBeUndefined()
      expect(ended?.nextScanAt).toBeUndefined()
      expect(await listAutopilotProposals(scope)).toHaveLength(1)
      expect(await listAutopilotProposals(otherScope)).toHaveLength(0)
      expect(await agentMessages().countDocuments({ sessionId: task.sessionId })).toBe(
        messages.length,
      )
      expect(await listAutopilotAudit(scope)).toEqual([])
    } finally {
      await db().collection('teams').deleteOne({ _id: team })
    }
  })

  test('schedule settings enforce optimistic revision, atomic due claims, and mid-scan disable safety', async () => {
    const t0 = new Date('2026-12-13T14:00:00Z')
    const initial = await readAutopilotSettings(scope, t0)

    expect(initial).toMatchObject({ scheduleEnabled: false, revision: 0, scansToday: 0 })

    // Concurrent revision=0 creates: exactly one succeeds and one gets 409 conflict.
    const creates = await Promise.allSettled([
      updateAutopilotSettings(
        scope,
        { revision: 0, scheduleEnabled: true, intervalMinutes: 30, dailyScanLimit: 6 },
        t0,
      ),
      updateAutopilotSettings(
        scope,
        { revision: 0, scheduleEnabled: true, intervalMinutes: 60 },
        t0,
      ),
    ])

    expect(creates.filter((entry) => entry.status === 'fulfilled')).toHaveLength(1)
    expect(creates.filter((entry) => entry.status === 'rejected')).toHaveLength(1)
    // Other user in same team stays isolated.
    expect((await readAutopilotSettings(otherScope, t0)).scheduleEnabled).toBe(false)

    const saved = await readAutopilotSettings(scope, t0)

    expect(saved.revision).toBe(1)
    expect(saved.nextScanAt).toBeDefined()
    const dueAt = new Date(Date.parse(saved.nextScanAt!) + 1_000)

    // Two concurrent scheduler claims: only one replica wins the due account.
    const [claimA, claimB] = await Promise.all([
      claimDueAutopilotSchedule(dueAt),
      claimDueAutopilotSchedule(dueAt),
    ])
    const winner = claimA ?? claimB

    expect([claimA, claimB].filter(Boolean)).toHaveLength(1)
    expect(winner).not.toBeNull()
    if (!winner) return

    // User disables schedule mid-scan: clears scanLeaseId and unsets nextScanAt.
    const disabled = await updateAutopilotSettings(
      scope,
      { revision: 1, scheduleEnabled: false },
      dueAt,
    )

    expect(disabled.scheduleEnabled).toBe(false)
    expect(disabled.nextScanAt).toBeUndefined()
    expect(disabled.revision).toBe(2)

    // Late finish from the in-flight scan does NOT re-enable or restore nextScanAt,
    // but still counts the consumed budget for the day.
    await finishScheduledClaim({
      scope,
      scanLeaseId: winner.scanLeaseId,
      now: dueAt,
      nextScanAt: new Date(dueAt.getTime() + 30 * 60_000),
      scansDay: '2026-12-13',
      consumedBudget: true,
      scanned: true,
    })
    const finalDoc = await autopilotSettings().findOne({
      teamId: scope.teamId,
      userId: scope.userId,
    })

    expect(finalDoc?.scheduleEnabled).toBe(false)
    expect(finalDoc?.nextScanAt).toBeUndefined()
    expect(finalDoc?.scansToday).toBe(1)
  })

  test('schedule settings canonicalize id casing, preserve interval on mid-scan edits, and count concurrent fallback budget atomically', async () => {
    const t0 = new Date('2026-12-13T14:00:00Z')
    const mixedTeam = scope.teamId.toUpperCase()
    const mixedUser = scope.userId.toUpperCase()

    await updateAutopilotSettings(
      { teamId: mixedTeam, userId: mixedUser },
      { revision: 0, scheduleEnabled: true, intervalMinutes: 120, dailyScanLimit: 6 },
      t0,
    )
    // A second revision=0 write under another casing hits 409 instead of creating a duplicate doc.
    await expect(
      updateAutopilotSettings(
        { teamId: scope.teamId, userId: scope.userId },
        { revision: 0, scheduleEnabled: true, intervalMinutes: 15 },
        t0,
      ),
    ).rejects.toMatchObject({ status: 409, code: 'berga_autopilot_settings_conflict' })
    expect(await autopilotSettings().countDocuments({})).toBe(1)

    const saved = await readAutopilotSettings(scope, t0)

    expect(saved).toMatchObject({ revision: 1, intervalMinutes: 120, dailyScanLimit: 6 })
    const dueAt = new Date(Date.parse(saved.nextScanAt!) + 1_000)
    const claimed = await claimDueAutopilotSchedule(dueAt)

    expect(claimed).not.toBeNull()
    if (!claimed) return

    // Mid-scan PUT while staying enabled must schedule +120m (not shorten to the 15m claim lease).
    const edited = await updateAutopilotSettings(
      { teamId: mixedTeam, userId: scope.userId },
      { revision: 1, dailyScanLimit: 4 },
      dueAt,
    )

    expect(edited.dailyScanLimit).toBe(4)
    expect(edited.nextScanAt).toBe(new Date(dueAt.getTime() + 120 * 60_000).toISOString())

    // Two concurrent late finishes after mid-scan edit on a brand-new day must count both (= 2).
    const nextDay = '2026-12-14'
    const midnight = new Date('2026-12-14T03:00Z')

    await autopilotSettings().updateOne(scope, { $set: { scansDay: '2026-12-13', scansToday: 3 } })

    await Promise.all([
      finishScheduledClaim({
        scope,
        scanLeaseId: claimed.scanLeaseId,
        now: midnight,
        nextScanAt: new Date(dueAt.getTime() + 30 * 60_000),
        scansDay: nextDay,
        consumedBudget: true,
        scanned: true,
      }),
      finishScheduledClaim({
        scope: { teamId: mixedTeam, userId: mixedUser },
        scanLeaseId: 'another-stale-lease',
        now: midnight,
        nextScanAt: new Date(dueAt.getTime() + 30 * 60_000),
        scansDay: nextDay,
        consumedBudget: true,
        scanned: true,
      }),
    ])
    const doc = await autopilotSettings().findOne({ teamId: scope.teamId, userId: scope.userId })

    expect(doc?.dailyScanLimit).toBe(4)
    expect(doc?.nextScanAt?.toISOString()).toBe(
      new Date(dueAt.getTime() + 120 * 60_000).toISOString(),
    )
    expect(doc?.scansDay).toBe(nextDay)
    expect(doc?.scansToday).toBe(2)
  })

  test('a stored daily limit of 5 or 10 lets only 3 automatic replies through', async () => {
    const t0 = new Date('2026-12-13T14:00:00Z')
    const day = '2026-12-13'

    for (const stored of [5, 10]) {
      const legacyScope = {
        teamId: new ObjectId().toHexString(),
        userId: new ObjectId().toHexString(),
      }

      await updateAutopilotSettings(
        legacyScope,
        { revision: 0, scheduleEnabled: true, autonomousEnabled: true },
        t0,
      )
      await autopilotSettings().updateOne(legacyScope, { $set: { dailyAutoSendLimit: stored } })

      expect(await readAutopilotSettings(legacyScope, t0)).toMatchObject({
        dailyAutoSendLimit: 3,
        autoSendsRemainingToday: 3,
      })
      const raced = await Promise.all(
        Array.from({ length: stored }, () => reserveAutoSendSlot(legacyScope, day, t0, t0)),
      )

      expect(raced.filter(Boolean)).toHaveLength(3)

      await updateAutopilotSettings(legacyScope, { revision: 1, cooldownMinutes: 120 }, t0)
      expect((await autopilotSettings().findOne(legacyScope))?.dailyAutoSendLimit).toBe(3)
      await autopilotSettings().deleteOne(legacyScope)
    }
  })

  test('bounded autonomy enforces schedule dependency, atomic concurrent daily caps, refunds, and per-task cooldown', async () => {
    const t0 = new Date('2026-12-13T14:00:00Z')
    const day = '2026-12-13'
    const nextDay = '2026-12-14'

    // Cannot enable autonomous replies while automatic checks are off.
    await expect(
      updateAutopilotSettings(scope, { revision: 0, autonomousEnabled: true }, t0),
    ).rejects.toMatchObject({ status: 400, code: 'invalid_berga_autopilot_settings' })

    // Enable schedule + bounded autonomy with dailyAutoSendLimit = 2.
    const autoSettings = await updateAutopilotSettings(
      scope,
      {
        revision: 0,
        scheduleEnabled: true,
        autonomousEnabled: true,
        dailyAutoSendLimit: 2,
        cooldownMinutes: 60,
      },
      t0,
    )

    expect(autoSettings).toMatchObject({
      scheduleEnabled: true,
      autonomousEnabled: true,
      dailyAutoSendLimit: 2,
      cooldownMinutes: 60,
      autoSendsToday: 0,
      autoSendsRemainingToday: 2,
      revision: 1,
    })

    // 5 concurrent slot reservations with dailyAutoSendLimit = 2: exactly 2 succeed.
    const raced = await Promise.all(
      Array.from({ length: 5 }, () => reserveAutoSendSlot(scope, day, t0, t0)),
    )

    expect(raced.filter(Boolean)).toHaveLength(2)
    expect((await readAutopilotSettings(scope, t0)).autoSendsToday).toBe(2)
    // Reservation does not stamp lastAutoSendAt before delivery succeeds.
    expect((await readAutopilotSettings(scope, t0)).lastAutoSendAt).toBeUndefined()

    // Mismatched autonomousEnabledAt (re-consent race) cannot reserve a slot.
    expect(await reserveAutoSendSlot(scope, day, new Date(t0.getTime() + 1_000), t0)).toBe(false)

    // Refund returns one slot cleanly and never drops below zero.
    await refundAutoSendSlot(scope, day, t0)
    expect((await readAutopilotSettings(scope, t0)).autoSendsToday).toBe(1)
    await refundAutoSendSlot(scope, day, t0)
    await refundAutoSendSlot(scope, day, t0)
    expect((await readAutopilotSettings(scope, t0)).autoSendsToday).toBe(0)

    // New local day rolls over atomically; stale day never rolls back a newer day.
    expect(await reserveAutoSendSlot(scope, nextDay, t0, t0)).toBe(true)
    expect(await reserveAutoSendSlot(scope, day, t0, t0)).toBe(false)
    await recordAutoSendSuccess(scope, t0)
    expect((await readAutopilotSettings(scope, t0)).lastAutoSendAt).toBe(t0.toISOString())

    // Kill-switch patches (pause / turn off) succeed even when the client sends a stale revision.
    const pausedWithStaleRev = await updateAutopilotSettings(
      scope,
      { revision: 0, paused: true },
      t0,
    )

    expect(pausedWithStaleRev.paused).toBe(true)
    expect(pausedWithStaleRev.revision).toBe(2)
    expect(await reserveAutoSendSlot(scope, nextDay, t0, t0)).toBe(false)

    // Disabling schedule with a stale revision still succeeds and revokes autonomousEnabled.
    const disabled = await updateAutopilotSettings(
      scope,
      { revision: 1, scheduleEnabled: false },
      t0,
    )

    expect(disabled.autonomousEnabled).toBe(false)
    expect(await reserveAutoSendSlot(scope, nextDay, t0, t0)).toBe(false)
    const stored = await autopilotSettings().findOne({ teamId: scope.teamId, userId: scope.userId })

    expect(stored?.autonomousEnabled).toBe(false)
    expect(stored?.autonomousEnabledAt).toBeUndefined()

    // Per-task cooldown checks sent_auto/timed_out audit AND proposals fallback across id casings.
    const sessionId = randomUUID()
    const fallbackSessionId = randomUUID()

    await recordAutopilotAudit(
      { teamId: scope.teamId.toUpperCase(), userId: scope.userId.toUpperCase() },
      {
        proposalId: autopilotProposalId(scope, sessionId, 'h-auto-1'),
        sessionId,
        lastHumanMessageId: 'h-auto-1',
        taskTitle: 'Cooldown check',
        mode: 'auto',
        outcome: 'timed_out',
        reasonCode: 'awaiting_confirmation',
      },
      t0,
    )
    await autopilotProposals().insertOne({
      _id: autopilotProposalId(scope, fallbackSessionId, 'h-auto-2'),
      teamId: scope.teamId,
      userId: scope.userId,
      sessionId: fallbackSessionId,
      lastHumanMessageId: 'h-auto-2',
      taskTitle: 'Fallback cooldown check',
      status: 'sent',
      verdict: 'nudge',
      reasonCode: 'awaiting_confirmation',
      summary: 'Continued',
      confidence: 'high',
      deliveryMode: 'auto',
      sentAt: t0,
      analyzedAt: t0,
      updatedAt: t0,
      purgeAt: new Date(t0.getTime() + 86_400_000),
    })
    expect(await hasRecentAutoSend(scope, sessionId, new Date(t0.getTime() - 60 * 60_000))).toBe(
      true,
    )
    expect(
      await hasRecentAutoSend(scope, fallbackSessionId, new Date(t0.getTime() - 60 * 60_000)),
    ).toBe(true)
    expect(await hasRecentAutoSend(scope, sessionId, new Date(t0.getTime() + 1_000))).toBe(false)
    expect(
      await hasRecentAutoSend(otherScope, sessionId, new Date(t0.getTime() - 60 * 60_000)),
    ).toBe(false)
  })

  const autoPatch = {
    revision: 0,
    scheduleEnabled: true,
    autonomousEnabled: true,
    dailyAutoSendLimit: 3,
  }
  const at = new Date()
  const consent = new Date(at.getTime() - MINUTE)

  async function enableAuto() {
    await briefPreferences().insertOne({ ...scope, quietStart: 0, quietEnd: 0, updatedAt: at })
    await updateAutopilotSettings(scope, autoPatch, consent)

    return openNudge(at)
  }

  test('concurrent restrictive writes never conflict or undo another switch', async () => {
    await updateAutopilotSettings(scope, autoPatch, consent)
    await updateAutopilotSettings(scope, { revision: 1, locale: 'es' }, at)
    const switches = [{ paused: true }, { autonomousEnabled: false }, { scheduleEnabled: false }]
    const writes = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) =>
        updateAutopilotSettings(padded, { revision: 1, ...switches[i % 3] }, at),
      ),
    )

    expect(writes.filter((w) => w.status === 'rejected')).toHaveLength(0)
    const stored = await autopilotSettings().findOne(scope)

    expect(stored).toMatchObject({
      paused: true,
      scheduleEnabled: false,
      autonomousEnabled: false,
      revision: 14,
      locale: 'es',
    })
    expect(stored?.autonomousEnabledAt).toBeUndefined()
    expect(stored?.nextScanAt).toBeUndefined()
  })

  test('replicas share a local midnight, refund floor and exact consent even with budget left', async () => {
    const zone = 'America/Sao_Paulo'
    const before = new Date('2026-12-14T02:59:59.999Z')
    const after = new Date(before.getTime() + 1)
    const yesterday = localDay(before, zone)
    const today = localDay(after, zone)
    const fresh = new Date(after.getTime() + 1)

    await updateAutopilotSettings(scope, autoPatch, before)
    await updateAutopilotSettings(padded, { revision: 0, autonomousEnabled: false }, after)
    expect((await autopilotSettings().findOne(scope))?.autonomousEnabledAt).toBeUndefined()
    await updateAutopilotSettings(scope, { revision: 2, autonomousEnabled: true }, fresh)
    expect(await reserveAutoSendSlot(scope, today, before, fresh)).toBe(false)
    const race = async (day: string) =>
      Promise.all(
        Array.from({ length: 32 }, (_, i) =>
          reserveAutoSendSlot(i % 2 ? padded : scope, day, fresh, fresh),
        ),
      )

    expect((await race(yesterday)).filter(Boolean)).toHaveLength(3)
    expect((await race(today)).filter(Boolean)).toHaveLength(3)
    expect((await race(yesterday)).some(Boolean)).toBe(false)
    await refundAutoSendSlot(scope, yesterday, fresh)
    expect(await autopilotSettings().findOne(scope)).toMatchObject({
      autoSendsDay: today,
      autoSendsToday: 3,
    })
    await Promise.all(Array.from({ length: 16 }, () => refundAutoSendSlot(padded, today, fresh)))
    expect((await readAutopilotSettings(scope, fresh)).autoSendsToday).toBe(0)
    expect((await readAutopilotSettings(scope, fresh)).lastAutoSendAt).toBeUndefined()
    await recordAutoSendSuccess(scope, fresh)
    await recordAutoSendSuccess(padded, before)
    expect((await readAutopilotSettings(scope, fresh)).lastAutoSendAt).toBe(fresh.toISOString())
  })

  for (const change of [
    'pause',
    'schedule',
    'disable',
    'focus',
    'quiet',
    'flag',
    'reconsent',
    'clock skew',
  ] as const) {
    test(`rechecks ${change} after reservation under lock and refunds the unlaunched turn`, async () => {
      const { id } = await enableAuto()
      const prevFlag = process.env.MEXERICA_BERGA_AUTOPILOT_AUTO
      const previous = config.mexericaBergaAutopilot
      const restoreFlag = () => {
        config.mexericaBergaAutopilot = previous
        if (prevFlag === undefined) delete process.env.MEXERICA_BERGA_AUTOPILOT_AUTO
        else process.env.MEXERICA_BERGA_AUTOPILOT_AUTO = prevFlag
      }
      let releases = 0
      const release = () => {
        releases++
      }
      let launches = 0
      let failure: unknown
      const deps: Partial<DeliverDeps> = {
        now: () => at,
        claimSessionRun: async () => {
          expect((await readAutopilotSettings(scope, at)).autoSendsToday).toBe(1)
          if (change === 'pause')
            await updateAutopilotSettings(scope, { revision: 0, paused: true }, at)
          if (change === 'schedule')
            await updateAutopilotSettings(scope, { revision: 0, scheduleEnabled: false }, at)
          if (change === 'disable')
            await updateAutopilotSettings(scope, { revision: 0, autonomousEnabled: false }, at)
          if (change === 'focus')
            await briefPreferences().updateOne(scope, { $set: { focus: true } })
          if (change === 'quiet')
            await briefPreferences().updateOne(scope, {
              $set: {
                quietStart: 0,
                quietEnd: 1439,
                timeZone: at.getUTCHours() === 23 ? 'Asia/Tokyo' : 'UTC',
              },
            })
          if (change === 'flag') {
            process.env.MEXERICA_BERGA_AUTOPILOT_AUTO = 'false'
            config.mexericaBergaAutopilot = mexericaBergaAutopilotConfig()
            expect((await readAutopilotSettings(padded, at)).autonomousEnabled).toBe(false)
            expect((await autopilotSettings().findOne(scope))?.autonomousEnabled).toBe(true)
          }
          if (change === 'reconsent' || change === 'clock skew') {
            await updateAutopilotSettings(scope, { revision: 0, autonomousEnabled: false }, at)
            await updateAutopilotSettings(
              scope,
              { revision: 2, autonomousEnabled: true },
              new Date(at.getTime() + (change === 'clock skew' ? -1 : 1)),
            )
          }

          return release
        },
        signToken: testToken,
        runTurn: () => {
          launches++

          return Promise.resolve({ status: 'failed' })
        },
      }

      try {
        const result = await runAutonomousNudges(padded, [id], 'en', {
          now: () => at,
          deliver: async (s, key, input) => {
            try {
              return await deliverAutopilotReply(s, key, input, deps)
            } catch (error) {
              failure = error
              throw error
            }
          },
        })

        expect(result).toEqual({ sent: 0, refused: 1 })
        expect(failure).toMatchObject({ status: 409, code: 'berga_autopilot_auto_paused' })
        expect(launches).toBe(0)
        expect(releases).toBe(1)
        const proposal = await autopilotProposals().findOne({ _id: id })

        expect(proposal?.status).toBe('open')
        expect(proposal?.sendLeaseId).toBeUndefined()
        const stored = await autopilotSettings().findOne(scope)

        expect(stored?.autoSendsToday).toBe(0)
        expect(stored?.lastAutoSendAt).toBeUndefined()
        expect(await listAutopilotAudit(scope)).toMatchObject([
          { mode: 'auto', outcome: 'refused_policy', detailCode: 'berga_autopilot_auto_paused' },
        ])
      } finally {
        restoreFlag()
      }
    })
  }

  test('auto turn persists a server template, cannot start a second diagnostic, and survives lost audit', async () => {
    const { id, sessionId } = await enableAuto()
    const turns: Parameters<DeliverDeps['runTurn']>[0][] = []
    const deps: Partial<DeliverDeps> = {
      now: () => at,
      signToken: testToken,
      recordAudit: () => Promise.reject(new Error('audit unavailable')),
      runTurn: async (params) => {
        turns.push(params)
        const message = params.messages.at(-1)!
        const [ownerRow, assistant] = pair(sessionId, 'next', 'Continue again?')

        await agentMessages().insertMany([
          {
            ...ownerRow!,
            messageId: message.id,
            parts: message.parts,
            metadata: message.metadata as AgentMessage['metadata'],
            index: 2,
          },
          { ...assistant!, index: 3 },
        ])
        params.frameSink?.frame('data: {"type":"phase","phase":"connecting-model"}\n\n')

        return { status: 'completed' }
      },
    }
    const run = (ids: string[]) =>
      runAutonomousNudges(scope, ids, 'pt-BR', {
        now: () => at,
        deliver: (s, key, input) => deliverAutopilotReply(s, key, input, deps),
      })

    expect(await run([id])).toEqual({ sent: 1, refused: 0 })
    expect(turns[0]).toMatchObject({ origin: 'trigger', source: 'agent.resource' })
    expect(turns[0]?.messages.at(-1)).toMatchObject({
      parts: [{ type: 'text', text: fixedAutoReply('awaiting_confirmation', 'pt-BR') }],
      metadata: { source: 'agent.resource', sender: { id: 'berga-autopilot:auto' } },
    })
    expect((await readAutopilotSettings(scope, at)).lastAutoSendAt).toBe(at.toISOString())
    expect(await listAutopilotAudit(scope)).toHaveLength(0)
    expect(await hasRecentAutoSend(padded, sessionId, at)).toBe(true)
    expect(await hasRecentAutoSend(otherScope, sessionId, at)).toBe(false)
    expect(await hasRecentAutoSend({ ...scope, teamId: otherScope.userId }, sessionId, at)).toBe(
      false,
    )
    expect(await hasRecentAutoSend(scope, randomUUID(), at)).toBe(false)
    const created: string[] = []
    const check = () =>
      runAutopilotDiagnostic(scope, 'en', {
        now: () => at,
        classify: () => Promise.resolve(sampleNudge),
        onCreated: (key) => created.push(key),
      })

    expect(await check()).toMatchObject({ checked: 0, created: 0, proposals: [] })
    expect(await run(created)).toEqual({ sent: 0, refused: 0 })
    expect(turns).toHaveLength(1)
    const [human, reply] = pair(sessionId, 'verified', 'Run tests?')

    await agentMessages().insertMany([
      { ...human!, index: 4 },
      { ...reply!, index: 5 },
    ])
    expect(await check()).toMatchObject({ checked: 1, created: 1 })
    expect(await run(created)).toEqual({ sent: 0, refused: 1 })
    expect(await listAutopilotAudit(scope)).toMatchObject([{ outcome: 'refused_cooldown' }])
    expect(turns).toHaveLength(1)
  })

  test('a timed-out auto turn consumes budget and keeps cooldown even if the audit write fails', async () => {
    const { id, sessionId } = await enableAuto()
    const turn = Promise.withResolvers<{ status: 'completed' }>()
    const cleaned = Promise.withResolvers<undefined>()
    const deps: Partial<DeliverDeps> = {
      now: () => at,
      acceptTimeoutMs: 10,
      signToken: testToken,
      runTurn: () => turn.promise,
      recordAudit: async (s, entry, now) => {
        if (entry.outcome === 'timed_out') {
          using insert = spyOn(Collection.prototype, 'insertOne').mockRejectedValueOnce(
            new Error('audit unavailable'),
          )
          try {
            await recordAutopilotAudit(s, entry, now)
          } finally {
            expect(insert).toHaveBeenCalledTimes(1)
          }
        } else {
          await recordAutopilotAudit(s, entry, now)
          cleaned.resolve(undefined)
        }
      },
    }
    const result = await runAutonomousNudges(scope, [id], 'en', {
      now: () => at,
      deliver: (s, key, input) => deliverAutopilotReply(s, key, input, deps),
    }).finally(() => turn.resolve({ status: 'completed' }))

    await cleaned.promise
    expect(result).toEqual({ sent: 0, refused: 1 })
    const settings = await readAutopilotSettings(scope, at)

    expect(settings.autoSendsToday).toBe(1)
    expect(settings.lastAutoSendAt).toBeUndefined()
    expect(await listAutopilotAudit(scope)).toMatchObject([{ outcome: 'failed_delivery' }])
    expect(await hasRecentAutoSend(padded, sessionId, at)).toBe(true)
    expect(await hasRecentAutoSend(scope, sessionId, new Date(at.getTime() + 1))).toBe(false)
    expect(await hasRecentAutoSend(otherScope, sessionId, at)).toBe(false)
  })

  for (const outcome of ['sent_auto', 'timed_out'] as const) {
    test(`audit-only ${outcome} cooldown is scoped and expires`, async () => {
      const sessionId = randomUUID()

      await recordAutopilotAudit(
        padded,
        {
          proposalId: randomUUID(),
          sessionId,
          lastHumanMessageId: 'human',
          taskTitle: 'Auto',
          mode: 'auto',
          outcome,
          reasonCode: 'transient_failure',
        },
        at,
      )
      expect(await hasRecentAutoSend(padded, sessionId, at)).toBe(true)
      expect(await hasRecentAutoSend(otherScope, sessionId, at)).toBe(false)
      expect(await hasRecentAutoSend({ ...scope, teamId: otherScope.userId }, sessionId, at)).toBe(
        false,
      )
      expect(await hasRecentAutoSend(scope, randomUUID(), at)).toBe(false)
      expect(await hasRecentAutoSend(scope, sessionId, new Date(at.getTime() + 1))).toBe(false)
    })
  }
})
