import { beforeEach, describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'
import { useObservability } from '@/lib/test/doubles/observability'

import { pausePlanBox } from './plan-pause'

import type { PlanPauseDeps } from './plan-pause'
import type { IdleDevice } from './store'
import type { Work } from './work'

const events: { event: string; reason?: unknown }[] = []

useObservability({
  logEvent: (_level, event, fields) => {
    events.push({ event, reason: fields?.reason })
  },
})

const device = {
  userId: 'owner',
  deviceId: 'box',
  box: { provider: 'instabox', teamId: 'team', sandboxId: 'm_box' },
} as IdleDevice

const LONG_AGO = Date.now() - 11 * 60_000

/** One machine and what the servers share about it, so two servers can act on the same one. */
let machine: 'running' | 'pausing' | 'suspended'
let online: { conn: string; usedAt: number } | null
let queue: Work | undefined
let claimed: boolean
let marked: Date | undefined
let calls: string[]

/** What happens between the last look and the end of the pause. */
let during: () => void

function server(over: Partial<PlanPauseDeps> = {}): PlanPauseDeps {
  return {
    claim: () => {
      const first = !claimed

      claimed = true

      return Promise.resolve(first)
    },
    presence: () => Promise.resolve(online && { ...online, seenAt: Date.now() }),
    forget: (_device, conn) => {
      if (online?.conn === conn) online = null
      calls.push('forget')

      return Promise.resolve()
    },
    mark: (_device, at) => {
      marked = at

      return Promise.resolve()
    },
    work: () => Promise.resolve(queue),
    held: () => Promise.resolve(queue),
    pause: () => {
      calls.push('pause')
      expect(marked).toBeInstanceOf(Date)
      during()
      machine = 'suspended'

      return Promise.resolve()
    },
    state: () => Promise.resolve(machine),
    wake: () => {
      calls.push('wake')
      machine = 'running'

      return Promise.resolve()
    },
    wait: () => Promise.resolve(),
    ...over,
  }
}

beforeEach(() => {
  machine = 'running'
  online = { conn: 'c1', usedAt: LONG_AGO }
  queue = undefined
  claimed = false
  marked = undefined
  calls = []
  events.length = 0
  during = () => {}
})

describe('pausing a computer on a plan', () => {
  test('one nobody needs pauses, and its old connection no longer counts as online', async () => {
    expect(await pausePlanBox(device, server())).toBe(true)
    expect(calls).toEqual(['pause', 'forget'])
    expect(online).toBeNull()
    expect(marked).toBeUndefined()
  })

  test('a message that arrives before the pause keeps it on', async () => {
    queue = 'queue'
    expect(await pausePlanBox(device, server())).toBe(false)
    expect(calls).toEqual([])
  })

  test('use since the sweep looked keeps it on', async () => {
    online = { conn: 'c1', usedAt: Date.now() - 1_000 }
    expect(await pausePlanBox(device, server())).toBe(false)
    expect(calls).toEqual([])
  })

  test('a message, or a schedule, that arrives during the pause wakes it at once', async () => {
    for (const work of ['queue', 'turn'] as const) {
      machine = 'running'
      online = { conn: 'c1', usedAt: LONG_AGO }
      queue = undefined
      claimed = false
      calls = []
      during = () => {
        queue = work
      }
      expect(await pausePlanBox(device, server())).toBe(false)
      // Its connection stays: a reply already on it goes on.
      expect(calls).toEqual(['pause', 'wake'])
      expect(machine).toBe('running')
      expect(marked).toBeUndefined()
    }
  })

  test('a terminal opened during the pause wakes it too', async () => {
    during = () => {
      online = { conn: 'c1', usedAt: Date.now() }
    }
    expect(await pausePlanBox(device, server())).toBe(false)
    expect(calls.at(-1)).toBe('wake')
    expect(events).toEqual([{ event: 'agent.box.plan_pause_undone', reason: 'used' }])
  })

  test('waking waits for a pause that is still being saved', async () => {
    let refusals = 2

    during = () => {
      queue = 'queue'
    }
    const deps = server({
      wake: () => {
        calls.push('wake')

        return refusals-- > 0
          ? Promise.reject(new AppError(409, 'box_busy', 'still pausing'))
          : Promise.resolve()
      },
    })

    expect(await pausePlanBox(device, deps)).toBe(false)
    expect(calls.filter((call) => call === 'wake')).toHaveLength(3)
  })

  test('of two servers only one pauses it', async () => {
    const results = await Promise.all([
      pausePlanBox(device, server()),
      pausePlanBox(device, server()),
    ])

    expect(results.sort()).toEqual([false, true])
    expect(calls.filter((call) => call === 'pause')).toHaveLength(1)
  })
})

describe('when the answer from instabox is lost', () => {
  const lost = (happened: boolean) =>
    server({
      pause: () => {
        calls.push('pause')
        during()
        if (happened) machine = 'suspended'

        return Promise.reject(new AppError(503, 'box_unavailable', 'no answer'))
      },
    })

  test('a pause that happened counts as one', async () => {
    expect(await pausePlanBox(device, lost(true))).toBe(true)
    expect(online).toBeNull()
  })

  test('a pause that did not happen fails, and it stays online', async () => {
    let failure: unknown

    await pausePlanBox(device, lost(false)).catch((error: unknown) => {
      failure = error
    })
    expect(failure).toBeInstanceOf(AppError)
    expect(online?.conn).toBe('c1')
    expect(marked).toBeUndefined()
    expect(calls).toEqual(['pause'])
  })

  test('a message that arrived meanwhile still wakes it', async () => {
    during = () => {
      queue = 'queue'
    }
    expect(await pausePlanBox(device, lost(true))).toBe(false)
    expect(machine).toBe('running')
  })

  test('with its state out of reach too, it is not taken for paused', async () => {
    const deps = { ...lost(true), state: () => Promise.reject(new Error('timeout')) }
    let failed = false

    await pausePlanBox(device, deps).catch(() => {
      failed = true
    })
    expect(failed).toBe(true)
    expect(online?.conn).toBe('c1')
  })
})
