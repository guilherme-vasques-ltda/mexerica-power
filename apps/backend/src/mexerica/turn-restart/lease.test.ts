// MEP-2052: after a crash the lease in Redis is all that names the turn.
import { expect, test } from 'bun:test'

import { useRedis } from '@/lib/test/doubles/redis'

const leases: Record<string, string>[] = []

function pipeline() {
  const lease: Record<string, string> = {}
  const chain: Record<string, unknown> = new Proxy(
    {},
    {
      get: (_target, name) =>
        name === 'exec'
          ? async () => {
              if (lease.turnKey !== undefined) leases.push(lease)

              return []
            }
          : (_key: string, field: string, value: string) => {
              if (name === 'hset' || name === 'hsetnx') lease[field] = value

              return chain
            },
    },
  )

  return chain
}

useRedis({
  redisEnabled: () => true,
  withRedis: (async (op: (redis: unknown) => unknown) =>
    await op(
      new Proxy({}, { get: (_target, name) => (name === 'multi' ? pipeline : async () => null) }),
    )) as never,
})

const { createAgentRun } = await import('@/routes/agent/run-registry')

test('the lease names the turn by the server’s key, never by the client’s request id', async () => {
  const trace = {
    requestId: 'from-the-client',
    userId: 'u',
    sessionId: 's',
    streamId: 'a',
    route: 'r',
    method: 'POST',
  }
  const first = createAgentRun('u', 's', 'a', trace)
  const next = createAgentRun('u', 's', 'b', trace, { executionId: first.executionId })

  await Bun.sleep(20)
  first.releaseOwnership()
  next.releaseOwnership()

  expect(first.executionId).not.toBe(trace.requestId)
  expect(leases.map(({ turnKey }) => turnKey)).toEqual([first.executionId!, first.executionId!])
})
