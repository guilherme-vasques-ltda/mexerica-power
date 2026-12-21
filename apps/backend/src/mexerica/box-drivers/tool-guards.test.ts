import { describe, expect, test } from 'bun:test'

import { accountLimit } from '../box-accounts/limit'

import { NOW, machine } from './lifecycle-fixture'
import { assertBoxCreation, assertInstaboxCreation, createDriverBox, updateBox } from './tools'
import { automation, call, noOrigin, person, rich, setup } from './tools-fixture'

import type { BoxCardRequest } from './approval'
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
    await expect(
      createDriverBox(person, 'fake', { ...deps, role: async () => 'EDITOR' }),
    ).rejects.toThrow('Only a team administrator')
    expect(await driver.state({ machineId: 'fake-1' })).toBe('gone')
  })

  test('a machine that cannot be ordered yet reaches neither the account limit nor its count', async () => {
    const { deps, spent } = setup()
    const asked: string[] = []

    await expect(
      createDriverBox(person, 'fake', {
        ...deps,
        card: async (_ctx, request) => {
          asked.push(request.action)

          return 'approved'
        },
      }),
    ).rejects.toThrow('cannot be created')
    expect(spent).toEqual([])
    expect(asked).toEqual([])
  })

  test('a yes on the card counts what it ordered on the account; within the limit or after a no, nothing more', async () => {
    const counted: unknown[] = []
    const withLimit = (within: boolean, answer: 'approved' | 'rejected'): BoxToolDeps => ({
      ...setup().deps,
      withinAccountLimit: async () => within,
      countAccountUse: async (_ctx, provider, action, spend) => {
        counted.push({ provider, action, spend })
      },
      card: async () => answer,
    })
    const spend = { accountId: 'acc1', size: 'small' }

    await assertBoxCreation(person, 'fake', withLimit(false, 'approved'), 'Dev', spend)
    await assertBoxCreation(person, 'fake', withLimit(true, 'approved'), 'Dev', spend)
    await expect(
      assertBoxCreation(person, 'fake', withLimit(false, 'rejected'), 'Dev', spend),
    ).rejects.toMatchObject({ code: 'box_not_approved' })
    expect(counted).toEqual([{ provider: 'fake', action: 'create', spend }])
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

  test('with no account at the provider, creating and extending ask on the card instead of passing', async () => {
    const { deps, machines } = setup(rich)
    const asked: BoxCardRequest[] = []
    const noAccount: BoxToolDeps = {
      ...deps,
      withinAccountLimit: accountLimit({
        accounts: async () => [],
        machines: () => machines.listTeam('team1'),
        drivers: deps.lifecycle.drivers,
        instaboxFits: async () => false,
        reserve: async () => true,
        now: () => NOW,
      }),
      card: async (_ctx, request) => {
        asked.push(request)

        return 'rejected'
      },
    }

    await machines.insert(machine())
    await expect(assertBoxCreation(person, 'fake', noAccount)).rejects.toMatchObject({
      code: 'box_not_approved',
    })
    await expect(
      updateBox(
        person,
        call({ provider: 'fake', action: 'extend', hours: 1 }),
        noOrigin,
        noAccount,
      ),
    ).rejects.toMatchObject({ code: 'box_not_approved' })
    expect(asked.map((r) => r.action)).toEqual(['create', 'extend'])
    expect((await machines.listTeam('team1'))[0]?.expiresAt).toBeUndefined()
  })

  test('the create card names the size and the account billed, and the limit gets both', async () => {
    const { deps } = setup()
    const asked: BoxCardRequest[] = []
    const seen: unknown[] = []
    const over: BoxToolDeps = {
      ...deps,
      withinAccountLimit: async (_ctx, provider, action, spend) => {
        seen.push({ provider, action, spend })

        return false
      },
      card: async (_ctx, request) => {
        asked.push(request)

        return 'approved'
      },
    }
    const sizeOf = async (vcpus?: number) => ({ vcpus: vcpus ?? 2, memMiB: 4096 })

    await assertInstaboxCreation(person, { id: 'acc', label: 'Team' }, 4, 'Dev', over, sizeOf)
    await assertInstaboxCreation(
      person,
      { id: 'acc', label: 'Team' },
      undefined,
      'Dev',
      over,
      sizeOf,
    )
    expect(asked).toEqual([
      { action: 'create', deviceId: '', box: 'Dev', account: 'Team', detail: '4 vCPU' },
      { action: 'create', deviceId: '', box: 'Dev', account: 'Team', detail: '2 vCPU' },
    ])
    expect(seen).toEqual([
      { provider: 'instabox', action: 'create', spend: { accountId: 'acc', vcpus: 4 } },
      { provider: 'instabox', action: 'create', spend: { accountId: 'acc', vcpus: 2 } },
    ])
  })

  test('within the account limit, creating asks nothing; an automation still creates nothing', async () => {
    const { deps } = setup()
    const asked: string[] = []
    const within: BoxToolDeps = {
      ...deps,
      withinAccountLimit: async () => true,
      card: async (_ctx, request) => {
        asked.push(request.action)

        return 'rejected'
      },
    }
    const sizeOf = async () => ({ vcpus: 2, memMiB: 4096 })

    await assertInstaboxCreation(person, { id: 'acc', label: 'Team' }, 2, 'Dev', within, sizeOf)
    await expect(
      assertInstaboxCreation(automation, { id: 'acc', label: 'Team' }, 2, 'Dev', within, sizeOf),
    ).rejects.toThrow('a person started')
    expect(asked).toEqual([])
  })
})
