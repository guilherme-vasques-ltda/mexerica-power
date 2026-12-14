import { beforeEach, describe, expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useDb } from '@/lib/test/doubles/db'

// Berga's dispatch and the interrupted-turn path use the crash rules (MEP-715).
const updates: { filter: Record<string, unknown>; update: Record<string, unknown> }[] = []
let active = false

useAgentDb({
  getConversationBySessionId: async () =>
    ({
      sessionId: 'task-1',
      userId: 'u',
      teamId: 't',
      parentSessionId: 'bot-1',
      lastActiveAt: new Date(),
      messageCount: 2,
    }) as never,
})
useAgentRunStore({
  getActiveAgentRunForSession: async () => (active ? ({ id: 'run' } as never) : null),
})
useDb({
  db: () =>
    ({
      collection: () => ({
        updateOne: async (filter: Record<string, unknown>, update: Record<string, unknown>) => {
          updates.push({ filter, update })

          return { matchedCount: 1, modifiedCount: 1 }
        },
      }),
    }) as never,
})

const { checkProgress } = await import('./dispatch-step')
const { overviewQueues } = await import('./agent-queues')

beforeEach(() => {
  updates.length = 0
  active = false
})

const crashedStep = (crashedAt: Date) =>
  ({
    index: 0,
    botId: 'bot-1',
    sessionId: 'task-1',
    status: 'failed',
    reasonCode: 'run_crashed',
    crashedAt,
  }) as never
const doc = (step: unknown) =>
  ({ _id: 'r1', userId: 'u', teamId: 't', status: 'running', steps: [step] }) as never

describe('the dispatcher follows a crashed step', () => {
  test('a Task running again puts its step back to running', async () => {
    active = true
    const step = crashedStep(new Date())

    expect(await checkProgress(doc(step), step)).toBe(true)
    expect(updates[0]?.update).toMatchObject({ $set: { 'steps.0.status': 'running' } })
  })

  test('a Task still quiet within the stall limit waits as failed', async () => {
    const step = crashedStep(new Date())

    expect(await checkProgress(doc(step), step)).toBe(false)
    expect(updates).toEqual([])
  })

  test('a Task quiet past the stall limit stays failed and resumable', async () => {
    const step = crashedStep(new Date(Date.now() - 60 * 60_000))

    expect(await checkProgress(doc(step), step)).toBe(false)
    expect(updates).toEqual([])
  })
})

describe('Berga’s overview reads the queues of the Bots it can delegate to', () => {
  test('only owned Bots are asked for, in one query', async () => {
    const finds: unknown[] = []
    const requests = {
      find: (filter: unknown) => {
        finds.push(filter)

        return { toArray: async () => [] }
      },
    }
    const bots = [
      { botId: 'mine', access: 'delegate' as const },
      { botId: 'teammate', access: 'group' as const },
    ]

    expect(await overviewQueues({ userId: 'u', teamId: 't' }, bots, requests as never)).toEqual([
      { botId: 'mine', queued: 0, inProgress: [], needsUser: 0 },
    ])
    expect(finds).toHaveLength(1)
  })
})

describe('an interrupted turn tells Berga whether its run crashed', () => {
  test('the hook passes the cause on, and a cancel stays a cancel', async () => {
    const seen: unknown[][] = []
    const { noteBergaRunEnd } = await import('./run-crash-hook')
    const mark = async (...args: unknown[]) => {
      seen.push(args)

      return false
    }

    noteBergaRunEnd({ userId: 'u', teamId: 't', sessionId: 'task-1' }, 'error', mark)
    noteBergaRunEnd({ userId: 'u', teamId: 't', sessionId: 'task-1' }, 'cancelled', mark)
    await Promise.resolve()
    expect(seen).toEqual([
      [{ userId: 'u', teamId: 't', sessionId: 'task-1' }, 'error'],
      [{ userId: 'u', teamId: 't', sessionId: 'task-1' }, 'cancelled'],
    ])
  })

  test('a failure to record never reaches the turn', async () => {
    const { noteBergaRunEnd } = await import('./run-crash-hook')

    expect(() =>
      noteBergaRunEnd({ userId: 'u', teamId: 't', sessionId: 'task-1' }, 'error', async () => {
        throw new Error('db down')
      }),
    ).not.toThrow()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
})
