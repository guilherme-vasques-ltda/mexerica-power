// Mexerica (MEP-1207): a scheduled gate never runs before the fire is authorized.
import '@/routes/agent'

import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useScheduledGate } from '@/lib/test/doubles/scheduled-gate'

import type { Reminder } from '@/lib/agent/reminders'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

const OWNER = new ObjectId().toHexString()
const SESSION = 'session-gate-order'
const calls: string[] = []
let conversation: Record<string, unknown> | null = null
let member = true

useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: () => Promise.resolve(name === 'agent_conversations' ? conversation : null),
      updateOne: () => {
        calls.push(`write:${name}`)

        return Promise.resolve({})
      },
      updateMany: () => Promise.resolve({}),
    }),
  }),
})
useIdentity({
  getTeamMembership: () => {
    calls.push('membership')

    return Promise.resolve(member ? { role: 'ADMINISTRATOR' } : null)
  },
})
useScheduledGate({
  shouldRunScheduledTrigger: () => {
    calls.push('trigger-gate')

    return Promise.resolve({
      run: false,
      result: { decision: 'skip', kind: 'http', reason: 'test', durationMs: 0 },
    })
  },
  skipLoopAlarmByGate: () => {
    calls.push('loop-gate')

    return Promise.resolve(true)
  },
})

const { fireTrigger } = await import('@/lib/agent/trigger-executor')
const { dispatchTask } = await import('@/lib/agent/reminder-task')

const trigger = {
  _id: new ObjectId(),
  userId: OWNER,
  teamId: 'team-1',
  name: 'gate',
  triggerType: 'cron',
  cronExpression: '0 * * * *',
  messageTemplate: 'check',
  enabled: true,
  targetSessionId: SESSION,
  scheduledGate: { kind: 'http', url: 'https://gate.example.com/ok' },
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
} as unknown as AgentTrigger

const reminder = {
  _id: new ObjectId(),
  userId: OWNER,
  teamId: 'team-1',
  sessionId: SESSION,
  kind: 'alarm',
  dedupeKey: 'loop-1',
  text: 'check',
  dueAt: new Date('2026-01-01T00:00:00.000Z'),
} as unknown as Reminder

beforeEach(() => {
  calls.length = 0
  member = true
  conversation = { sessionId: SESSION, userId: OWNER, teamId: 'team-1' }
})

describe('scheduled trigger', () => {
  test('a fire whose Task is gone is paused before any gate runs', async () => {
    conversation = null

    await expect(fireTrigger(trigger, undefined, { runKind: 'scheduled' })).rejects.toMatchObject({
      code: 'trigger_target_session_invalid',
    })
    expect(calls).not.toContain('trigger-gate')
  })

  test('a fire whose owner left the team is paused before any gate runs', async () => {
    member = false

    await expect(fireTrigger(trigger, undefined, { runKind: 'scheduled' })).rejects.toMatchObject({
      code: 'trigger_execution_principal_invalid',
    })
    expect(calls).not.toContain('trigger-gate')
  })

  test('an authorized fire checks membership first and only then evaluates the gate', async () => {
    const fired = await fireTrigger(trigger, undefined, { runKind: 'scheduled' })

    await fired.run
    expect(calls.indexOf('membership')).toBeGreaterThanOrEqual(0)
    expect(calls.indexOf('trigger-gate')).toBeGreaterThan(calls.indexOf('membership'))
  })
})

describe('scheduled loop alarm', () => {
  test('an alarm for a conversation that is gone or not owned never evaluates the gate', async () => {
    for (const state of [null, { sessionId: SESSION, userId: 'someone-else', teamId: 'team-1' }]) {
      calls.length = 0
      conversation = state

      await expect(dispatchTask(reminder, new Date())).rejects.toThrow('The conversation is gone')
      expect(calls).not.toContain('loop-gate')
    }
  })

  test('an alarm whose owner left the team never evaluates the gate', async () => {
    member = false

    await expect(dispatchTask(reminder, new Date())).rejects.toThrow('The conversation is gone')
    expect(calls).not.toContain('loop-gate')
  })

  test('an authorized alarm checks membership first and only then evaluates the gate', async () => {
    await dispatchTask(reminder, new Date())

    expect(calls.indexOf('trigger-gate')).toBe(-1)
    expect(calls.indexOf('loop-gate')).toBeGreaterThan(calls.indexOf('membership'))
  })
})
