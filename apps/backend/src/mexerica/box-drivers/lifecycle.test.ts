import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { endCloudMachine, resumeCloudMachine, sweepExpiredCloudMachines } from './lifecycle'
import { boxDriverRegistry } from './registry'
import { fakeBoxDriver, memoryCloudMachineStore } from './testing'

import type { CloudMachineLifecycleDeps } from './lifecycle'
import type { CloudMachine } from './machines'

const NOW = new Date('2026-12-20T12:00:00Z')

function setup(options: { destroyed?: boolean; destroyThrows?: boolean } = {}) {
  const fake = fakeBoxDriver('fake', { ephemeral: true })
  const calls: string[] = []
  const machines = memoryCloudMachineStore()
  const driver = {
    ...fake.driver,
    destroy: async (ref: { machineId: string }) => {
      calls.push(`destroy:${ref.machineId}`)
      if (options.destroyThrows) throw new Error('provider down')

      return options.destroyed === false ? false : fake.driver.destroy(ref)
    },
    resume: async (ref: { machineId: string }, host: { command: string }) => {
      calls.push(`resume:${ref.machineId}:${host.command}`)
    },
  }
  const logged: string[] = []
  const deps: CloudMachineLifecycleDeps = {
    machines,
    drivers: boxDriverRegistry([driver]),
    protect: async (userId, deviceId) => {
      calls.push(`protect:${userId}:${deviceId}`)
    },
    revokeCredential: async (userId, deviceId) => {
      calls.push(`revoke:${userId}:${deviceId}`)

      return true
    },
    disconnect: async (userId, deviceId) => {
      calls.push(`disconnect:${userId}:${deviceId}`)
    },
    deleteJoinTokens: async (deviceId) => {
      calls.push(`tokens:${deviceId}`)
    },
    forgetDeviceShares: async (userId, deviceId) => {
      calls.push(`forget:${userId}:${deviceId}`)
    },
    deleteDevice: async (userId, deviceId) => {
      calls.push(`delete:${userId}:${deviceId}`)

      return true
    },
    hostStart: () => ({ command: 'start-host', envs: {} }),
    log: (event) => {
      logged.push(event)
    },
  }

  return { deps, calls, machines, logged, fake }
}

const machine = (overrides: Partial<CloudMachine> = {}): CloudMachine => ({
  _id: 'cm1',
  teamId: 'team1',
  provider: 'fake',
  machineId: 'm1',
  userId: 'u1',
  createdBy: 'u1',
  deviceId: 'd1',
  ephemeral: true,
  createdAt: NOW,
  ...overrides,
})

describe('cloud machine end of life', () => {
  test('destroying removes the machine, then the computer, its tokens and the record', async () => {
    const { deps, calls, machines } = setup()

    await machines.insert(machine())
    await endCloudMachine(deps, machine())

    expect(calls).toEqual([
      'protect:u1:d1',
      'destroy:m1',
      'revoke:u1:d1',
      'disconnect:u1:d1',
      'tokens:d1',
      'forget:u1:d1',
      'delete:u1:d1',
    ])
    expect(await machines.findByDevice('u1', 'd1')).toBeNull()
  })

  test('a machine that never joined has only its machine and record to remove', async () => {
    const { deps, calls, machines } = setup()
    const unjoined = machine({ deviceId: undefined })

    await machines.insert(unjoined)
    await endCloudMachine(deps, unjoined)

    expect(calls).toEqual(['destroy:m1'])
    expect(await machines.listTeam('team1')).toEqual([])
  })

  test('a machine that may still run keeps its computer and record, to try again', async () => {
    for (const options of [{ destroyed: false }, { destroyThrows: true }]) {
      const { deps, calls, machines } = setup(options)

      await machines.insert(machine())
      await expect(endCloudMachine(deps, machine())).rejects.toBeInstanceOf(Error)
      expect(calls).not.toContain('delete:u1:d1')
      expect(await machines.listTeam('team1')).toHaveLength(1)
    }
  })

  test('a computer the vault still needs is not removed and its machine is not destroyed', async () => {
    const { deps, calls, machines } = setup()

    deps.protect = async () => {
      throw new AppError(409, 'vault_restart_box_reader', 'kept')
    }
    await machines.insert(machine())
    await expect(endCloudMachine(deps, machine())).rejects.toBeInstanceOf(AppError)
    expect(calls).toEqual([])
  })

  test('a provider with no driver here is refused without touching anything', async () => {
    const { deps, calls } = setup()

    await expect(endCloudMachine(deps, machine({ provider: 'gone' }))).rejects.toBeInstanceOf(
      AppError,
    )
    expect(calls).toEqual([])
  })

  test('the sweep ends each expired machine, logs one that fails and goes on', async () => {
    const { deps, machines, logged, calls } = setup()

    await machines.insert(
      machine({
        _id: 'old',
        machineId: 'old',
        deviceId: undefined,
        expiresAt: new Date(NOW.getTime() - 1),
      }),
    )
    await machines.insert(
      machine({
        _id: 'bad',
        provider: 'gone',
        deviceId: undefined,
        expiresAt: new Date(NOW.getTime() - 1),
      }),
    )
    await machines.insert(
      machine({
        _id: 'later',
        machineId: 'later',
        deviceId: undefined,
        expiresAt: new Date(NOW.getTime() + 60_000),
      }),
    )
    await machines.insert(
      machine({ _id: 'lasting', machineId: 'lasting', deviceId: undefined, ephemeral: false }),
    )

    expect(await sweepExpiredCloudMachines(deps, NOW)).toBe(1)
    expect(calls).toEqual(['destroy:old'])
    expect(logged).toEqual(['mexerica.cloud_machine.end_failed'])
    expect(
      (await machines.listTeam('team1')).map((m) => m._id).sort((a, b) => a.localeCompare(b)),
    ).toEqual(['bad', 'lasting', 'later'])
  })
})

describe('cloud machine resume', () => {
  test('starts the machine and its host again', async () => {
    const { deps, calls } = setup()

    await resumeCloudMachine(deps, machine({ expiresAt: new Date(NOW.getTime() + 1) }), NOW)
    expect(calls).toEqual(['resume:m1:start-host'])
  })

  test('an expired machine is ended instead of resumed', async () => {
    const { deps, calls, machines } = setup()
    const expired = machine({ expiresAt: NOW })

    await machines.insert(expired)
    await expect(resumeCloudMachine(deps, expired, NOW)).rejects.toMatchObject({
      code: 'box_expired',
    })
    expect(calls).toContain('destroy:m1')
    expect(calls).not.toContain('resume:m1:start-host')
    expect(await machines.listTeam('team1')).toEqual([])
  })
})
