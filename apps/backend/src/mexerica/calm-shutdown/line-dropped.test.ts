import { beforeEach, expect, test } from 'bun:test'

import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { useRedis } from '@/lib/test/doubles/redis'

const keys = new Set<string>()

useRedis({
  redisEnabled: () => true,
  withRedis: (async (op: (client: never) => Promise<unknown>) =>
    op({
      set: async (key: string) => {
        keys.add(key)

        return 'OK'
      },
      exists: async (key: string) => (keys.has(key) ? 1 : 0),
    } as never)) as never,
})

const { attachRuntimeTunnel } = await import('@/lib/agent/devices/local-runtime/holder')
const { presenceOf } = await import('./moving')
const presence = createMemoryPresenceStore()

async function computer(name: string) {
  const tunnel = await attachRuntimeTunnel(
    'ana',
    name,
    { send: () => {}, close: () => {} },
    { bus: createLocalTunnelBus(), presence, isMember: async () => true, heartbeatMs: 60_000 },
  )

  tunnel.receive(
    JSON.stringify({
      t: 'status',
      status: { agents: { 'claude-code': { cli: { installed: true, loggedIn: true } } } },
    }),
  )
  await Bun.sleep(5)

  return tunnel
}

const sendTo = (name: string) => presenceOf('ana', name, true, () => presence.get('ana', name))

beforeEach(() => keys.clear())

test('a send that lands while a computer redials after its line dropped waits for it', async () => {
  const before = await computer('laptop')

  before.closed(1006)
  await Bun.sleep(5)
  expect(await presence.get('ana', 'laptop')).toBeNull()
  const sending = sendTo('laptop')
  const back = await computer('laptop')

  expect((await sending)?.status).toBeDefined()
  back.closed(1000)
})

test('a computer that was turned off is offline at once', async () => {
  const tunnel = await computer('desktop')

  tunnel.closed(1000, 'stopped')
  await Bun.sleep(5)
  expect(await sendTo('desktop')).toBeNull()
})
