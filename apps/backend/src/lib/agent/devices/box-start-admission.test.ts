import { Sandbox } from '@insforge/instabox-sdk'
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import { useAgentDevicePresence } from '@/lib/test/doubles/agent-devices-presence'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useBoxInstaboxLimit } from '@/lib/test/doubles/box-instabox-limit'

import { resumeBox } from './box-instabox'
import { resumeAdmitted } from './box-start-admission'
import { wakeOfflineBox } from './box-wake'
import { localRuntimeId } from './local-runtime/address'

import type { AgentDevice } from './store'

// A wake asked on a routine's behalf carries its check down to the machine start: the check runs
// again after the wait for the team's start lease, right before the provider starts the machine.
// Fictitious team and Box; the provider is a spy and nothing starts for real.
const teamId = '65f000000000000000000003'
const boxOf = (deviceId: string) =>
  ({
    deviceId,
    box: { provider: 'instabox', teamId, sandboxId: `m_${deviceId}`, createdBy: 'u1' },
  }) as unknown as AgentDevice

let leaseTaken = 0
const waiting: (() => void)[] = []

useAgentDeviceStore({
  getAgentDevice: (_user: string, deviceId: string) => Promise.resolve(boxOf(deviceId)),
})
useAgentDevicePresence({ isDevicePresent: () => Promise.resolve(false) })
useBoxInstaboxLimit({
  // The team's start lease: each start waits here until the test lets it through.
  startWithinLimit: async (_team: string, _starting: unknown, start: () => Promise<unknown>) => {
    leaseTaken += 1
    await new Promise<void>((resolve) => waiting.push(resolve))

    return start()
  },
  assertCanResume: () => Promise.resolve(),
})

const saved = { url: config.agent.publicBackendUrl, instabox: config.box.instabox }
let connect: ReturnType<typeof spyOn>

beforeEach(() => {
  leaseTaken = 0
  config.agent.publicBackendUrl = 'https://api.example.test'
  config.box.instabox = { apiKey: 'test' }
  connect = spyOn(Sandbox, 'connect').mockResolvedValue({
    commands: { run: () => Promise.resolve() },
  } as unknown as Sandbox)
})

afterEach(() => {
  connect.mockRestore()
  config.agent.publicBackendUrl = saved.url
  config.box.instabox = saved.instabox
})

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
const releaseLease = async () => {
  await tick()
  for (const release of waiting.splice(0)) release()
  await tick()
  await tick()
}
/** Its error, settled now so it is never left unhandled while the test waits. */
const caught = (start: Promise<unknown>) =>
  start.then(
    () => undefined,
    (error: unknown) => error,
  )
const runtime = (deviceId: string) =>
  localRuntimeId({ userId: 'u1', deviceId, provider: 'claude-code' })

test('a routine whose access is revoked while it waits for the lease starts nothing', async () => {
  let allowed = true
  const checks: boolean[] = []
  const admit = () => {
    checks.push(allowed)

    return Promise.resolve(allowed)
  }

  expect(await wakeOfflineBox(runtime('d-revoked'), admit)).toBe(true)
  allowed = false
  await releaseLease()
  expect(checks).toEqual([false])
  expect(connect).not.toHaveBeenCalled()
})

test('a routine still allowed when the lease comes starts the Box once', async () => {
  expect(await wakeOfflineBox(runtime('d-allowed'), () => Promise.resolve(true))).toBe(true)
  await releaseLease()
  expect(connect).toHaveBeenCalledTimes(1)
})

test('a check that fails to answer counts as a refusal', async () => {
  await wakeOfflineBox(runtime('d-broken'), () => Promise.reject(new Error('store down')))
  await releaseLease()
  expect(connect).not.toHaveBeenCalled()
})

test('a refused routine wake does not hold back a person waking the same Box', async () => {
  await wakeOfflineBox(runtime('d-shared'), () => Promise.resolve(false))
  // The Resume button or a queued message right after: not throttled by the refused wake.
  const person = wakeOfflineBox(runtime('d-shared'))

  expect(await person).toBe(true)
  await releaseLease()
  expect(connect).toHaveBeenCalledTimes(1)
})

test('a person joining a resume a revoked routine started still gets the Box started once', async () => {
  // One resume in flight per Box: the second caller joins the first one's promise.
  let inFlight: Promise<AgentDevice> | undefined
  const resumeShared = () => {
    inFlight ??= resumeBox('u1', 'd-join').finally(() => {
      inFlight = undefined
    })

    return inFlight
  }
  const routine = caught(resumeAdmitted(() => Promise.resolve(false), resumeShared))
  const person = resumeAdmitted(undefined, resumeShared)

  await releaseLease()
  expect(await routine).toMatchObject({ code: 'box_start_refused' })
  expect(connect).not.toHaveBeenCalled()
  await releaseLease()
  await expect(person).resolves.toMatchObject({ deviceId: 'd-join' })
  expect(connect).toHaveBeenCalledTimes(1)
})

test('another routine still allowed is not refused by a revoked one it joined', async () => {
  let inFlight: Promise<AgentDevice> | undefined
  const resumeShared = () => {
    inFlight ??= resumeBox('u1', 'd-two').finally(() => {
      inFlight = undefined
    })

    return inFlight
  }
  const revoked = caught(resumeAdmitted(() => Promise.resolve(false), resumeShared))
  const allowed = resumeAdmitted(() => Promise.resolve(true), resumeShared)

  await releaseLease()
  expect(await revoked).toMatchObject({ code: 'box_start_refused' })
  await releaseLease()
  await expect(allowed).resolves.toMatchObject({ deviceId: 'd-two' })
  expect(connect).toHaveBeenCalledTimes(1)
})

test('a revoked routine and a person resuming the same Box at once: only the person’s start runs', async () => {
  const routine = caught(
    resumeAdmitted(
      () => Promise.resolve(false),
      () => resumeBox('u1', 'd-both'),
    ),
  )
  const person = resumeAdmitted(undefined, () => resumeBox('u1', 'd-both'))

  await releaseLease()
  await releaseLease()
  expect(await routine).toMatchObject({ code: 'box_start_refused' })
  await expect(person).resolves.toMatchObject({ deviceId: 'd-both' })
  expect(connect).toHaveBeenCalledTimes(1)
})
