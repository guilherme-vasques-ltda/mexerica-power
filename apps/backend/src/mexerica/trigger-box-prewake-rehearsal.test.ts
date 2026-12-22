import { Sandbox } from '@insforge/instabox-sdk'
import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { resumeBox } from '@/lib/agent/devices/box-instabox'
import { resumeAdmitted } from '@/lib/agent/devices/box-start-admission'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { useAgentDevicePresence } from '@/lib/test/doubles/agent-devices-presence'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useBoxInstaboxAccount } from '@/lib/test/doubles/box-instabox-account'
import { useBoxInstaboxLimit } from '@/lib/test/doubles/box-instabox-limit'

import { nextFireAt, runPrewake, setPrewakeDeps } from './trigger-box-prewake'

import type { Placement } from './trigger-box-prewake-placement'
import type { AgentDevice } from '@/lib/agent/devices/store'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

// Rehearsal on fictitious Boxes, end to end down to the provider call (a spy): a routine's
// early wake through the real wake path, and a person's resume, on a Box on the deployment's
// account (counted against the team's vCPU limit) and on a Box on the team's own account (billed
// to that account, no limit). Nothing pauses a Box: no new pause, for either kind.
const teamId = '65f000000000000000000005'
const id = new ObjectId('65f0000000000000000000dd')
const triggerId = id.toHexString()
const routine = {
  _id: id,
  teamId,
  triggerType: 'cron',
  cronExpression: '0 8 * * *',
  enabled: true,
  targetSessionId: 'task-r',
  configRevision: 1,
} as unknown as AgentTrigger

let accountId: string | undefined
let limitStarts: number
let placements: Placement[]
let pauses: number
let now: number

const box = (deviceId: string) =>
  ({
    userId: 'owner',
    deviceId,
    box: {
      provider: 'instabox',
      teamId,
      sandboxId: `m_${deviceId}`,
      createdBy: 'owner',
      ...(accountId ? { accountId } : {}),
    },
  }) as unknown as AgentDevice

useAgentDeviceStore({
  getAgentDevice: (_user: string, deviceId: string) => Promise.resolve(box(deviceId)),
})
useAgentDevicePresence({ isDevicePresent: () => Promise.resolve(false) })
useBoxInstaboxAccount({ boxConnection: () => Promise.resolve({ apiKey: 'test' }) as never })
useBoxInstaboxLimit({
  startWithinLimit: (_team: string, _starting: unknown, start: () => Promise<unknown>) => {
    limitStarts += 1

    return start()
  },
  assertCanResume: () => Promise.resolve(),
})

const saved = { url: config.agent.publicBackendUrl, instabox: config.box.instabox }
let connect: ReturnType<typeof spyOn>

beforeEach(() => {
  accountId = undefined
  limitStarts = 0
  placements = []
  pauses = 0
  now = Date.parse('2026-12-21T07:58:00Z')
  config.agent.publicBackendUrl = 'https://api.example.test'
  config.box.instabox = { apiKey: 'test' }
  connect = spyOn(Sandbox, 'connect').mockResolvedValue({
    commands: { run: () => Promise.resolve() },
    pause: () => {
      pauses += 1

      return Promise.resolve()
    },
  } as unknown as Sandbox)
})

afterEach(() => {
  connect.mockRestore()
  config.agent.publicBackendUrl = saved.url
  config.box.instabox = saved.instabox
})

afterAll(() => setPrewakeDeps())

const settle = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}
const runtime = (deviceId: string) =>
  localRuntimeId({ userId: 'owner', deviceId, provider: 'claude-code' })

/** The real wake path; only where the fire would run is given, one answer per read. */
function schedule(deviceId: string) {
  setPrewakeDeps({
    boxes: () => true,
    trigger: () => Promise.resolve(routine),
    placement: () =>
      Promise.resolve(placements.shift() ?? { runtimeId: runtime(deviceId), online: false }),
    onBox: () => Promise.resolve(true),
    now: () => now,
  })

  return nextFireAt({ triggerId, cronExpression: '0 8 * * *' }, new Date(now))!.toISOString()
}

for (const [kind, account, tag] of [
  ['the deployment’s account', undefined, 'deploy'],
  ['the team’s own account', 'own-account', 'own'],
] as const) {
  test(`schedule, ${kind}: an authorized routine wakes the Box once`, async () => {
    accountId = account
    expect(await runPrewake({ prewakeOf: triggerId, fireAt: schedule(`s-${tag}`) })).toBe('woken')
    await settle()
    expect(connect).toHaveBeenCalledTimes(1)
    // Only the deployment's account counts against the team's limit, as before.
    expect(limitStarts).toBe(account ? 0 : 1)
    expect(pauses).toBe(0)
  })

  test(`schedule, ${kind}: a routine whose access goes before the start starts nothing`, async () => {
    accountId = account
    const fireAt = schedule(`r-${tag}`)

    placements = [{ runtimeId: runtime(`r-${tag}`), online: false }, { refused: 'runtime_gone' }]
    expect(await runPrewake({ prewakeOf: triggerId, fireAt })).toBe('woken')
    await settle()
    expect(connect).not.toHaveBeenCalled()
    expect(pauses).toBe(0)
  })

  test(`manual, ${kind}: a person’s resume starts the Box once`, async () => {
    accountId = account
    await resumeAdmitted(`m-${tag}`, undefined, () => resumeBox('owner', `m-${tag}`))
    expect(connect).toHaveBeenCalledTimes(1)
    expect(limitStarts).toBe(account ? 0 : 1)
    expect(pauses).toBe(0)
  })
}
