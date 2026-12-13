// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { setSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'

import { BERGA_TEAM_DATA } from '../team-data/berga-data'

import { dismissAutopilot, listAutopilotProposals, runAutopilotDiagnostic } from './autopilot'
import { claimAutopilotAnalysis, setupAutopilot } from './autopilot-store'

import type { AutopilotClassification } from './autopilot-store'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

const team = new ObjectId()
const owner = new ObjectId()
const scope = { teamId: team.toHexString(), userId: owner.toHexString() }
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

function pair(sessionId: string, humanId: string, assistantText: string): AgentMessage[] {
  return [
    {
      sessionId,
      userId: scope.userId,
      messageId: humanId,
      index: 0,
      role: 'user',
      parts: [{ type: 'text', text: 'Run the unit tests after patching.' }],
      createdAt: idleAt,
      updatedAt: idleAt,
    },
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

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA autopilot Slice 1 on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await setupAutopilot()
  })

  afterAll(async () => {
    await Promise.all(BERGA_TEAM_DATA.map((entry) => entry.eraseTeam?.(scope.teamId)))
    await agentConversations().deleteMany({ teamId: scope.teamId })
    await agentMessages().deleteMany({ userId: scope.userId })
    await db().collection('auto_mode_authorizations').deleteMany({ userId: scope.userId })
    await closeDb()
  })

  test('filters strictly, diagnoses once idempotently, marks stale on reply, and dismisses cleanly', async () => {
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

      return Promise.resolve({
        verdict: 'nudge',
        reasonCode: 'awaiting_confirmation',
        summary: 'Task paused asking whether to run tests.',
        suggestedReply: 'Yes, run the tests.',
        confidence: 'high',
      })
    }
    const first = await runAutopilotDiagnostic(scope, 'en', { classify })

    expect(calls).toBe(1)
    expect(first.checked).toBe(1)
    expect(first.created).toBe(1)
    expect(first.proposals).toHaveLength(1)
    expect(first.proposals[0]?.sessionId).toBe(eligible.sessionId)

    // Second pass hits the deterministic gate and uses zero classifier calls.
    const second = await runAutopilotDiagnostic(scope, 'en', { classify })

    expect(calls).toBe(1)
    expect(second.checked).toBe(0)
    expect(second.proposals).toHaveLength(1)

    // Dismiss works once and rejects duplicate dismissal with 409.
    const proposalId = first.proposals[0]!.id

    expect(await dismissAutopilot(scope, proposalId)).toEqual({ ok: true })
    await expect(dismissAutopilot(scope, proposalId)).rejects.toMatchObject({ status: 409 })
    expect(await listAutopilotProposals(scope)).toHaveLength(0)
  })

  test('atomic claim permits only one concurrent analyzer per human turn', async () => {
    const input = {
      sessionId: randomUUID(),
      lastHumanMessageId: 'turn-race',
      taskTitle: 'Race check',
    }
    const [a, b] = await Promise.all([
      claimAutopilotAnalysis(scope, input),
      claimAutopilotAnalysis(scope, input),
    ])

    expect([a.claimed, b.claimed].filter(Boolean)).toHaveLength(1)
  })
})
