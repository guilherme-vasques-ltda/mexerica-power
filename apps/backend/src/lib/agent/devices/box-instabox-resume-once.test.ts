import { Sandbox } from '@insforge/instabox-sdk'
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { useAgentDevicePresence } from '@/lib/test/doubles/agent-devices-presence'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useBoxInstaboxLimit } from '@/lib/test/doubles/box-instabox-limit'

import { resumeBox } from './box-instabox'
import { wakeOfflineBox } from './box-wake'
import { localRuntimeId } from './local-runtime/address'

import type { AgentDevice } from './store'

// A paused Box on the deployment's account, so each start goes through the team's vCPU limit.
const teamId = '65f000000000000000000002'
const paused = {
  deviceId: 'd-once',
  box: { provider: 'instabox', teamId, sandboxId: 'm_once', createdBy: 'u1' },
} as unknown as AgentDevice

let limitChecks = 0
const waiting: (() => void)[] = []
let refuse = false

useAgentDeviceStore({ getAgentDevice: () => Promise.resolve(paused) })
useAgentDevicePresence({ isDevicePresent: () => Promise.resolve(false) })
useBoxInstaboxLimit({
  startWithinLimit: async (_team: string, _starting: unknown, start: () => Promise<unknown>) => {
    limitChecks += 1
    await new Promise<void>((resolve) => waiting.push(resolve))
    if (refuse) throw new AppError(402, 'box_vcpu_limit', 'Over the limit')

    return start()
  },
  assertCanResume: () => Promise.resolve(),
})

const saved = { url: config.agent.publicBackendUrl, instabox: config.box.instabox }
let connect: ReturnType<typeof spyOn>
const runs: string[] = []

beforeEach(() => {
  limitChecks = 0
  refuse = false
  runs.length = 0
  config.agent.publicBackendUrl = 'https://api.example.test'
  config.box.instabox = { apiKey: 'test' }
  connect = spyOn(Sandbox, 'connect').mockResolvedValue({
    commands: {
      run: (command: string) => {
        runs.push(command)

        return Promise.resolve()
      },
    },
  } as unknown as Sandbox)
})

afterEach(() => {
  connect.mockRestore()
  config.agent.publicBackendUrl = saved.url
  config.box.instabox = saved.instabox
})

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0))
  for (const release of waiting.splice(0)) release()
}

test('two resumes at once start the machine once and count it against the limit once', async () => {
  const first = resumeBox('u1', 'd-once')
  const retry = resumeBox('u1', 'd-once')

  expect(retry).toBe(first)
  await settle()
  await expect(Promise.all([first, retry])).resolves.toHaveLength(2)
  expect(limitChecks).toBe(1)
  expect(connect).toHaveBeenCalledTimes(1)
  expect(runs).toHaveLength(1)
})

test('a resume asked after the last one ended starts again', async () => {
  const first = resumeBox('u1', 'd-once')

  await settle()
  await first
  const again = resumeBox('u1', 'd-once')

  expect(again).not.toBe(first)
  await settle()
  await again
  expect(limitChecks).toBe(2)
})

test('a refusal reaches every caller that joined, and the next resume tries again', async () => {
  refuse = true
  const first = resumeBox('u1', 'd-once')
  const retry = resumeBox('u1', 'd-once')

  await settle()
  await expect(first).rejects.toMatchObject({ status: 402, code: 'box_vcpu_limit' })
  await expect(retry).rejects.toMatchObject({ status: 402 })
  expect(limitChecks).toBe(1)
  expect(connect).not.toHaveBeenCalled()

  refuse = false
  const later = resumeBox('u1', 'd-once')

  await settle()
  await later
  expect(limitChecks).toBe(2)
})

test('an update is not joined to a plain resume of the same Box', async () => {
  const plain = resumeBox('u1', 'd-once')
  const update = resumeBox('u1', 'd-once', 'update-command')

  expect(update).not.toBe(plain)
  await settle()
  await Promise.allSettled([plain, update])
  expect(limitChecks).toBe(2)
})

test('the Resume button, a queued message and a schedule waking the Box at once start it once', async () => {
  const runtime = localRuntimeId({ userId: 'u1', deviceId: 'd-once', provider: 'claude-code' })
  const manual = resumeBox('u1', 'd-once')
  // A message queued for the offline Box and a schedule's early wake both go through wakeOfflineBox.
  const [queued, scheduled] = await Promise.all([wakeOfflineBox(runtime), wakeOfflineBox(runtime)])

  expect([queued, scheduled]).toEqual([true, true])
  await settle()
  await manual
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(limitChecks).toBe(1)
  expect(connect).toHaveBeenCalledTimes(1)
  expect(runs).toHaveLength(1)
})
