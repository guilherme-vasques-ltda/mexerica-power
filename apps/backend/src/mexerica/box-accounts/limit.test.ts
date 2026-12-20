import { describe, expect, test } from 'bun:test'

import { NOW, machine } from '../box-drivers/lifecycle-fixture'
import { boxDriverRegistry } from '../box-drivers/registry'
import { fakeBoxDriver } from '../box-drivers/testing'

import { accountLimit, accountUse } from './limit'

import type { AccountLimitDeps } from './limit'
import type { BoxAccount, BoxAccountUsage } from './store'
import type { CloudMachine } from '../box-drivers/machines'

const ctx = { teamId: 'team1' }
const account = (over: Partial<BoxAccount> = {}): BoxAccount => ({
  _id: 'acc1',
  teamId: 'team1',
  provider: 'fake',
  label: 'Team',
  limits: { maxRunning: 2, sizes: ['small', 'medium'], autoStopHours: 8, createsPerDay: 3 },
  createdBy: 'u1',
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
})
const onAccount = (id: string, over: Partial<CloudMachine> = {}) =>
  machine({ _id: id, machineId: id, accountId: 'acc1', ...over })

const TODAY = NOW.toISOString().slice(0, 10)
const usage = (over: Partial<BoxAccountUsage> = {}): BoxAccountUsage => ({
  day: TODAY,
  creates: 0,
  pending: [],
  rev: 1,
  ...over,
})

function limitWith(over: Partial<AccountLimitDeps> & { spent?: number; price?: number } = {}) {
  const fake = fakeBoxDriver('fake').driver
  const { spent, price, ...deps } = over
  const driver = {
    ...fake,
    account: {
      verifyKey: async () => {},
      ...(spent === undefined ? {} : { spentTodayUsd: async () => spent }),
      ...(price === undefined ? {} : { priceUsdPerHour: async () => price }),
    },
  }

  return accountLimit({
    accounts: async () => [account()],
    machines: async () => [],
    drivers: boxDriverRegistry([driver]),
    instaboxFits: async () => false,
    reserve: async () => true,
    now: () => NOW,
    ...deps,
  })
}

/** One account kept as the database would: a reservation passes only on the usage it read. */
function storedAccount(limits: Partial<BoxAccount['limits']> = {}) {
  let stored = account({ limits: { ...account().limits, ...limits } })

  return {
    accounts: async () => [stored],
    reserve: async (read: BoxAccount, next: BoxAccountUsage) => {
      if (read.usage?.rev !== stored.usage?.rev) return false
      stored = { ...stored, usage: next }

      return true
    },
    usage: () => stored.usage,
  }
}

describe('the account limit', () => {
  test('a new machine within the account passes without a card', async () => {
    expect(await limitWith()(ctx, 'fake', 'create', { size: 'small' })).toBe(true)
    expect(await limitWith()(ctx, 'fake', 'create', { accountId: 'acc1', size: 'medium' })).toBe(
      true,
    )
  })

  test('too many running, too many today, a size the account does not allow: the card', async () => {
    const running = limitWith({
      machines: async () => [onAccount('a'), onAccount('b')],
    })
    const today = limitWith({
      accounts: async () => [account({ usage: usage({ creates: 3 }) })],
    })

    expect(await running(ctx, 'fake', 'create', { size: 'small' })).toBe(false)
    expect(await today(ctx, 'fake', 'create', { size: 'small' })).toBe(false)
    expect(await limitWith()(ctx, 'fake', 'create', { size: 'huge' })).toBe(false)
    expect(await limitWith()(ctx, 'fake', 'create', {})).toBe(false)
  })

  test('machines of yesterday, of another account or provider do not count', async () => {
    const yesterday = new Date(NOW.getTime() - 25 * 3_600_000)
    const limit = limitWith({
      accounts: async () => [
        account({ usage: usage({ day: '2000-01-01', creates: 3, pending: [yesterday] }) }),
      ],
      machines: async () => [
        onAccount('a', { endingAt: NOW, createdAt: yesterday }),
        onAccount('b', { endingAt: NOW, createdAt: yesterday }),
        onAccount('c', { endingAt: NOW, createdAt: yesterday }),
        onAccount('d', { accountId: 'other' }),
        onAccount('f', { endingAt: NOW }),
        onAccount('e', { provider: 'else' }),
      ],
    })

    expect(await limit(ctx, 'fake', 'create', { size: 'small' })).toBe(true)
  })

  test('no account, a refused key, two accounts and none named: the card', async () => {
    expect(
      await limitWith({ accounts: async () => [] })(ctx, 'fake', 'create', { size: 'small' }),
    ).toBe(false)
    expect(
      await limitWith({ accounts: async () => [account({ keyRejectedAt: NOW })] })(
        ctx,
        'fake',
        'create',
        { size: 'small' },
      ),
    ).toBe(false)
    expect(
      await limitWith({ accounts: async () => [account(), account({ _id: 'acc2' })] })(
        ctx,
        'fake',
        'create',
        { size: 'small' },
      ),
    ).toBe(false)
  })

  test('resize within the sizes and extend within the automatic stop pass; beyond, the card', async () => {
    const limit = limitWith()

    expect(await limit(ctx, 'fake', 'resize', { size: 'medium' })).toBe(true)
    expect(await limit(ctx, 'fake', 'resize', { size: 'huge' })).toBe(false)
    expect(await limit(ctx, 'fake', 'extend', { hours: 8 })).toBe(true)
    expect(await limit(ctx, 'fake', 'extend', { hours: 9 })).toBe(false)
    expect(await limit(ctx, 'fake', 'extend')).toBe(false)
    expect(await limit(ctx, 'fake', 'snapshot')).toBe(false)
  })

  test('a dollar cap passes only while the provider says the account spent less', async () => {
    const capped = {
      accounts: async () => [account({ limits: { ...account().limits, usdPerDay: 10 } })],
      price: 0.5,
    }

    expect(await limitWith({ ...capped, spent: 4 })(ctx, 'fake', 'create', { size: 'small' })).toBe(
      true,
    )
    expect(
      await limitWith({ ...capped, spent: 10 })(ctx, 'fake', 'create', { size: 'small' }),
    ).toBe(false)
    expect(await limitWith(capped)(ctx, 'fake', 'create', { size: 'small' })).toBe(false)
  })

  test('a new machine weighs its own cost against the dollar cap; no price, the card', async () => {
    const capped = {
      accounts: async () => [account({ limits: { ...account().limits, usdPerDay: 10 } })],
    }
    const create = (over: { spent?: number; price?: number }) =>
      limitWith({ ...capped, ...over })(ctx, 'fake', 'create', { size: 'small' })

    expect(await create({ spent: 9, price: 0.5 })).toBe(false)
    expect(await create({ spent: 6, price: 0.5 })).toBe(true)
    expect(await create({ spent: 0 })).toBe(false)
  })

  test('resize and extend stay within the dollar cap; a cost that cannot be projected asks', async () => {
    const capped = {
      accounts: async () => [account({ limits: { ...account().limits, usdPerDay: 10 } })],
    }
    const over = limitWith({ ...capped, spent: 9, price: 1 })
    const within = limitWith({ ...capped, spent: 1, price: 1 })

    expect(await over(ctx, 'fake', 'resize', { size: 'medium' })).toBe(false)
    expect(await within(ctx, 'fake', 'resize', { size: 'medium' })).toBe(true)
    expect(await over(ctx, 'fake', 'extend', { size: 'small', hours: 2 })).toBe(false)
    expect(await within(ctx, 'fake', 'extend', { size: 'small', hours: 2 })).toBe(true)
    expect(await within(ctx, 'fake', 'extend', { hours: 2 })).toBe(false)
  })

  test('the day’s creations stay counted after their machines end', async () => {
    const stored = storedAccount({ maxRunning: 10, createsPerDay: 2 })
    const limit = limitWith({ accounts: stored.accounts, reserve: stored.reserve })

    expect(await limit(ctx, 'fake', 'create', { size: 'small' })).toBe(true)
    expect(await limit(ctx, 'fake', 'create', { size: 'small' })).toBe(true)
    expect(await limit(ctx, 'fake', 'create', { size: 'small' })).toBe(false)
    expect(stored.usage()).toMatchObject({ day: TODAY, creates: 2 })
  })

  test('creations at the same time cannot both pass, and one being ordered counts as running', async () => {
    const stored = storedAccount({ maxRunning: 1, createsPerDay: 10 })
    const limit = limitWith({ accounts: stored.accounts, reserve: stored.reserve })
    const both = await Promise.all([
      limit(ctx, 'fake', 'create', { size: 'small' }),
      limit(ctx, 'fake', 'create', { size: 'small' }),
    ])

    expect(both.filter(Boolean)).toHaveLength(1)
    expect(await limit(ctx, 'fake', 'create', { size: 'small' })).toBe(false)
  })

  test('once its machine has a record, a reservation stops counting as running', async () => {
    const stored = storedAccount({ maxRunning: 2, createsPerDay: 10 })
    const machines: CloudMachine[] = []
    const limit = limitWith({
      accounts: stored.accounts,
      reserve: stored.reserve,
      machines: async () => machines,
    })

    expect(await limit(ctx, 'fake', 'create', { size: 'small' })).toBe(true)
    machines.push(onAccount('a', { createdAt: NOW }))
    expect(await limit(ctx, 'fake', 'create', { size: 'small' })).toBe(true)
    expect(await limit(ctx, 'fake', 'create', { size: 'small' })).toBe(false)
  })

  test('a machine recorded before a reservation does not cover it', async () => {
    const earlier = new Date(NOW.getTime() - 60_000)
    const limit = limitWith({
      accounts: async () => [account({ usage: usage({ pending: [NOW] }) })],
      machines: async () => [onAccount('a', { createdAt: earlier })],
    })

    expect(await limit(ctx, 'fake', 'create', { size: 'small' })).toBe(false)
  })

  test('without a dollar cap the price does not matter: an unknown price passes; with a cap it asks', async () => {
    const capped = {
      accounts: async () => [account({ limits: { ...account().limits, usdPerDay: 10 } })],
    }

    expect(await limitWith()(ctx, 'fake', 'create', { size: 'small' })).toBe(true)
    expect(await limitWith({ spent: 0 })(ctx, 'fake', 'create', { size: 'small' })).toBe(true)
    expect(await limitWith({ ...capped, spent: 0 })(ctx, 'fake', 'create', { size: 'small' })).toBe(
      false,
    )
  })

  test('what the day already committed counts against the dollar cap before the provider reports it', async () => {
    const stored = storedAccount({
      maxRunning: 10,
      createsPerDay: 10,
      autoStopHours: 4,
      usdPerDay: 10,
    })
    const limit = limitWith({
      accounts: stored.accounts,
      reserve: stored.reserve,
      spent: 0,
      price: 1,
    })

    expect(await limit(ctx, 'fake', 'create', { size: 'small' })).toBe(true)
    expect(await limit(ctx, 'fake', 'extend', { size: 'small', hours: 4 })).toBe(true)
    expect(stored.usage()).toMatchObject({ creates: 1, usd: 8 })
    expect(await limit(ctx, 'fake', 'resize', { size: 'medium' })).toBe(false)
    expect(await limit(ctx, 'fake', 'create', { size: 'small' })).toBe(false)
  })

  test('machines from before today count until they stop or the day ends; one with no price asks', async () => {
    const yesterday = new Date(NOW.getTime() - 24 * 3_600_000)
    const capped = (machines: CloudMachine[]) =>
      limitWith({
        accounts: async () => [
          account({ limits: { ...account().limits, autoStopHours: 4, usdPerDay: 25 } }),
        ],
        machines: async () => machines,
        spent: 0,
        price: 1,
      })(ctx, 'fake', 'create', { size: 'small' })
    const stopsAt18 = new Date(NOW.getTime() + 6 * 3_600_000)

    expect(
      await capped([onAccount('a', { createdAt: yesterday, size: 'small', expiresAt: stopsAt18 })]),
    ).toBe(true)
    expect(await capped([onAccount('a', { createdAt: yesterday, size: 'small' })])).toBe(false)
    expect(
      await capped([onAccount('a', { createdAt: yesterday, size: 'small', endingAt: NOW })]),
    ).toBe(true)
    expect(await capped([onAccount('a', { size: 'small' })])).toBe(true)
    expect(await capped([onAccount('a')])).toBe(false)
  })

  test('a yes on the card still counts the creation and its cost; an unknown cost asks the rest of the day', async () => {
    const stored = storedAccount({ maxRunning: 10, createsPerDay: 1, usdPerDay: 100 })
    const deps = { accounts: stored.accounts, reserve: stored.reserve, spent: 0, price: 1 }
    const limit = limitWith(deps)
    const counted = accountUse({
      accounts: stored.accounts,
      machines: async () => [],
      drivers: boxDriverRegistry([
        {
          ...fakeBoxDriver('fake').driver,
          account: { verifyKey: async () => {}, priceUsdPerHour: async () => 1 },
        },
      ]),
      instaboxFits: async () => false,
      reserve: stored.reserve,
      now: () => NOW,
    })

    expect(await limit(ctx, 'fake', 'create', { size: 'small' })).toBe(true)
    expect(await limit(ctx, 'fake', 'create', { size: 'small' })).toBe(false)
    await counted(ctx, 'fake', 'create', { size: 'small' })
    expect(stored.usage()).toMatchObject({ creates: 2, usd: 16 })
    expect(stored.usage()?.unmeasured).toBeUndefined()
    await counted(ctx, 'fake', 'resize', {})
    expect(stored.usage()).toMatchObject({ creates: 2, unmeasured: true })
    expect(await limit(ctx, 'fake', 'extend', { size: 'small', hours: 1 })).toBe(false)
  })

  test('instabox on the team’s own account always asks: its use cannot be measured here', async () => {
    const limit = limitWith({ instaboxFits: async () => true })

    expect(await limit(ctx, 'instabox', 'create', { vcpus: 2 })).toBe(true)
    expect(await limit(ctx, 'instabox', 'create', { vcpus: 2, accountId: 'team-acc' })).toBe(false)
    expect(await limit(ctx, 'instabox', 'resize', { vcpus: 2, accountId: 'team-acc' })).toBe(false)
  })

  test('instabox follows the team’s vCPU limit; no size known, or a read that fails, asks', async () => {
    const fits: number[] = []
    const limit = limitWith({
      instaboxFits: async (_team, vcpus) => {
        fits.push(vcpus)

        return vcpus <= 4
      },
    })

    expect(await limit(ctx, 'instabox', 'create', { vcpus: 4 })).toBe(true)
    expect(await limit(ctx, 'instabox', 'resize', { vcpus: 8 })).toBe(false)
    expect(await limit(ctx, 'instabox', 'create')).toBe(false)
    expect(await limit(ctx, 'instabox', 'extend', { vcpus: 2 })).toBe(false)
    expect(fits).toEqual([4, 8])
    expect(
      await limitWith({ instaboxFits: () => Promise.reject(new Error('down')) })(
        ctx,
        'instabox',
        'create',
        { vcpus: 2 },
      ),
    ).toBe(false)
    expect(
      await limitWith({ accounts: () => Promise.reject(new Error('db down')) })(
        ctx,
        'fake',
        'create',
        {
          size: 'small',
        },
      ),
    ).toBe(false)
  })
})
