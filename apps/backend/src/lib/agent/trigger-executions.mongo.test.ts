import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'

import { agentMessages } from './db'
import { claimAgentRunForSession } from './run-admission'
import { agentTriggers } from './trigger-db'
import {
  beginTriggerExecution,
  findTriggerExecutionStatus,
  listTriggerExecutions,
  recoverUnresolvedTriggerAdmissions,
  setTriggerExecution,
  setupTriggerExecutionIndexes,
  triggerExecutions,
} from './trigger-executions'
import { fireTrigger } from './trigger-executor'
import { getTriggerUsage } from './trigger-usage'

import type { AgentTrigger } from './trigger-db'

const _id = new ObjectId()
const triggerId = _id.toHexString()
const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const targetSessionId = 'trigger-history-mongo-task'
const at = new Date()
const trigger: AgentTrigger = {
  _id,
  teamId,
  userId,
  targetSessionId,
  enabled: true,
  name: 'Daily digest',
  messageTemplate: 'Summary',
  triggerType: 'webhook',
  overlapPolicy: 'skip',
  minIntervalSeconds: 60,
  missedRunAt: at,
  lastRunAt: at,
  consecutiveFailures: 3,
  failedRunCount: 2,
  updatedAt: at,
  createdAt: at,
}
const stamp = (fireId: string) => ({
  id: triggerId,
  fireId,
  kind: 'webhook' as const,
  configRevision: 0,
  readOnly: false,
})

useAgentDb({
  getConversationBySessionId: async () => ({
    sessionId: targetSessionId,
    teamId,
    userId,
    messageCount: 0,
  }),
})
useIdentity({ getTeamMembership: async () => ({ role: 'ADMINISTRATOR' }) })

describe.skipIf(!process.env.TEST_MONGODB_URI)('trigger execution history in MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await setupTriggerExecutionIndexes()
    await agentTriggers().insertOne(trigger)
  })

  afterAll(async () => {
    await triggerExecutions().deleteMany({ triggerId })
    await agentTriggers().deleteOne({ _id })
    await closeDb()
  })

  test('one busy fire is recorded, consumes no tokens and leaves the prior failure streak', async () => {
    const release = await claimAgentRunForSession(userId, targetSessionId)
    const options = {
      runKind: 'webhook' as const,
      fireId: 'busy',
      deliveryCount: 3,
      deliveryIds: ['held-provider-event'],
    }

    expect(release).not.toBeNull()
    try {
      expect(await fireTrigger(trigger, { token: 'private test payload' }, options)).toMatchObject({
        status: 'skipped',
        reason: 'active_turn',
        fireId: 'busy',
      })
    } finally {
      release?.()
    }
    expect(await fireTrigger(trigger, undefined, options)).toMatchObject({ status: 'skipped' })
    expect(await agentMessages().countDocuments({ sessionId: targetSessionId })).toBe(0)
    expect(await triggerExecutions().countDocuments({ triggerId, fireId: 'busy' })).toBe(1)
    expect(await findTriggerExecutionStatus(triggerId, 'held-provider-event')).toBe('skipped')
    expect(await agentTriggers().findOne({ _id })).toMatchObject({
      lastRunAt: at,
      missedRunAt: at,
      failedRunCount: 2,
      consecutiveFailures: 3,
      updatedAt: at,
    })
    const usage = await getTriggerUsage(triggerId, teamId)

    expect(usage.executionCounts.skipped).toBe(1)
    expect(usage.totals).toMatchObject({ turns: 0, totalTokens: 0 })
    const page = await listTriggerExecutions(triggerId, teamId, { limit: 5, status: 'skipped' })

    expect(page.executions).toMatchObject([{ fireId: 'busy', deliveryCount: 3, status: 'skipped' }])
    expect(JSON.stringify(page)).not.toContain('private test payload')
    expect(JSON.stringify(page)).not.toContain(targetSessionId)
    expect(JSON.stringify(page)).not.toContain('held-provider-event')
  })

  test('cursor order is stable at equal timestamps and terminal records resist late writes', async () => {
    for (const id of ['tie-a', 'tie-b']) {
      const fire = stamp(id)

      await beginTriggerExecution(trigger, targetSessionId, fire)
      await setTriggerExecution(fire, 'completed')
      await setTriggerExecution(fire, 'failed')
      await triggerExecutions().updateOne({ triggerId, fireId: id }, { $set: { receivedAt: at } })
    }
    const first = await listTriggerExecutions(triggerId, teamId, { limit: 1, status: 'completed' })
    const second = await listTriggerExecutions(triggerId, teamId, {
      limit: 1,
      status: 'completed',
      cursor: first.nextCursor ?? undefined,
    })

    expect(first.executions.map((row) => row.fireId)).toEqual(['tie-b'])
    expect(second.executions.map((row) => row.fireId)).toEqual(['tie-a'])
    expect(second.nextCursor).toBeNull()
    expect(
      (await listTriggerExecutions(triggerId, 'other-team', { limit: 10 })).executions,
    ).toEqual([])
  })

  test('an interrupted unresolved admission cannot replay as new work', async () => {
    const fire = stamp('crash')

    await beginTriggerExecution(trigger, targetSessionId, fire)
    await expect(beginTriggerExecution(trigger, targetSessionId, fire)).rejects.toMatchObject({
      code: 'trigger_admission_pending',
    })
    await triggerExecutions().updateOne(
      { triggerId, fireId: fire.fireId },
      { $set: { receivedAt: new Date(0) } },
    )
    await recoverUnresolvedTriggerAdmissions()
    expect(await beginTriggerExecution(trigger, targetSessionId, fire)).toBe('cancelled')
  })
})
