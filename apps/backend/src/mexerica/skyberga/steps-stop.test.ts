// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import { stopSkybergaSteps } from './steps-stop'

const conversation = { userId: 'owner', sessionId: 'chat', teamId: 'team' }

test('the steps stop on every computer of the conversation, as its owner', async () => {
  const stopped: unknown[] = []

  await stopSkybergaSteps(conversation, {
    devices: async () => ['mac', 'laptop'],
    stop: async ({ userId, sessionId, teamId }, device) => {
      stopped.push([userId, sessionId, teamId, device])
    },
  })
  expect(stopped).toEqual([
    ['owner', 'chat', 'team', 'mac'],
    ['owner', 'chat', 'team', 'laptop'],
  ])
})

test('a computer that does not answer never breaks the Stop', async () => {
  await stopSkybergaSteps(conversation, {
    devices: async () => ['mac'],
    stop: async () => {
      throw new Error('offline')
    },
  })
  await stopSkybergaSteps(
    { userId: 'owner', sessionId: 'chat' },
    { devices: () => Promise.reject(new Error('not asked')), stop: async () => {} },
  )
})

test('Stop ends the turn itself, and a new message only what was asked before it', async () => {
  const sent: { at: number; turnId?: string }[] = []
  const deps = {
    devices: async () => ['mac'],
    stop: async (_ctx: unknown, _device: string, stop: { at: number; turnId?: string }) => {
      sent.push(stop)
    },
  }
  const from = Date.now()

  await stopSkybergaSteps(conversation, deps, 'turn')
  await stopSkybergaSteps(conversation, deps)
  expect(sent.map(({ turnId }) => turnId)).toEqual(['turn', undefined])
  expect(sent.every(({ at }) => at >= from && at <= Date.now())).toBe(true)
})
