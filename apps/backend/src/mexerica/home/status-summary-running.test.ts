// runningNow against a stubbed run index: a run is counted only when Redis confirms it, and
// a failed confirmation leaves the fact out instead of reading as nothing running.
import { beforeEach, describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { useRedis } from '@/lib/test/doubles/redis'

type Reply = [Error | null, unknown][] | null

let indexed: string[] = []
let confirm: (keys: string[]) => Reply = (keys) => keys.map(() => [null, 1])
let counted: Record<string, unknown> | undefined

const client = {
  sscan: () => Promise.resolve(['0', indexed]),
  pipeline: () => {
    const keys: string[] = []
    const chain = {
      exists: (key: string) => {
        keys.push(key)

        return chain
      },
      exec: () => Promise.resolve(confirm(keys)),
    }

    return chain
  },
}

useRedis({
  redisEnabled: () => true,
  withRedis: (op: (c: never) => Promise<unknown>) => op(client as never),
})
useDb({
  db: () => ({
    collection: () => ({
      countDocuments: (filter: Record<string, unknown>) => {
        counted = filter

        return Promise.resolve((filter.sessionId as { $in: string[] }).$in.length)
      },
    }),
  }),
})

const { liveStatusReaders } = await import('./status-summary')
const { agentRuns } = await import('@/lib/agent/run-admission')
const scope = {
  teamId: 'team-demo',
  viewerId: 'ana',
  asOf: new Date('2026-12-21T04:00:00Z'),
  windowStart: new Date('2026-12-14T04:00:00Z'),
}

beforeEach(() => {
  agentRuns.clear()
  indexed = []
  counted = undefined
  confirm = (keys) => keys.map(() => [null, 1])
})

describe('runningNow', () => {
  test('counts only runs Redis still confirms, within what the viewer reads', async () => {
    indexed = ['ana:s1', 'bruno:s2']
    confirm = (keys) => keys.map((key) => [null, key.endsWith(':s1') ? 1 : 0])

    expect(await liveStatusReaders.runningNow(scope)).toBe(1)
    expect(counted).toMatchObject({ teamId: 'team-demo', external: { $exists: false } })
  })

  test('a failed confirmation leaves the fact out', async () => {
    indexed = ['ana:s1']
    confirm = () => [[new Error('connection reset'), null]]

    expect(await liveStatusReaders.runningNow(scope)).toBeUndefined()
  })

  test('no reply from Redis leaves the fact out', async () => {
    indexed = ['ana:s1']
    confirm = () => null

    expect(await liveStatusReaders.runningNow(scope)).toBeUndefined()
  })
})
