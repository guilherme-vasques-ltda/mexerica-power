import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'

import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useDb } from '@/lib/test/doubles/db'
import { useRedis } from '@/lib/test/doubles/redis'

import { fakeCollection, fakeDb } from './test-support'

import type * as dbActual from '@/lib/db'

let conversations: ReturnType<typeof fakeCollection>
let current = fakeDb()

useRedis({ redisEnabled: () => false, withRedis: () => Promise.resolve(null) })
useAgentRunStore({
  mirrorAgentRunFrame: () => {
    // no mirror store in this test
  },
})
useDb({ db: () => current.db() })

const { appendAgentRunDone, appendAgentRunFrame, finishAgentRun } =
  await import('@/routes/agent/run-frames')
const { createAgentRun } = await import('@/routes/agent/run-registry')

const snoozedUntil = new Date(Date.now() + 24 * 60 * 60 * 1000)

beforeEach(() => {
  conversations = fakeCollection([
    {
      sessionId: 's1',
      memberSettledAt: { amy: new Date('2026-12-19T00:00:00Z') },
      memberSnoozedUntil: { bob: snoozedUntil },
    },
  ])
  current = fakeDb({ agent_conversations: conversations })
})

let streamNumber = 0

const run = () => {
  streamNumber += 1
  const streamId = `stream-${String(streamNumber)}`

  return createAgentRun('owner', 's1', streamId, {
    requestId: 'request-1',
    userId: 'owner',
    sessionId: 's1',
    streamId,
    route: '/agent/chat',
    method: 'POST',
  })
}

const woke = async (reason: string) => {
  await new Promise((resolve) => setTimeout(resolve, 0))
  const doc = conversations.docs[0]!

  expect(doc.memberSettledAt).toBeUndefined()
  expect(doc.memberSnoozedUntil).toBeUndefined()
  expect((doc.memberSnoozeWoke as Record<string, unknown>).bob).toEqual({
    reason,
    at: expect.any(Date),
  })
}

test('an approval request wakes a snoozed conversation', async () => {
  const subject = run()

  appendAgentRunFrame(subject, 'data: {"type":"tool-approval-request","toolCallId":"c1"}\n\n')
  await woke('approval')
  subject.releaseOwnership()
})

test('a failed run wakes a snoozed conversation', async () => {
  const subject = run()

  appendAgentRunFrame(subject, 'data: {"type":"error","errorText":"The agent failed"}\n\n')
  appendAgentRunDone(subject)
  finishAgentRun(subject)
  await woke('failed')
})

test('a send that was refused before it was stored wakes nothing', async () => {
  const subject = run()

  subject.notStored = true
  appendAgentRunFrame(subject, 'data: {"type":"error","errorText":"No model"}\n\n')
  appendAgentRunDone(subject)
  finishAgentRun(subject)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(subject.done).toBe(true)
  expect(conversations.docs[0]!.memberSnoozedUntil).toEqual({ bob: snoozedUntil })
})
