// MEP-2052: the lease of a server that died says which turn it was and whose.
import { randomUUID } from 'node:crypto'

import { afterAll, expect, test } from 'bun:test'
import Redis from 'ioredis'

import { useRedis } from '@/lib/test/doubles/redis'

// CI sets TEST_REDIS_URL; the sweep is a script only a real Redis runs.
const client = process.env.TEST_REDIS_URL ? new Redis(process.env.TEST_REDIS_URL) : null

useRedis({
  redisEnabled: () => Boolean(client),
  withRedis: (async (op: (redis: unknown) => unknown) => (client ? op(client) : null)) as never,
  getRedis: () => client,
})

const { createAgentRun } = await import('@/routes/agent/run-registry')
const { getActiveAgentRunForSession } = await import('@/lib/agent/run-store/ownership')
const { activeRunKey, ownerKey } = await import('@/lib/agent/run-store/shared')
const { RUNTIME_HANDOFFS_KEY } = await import('@/lib/claude-code-preview/runtime-handoff-store')

afterAll(() => client?.disconnect())

for (const humanTurn of [true, false, undefined])
  test.skipIf(!client)(
    `a crash hands the turn on with humanTurn ${String(humanTurn)}`,
    async () => {
      const owner = `crash-${randomUUID()}`
      const sessionId = randomUUID()
      const streamId = randomUUID()
      const field = `team:${sessionId}`
      const trace = {
        requestId: 'from-the-client',
        userId: 'teammate',
        sessionId,
        teamId: 'team',
        streamId,
        route: 'r',
        method: 'POST',
      }
      const run = createAgentRun(owner, sessionId, streamId, trace, { humanTurn })
      const lease = activeRunKey(owner, sessionId)

      for (let i = 0; i < 100 && !(await client!.hget(lease, 'turnKey')); i++) await Bun.sleep(10)
      await client!.del(ownerKey(owner, streamId))
      await client!.expire(lease, 30)
      await getActiveAgentRunForSession(owner, sessionId)
      const raw = await client!.hget(RUNTIME_HANDOFFS_KEY, field)

      await client!.hdel(RUNTIME_HANDOFFS_KEY, field)
      run.releaseOwnership()

      expect(JSON.parse(raw ?? 'null')).toEqual({
        teamId: 'team',
        conversationId: sessionId,
        ownerUserId: owner,
        actorUserId: 'teammate',
        locale: 'en-US',
        turnKey: run.executionId,
        ...(humanTurn === undefined ? {} : { humanTurn }),
        at: expect.any(Number),
        abandonedStreamId: streamId,
      })
    },
  )
