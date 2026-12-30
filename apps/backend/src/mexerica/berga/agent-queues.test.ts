import { describe, expect, test } from 'bun:test'

import { agentQueues, summarizeQueues } from './agent-queues'

import type { StoredStep } from './dispatch-store'

const step = (
  botId: string,
  status: StoredStep['status'],
  sessionId = `${botId}-${status}`,
  extra: Partial<StoredStep> = {},
) => ({ botId, status, sessionId, ...extra }) as StoredStep

describe('one summary of every eligible Bot’s queue (MEP-715)', () => {
  test('counts waiting, running and needs-you steps per Bot, with zeros for idle Bots', () => {
    const requests = [
      {
        steps: [
          step('b1', 'pending'),
          step('b1', 'starting'),
          step('b1', 'running', 's1'),
          step('b2', 'waiting'),
        ],
      },
      {
        steps: [
          step('b1', 'running', 's2'),
          step('b1', 'done'),
          step('b2', 'failed'),
          step('b3', 'running', 'x'),
        ],
      },
    ]

    expect(summarizeQueues(['b1', 'b2', 'b4'], requests)).toEqual([
      { botId: 'b1', queued: 2, inProgress: ['s1', 's2'], needsUser: 0 },
      { botId: 'b2', queued: 0, inProgress: [], needsUser: 1 },
      { botId: 'b4', queued: 0, inProgress: [], needsUser: 0 },
    ])
  })

  test('a step whose run ended unexpectedly is not in progress', () => {
    const requests = [{ steps: [step('b1', 'failed', 's1', { reasonCode: 'run_crashed' })] }]

    expect(summarizeQueues(['b1'], requests)).toEqual([
      { botId: 'b1', queued: 0, inProgress: [], needsUser: 0 },
    ])
  })

  test('reads every Bot with one query, scoped to the person and team', async () => {
    const queries: unknown[][] = []
    const requests = {
      find: (...args: unknown[]) => {
        queries.push(args)

        return { toArray: async () => [{ steps: [step('b1', 'running', 's1')] }] }
      },
    }

    expect(
      await agentQueues({ userId: 'u', teamId: 't' }, ['b1', 'b2'], requests as never),
    ).toEqual([
      { botId: 'b1', queued: 0, inProgress: ['s1'], needsUser: 0 },
      { botId: 'b2', queued: 0, inProgress: [], needsUser: 0 },
    ])
    expect(queries).toHaveLength(1)
    expect(queries[0]?.[0]).toEqual({
      userId: 'u',
      teamId: 't',
      status: 'running',
      'steps.botId': { $in: ['b1', 'b2'] },
    })
  })

  test('no eligible Bot asks nothing', async () => {
    const requests = {
      find: () => {
        throw new Error('no query expected')
      },
    }

    expect(await agentQueues({ userId: 'u', teamId: 't' }, [], requests as never)).toEqual([])
  })

  test('the handoff suggestion checks live work and ignores paused requests', async () => {
    const filters: object[] = []
    const requests = {
      find: (filter: object) => {
        filters.push(filter)

        return { toArray: async () => [] }
      },
    }

    await agentQueues({ teamId: 'team', userId: 'owner' }, ['a'], requests as never, 'unpaused')
    expect(filters).toEqual([
      {
        teamId: 'team',
        userId: 'owner',
        status: 'running',
        pausedAt: { $exists: false },
        expiringAt: { $exists: false },
        'steps.botId': { $in: ['a'] },
      },
    ])
  })
})
