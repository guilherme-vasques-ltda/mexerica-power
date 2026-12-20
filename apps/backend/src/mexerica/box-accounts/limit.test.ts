import { describe, expect, test } from 'bun:test'

import { NOW, machine } from '../box-drivers/lifecycle-fixture'
import { boxDriverRegistry } from '../box-drivers/registry'
import { fakeBoxDriver } from '../box-drivers/testing'

import { accountLimit } from './limit'

import type { AccountLimitDeps } from './limit'
import type { BoxAccount } from './store'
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

function limitWith(over: Partial<AccountLimitDeps> & { spent?: number } = {}) {
  const fake = fakeBoxDriver('fake').driver
  const driver = {
    ...fake,
    account: {
      verifyKey: async () => {},
      ...(over.spent === undefined ? {} : { spentTodayUsd: async () => over.spent ?? 0 }),
    },
  }

  return accountLimit({
    accounts: async () => [account()],
    machines: async () => [],
    drivers: boxDriverRegistry([driver]),
    instaboxFits: async () => false,
    now: () => NOW,
    ...over,
  })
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
      machines: async () => [
        onAccount('a', { endingAt: NOW }),
        onAccount('b', { endingAt: NOW }),
        onAccount('c', { endingAt: NOW }),
      ],
    })

    expect(await running(ctx, 'fake', 'create', { size: 'small' })).toBe(false)
    expect(await today(ctx, 'fake', 'create', { size: 'small' })).toBe(false)
    expect(await limitWith()(ctx, 'fake', 'create', { size: 'huge' })).toBe(false)
    expect(await limitWith()(ctx, 'fake', 'create', {})).toBe(false)
  })

  test('machines of yesterday, of another account or provider do not count', async () => {
    const yesterday = new Date(NOW.getTime() - 25 * 3_600_000)
    const limit = limitWith({
      machines: async () => [
        onAccount('a', { endingAt: NOW, createdAt: yesterday }),
        onAccount('b', { endingAt: NOW, createdAt: yesterday }),
        onAccount('c', { endingAt: NOW, createdAt: yesterday }),
        onAccount('d', { accountId: 'other' }),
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
    }

    expect(await limitWith({ ...capped, spent: 4 })(ctx, 'fake', 'create', { size: 'small' })).toBe(
      true,
    )
    expect(
      await limitWith({ ...capped, spent: 10 })(ctx, 'fake', 'create', { size: 'small' }),
    ).toBe(false)
    expect(await limitWith(capped)(ctx, 'fake', 'create', { size: 'small' })).toBe(false)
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
