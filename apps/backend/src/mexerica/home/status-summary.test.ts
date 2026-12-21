import { describe, expect, test } from 'bun:test'

import { buildStatusSummary } from './status-summary'

import type { StatusReaders } from './status-summary'

const NOW = new Date('2026-12-21T04:00:00Z')
const who = { teamId: 'team-demo', viewerId: 'ana' }
const readers = (over: Partial<StatusReaders> = {}): StatusReaders => ({
  runningNow: async () => 2,
  questionsWaitingForYou: async () => 0,
  tasksDone: async () => 5,
  spentUsd: async () => 1.25,
  ...over,
})
const build = (over: Partial<StatusReaders> = {}) =>
  buildStatusSummary(who, { now: () => NOW, readers: readers(over) })

describe('buildStatusSummary', () => {
  test('uses the injected clock and a rolling seven-day window in UTC', async () => {
    const summary = await build()

    expect(summary.asOf).toBe('2026-12-21T04:00:00.000Z')
    expect(summary.windowStart).toBe('2026-12-14T04:00:00.000Z')
    expect(summary.windowDays).toBe(7)
  })

  test('hands every reader the same scope', async () => {
    const seen: unknown[] = []

    await build({
      tasksDone: async (scope) => {
        seen.push(scope)

        return 1
      },
    })
    expect(seen).toEqual([
      {
        ...who,
        asOf: NOW,
        windowStart: new Date('2026-12-14T04:00:00Z'),
      },
    ])
  })

  test('keeps a known zero and every available fact', async () => {
    expect((await build({ runningNow: async () => 0 })).facts).toEqual({
      runningNow: 0,
      questionsWaitingForYou: 0,
      tasksDone: 5,
      spentUsd: 1.25,
    })
  })

  test('leaves out an unavailable fact, never zero', async () => {
    const { facts } = await build({ spentUsd: async () => undefined })

    expect('spentUsd' in facts).toBe(false)
    expect(facts.tasksDone).toBe(5)
  })

  test('a reader that throws omits only its own fact', async () => {
    const { facts } = await build({
      tasksDone: async () => {
        throw new Error('database down')
      },
    })

    expect(Object.keys(facts).sort((a, b) => a.localeCompare(b))).toEqual([
      'questionsWaitingForYou',
      'runningNow',
      'spentUsd',
    ])
  })

  test('a reader slower than the limit is left out and does not hold the others', async () => {
    const { facts } = await buildStatusSummary(who, {
      now: () => NOW,
      timeoutMs: 20,
      readers: readers({ spentUsd: () => new Promise(() => undefined) }),
    })

    expect('spentUsd' in facts).toBe(false)
    expect(facts).toMatchObject({ runningNow: 2, tasksDone: 5 })
  })

  test('drops a non-finite number', async () => {
    expect('spentUsd' in (await build({ spentUsd: async () => Number.NaN })).facts).toBe(false)
  })

  test('carries no titles, session ids or user ids', async () => {
    expect(Object.keys(await build())).toEqual(['asOf', 'windowStart', 'windowDays', 'facts'])
    expect(JSON.stringify(await build())).not.toMatch(/ana|team-demo/u)
  })
})
