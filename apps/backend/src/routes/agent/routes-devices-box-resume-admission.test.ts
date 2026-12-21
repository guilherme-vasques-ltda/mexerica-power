import { Sandbox } from '@insforge/instabox-sdk'
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { resumeBox } from '@/lib/agent/devices/box-instabox'
import { boxesAvailable, boxesReachable } from '@/lib/agent/devices/box-instabox-client'
import { wakeOfflineBox } from '@/lib/agent/devices/box-wake'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { errorHandler } from '@/lib/errors'
import { useAgentDevicePresence } from '@/lib/test/doubles/agent-devices-presence'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useBoxInstaboxLimit } from '@/lib/test/doubles/box-instabox-limit'
import { createAgentDeviceRoutes } from '@/routes/agent/routes-devices'

import type { AgentDevice } from '@/lib/agent/devices/store'
import type { AuthVariables } from '@/middleware/auth'
import type { AgentDeviceRouteDependencies } from '@/routes/agent/routes-devices'

// The Resume button, through its real route, while a routine whose right of use was revoked is
// waking the same Box: the person's start runs once, on the person's authority, and the routine's
// refusal is not theirs. Fictitious team and Box; the provider is a spy and nothing starts.
const teamId = '65f000000000000000000004'
const device = {
  userId: 'user-1',
  deviceId: 'b1',
  label: 'Box',
  platform: 'linux',
  allowLocalExec: true,
  box: { provider: 'instabox', sandboxId: 'm_b1', teamId, createdBy: 'user-1' },
  access: [{ teamId, everyone: false, userIds: [], managerIds: [] }],
  createdAt: new Date(),
  updatedAt: new Date(),
} as unknown as AgentDevice

let hold = true
const waiting: (() => void)[] = []

useAgentDeviceStore({ getAgentDevice: () => Promise.resolve(device) })
useAgentDevicePresence({ isDevicePresent: () => Promise.resolve(false) })
useBoxInstaboxLimit({
  // The team's start lease: a start waits here while `hold`.
  startWithinLimit: async (_team: string, _starting: unknown, start: () => Promise<unknown>) => {
    if (hold) await new Promise<void>((resolve) => waiting.push(resolve))

    return start()
  },
  assertCanResume: () => Promise.resolve(),
})

const deps = {
  access: {
    getDevice: async (owner: string, id: string) =>
      owner === device.userId && id === device.deviceId ? device : null,
    listDevices: () => Promise.resolve([device]),
    listBoxes: () => Promise.resolve([device]),
    listGranted: () => Promise.resolve([]),
    findGranted: () => Promise.resolve([]),
    role: async (_actor: string, team: string) => (team === teamId ? 'ADMINISTRATOR' : null),
  },
  isOnline: () => Promise.resolve(false),
  deleteDevice: () => Promise.resolve(true),
  box: {
    resume: resumeBox,
    available: boxesAvailable,
    reachable: boxesReachable,
    state: () => Promise.resolve('running'),
    pausedBy: () => Promise.resolve(undefined),
  },
} as unknown as AgentDeviceRouteDependencies

function app(userId = 'user-1') {
  const routes = new Hono<{ Variables: AuthVariables }>()

  routes.onError(errorHandler)
  routes.use('*', async (c, next) => {
    c.set('userId', userId)
    await next()
  })
  routes.route('/agent', createAgentDeviceRoutes(deps))

  return routes
}

const saved = { url: config.agent.publicBackendUrl, instabox: config.box.instabox }
let connect: ReturnType<typeof spyOn>

beforeEach(() => {
  hold = true
  config.agent.publicBackendUrl = 'https://api.example.test'
  config.box.instabox = { apiKey: 'test' }
  connect = spyOn(Sandbox, 'connect').mockResolvedValue({
    commands: { run: () => Promise.resolve() },
  } as unknown as Sandbox)
})

afterEach(() => {
  for (const release of waiting.splice(0)) release()
  connect.mockRestore()
  config.agent.publicBackendUrl = saved.url
  config.box.instabox = saved.instabox
})

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
const settle = async () => {
  for (let i = 0; i < 10; i += 1) await tick()
}
const releaseLease = async () => {
  hold = false
  await settle()
  for (const release of waiting.splice(0)) release()
  await settle()
}
const runtime = localRuntimeId({ userId: 'user-1', deviceId: 'b1', provider: 'claude-code' })
const resume = () =>
  app().request(`/agent/devices/b1/box/resume?teamId=${teamId}`, { method: 'POST' })

test('the Resume button during a revoked routine’s wake starts the Box once, for the person', async () => {
  expect(await wakeOfflineBox(runtime, () => Promise.resolve(false))).toBe(true)
  await settle()
  const pressed = resume()

  await releaseLease()
  const response = await pressed

  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ deviceId: 'b1' })
  expect(connect).toHaveBeenCalledTimes(1)
})

test('two revoked routines and the Resume button: one start', async () => {
  expect(await wakeOfflineBox(runtime, () => Promise.resolve(false))).toBe(true)
  expect(await wakeOfflineBox(runtime, () => Promise.resolve(false))).toBe(true)
  await settle()
  const pressed = resume()

  await releaseLease()
  expect((await pressed).status).toBe(200)
  expect(connect).toHaveBeenCalledTimes(1)
})

test('revoked routines alone start nothing', async () => {
  await wakeOfflineBox(runtime, () => Promise.resolve(false))
  await wakeOfflineBox(runtime, () => Promise.resolve(false))
  await releaseLease()
  expect(connect).not.toHaveBeenCalled()
})

test('the route keeps its guards: someone who may not manage the Box is refused before any start', async () => {
  const response = await app('stranger').request(`/agent/devices/b1/box/resume?teamId=${teamId}`, {
    method: 'POST',
  })

  expect(response.status).toBeGreaterThanOrEqual(400)
  await releaseLease()
  expect(connect).not.toHaveBeenCalled()
})
