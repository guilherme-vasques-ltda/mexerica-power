import { afterAll, beforeEach, expect, test } from 'bun:test'
import { websocket } from 'hono/bun'
import { ObjectId } from 'mongodb'

import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'

import { createMexericaVoiceRoutes } from '../routes'
import { fakeLiveSocket, gptLiveEcho, memoryDeps } from '../test-doubles'

const person = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const values = new Map<string, string>()
const redis = {
  set: async (key: string, value: string) => {
    values.set(key, value)

    return 'OK'
  },
  get: async (key: string) => values.get(key) ?? null,
  getdel: async (key: string) => {
    const value = values.get(key) ?? null

    values.delete(key)

    return value
  },
}

useIdentity({
  authenticateToken: (token) =>
    Promise.resolve({ user: { id: token === 'other' ? other : person }, sessionId: token }),
})
useRedis({
  redisEnabled: () => true,
  withRedis: (async (op: (client: never) => Promise<unknown>) => op(redis as never)) as never,
  getSubscriber: () => {
    throw new Error('no subscriber in this test')
  },
})

/** One of the servers behind the proxy: its own memory, the same Redis. */
async function server() {
  const provider = fakeLiveSocket(gptLiveEcho)
  const deps = Object.assign(
    memoryDeps({
      openProviderSocket: provider.open,
      consented: () => Promise.resolve(true),
      deletionPending: () => Promise.resolve(false),
    }),
    {
      relay: {
        conversation: () => Promise.resolve({}),
        signedIn: () => Promise.resolve(true),
        shuttingDown: () => false,
        tunnel: { bus: createLocalTunnelBus() },
        persona: () => Promise.resolve(null),
        log: () => undefined,
        meter: () => Promise.resolve(),
      },
    },
  )
  const app = createMexericaVoiceRoutes(
    {
      enabled: true,
      realtime: true,
      realtimeProviders: ['openai'],
      tts: false,
      stt: false,
      maxCallSeconds: 1800,
      silenceSeconds: 60,
      silenceMaxSeconds: 300,
      maxCalls: 20,
      maxCallsPerPerson: 1,
    },
    deps,
  ).onError(errorHandler)

  for (const userId of [person, other])
    await deps.store.put({
      userId,
      provider: 'openai',
      secret: deps.sealer.seal('fixture-key-0123456789abcdefghij'),
      revision: 'fixture-revision',
      last4: 'ghij',
      status: 'ok',
      checkedAt: new Date(),
      updatedAt: new Date(),
    })
  const listening = Bun.serve({
    port: 0,
    fetch: (request, bun) => app.fetch(request, { server: bun }),
    websocket,
  })

  return {
    stop: () => listening.stop(true),
    ask: () =>
      app.request('/relay/calls', {
        method: 'POST',
        headers: { Authorization: 'Bearer person', 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 'conv-1', provider: 'openai', language: 'pt-BR' }),
      }),
    /** The first thing the call says, or nothing when the server refuses it. */
    connect: (id: string, token = 'person') =>
      new Promise<string | null>((resolve) => {
        const socket = new WebSocket(
          `ws://127.0.0.1:${String(listening.port)}/relay/calls/${id}/socket`,
          { headers: { Authorization: `Bearer ${token}` } } as unknown as string[],
        )

        socket.addEventListener('message', ({ data }) => {
          const { type } = JSON.parse(String(data)) as { type: string }

          if (type === 'ready') {
            socket.send('{"type":"hangup"}')
            resolve(type)
          }
        })
        socket.addEventListener('close', () => resolve(null))
      }),
  }
}

const first = await server()
const second = await server()
const idOf = async (response: Response) =>
  ((await response.json()) as { call: { id: string } }).call.id

beforeEach(() => values.clear())
afterAll(() => Promise.all([first.stop(), second.stop()]))

test('a call asked for on one server connects on another, once and only for its person', async () => {
  const id = await idOf(await first.ask())

  expect(await second.connect(id, 'other')).toBeNull()
  expect(await second.connect(id)).toBe('ready')
  expect(await second.connect(id)).toBeNull()
})

test('the server that opened the call has room for the next one at once', async () => {
  const id = await idOf(await first.ask())

  expect((await first.ask()).status).toBe(409)
  expect(await second.connect(id)).toBe('ready')
  const again = await first.ask()

  expect(again.status).toBe(200)
  expect(await first.connect(await idOf(again))).toBe('ready')
})
