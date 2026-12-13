// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { setSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'

import { BERGA_TEAM_DATA } from '../team-data/berga-data'

import { dismissAutopilot, listAutopilotProposals, runAutopilotDiagnostic } from './autopilot'
import {
  claimAutopilotSend,
  completeAutopilotSend,
  listAutopilotAudit,
  recordAutopilotAudit,
  releaseAutopilotSend,
  setupAutopilotAudit,
} from './autopilot-audit'
import {
  abortAutopilotAnalysis,
  autopilotProposals,
  claimAutopilotAnalysis,
  finishAutopilotAnalysis,
  listOpenAutopilotDocs,
  setupAutopilot,
} from './autopilot-store'

import type { AutopilotClassification } from './autopilot-store'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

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

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA autopilot Slice 1 on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await setupAutopilot()
    await setupAutopilotAudit()
  })

  afterAll(async () => {
    await Promise.all(BERGA_TEAM_DATA.map((entry) => entry.eraseTeam?.(scope.teamId)))
    await agentConversations().deleteMany({ teamId: scope.teamId })
    await agentMessages().deleteMany({ userId: scope.userId })
    await db().collection('auto_mode_authorizations').deleteMany({ userId: scope.userId })
    await closeDb()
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
    const t0 = new Date('2026-12-13T10:00:00Z')
    const tExpired = new Date('2026-12-13T10:05:00Z')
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
    const t0 = new Date('2026-12-13T12:00:00Z')
    const tExpired = new Date('2026-12-13T12:05:00Z')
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
})
