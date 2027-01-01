import { describe, expect, test } from 'bun:test'

import { NOW, machine } from './lifecycle-fixture'
import { listDriverBoxes, updateBox } from './tools'
import { call, noOrigin, person, rich, setup } from './tools-fixture'

import type { UpdateBoxInput } from './tools'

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
      accounts: [],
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
    expect(calls).toEqual(['access:d1:owner', 'access:d1:owner', 'protect:u1:d1'])
  })

  for (const change of ['machine', 'access', 'snapshot']) {
    test(`restore stops if ${change} changes during approval`, async () => {
      let approved = false
      let restored = false
      const { deps, machines, calls } = setup({
        driver: {
          ...rich.driver,
          listSnapshots: async () =>
            approved && change === 'snapshot' ? [] : [{ snapshotId: 'snap1' }],
          restore: async () => {
            restored = true
          },
        },
      })

      await machines.insert(machine())
      const original = deps.access

      deps.access = async (...args) => {
        if (approved && change === 'access') throw new Error('Owner changed')

        return original(...args)
      }
      deps.card = async () => {
        approved = true
        if (change === 'machine') await machines.markEnding(machine()._id, NOW)

        return 'approved'
      }
      await expect(
        updateBox(
          person,
          call({ provider: 'fake', action: 'restore', snapshotId: 'snap1' }),
          noOrigin,
          deps,
        ),
      ).rejects.toThrow(/computer changed|Owner changed|no such snapshot/)
      expect(restored).toBe(false)
      expect(calls).not.toContain('protect:u1:d1')
    })
  }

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
