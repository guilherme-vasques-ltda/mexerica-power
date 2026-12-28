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
import { useObservability } from '@/lib/test/doubles/observability'
import { useTriggerRunExecute } from '@/lib/test/doubles/trigger-run-execute'

import { shouldRunScheduledTrigger } from '../trigger-hook'

import { recordReadsDrop } from './drop'
import { gateStateCollection, gateStateKey } from './state'

import type { AgentConversation } from '@/lib/agent/db'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { ReadsGate, TaskStatus } from './types'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const enabled = config.mexericaGateReads.enabled
const turns: string[] = []
const events: string[] = []

useObservability({
  logEvent: (_, event) => {
    events.push(event)
  },
})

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

    test('concurrent and evicted repeats count once per scheduled occurrence', async () => {
      const _id = new ObjectId()
      const id = _id.toHexString()

      await agentTriggers().insertOne({ _id, teamId, triggerType: 'cron' } as AgentTrigger)
      const drop = (minute: number) => {
        const at = new Date(Date.UTC(2026, 11, 21, 10, minute)).toISOString()

        return recordReadsDrop(
          id,
          { id: crypto.randomUUID(), scheduledTriggerId: id, scheduledFor: at, receivedAt: at },
          'target_busy',
        )
      }

      events.length = 0
      await Promise.all(Array.from({ length: 8 }, () => drop(0)))
      for (let i = 1; i <= 20; i++) await drop(i)
      await drop(0)
      expect((await agentTriggers().findOne({ _id }))?.runAnomalies).toHaveLength(20)
      expect(events.filter((e) => e === 'agent.trigger_fire.dropped')).toHaveLength(21)
      expect(events).toContain('agent.trigger_fire.outside_history')
    })

    test('missing and unwritable histories do not emit countable drops', async () => {
      const _id = new ObjectId()
      const id = _id.toHexString()
      const at = new Date().toISOString()
      const message = { id, scheduledTriggerId: id, scheduledFor: at, receivedAt: at }

      events.length = 0
      await recordReadsDrop(id, message, 'target_busy')
      await agentTriggers().insertOne({
        _id,
        teamId,
        triggerType: 'cron',
        runAnomalies: 'invalid',
      } as unknown as AgentTrigger)
      await recordReadsDrop(id, message, 'target_busy')
      expect(events.filter((event) => event.startsWith('agent.trigger_fire.'))).toEqual([
        'agent.trigger_fire.history_unavailable',
        'agent.trigger_fire.history_failed',
      ])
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

      events.length = 0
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
        expect(serializeTrigger(row!, { exposeReadsGate: true }).runAnomalies?.[0]?.readsDrop).toBe(
          outcome,
        )
      }
      expect((await check('third')).result?.reason).toBe(
        outcome === 'check_not_standing' ? 'owner_consent_revoked' : 'no_change',
      )
      expect(events.filter((e) => e === 'mexerica.scheduled_gate.evaluated')).toHaveLength(1)
      expect(events.filter((e) => e === 'agent.trigger_fire.dropped')).toHaveLength(
        outcome === 'free' ? 0 : 1,
      )
    })
  },
)
