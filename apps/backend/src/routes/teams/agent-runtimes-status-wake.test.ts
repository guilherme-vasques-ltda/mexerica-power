// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { config } from '@/config'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { errorHandler } from '@/lib/errors'
import { useAgentDevicePresence } from '@/lib/test/doubles/agent-devices-presence'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useBoxInstaboxLimit } from '@/lib/test/doubles/box-instabox-limit'
import { useBoxUpdate } from '@/lib/test/doubles/box-update'
import { useLocalRuntimePresence } from '@/lib/test/doubles/local-runtime-presence'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'

import type { TeamAuthVariables } from '@/middleware/auth'

// Run with: cd apps/backend && bun test src/routes/teams/agent-runtimes-status-wake.test.ts

const boxRuntime = localRuntimeId({ userId: 'owner', deviceId: 'box-1', provider: 'codex' })
const checked: string[] = []
const resumed: string[] = []
const savedInstabox = config.box.instabox
const savedBackendUrl = config.agent.publicBackendUrl

useRuntimeCatalog({
  requireRuntimeInstance: async (_teamId, id) => ({ kind: 'local', id }) as never,
})
useBoxUpdate({ boxUpdateStatus: async () => null })
// The Box was paused, so its host reports nothing.
useLocalRuntimePresence({ runtimePresenceStore: () => createMemoryPresenceStore() })
useAgentDevicePresence({ isDevicePresent: async () => false })
const installDeviceStore = useAgentDeviceStore({
  getAgentDevice: async () => ({ box: { sandboxId: 'sandbox', teamId: 'team-1' } }),
})

useBoxInstaboxLimit({
  assertCanResume: async (_teamId, sandboxId) => {
    checked.push(sandboxId)
  },
  startWithinLimit: async (_teamId, starting) => {
    resumed.push('sandboxId' in starting ? starting.sandboxId : '')
    throw new Error('not started in this test')
  },
})

beforeEach(() => {
  checked.length = 0
  resumed.length = 0
  config.box.instabox = { apiKey: 'test' }
  config.agent.publicBackendUrl = 'https://api.example.test'
})

afterEach(() => {
  config.box.instabox = savedInstabox
  config.agent.publicBackendUrl = savedBackendUrl
})

async function status(query = '') {
  const { Hono } = await import('hono')
  const { registerAgentRuntimeRoutes } = await import('./agent-runtimes')
  const app = new Hono<{ Variables: TeamAuthVariables }>().onError(errorHandler)

  app.use('*', async (c, next) => {
    c.set('teamRole', 'EDITOR')
    c.set('teamId', 'team-1')
    c.set('userId', 'owner')
    await next()
  })
  registerAgentRuntimeRoutes(app)

  return app.request(`/agent-runtimes/${boxRuntime}/status${query}`)
}

test('waiting to sign in wakes a paused Box, or the wait never ends', async () => {
  const response = await status('?wake=1')

  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ online: false })
  await Bun.sleep(0)
  expect(checked).toEqual(['sandbox'])
  expect(resumed).toEqual(['sandbox'])
})

test('waiting to sign in on a disabled deployment returns 503 without waking the Box', async () => {
  config.box.instabox = null
  const response = await status('?wake=1')

  expect(response.status).toBe(503)
  expect(await response.json()).toMatchObject({ error: { code: 'box_unavailable' } })
  expect(checked).toEqual([])
  expect(resumed).toEqual([])
})

test('a local computer can still report offline with cloud computers disabled', async () => {
  config.box.instabox = null
  installDeviceStore({ getAgentDevice: async () => ({}) })
  const response = await status('?wake=1')

  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ online: false })
  expect(checked).toEqual([])
  expect(resumed).toEqual([])
})

test('only looking at a paused Box leaves it paused', async () => {
  expect((await status()).status).toBe(200)
  expect(checked).toEqual([])
  expect(resumed).toEqual([])
})
