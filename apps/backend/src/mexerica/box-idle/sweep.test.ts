import { beforeEach, describe, expect, test } from 'bun:test'

import { useObservability } from '@/lib/test/doubles/observability'
import { useRedis } from '@/lib/test/doubles/redis'

import { NOTICE_MS, idleLimit, idleView } from './policy'
import { sweepIdleBoxes } from './sweep'

import type { IdleDevice } from './store'
import type { IdleSweepDeps } from './sweep'

const events: string[] = []

useObservability({
  logEvent: (_level, event) => {
    events.push(event)
  },
  logError: (event) => {
    events.push(event)
  },
})
let mine = true

useRedis({ claimRun: () => Promise.resolve(mine) })

const NOW = Date.UTC(2026, 11, 22, 12)
const minutes = (count: number) => count * 60_000
const ago = (count: number) => new Date(NOW - minutes(count))

function machine(id: string, box: Partial<IdleDevice['box']> = {}, over: Partial<IdleDevice> = {}) {
  return {
    userId: 'host',
    deviceId: id,
    label: id,
    platform: 'linux',
    allowLocalExec: true,
    createdAt: ago(10_000),
    updatedAt: ago(10_000),
    lastSeenAt: ago(9_000),
    ...over,
    box: {
      provider: 'instabox',
      teamId: 'team',
      accountId: 'account',
      sandboxId: `sb-${id}`,
      idleMinutes: 15,
      ...box,
    },
  } as IdleDevice
}

let paused: string[]
let asked: string[]

/** Everything runs, nobody is there, and `usedAt` says when each was last used. */
function deps(
  devices: IdleDevice[],
  usedAt: Record<string, Date | undefined>,
  over: Partial<IdleSweepDeps> = {},
): IdleSweepDeps {
  return {
    devices: () => Promise.resolve(devices),
    running: () => Promise.resolve(new Set(devices.map((device) => device.box.sandboxId))),
    usedAt: ({ deviceId }) => Promise.resolve(usedAt[deviceId]?.getTime()),
    busy: () => Promise.resolve(false),
    inUse: ({ deviceId }) => {
      asked.push(deviceId)

      return Promise.resolve(false)
    },
    pause: ({ deviceId }) => {
      paused.push(deviceId)

      return Promise.resolve()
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
  events.length = 0
  paused = []
  asked = []
  mine = true
})

describe('pausing unused computers on a team account', () => {
  test('pauses the one past its limit and leaves the one in use', async () => {
    const devices = [machine('old'), machine('used'), machine('longer', { idleMinutes: 60 })]

    await sweepIdleBoxes(NOW, deps(devices, { old: ago(16), used: ago(2), longer: ago(40) }))
    expect(paused).toEqual(['old'])
    expect(asked).toEqual(['old'])
    expect(events).toEqual(['agent.box.idle_paused'])
  })

  test('never pauses one kept on, one already paused, or one not yet told', async () => {
    const devices = [
      machine('on', { idleMinutes: 0 }),
      machine('told', { idleMinutes: undefined, idleNoticeAt: new Date(NOW - NOTICE_MS + 1) }),
      machine('untold', { idleMinutes: undefined }),
      machine('off'),
    ]
    const old = { on: ago(900), told: ago(900), untold: ago(900), off: ago(900) }

    await sweepIdleBoxes(
      NOW,
      deps(devices, old, { running: () => Promise.resolve(new Set(['sb-on', 'sb-told'])) }),
    )
    expect(paused).toEqual([])
  })

  test('one from before the rule joins it seven days after the notice', async () => {
    const devices = [
      machine('told', { idleMinutes: undefined, idleNoticeAt: new Date(NOW - NOTICE_MS) }),
    ]

    await sweepIdleBoxes(NOW, deps(devices, { told: ago(16) }))
    expect(paused).toEqual(['told'])
  })

  test('an agent mid-turn keeps it on, without asking the machine', async () => {
    await sweepIdleBoxes(
      NOW,
      deps([machine('busy')], { busy: ago(90) }, { busy: () => Promise.resolve(true) }),
    )
    expect(paused).toEqual([])
    expect(asked).toEqual([])
  })

  test('a visit to a port it serves starts the count again', async () => {
    const devices = [machine('site')]
    const visited = deps(devices, { site: ago(13) }, { inUse: () => Promise.resolve(true) })

    await sweepIdleBoxes(NOW, visited)
    expect(devices[0]?.box.servedAt).toEqual(new Date(NOW))

    // The visitor left: the tunnel was last used 27 minutes ago, the port 14.
    const later = deps(devices, { site: ago(13) })

    await sweepIdleBoxes(NOW + minutes(14), later)
    expect(paused).toEqual([])
    await sweepIdleBoxes(NOW + minutes(15), later)
    expect(paused).toEqual(['site'])
  })

  test('a machine that cannot be asked stays on, and the others are still looked at', async () => {
    const devices = [machine('mute'), machine('old')]

    await sweepIdleBoxes(
      NOW,
      deps(
        devices,
        { mute: ago(90), old: ago(90) },
        {
          inUse: ({ deviceId }) =>
            deviceId === 'mute' ? Promise.reject(new Error('timeout')) : Promise.resolve(false),
        },
      ),
    )
    expect(paused).toEqual(['old'])
    expect(events).toContain('agent.box.idle_check_failed')
  })

  test('with its host gone it counts from when that was noticed, never across a pause', async () => {
    const devices = [machine('lost')]
    const run = (after: number) => sweepIdleBoxes(NOW + minutes(after), deps(devices, {}))

    for (let minute = 0; minute < 15; minute++) await run(minute)
    expect(paused).toEqual([])
    await run(15)
    expect(paused).toEqual(['lost'])

    // Paused by a person meanwhile: hours later the count starts over.
    paused = []
    devices[0]!.box.unseen = { since: new Date(NOW), checkedAt: new Date(NOW) }
    await run(600)
    expect(paused).toEqual([])
  })

  test('one still being set up is left alone', async () => {
    const devices = [machine('new', {}, { lastSeenAt: undefined, createdAt: ago(20) })]

    await sweepIdleBoxes(NOW, deps(devices, { new: ago(20) }))
    expect(paused).toEqual([])
  })

  test('a pause that failed is asked again at the next sweep', async () => {
    const devices = [machine('old')]
    let tries = 0
    const failing = deps(
      devices,
      { old: ago(16) },
      {
        pause: () => {
          tries++

          return tries === 1 ? Promise.reject(new Error('restarted')) : Promise.resolve()
        },
      },
    )

    await sweepIdleBoxes(NOW, failing)
    await sweepIdleBoxes(NOW + minutes(1), failing)
    expect(tries).toBe(2)
  })

  test('one account out of reach does not stop the others, and one replica sweeps', async () => {
    const devices = [machine('a', { accountId: 'broken' }), machine('b')]
    const all = deps(
      devices,
      { a: ago(90), b: ago(90) },
      {
        running: ({ accountId }) =>
          accountId === 'broken'
            ? Promise.reject(new Error('key refused'))
            : Promise.resolve(new Set(['sb-b'])),
      },
    )

    mine = false
    await sweepIdleBoxes(NOW, all)
    expect(paused).toEqual([])
    mine = true
    await sweepIdleBoxes(NOW, all)
    expect(paused).toEqual(['b'])
  })
})

describe('what the manager is shown', () => {
  test('the choice, or when the rule starts, and nothing outside a team account', () => {
    const told = { accountId: 'a', idleNoticeAt: new Date(NOW) }

    expect(idleView({ accountId: 'a', idleMinutes: 0 }, NOW)).toEqual({ minutes: 0 })
    expect(idleView(told, NOW)).toEqual({
      minutes: 15,
      startsAt: new Date(NOW + NOTICE_MS).toISOString(),
    })
    expect(idleView(told, NOW + NOTICE_MS)).toEqual({ minutes: 15 })
    expect(idleView({}, NOW)).toBeUndefined()
    expect(idleLimit({ idleMinutes: 15 }, NOW)).toBeNull()
  })
})
