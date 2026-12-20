import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { fakeInstabox } from './instabox-fake'
import { NOW, lifecycleFixture, machine } from './lifecycle-fixture'
import { assertBoxCreation, createDriverBox, listDriverBoxes, updateBox } from './tools'

import type { BoxToolDeps, UpdateBoxInput } from './tools'
import type { BoxDriver } from './types'
import type { AgentDevice } from '@/lib/agent/devices/store'

const person = { userId: 'u1', teamId: 'team1', turnOrigin: 'user' as const }
const automation = { ...person, turnOrigin: 'trigger' as const }
const computer = { userId: 'u1', deviceId: 'd1' } as AgentDevice
const noOrigin = () => Promise.reject(new Error('not an instabox Box'))

function setup(options: { limit?: string; driver?: Partial<BoxDriver> } = {}) {
  const fixture = lifecycleFixture(options.driver ? { driver: options.driver } : {})
  const spent: string[] = []
  const deps: BoxToolDeps = {
    lifecycle: fixture.deps,
    access: async (_ctx, deviceId, level) => {
      fixture.calls.push(`access:${deviceId}:${level}`)
      if (deviceId !== 'd1') throw new AppError(404, 'not_found', 'none')

      return computer
    },
    instaboxConnection: async () => fakeInstabox({}).conn,
    instaboxSize: async (vcpus) => ({ vcpus, memMiB: vcpus * 2048 }),
    withinAccountLimit: async (_ctx, provider, action) => {
      spent.push(`${provider}:${action}`)
      if (options.limit === action) throw new AppError(402, 'over_limit', 'Over the limit')
    },
    now: () => NOW,
  }

  /** A machine the fake provider holds, recorded as the team's computer d1. */
  const running = async () => {
    const { machineId } = await fixture.driver.create({
      label: 'x',
      host: { command: 'c', envs: {} },
    })

    await fixture.machines.insert(machine({ machineId }))
  }

  return { ...fixture, deps, spent, running }
}

const rich = {
  driver: {
    snapshot: async () => ({ snapshotId: 'snap1' }),
    listSnapshots: async () => [{ snapshotId: 'snap1' }],
    deleteSnapshot: async () => {},
    restore: async () => {},
    extend: async () => {},
    exposePort: async (_m: unknown, port: number) => ({
      url: `https://p${String(port)}.example.test`,
    }),
    balance: async () => ({ amount: 12, currency: 'USD' }),
  },
}
const call = (input: Omit<UpdateBoxInput, 'deviceId'>, deviceId = 'd1') => ({ deviceId, ...input })

describe('Box tools for providers with a driver', () => {
  test('an unknown provider is refused in words', async () => {
    const { deps } = setup()

    await expect(listDriverBoxes(person, 'nope', deps)).rejects.toThrow('no computers from nope')
  })

  test('lists the provider’s machines the caller may use, with state and balance', async () => {
    const { deps, machines, running } = setup(rich)

    await running()
    await machines.insert(machine({ _id: 'cm2', deviceId: 'd2' }))
    await machines.insert(machine({ _id: 'cm3', deviceId: undefined, createdBy: 'other' }))
    await machines.insert(machine({ _id: 'cm4', provider: 'else' }))

    expect(await listDriverBoxes(person, 'fake', deps)).toEqual({
      provider: 'fake',
      boxes: [
        {
          provider: 'fake',
          deviceId: 'd1',
          state: 'running',
          accountBalance: { amount: 12, currency: 'USD' },
        },
      ],
    })
  })

  test('an action the driver does not declare is refused, naming what it can do', async () => {
    const { deps, machines } = setup({ driver: { pause: undefined, resume: undefined } })

    await machines.insert(machine())
    await expect(
      updateBox(person, call({ provider: 'fake', action: 'snapshot' }), noOrigin, deps),
    ).rejects.toThrow('A computer from fake cannot snapshot. It can: delete.')
  })

  test('runs each declared action on the machine', async () => {
    const { deps, machines } = setup(rich)
    const run = (input: Omit<UpdateBoxInput, 'deviceId'>) =>
      updateBox(person, call({ provider: 'fake', ...input }), noOrigin, deps)

    await machines.insert(machine())
    expect(await run({ action: 'snapshot', name: 'n' })).toMatchObject({ snapshotId: 'snap1' })
    expect(await run({ action: 'list_snapshots' })).toMatchObject({
      snapshots: [{ snapshotId: 'snap1' }],
    })
    expect(await run({ action: 'expose_port', port: 3000 })).toMatchObject({
      url: 'https://p3000.example.test',
    })
    expect(await run({ action: 'extend', hours: 2 })).toMatchObject({
      expiresAt: '2026-12-20T14:00:00.000Z',
    })
    expect((await machines.listTeam('team1'))[0]?.expiresAt).toEqual(
      new Date('2026-12-20T14:00:00Z'),
    )
    await expect(run({ action: 'restore' })).rejects.toThrow('Pass snapshotId for restore.')
  })

  test('restore and delete_snapshot need the owner, and restore checks the vault first', async () => {
    const { deps, machines, calls } = setup(rich)

    await machines.insert(machine())
    await updateBox(
      person,
      call({ provider: 'fake', action: 'restore', snapshotId: 'snap1' }),
      noOrigin,
      deps,
    )
    expect(calls).toEqual(['access:d1:owner', 'protect:u1:d1'])
  })

  test('delete ends the machine through its end of life', async () => {
    const { deps, machines, calls } = setup()

    await machines.insert(machine())
    await updateBox(person, call({ provider: 'fake', action: 'delete' }), noOrigin, deps)
    expect(calls).toContain('destroy:m1')
    expect(await machines.listTeam('team1')).toEqual([])
  })

  test('a machine of another team, another provider or being deleted is refused', async () => {
    for (const row of [
      machine({ teamId: 'team2' }),
      machine({ provider: 'else' }),
      machine({ endingAt: NOW }),
    ]) {
      const { deps, machines } = setup()

      await machines.insert(row)
      await expect(
        updateBox(person, call({ provider: 'fake', action: 'stop' }), noOrigin, deps),
      ).rejects.toMatchObject({
        status: 404,
      })
    }
  })

  test('a computer that is not a machine record is refused, and so is one the caller cannot reach', async () => {
    const { deps } = setup()

    await expect(
      updateBox(person, call({ provider: 'fake', action: 'stop' }), noOrigin, deps),
    ).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      updateBox(person, call({ provider: 'fake', action: 'stop' }, 'd9'), noOrigin, deps),
    ).rejects.toMatchObject({ status: 404 })
  })
})

describe('Box tool guards', () => {
  test('a turn nobody started creates nothing and runs nothing that cannot be undone', async () => {
    const { deps, calls, running } = setup(rich)

    await running()
    await expect(assertBoxCreation(automation, 'instabox', deps)).rejects.toThrow(
      'a person started',
    )
    for (const action of ['delete', 'delete_snapshot', 'restore', 'fork'] as const)
      await expect(
        updateBox(
          automation,
          call({ provider: 'fake', action, snapshotId: 'snap1' }),
          noOrigin,
          deps,
        ),
      ).rejects.toThrow('a person started')
    expect(calls).toEqual([])
    expect(
      await updateBox(automation, call({ provider: 'fake', action: 'stop' }), noOrigin, deps),
    ).toMatchObject({
      done: true,
    })
  })

  test('creating and growing a machine pass the account limit first, and its refusal stops them', async () => {
    const { deps, machines, spent } = setup({ ...rich, limit: 'extend' })

    await machines.insert(machine())
    await assertBoxCreation(person, 'instabox', deps)
    await expect(
      updateBox(person, call({ provider: 'fake', action: 'extend', hours: 1 }), noOrigin, deps),
    ).rejects.toMatchObject({ status: 402 })
    expect(spent).toEqual(['instabox:create', 'fake:extend'])
    expect((await machines.listTeam('team1'))[0]?.expiresAt).toBeUndefined()
  })

  test('a machine at a provider with a driver is not ordered from a conversation yet', async () => {
    const { deps, driver } = setup()

    await expect(createDriverBox(person, 'fake', deps)).rejects.toThrow('cannot be created')
    await expect(createDriverBox(automation, 'fake', deps)).rejects.toThrow('a person started')
    expect(await driver.state({ machineId: 'fake-1' })).toBe('gone')
  })
})
