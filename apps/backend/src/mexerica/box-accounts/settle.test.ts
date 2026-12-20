import { describe, expect, test } from 'bun:test'

import { NOW, lifecycleFixture, machine } from '../box-drivers/lifecycle-fixture'
import { endCloudMachine } from '../box-drivers/lifecycle'

import { accountLimit } from './limit'
import { settleEndedMachine } from './settle'

import type { AccountLimitDeps } from './limit'
import type { BoxAccount, BoxAccountUsage } from './store'
import type { CloudMachine } from '../box-drivers/machines'

const ctx = { teamId: 'team1' }
const HOUR = 3_600_000
const yesterday = new Date(NOW.getTime() - 20 * HOUR)
const eightToday = new Date(`${NOW.toISOString().slice(0, 10)}T08:00:00Z`)

/**
 * A team account capped at 10 dollars a day, kept as the database would, and an ending machine
 * of the fake provider: priced 1 dollar an hour for a known size, the provider reporting nothing
 * spent yet.
 */
function ending(over: Partial<CloudMachine> = {}) {
  const fixture = lifecycleFixture()
  let stored: BoxAccount = {
    _id: 'acc1',
    teamId: 'team1',
    provider: 'fake',
    label: 'Team',
    limits: { maxRunning: 2, sizes: [], autoStopHours: 4, createsPerDay: 3, usdPerDay: 10 },
    createdBy: 'u1',
    createdAt: NOW,
    updatedAt: NOW,
  }
  const driver = {
    ...fixture.driver,
    account: {
      verifyKey: async () => {},
      spentTodayUsd: async () => 0,
      priceUsdPerHour: async (size: string) => {
        if (size !== 'small') throw new Error('unknown size')

        return 1
      },
    },
  }
  const limitDeps: AccountLimitDeps = {
    accounts: async () => [stored],
    machines: (teamId) => fixture.machines.listTeam(teamId),
    drivers: { boxDriver: (id) => (id === 'fake' ? driver : undefined) },
    instaboxFits: async () => false,
    reserve: async (read: BoxAccount, next: BoxAccountUsage) => {
      if (read.usage?.rev !== stored.usage?.rev) return false
      stored = { ...stored, usage: next }

      return true
    },
    now: () => NOW,
  }
  const settle = settleEndedMachine(limitDeps)
  const settled: number[] = []
  const deps = {
    ...fixture.deps,
    settle: async (row: CloudMachine) => {
      settled.push((await fixture.machines.listTeam('team1')).length)
      await settle(row)
    },
  }
  const row = machine({ accountId: 'acc1', size: 'small', createdAt: yesterday, ...over })
  const create = () =>
    accountLimit({ ...limitDeps, reserve: async () => true })(ctx, 'fake', 'create', {
      size: 'small',
    })

  return { fixture, deps, row, create, settled, usage: () => stored.usage }
}

describe('a machine that ends keeps what it ran up today on its account', () => {
  test('8 already run up today and 4 more on a cap of 10: the card, before and after its record goes', async () => {
    const { fixture, deps, row, create, settled, usage } = ending({ endingAt: eightToday })

    await fixture.machines.insert(row)
    expect(await create()).toBe(false)

    await endCloudMachine(deps, row)

    expect(await fixture.machines.listTeam('team1')).toEqual([])
    expect(settled).toEqual([1])
    expect(usage()).toMatchObject({ usd: 8, rev: 1 })
    expect(usage()?.unmeasured).toBeUndefined()
    expect(await create()).toBe(false)
  })

  test('a price that cannot be read leaves the rest of the day asking', async () => {
    const { fixture, deps, row, create, usage } = ending({ size: 'odd', endingAt: eightToday })

    await fixture.machines.insert(row)
    await endCloudMachine(deps, row)

    expect(usage()).toMatchObject({ usd: 0, unmeasured: true })
    expect(await create()).toBe(false)
  })

  test('a machine created today, or with no team account, adds nothing more', async () => {
    const today = ending({ createdAt: new Date(NOW.getTime() - HOUR) })
    const server = ending({ accountId: undefined, endingAt: eightToday })

    for (const { fixture, deps, row } of [today, server]) {
      await fixture.machines.insert(row)
      await endCloudMachine(deps, row)
    }

    expect(today.usage()).toBeUndefined()
    expect(server.usage()).toBeUndefined()
    expect(await today.create()).toBe(true)
  })
})
