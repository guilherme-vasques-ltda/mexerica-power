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
