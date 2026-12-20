import { describe, expect, test } from 'bun:test'

import { machine } from './lifecycle-fixture'
import { assertBoxCreation, createDriverBox, defaultBoxToolDeps, updateBox } from './tools'
import { automation, call, noOrigin, person, rich, setup } from './tools-fixture'

import type { BoxToolDeps } from './tools'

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

  test('a turn with no origin, one no person is watching, or another thread’s creates and changes nothing', async () => {
    const { deps, calls, running } = setup(rich)
    const unattended = [
      { userId: 'u1', teamId: 'team1', sessionId: 's1' },
      { ...person, turnHuman: undefined },
      automation,
    ]

    await running()
    for (const ctx of unattended) {
      await expect(assertBoxCreation(ctx, 'instabox', deps)).rejects.toThrow('a person started')
      for (const action of ['restore', 'snapshot', 'resize', 'extend'] as const)
        await expect(
          updateBox(ctx, call({ provider: 'fake', action, snapshotId: 'snap1' }), noOrigin, deps),
        ).rejects.toThrow('a person started')
    }
    expect(calls).toEqual([])
  })

  test('delete, restore and delete_snapshot wait for the person’s yes; a no keeps the machine', async () => {
    const { deps, machines, calls } = setup(rich)
    const asked: string[] = []
    const refusing: BoxToolDeps = {
      ...deps,
      card: async (_ctx, request) => {
        asked.push(request.action)

        return 'rejected'
      },
    }

    await machines.insert(machine())
    for (const action of ['delete', 'restore', 'delete_snapshot'] as const)
      await expect(
        updateBox(
          person,
          call({ provider: 'fake', action, snapshotId: 'snap1' }),
          noOrigin,
          refusing,
        ),
      ).rejects.toMatchObject({ code: 'box_not_approved' })
    expect(asked).toEqual(['delete', 'restore', 'delete_snapshot'])
    expect(calls.filter((c) => !c.startsWith('access:'))).toEqual([])
    expect(await machines.listTeam('team1')).toHaveLength(1)
  })

  test('no account limit applies yet, so creating and extending ask on the card instead of passing', async () => {
    const { deps, machines } = setup(rich)
    const asked: string[] = []
    const unlimited: BoxToolDeps = {
      ...deps,
      withinAccountLimit: defaultBoxToolDeps().withinAccountLimit,
      card: async (_ctx, request) => {
        asked.push(request.action)

        return 'rejected'
      },
    }

    expect(await defaultBoxToolDeps().withinAccountLimit(person, 'instabox', 'create')).toBe(false)
    await machines.insert(machine())
    await expect(assertBoxCreation(person, 'instabox', unlimited)).rejects.toMatchObject({
      code: 'box_not_approved',
    })
    await expect(
      updateBox(
        person,
        call({ provider: 'fake', action: 'extend', hours: 1 }),
        noOrigin,
        unlimited,
      ),
    ).rejects.toMatchObject({ code: 'box_not_approved' })
    expect(asked).toEqual(['create', 'extend'])
    expect((await machines.listTeam('team1'))[0]?.expiresAt).toBeUndefined()
  })
})
