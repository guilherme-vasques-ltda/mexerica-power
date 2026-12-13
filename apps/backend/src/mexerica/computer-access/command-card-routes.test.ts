// A command card's route to its wait lives only as long as the wait: a decided or dropped
// card leaves nothing behind on the replica that registered it.
import { beforeEach, expect, test } from 'bun:test'

import { useRedis } from '@/lib/test/doubles/redis'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'

useRedis({ redisEnabled: () => false, withRedis: async () => null })
useFakeRuntimeRequests()

const {
  expirePreviewWait,
  findPreviewWaitByRef,
  localPreviewRouteCount,
  registerPreviewWait,
  resetLocalPreviewWaits,
  resolvePreviewDecision,
} = await import('@/lib/claude-code-preview/decision-waiter')

const card = (waitId: string) =>
  registerPreviewWait({
    userId: 'owner',
    sessionId: 'bot',
    waitId,
    kind: 'agent-permission',
    ref: waitId,
  })

beforeEach(() => resetLocalPreviewWaits())

test('a decided card drops its route', async () => {
  const wait = await card('nuphos-a')

  expect(localPreviewRouteCount()).toBe(1)
  expect(await findPreviewWaitByRef('agent-permission', 'nuphos-a')).toMatchObject({
    waitId: 'nuphos-a',
  })
  expect(await resolvePreviewDecision({ ...wait, payload: { decision: 'approved' } })).toBe(true)
  expect(localPreviewRouteCount()).toBe(0)
})

test('an expired card drops its route, and other cards keep theirs', async () => {
  const dropped = await card('nuphos-b')

  await card('nuphos-c')
  await expirePreviewWait(dropped)
  expect(localPreviewRouteCount()).toBe(1)
  expect(await findPreviewWaitByRef('agent-permission', 'nuphos-c')).toMatchObject({
    waitId: 'nuphos-c',
  })
})

test('a decision that does not land keeps the route for the real answer', async () => {
  await card('nuphos-d')
  expect(
    await resolvePreviewDecision({
      userId: 'someone-else',
      sessionId: 'bot',
      waitId: 'nuphos-d',
      payload: { decision: 'approved' },
    }),
  ).toBe(false)
  expect(localPreviewRouteCount()).toBe(1)
})
