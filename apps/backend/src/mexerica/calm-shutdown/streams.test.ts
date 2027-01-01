import { expect, test } from 'bun:test'

import { conversationChangesBody } from '@/lib/agent/conversation-changes'

import { closeStreamsForRestart, heldStreamCount, holdStream } from './streams'

test('open streams close a few at a time, and one that ended by itself is left alone', async () => {
  const closed: { name: string; at: number }[] = []
  const start = performance.now()
  const hold = (name: string) =>
    holdStream(() => closed.push({ name, at: performance.now() - start }))

  hold('a')
  const gone = hold('gone')

  hold('b')
  hold('c')
  gone()
  await closeStreamsForRestart(150)

  expect(closed.map(({ name }) => name)).toEqual(['a', 'b', 'c'])
  expect(closed[2]!.at - closed[0]!.at).toBeGreaterThan(80)
  expect(heldStreamCount()).toBe(0)
})

test("an app's change stream ends cleanly, and one the app left is no longer held", async () => {
  const body = () =>
    conversationChangesBody({
      teamId: 'team',
      viewerId: 'ana',
      isMember: async () => true,
      heartbeatMs: 60_000,
    }).getReader()
  const kept = body()
  const left = body()

  await kept.read()
  await left.read()
  expect(heldStreamCount()).toBe(2)
  await left.cancel()
  expect(heldStreamCount()).toBe(1)
  await closeStreamsForRestart(0)
  expect((await kept.read()).done).toBe(true)
  expect(heldStreamCount()).toBe(0)
})
