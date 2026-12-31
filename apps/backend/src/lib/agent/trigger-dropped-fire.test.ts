// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useBoxWake } from '@/lib/test/doubles/box-wake'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { SLOT_WAIT_MS } from '@/mexerica/box-slot-wait/wait'

import { systemSender } from './message-metadata'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
  hasPendingUserMessages,
} from './pending-messages'
import { listPendingUserMessages } from './pending-queue'
import { startQueuedTurn } from './queued-turn'
import { installTurnRunner, resetTurnRunner } from './turn-runner'

import type { AgentConversation } from './db'
import type * as dbActual from '@/lib/db'

// A Trigger fire has no sender to tell when its computer stays offline. It is
// recorded on its Trigger instead: a missed run until a turn runs again.

const TRIGGER_ID = '6af1a38b843a609932e6f66d'
const target = {
  userId: 'owner',
  teamId: 'team',
  sessionId: 'target',
  firstMessage: 'Original task',
  agentRuntime: 'claude-code',
  runtimeId: 'runtime',
} as AgentConversation
let online = false
let failure: Error | undefined
// What waking the conversation's Box answers: resuming, nothing to wake, or refused by the plan.
let wake: () => Promise<boolean> = async () => false
// Every write to the Trigger, in order.
const writes: { op: string; filter: Record<string, unknown>; update: Record<string, unknown> }[] =
  []
/** What the conversation was told. */
const notes: string[] = []
const write = (op: string) => async (filter: never, update: never) => {
  writes.push({ op, filter, update })

  return null
}

useIdentity({ signNuphosToken: () => 'test-token' })
useConversationChatRoute({
  resolveConversationChatRuntime: async () => ({ runtime: 'claude-code' }),
})
useBoxWake({ wakeOfflineBox: () => wake() })
useDb({
  db: () => ({
    collection: (name: string) => ({
      // The fired Trigger still exists, with no held send ahead of it.
      findOne: async () => (name === 'mexerica_computer_waits' ? null : { _id: TRIGGER_ID }),
      updateOne: write('updateOne'),
      findOneAndUpdate: write('findOneAndUpdate'),
    }),
  }),
})
useAgentDb({
  agentMessages: () => ({ findOne: async () => null, find: () => ({ toArray: async () => [] }) }),
  getConversationBySessionId: async () => target,
  getConversationWithMessages: async () => ({ conversation: target, messages: [] }),
  appendConversationMessages: async ({ messages }) => {
    notes.push(...messages.map(({ parts }) => (parts as { text: string }[])[0]?.text ?? ''))

    return { isNew: false }
  },
})

function fire(offlineSince?: string, triggerId = TRIGGER_ID) {
  return {
    ...buildPendingUserMessage({
      renderedText: 'check the deploy',
      source: 'agent.resource',
      actorUserId: 'owner',
      metadata: systemSender(`trigger:${triggerId}`, 'Hourly check'),
    }),
    ...(offlineSince ? { offlineSince } : {}),
  }
}

beforeEach(() => {
  online = false
  failure = undefined
  wake = async () => false
  writes.length = 0
  notes.length = 0
  installTurnRunner({
    claimAgentRunForSession: async () => () => {},
    hasActiveAgentRunForSession: async () => false,
    runAgentForTrigger: async () => {
      if (failure) throw failure
      if (!online)
        throw new AppError(409, 'runtime_offline', 'The computer running this agent is offline.')

      return { status: 'completed' }
    },
  })
})
afterEach(async () => {
  resetTurnRunner()
  await clearPendingUserMessages('owner', 'target')
})

test('a fire waiting out a reconnecting computer writes nothing to its Trigger', async () => {
  await enqueuePendingUserMessage('owner', 'target', fire())

  await startQueuedTurn('owner', 'target')
  expect(await hasPendingUserMessages('owner', 'target')).toBe(true)
  expect(writes).toEqual([])
})

test('a fire whose computer stays offline past the grace is a missed run', async () => {
  const message = fire(new Date(Date.now() - 61_000).toISOString())

  await enqueuePendingUserMessage('owner', 'target', message)

  await expect(startQueuedTurn('owner', 'target')).rejects.toThrow('offline')
  expect(await hasPendingUserMessages('owner', 'target')).toBe(false)
  expect(writes).toHaveLength(1)
  expect(writes[0]?.op).toBe('findOneAndUpdate')
  expect(String(writes[0]?.filter._id)).toBe(TRIGGER_ID)
  expect(writes[0]?.filter).toEqual({ _id: expect.anything(), enabled: true })
  // MEP-781: one update records the fire in the run history and moves the marker to when it
  // arrived (trigger-anomaly-write.ts; its effect on a stored Trigger is covered against Mongo).
  const arrived = new Date(message.receivedAt)
  const update = JSON.stringify(writes[0]?.update)

  expect(update).toContain(
    JSON.stringify({
      $literal: {
        id: `manual:fire:${message.id}`,
        kind: 'manual',
        at: arrived,
        firedAt: arrived,
        reason: 'did-not-run',
      },
    }),
  )
  expect(update).toContain(JSON.stringify({ $max: ['$missedRunAt', arrived] }))
})

test('a fire that runs once the computer is back records the run and ends the outage', async () => {
  online = true
  const message = fire()

  await enqueuePendingUserMessage('owner', 'target', message)

  await startQueuedTurn('owner', 'target')
  expect(writes).toHaveLength(2)
  for (const { op, filter } of writes) {
    expect(op).toBe('updateOne')
    expect(String(filter._id)).toBe(TRIGGER_ID)
  }
  expect(writes[0]?.update).toEqual({
    $set: { lastRunAt: expect.any(Date) },
    $unset: { failedRunCount: '' },
  })
  // MEP-781: the outage ends in its own update, unless it began after this fire arrived.
  const settled = JSON.stringify(writes[1]?.update)

  expect(Array.isArray(writes[1]?.update)).toBe(true)
  expect(settled).toContain('"missedRunAt":{"$cond"')
  expect(settled).toContain(
    JSON.stringify({ $lte: ['$missedRunAt', new Date(message.receivedAt)] }),
  )
})

test('a fire whose turn fails for a lasting reason counts toward pausing its Trigger', async () => {
  failure = new Error('prompt is too long: 240000 tokens > 200000 maximum')
  await enqueuePendingUserMessage('owner', 'target', fire())

  await expect(startQueuedTurn('owner', 'target')).rejects.toThrow('too long')
  // Mexerica (MEP-713) also counts every failed fire toward its five-in-a-row pause.
  expect(writes).toHaveLength(2)
  expect(writes[0]?.update).toEqual({
    $set: { consecutiveFailures: 1, failingSince: expect.any(Date) },
  })
  expect(writes[1]?.op).toBe('findOneAndUpdate')
  expect(writes[1]?.filter).toEqual({ _id: expect.anything(), enabled: true })
  expect(String(writes[1]?.filter._id)).toBe(TRIGGER_ID)
  expect(writes[1]?.update).toEqual({ $inc: { failedRunCount: 1 } })
})

test('a fire whose agent is out of usage waits in the queue and writes nothing to its Trigger', async () => {
  failure = new Error('Gateway (status 402 Payment Required): out of credits')
  await enqueuePendingUserMessage('owner', 'target', fire())

  await startQueuedTurn('owner', 'target')
  expect(await hasPendingUserMessages('owner', 'target')).toBe(true)
  expect(writes).toEqual([])
})

test('a fire on a paused Box wakes it and waits in the queue', async () => {
  wake = async () => true
  await enqueuePendingUserMessage('owner', 'target', fire())

  await startQueuedTurn('owner', 'target')
  expect(await hasPendingUserMessages('owner', 'target')).toBe(true)
  expect(writes).toEqual([])
})

test('a fire on a Box its plan will not start fails, and counts toward pausing its Trigger', async () => {
  wake = async () => {
    throw new AppError(
      402,
      'box_vcpu_limit',
      "Your team's free cloud computer has used its 50 hours this month.",
    )
  }
  // Another Trigger's fire waiting behind it fails in the same turn.
  const other = '6af1a38b843a609932e6f66e'

  await enqueuePendingUserMessage('owner', 'target', fire())
  await enqueuePendingUserMessage('owner', 'target', fire(undefined, other))

  await startQueuedTurn('owner', 'target')
  expect(await hasPendingUserMessages('owner', 'target')).toBe(false)
  // Mexerica (MEP-713): each fire first counts toward its five-in-a-row pause.
  expect(writes.map((w) => String(w.filter._id))).toEqual([TRIGGER_ID, other, TRIGGER_ID, other])
  expect(writes.map((w) => w.update)).toEqual([
    { $set: { consecutiveFailures: 1, failingSince: expect.any(Date) } },
    { $set: { consecutiveFailures: 1, failingSince: expect.any(Date) } },
    { $inc: { failedRunCount: 1 } },
    { $inc: { failedRunCount: 1 } },
  ])
  for (const { op } of writes) expect(op).toBe('findOneAndUpdate')
})

test('a fire whose place another computer took waits for it, then runs once', async () => {
  wake = async () => {
    throw new AppError(402, 'box_vcpu_limit', 'In use.', { slotTaken: true })
  }
  await enqueuePendingUserMessage('owner', 'target', fire())

  await startQueuedTurn('owner', 'target')
  await startQueuedTurn('owner', 'target')
  expect(await hasPendingUserMessages('owner', 'target')).toBe(true)
  expect(writes).toEqual([])
  expect(notes).toEqual([])

  wake = async () => false
  online = true
  await startQueuedTurn('owner', 'target')
  expect(await hasPendingUserMessages('owner', 'target')).toBe(false)
  expect(writes[0]?.update).toMatchObject({ $set: { lastRunAt: expect.any(Date) } })
  expect(notes).toEqual([])
})

test('a fire that never got a place is said once in the conversation and does not run later', async () => {
  wake = async () => {
    throw new AppError(402, 'box_vcpu_limit', 'In use.', { slotTaken: true })
  }
  await enqueuePendingUserMessage('owner', 'target', {
    ...fire(),
    receivedAt: new Date(Date.now() - SLOT_WAIT_MS - 1_000).toISOString(),
  })

  await startQueuedTurn('owner', 'target')
  expect(await hasPendingUserMessages('owner', 'target')).toBe(false)
  expect(notes).toEqual([
    'Hourly check did not run: the team’s plan could not turn on this computer at that time.',
  ])
  await startQueuedTurn('owner', 'target')
  expect(notes).toHaveLength(1)
})

test('a run past its wait fails alone; a newer one behind it keeps waiting', async () => {
  wake = async () => {
    throw new AppError(402, 'box_vcpu_limit', 'In use.', { slotTaken: true })
  }
  const newer = fire()

  await enqueuePendingUserMessage('owner', 'target', {
    ...fire(),
    receivedAt: new Date(Date.now() - SLOT_WAIT_MS - 1_000).toISOString(),
  })
  await enqueuePendingUserMessage('owner', 'target', newer)

  await startQueuedTurn('owner', 'target')
  expect(notes).toHaveLength(1)
  expect((await listPendingUserMessages('owner', 'target')).map(({ id }) => id)).toEqual([newer.id])
})
