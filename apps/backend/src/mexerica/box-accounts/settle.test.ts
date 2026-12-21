import { describe, expect, test } from 'bun:test'

import { NOW, lifecycleFixture, machine } from '../box-drivers/lifecycle-fixture'
import { endCloudMachine } from '../box-drivers/lifecycle'

import { accountLimit } from './limit'
import { settleEndedMachine } from './settle'

import type { AccountLimitDeps } from './limit'
import type { SettleDeps } from './settle'
import type { BoxAccount, BoxAccountUsage } from './store'
import type { BoxDriver } from '../box-drivers/types'
import type { CloudMachine } from '../box-drivers/machines'

const ctx = { teamId: 'team1' }
const HOUR = 3_600_000
const yesterday = new Date(NOW.getTime() - 20 * HOUR)
const eightToday = new Date(`${NOW.toISOString().slice(0, 10)}T08:00:00Z`)

/**
 * A team account capped at 10 dollars a day, kept as the database would: a write passes only on
 * the usage it read, and a charge adds to it. The fake provider prices a known size at 1 dollar an
 * hour and reports nothing spent yet; `clock` is read in order, its last time staying.
 */
function teamAccount(
  driver: BoxDriver,
  options: {
    clock?: Date[]
    limits?: Partial<BoxAccount['limits']>
    quoted?: () => Promise<void>
  } = {},
) {
  const clock = options.clock ?? [NOW]
  let stored: BoxAccount = {
    _id: 'acc1',
    teamId: 'team1',
    provider: 'fake',
    label: 'Team',
    limits: {
      maxRunning: 2,
      sizes: [],
      autoStopHours: 4,
      createsPerDay: 3,
      usdPerDay: 10,
      ...options.limits,
    },
    createdBy: 'u1',
    createdAt: NOW,
    updatedAt: NOW,
  }
  const priced = {
    ...driver,
    account: {
      verifyKey: async () => {},
      spentTodayUsd: async () => 0,
      priceUsdPerHour: async (size: string) => {
        await options.quoted?.()
        if (size !== 'small') throw new Error('unknown size')

        return 1
      },
    },
  }
  const unchanged = (read: BoxAccount) =>
    read.usage?.rev === stored.usage?.rev && read.usage?.day === stored.usage?.day
  const deps: AccountLimitDeps & SettleDeps = {
    accounts: async () => [stored],
    machines: async () => [],
    drivers: { boxDriver: (id) => (id === 'fake' ? priced : undefined) },
    instaboxFits: async () => false,
    reserve: async (read: BoxAccount, next: BoxAccountUsage) => {
      if (!unchanged(read)) return false
      stored = { ...stored, usage: next }

      return true
    },
    charge: async (read, today, usd) => {
      if (!unchanged(read)) return false
      const base = read.usage?.day === today.day ? read.usage : today

      stored = {
        ...stored,
        usage: {
          ...base,
          usd: (base.usd ?? 0) + (usd ?? 0),
          ...(usd === undefined ? { unmeasured: true } : {}),
          rev: base.rev + 1,
        },
      }

      return true
    },
    now: () => (clock.length > 1 ? clock.shift()! : clock[0]!),
  }
  const create = (over: Partial<AccountLimitDeps> = {}) =>
    accountLimit({ ...deps, ...over })(ctx, 'fake', 'create', { size: 'small' })

  return { deps, create, usage: () => stored.usage }
}

/** The account above with an ending machine of the fake provider, ended through its lifecycle. */
function ending(over: Partial<CloudMachine> = {}) {
  const fixture = lifecycleFixture()
  const account = teamAccount(fixture.driver)
  const limitDeps = {
    ...account.deps,
    machines: (teamId: string) => fixture.machines.listTeam(teamId),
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
  const create = () => account.create({ ...limitDeps, reserve: async () => true })

  return { fixture, deps, row, create, settled, usage: account.usage }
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

describe('a machine ended across midnight', () => {
  const today = NOW.toISOString().slice(0, 10)
  const midnight = new Date(`${today}T00:00:00Z`)
  const before = (minutes: number) => new Date(midnight.getTime() - minutes * 60_000)
  const after = (minutes: number) => new Date(midnight.getTime() + minutes * 60_000)
  const lastNight = machine({
    accountId: 'acc1',
    size: 'small',
    createdAt: new Date(midnight.getTime() - 30 * HOUR),
  })

  test('a quote that crosses midnight keeps the new day’s reservations: the third 4 asks', async () => {
    const reserved: boolean[] = []
    let crossing = true
    const clock = [before(1)]
    const account = teamAccount(lifecycleFixture().driver, {
      clock,
      limits: { maxRunning: 5 },
      quoted: async () => {
        if (!crossing) return
        crossing = false
        clock.splice(0, clock.length, after(5))
        reserved.push(await account.create(), await account.create())
      },
    })

    await settleEndedMachine(account.deps)({ ...lastNight, endingAt: before(2) })

    expect(reserved).toEqual([true, true])
    expect(account.usage()).toMatchObject({ day: today, creates: 2, usd: 8 })
    expect(await account.create()).toBe(false)
  })

  test('a machine that ended before today’s midnight adds nothing today', async () => {
    const account = teamAccount(lifecycleFixture().driver, { clock: [before(1), after(1)] })
    const reservedToday: BoxAccountUsage = { day: today, creates: 1, usd: 3, pending: [], rev: 5 }

    await account.deps.reserve(
      { ...(await account.deps.accounts('team1', 'fake'))[0]! },
      reservedToday,
    )
    await settleEndedMachine(account.deps)({ ...lastNight, endingAt: before(120) })

    expect(account.usage()).toEqual(reservedToday)
  })
})
