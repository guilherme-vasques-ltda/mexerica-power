// MEP-793: real baseline, admission, local queue and history. No account or model is contacted.
import '@/routes/agent'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { claimAgentRunForSession } from '@/lib/agent/run-admission'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { deliverToTargetSession, fireMessageId } from '@/lib/agent/trigger-executor'
import { serializeTrigger } from '@/lib/agent/trigger-service/shared'
import { closeDb, connectDb } from '@/lib/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useTriggerRunExecute } from '@/lib/test/doubles/trigger-run-execute'

import { shouldRunScheduledTrigger } from '../trigger-hook'

import { gateStateCollection, gateStateKey } from './state'

import type { AgentConversation } from '@/lib/agent/db'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { ReadsGate, TaskStatus } from './types'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const enabled = config.mexericaGateReads.enabled
const turns: string[] = []

useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'ADMINISTRATOR' }) })
useTriggerRunExecute({
  executeAgentForTrigger: async ({ sessionId }) => {
    turns.push(sessionId)

    return { status: 'completed', finishReason: 'stop' }
  },
})

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'a completed task wakes its private destination once',
  () => {
    beforeAll(async () => {
      await connectDb()
      Object.assign(config.mexericaGateReads, { enabled: true })
    })
    afterAll(async () => {
      Object.assign(config.mexericaGateReads, { enabled })
      await gateStateCollection().deleteMany({ teamId })
      await agentTriggers().deleteMany({ teamId })
      await agentConversations().deleteMany({ teamId })
      await closeDb()
    })

    test.each(['free', 'target_busy', 'check_not_standing'])('%s', async (outcome) => {
      const _id = new ObjectId()
      const id = _id.toHexString()
      const sessionId = crypto.randomUUID()
      const at = new Date('2026-12-21T10:00:00Z')
      const gate: ReadsGate = {
        kind: 'reads',
        steps: [{ op: 'task_status', taskId: crypto.randomUUID(), to: 'completed' }],
        ownerConsent: { approvedBy: userId, approvedAt: at },
      }
      const trigger = {
        _id,
        userId,
        teamId,
        enabled: true,
        notifyMode: 'news',
        triggerType: 'cron',
        cronExpression: '0 * * * *',
        targetSessionId: sessionId,
        scheduledGate: gate,
        name: 'test',
        messageTemplate: 'private',
        createdAt: at,
        updatedAt: at,
      } as AgentTrigger
      const target = {
        userId,
        teamId,
        sessionId,
        generalAccess: 'none',
        metadata: { source: 'app' },
        title: 'test',
        firstMessage: '',
        messageCount: 0,
        agentSessionIds: [],
        createdAt: at,
        lastActiveAt: at,
      } as AgentConversation

      await agentConversations().insertOne(target)
      await agentTriggers().insertOne(trigger)
      let task: TaskStatus = 'open'
      const check = (key: string) =>
        shouldRunScheduledTrigger(trigger, 'scheduled', {
          messageId: fireMessageId(id, key),
          reads: {
            port: {
              taskStatus: async () => task,
              conversationNewMessages: async () => null,
              notesChanged: async () => null,
            },
          },
        })

      expect((await check('first')).result?.reason).toBe('baseline_recorded')
      task = 'completed'
      const positive = await check('second')

      expect(positive.result?.reason).toBe('condition_met')
      expect(positive.result?.consentStamp).toBeDefined()
      const state = await gateStateCollection().findOne({ _id: gateStateKey('trigger', id) })

      expect(state?.steps.s0?.value).toBe('completed')
      const deliver = async () => {
        const { run } = await deliverToTargetSession(trigger, target, 'private', {
          outside: [],
          fireId: 'second',
          scheduledFor: at,
          trigger: { id, kind: 'scheduled' },
          gateConsent: positive.result?.consentStamp,
        })

        await run
      }
      const release = outcome === 'free' ? null : await claimAgentRunForSession(userId, sessionId)

      try {
        if (outcome === 'check_not_standing')
          await agentTriggers().updateOne(
            { _id },
            { $set: { 'scheduledGate.ownerConsent.revokedAt': new Date() } },
          )
        await deliver()
        if (release) await deliver()
        expect(await listPendingUserMessages(userId, sessionId)).toEqual([])
      } finally {
        release?.()
      }
      const row = await agentTriggers().findOne({ _id })

      expect(turns.filter((s) => s === sessionId)).toHaveLength(outcome === 'free' ? 1 : 0)
      expect(row?.missedRunAt).toBeUndefined()
      if (outcome === 'free') {
        expect(row?.lastRunAt).toBeInstanceOf(Date)
        expect(row?.newsRuns).toHaveLength(1)
        expect(row?.runAnomalies ?? []).toEqual([])
      } else {
        expect(row?.lastRunAt).toBeUndefined()
        expect(row?.newsRuns).toBeUndefined()
        expect(row?.runAnomalies).toEqual([
          {
            id: `scheduled:${at.toISOString()}`,
            kind: 'scheduled',
            at,
            firedAt: expect.any(Date),
            reason: 'did-not-run',
            readsDrop: outcome,
          },
        ])
        expect(serializeTrigger(row!).runAnomalies?.[0]?.readsDrop).toBeUndefined()
      }
      expect((await check('third')).result?.reason).toBe(
        outcome === 'check_not_standing' ? 'owner_consent_revoked' : 'no_change',
      )
    })
  },
)
