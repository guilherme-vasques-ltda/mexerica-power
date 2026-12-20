import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { computerRemoved, lifecycleFixture, machine } from './lifecycle-fixture'
import { endCloudMachine, linkJoinedDevice } from './lifecycle'

describe('cloud machine end of life', () => {
  test('destroying revokes its join token, removes the machine, then the computer and the record', async () => {
    const { deps, calls, machines } = lifecycleFixture()

    await machines.insert(machine())
    await endCloudMachine(deps, machine())

    expect(calls).toEqual([
      'token:jt1',
      'protect:u1:d1',
      'destroy:m1',
      ...computerRemoved('u1', 'd1'),
    ])
    expect(await machines.listTeam('team1')).toEqual([])
  })

  test('a machine that has not joined yet still has its join token revoked', async () => {
    const { deps, calls, machines } = lifecycleFixture()
    const unjoined = machine({ deviceId: undefined })

    await machines.insert(unjoined)
    await endCloudMachine(deps, unjoined)

    expect(calls).toEqual(['token:jt1', 'destroy:m1'])
    expect(await machines.listTeam('team1')).toEqual([])
  })

  test('reads the record again, so a computer that joined after it was read is removed too', async () => {
    const { deps, calls, machines } = lifecycleFixture()
    const read = machine({ deviceId: undefined })

    await machines.insert(read)
    await machines.setDevice('cm1', 'u1', 'late')
    await endCloudMachine(deps, read)

    expect(calls).toEqual([
      'token:jt1',
      'protect:u1:late',
      'destroy:m1',
      ...computerRemoved('u1', 'late'),
    ])
  })

  test('a join that comes once the machine is ending is refused and its computer removed', async () => {
    const { deps, calls, machines } = lifecycleFixture({ destroyed: false })
    const unjoined = machine({ deviceId: undefined })

    await machines.insert(unjoined)
    await expect(endCloudMachine(deps, unjoined)).rejects.toBeInstanceOf(AppError)
    calls.length = 0

    expect(await linkJoinedDevice(deps, 'cm1', 'u1', 'late')).toBe(false)
    expect(calls).toEqual(computerRemoved('u1', 'late'))
    expect((await machines.listTeam('team1'))[0]?.deviceId).toBeUndefined()
  })

  test('a join for a record already gone is removed too; one in time is kept', async () => {
    const { deps, calls, machines } = lifecycleFixture()

    expect(await linkJoinedDevice(deps, 'none', 'u1', 'd9')).toBe(false)
    expect(calls).toEqual(computerRemoved('u1', 'd9'))
    calls.length = 0
    await machines.insert(machine({ deviceId: undefined }))
    expect(await linkJoinedDevice(deps, 'cm1', 'u1', 'd1')).toBe(true)
    expect(await linkJoinedDevice(deps, 'cm1', 'u1', 'd2')).toBe(false)
    expect(calls).toEqual(computerRemoved('u1', 'd2'))
    expect((await machines.findByDevice('u1', 'd1'))?._id).toBe('cm1')
  })

  test('a machine that may still run keeps its computer and record, marked to try again', async () => {
    for (const options of [{ destroyed: false }, { failing: ['m1'] }]) {
      const { deps, calls, machines } = lifecycleFixture(options)

      await machines.insert(machine())
      await expect(endCloudMachine(deps, machine())).rejects.toBeInstanceOf(Error)
      expect(calls).not.toContain('delete:u1:d1')
      expect((await machines.listTeam('team1'))[0]?.endingAt).toBeInstanceOf(Date)
    }
  })

  test('a computer the vault still needs is not removed and its machine is not destroyed', async () => {
    const { deps, calls, machines } = lifecycleFixture()

    deps.protect = async () => {
      throw new AppError(409, 'vault_restart_box_reader', 'kept')
    }
    await machines.insert(machine())
    await expect(endCloudMachine(deps, machine())).rejects.toBeInstanceOf(AppError)
    expect(calls).not.toContain('destroy:m1')
    expect(await machines.listTeam('team1')).toHaveLength(1)
  })

  test('a provider with no driver here is refused without touching anything', async () => {
    const { deps, calls, machines } = lifecycleFixture()

    await machines.insert(machine({ provider: 'gone' }))
    await expect(endCloudMachine(deps, machine({ provider: 'gone' }))).rejects.toBeInstanceOf(
      AppError,
    )
    expect(calls).toEqual([])
    expect((await machines.listTeam('team1'))[0]?.endingAt).toBeUndefined()
  })

  test('a record already gone ends nothing', async () => {
    const { deps, calls } = lifecycleFixture()

    await endCloudMachine(deps, machine())
    expect(calls).toEqual([])
  })
})
