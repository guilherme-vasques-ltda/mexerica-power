import { afterAll, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { useObservability } from '@/lib/test/doubles/observability'
import { useRedis } from '@/lib/test/doubles/redis'

import { planBusy, sweepPlanBoxes } from './plan-sweep'
import { workIn } from './work'

import type { IdleDevice } from './store'
import type { IdleSweepDeps } from './sweep'

useObservability({ logEvent: () => {}, logError: () => {} })
let mine = true

useRedis({ claimRun: () => Promise.resolve(mine) })

const NOW = Date.UTC(2026, 11, 30, 12)
const ago = (minutes: number) => new Date(NOW - minutes * 60_000)
const saved = { planSleep: config.box.planSleep, instabox: config.box.instabox }

const machine = (id: string, box: Partial<IdleDevice['box']> = {}) =>
  ({
    userId: 'host',
    deviceId: id,
    createdAt: ago(10_000),
    lastSeenAt: ago(9_000),
    box: { provider: 'instabox', teamId: 'team', sandboxId: `sb-${id}`, ...box },
  }) as IdleDevice

let paused: string[]
let reads: number

function deps(
  usedAt: Record<string, Date>,
  over: Partial<IdleSweepDeps> = {},
  devices = Object.keys(usedAt).map((id) => machine(id)),
): IdleSweepDeps {
  return {
    devices: () => {
      reads += 1

      return Promise.resolve(devices)
    },
    running: () => Promise.resolve(new Set(devices.map(({ box }) => box.sandboxId))),
    usedAt: ({ deviceId }) => Promise.resolve(usedAt[deviceId]?.getTime()),
    busy: () => Promise.resolve(false),
    inUse: () => Promise.resolve(false),
    pause: ({ deviceId }) => {
      paused.push(deviceId)

      return Promise.resolve(true)
    },
    note: ({ deviceId }, notes) => {
      const device = devices.find((candidate) => candidate.deviceId === deviceId)

      if (device) Object.assign(device.box, notes)

      return Promise.resolve()
    },
    ...over,
  }
}

beforeEach(() => {
  paused = []
  reads = 0
  mine = true
  config.box.planSleep = true
  config.box.instabox = { apiKey: 'test' }
})

afterAll(() => {
  Object.assign(config.box, saved)
})

describe('computers on a plan', () => {
  test('one unused for 10 minutes pauses, one used 9 minutes ago does not', async () => {
    await sweepPlanBoxes(NOW, deps({ old: ago(10), used: ago(9) }))
    expect(paused).toEqual(['old'])
  })

  test('with the switch off nothing is even looked at', async () => {
    config.box.planSleep = false
    await sweepPlanBoxes(NOW, deps({ old: ago(900) }))
    expect(paused).toEqual([])
    expect(reads).toBe(0)
  })

  test('the switch is off unless it is set', () => {
    expect(saved.planSleep).toBe(false)
  })

  test('one server sweeps each minute', async () => {
    mine = false
    await sweepPlanBoxes(NOW, deps({ old: ago(900) }))
    expect(reads).toBe(0)
  })

  test('a terminal, a site someone visits or a program working keeps it on', async () => {
    await sweepPlanBoxes(NOW, deps({ old: ago(900) }, { inUse: () => Promise.resolve(true) }))
    expect(paused).toEqual([])
  })

  test('work keeps it on, and its end starts the 10 minutes again', async () => {
    const devices = [machine('long')]
    let working = true
    const running = deps({ long: ago(180) }, {}, devices)
    const all: IdleSweepDeps = {
      ...running,
      busy: (device) =>
        planBusy(device, NOW, () => Promise.resolve(working ? 'task' : undefined), running.note),
    }

    await sweepPlanBoxes(NOW, all)
    working = false
    await sweepPlanBoxes(NOW + 9 * 60_000, all)
    expect(paused).toEqual([])
    await sweepPlanBoxes(NOW + 10 * 60_000, all)
    expect(paused).toEqual(['long'])
  })
})

describe('what an agent says is going on', () => {
  const session = (over: Record<string, unknown>) => ({
    sessions: [{ state: 'idle', tools: [], requests: [], asyncTasks: {}, ...over }],
  })

  test('nothing, when every conversation is idle or asleep', () => {
    expect(workIn(session({}))).toBeUndefined()
    expect(workIn({ sessions: [] })).toBeUndefined()
    expect(workIn(session({ state: 'dormant', tools: [{ id: 'old' }] }))).toBeUndefined()
    expect(workIn(session({ asyncTasks: { a: { state: 'completed' } } }))).toBeUndefined()
  })

  test('a reply, an approval nobody gave yet, or a task left running', () => {
    expect(workIn(session({ state: 'active' }))).toBe('turn')
    expect(workIn(session({ state: 'active', requests: [{ waitId: 'w' }] }))).toBe('approval')
    expect(workIn(session({ tools: [{ id: 'bg', background: true }] }))).toBe('task')
    expect(workIn(session({ asyncTasks: { a: { state: 'running' } } }))).toBe('task')
    expect(workIn(session({ automation: { pending: ['next'], running: false } }))).toBe('task')
  })

  test('an answer without its conversations says nothing', () => {
    expect(workIn({})).toBe('unknown')
  })
})
