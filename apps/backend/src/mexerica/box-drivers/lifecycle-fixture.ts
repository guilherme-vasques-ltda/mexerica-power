// A lifecycle wired to in-memory doubles that records each call in order, for the lifecycle tests.
import { boxDriverRegistry } from './registry'
import { fakeBoxDriver, memoryCloudMachineStore } from './testing'

import type { CloudMachineLifecycleDeps } from './lifecycle'
import type { CloudMachine } from './machines'
import type { BoxDriver, CloudMachineRef, HostStart } from './types'

export const NOW = new Date('2026-12-20T12:00:00Z')

type FixtureOptions = {
  destroyed?: boolean
  /** Machine ids whose destroy throws. */
  failing?: string[]
  driver?: Partial<BoxDriver>
}

export function lifecycleFixture(options: FixtureOptions = {}) {
  const fake = fakeBoxDriver('fake', { ephemeral: true })
  const calls: string[] = []
  const note = (call: string) => {
    calls.push(call)
  }
  const machines = memoryCloudMachineStore()
  const driver: BoxDriver = {
    ...fake.driver,
    destroy: async (ref: CloudMachineRef) => {
      note(`destroy:${ref.machineId}`)
      if (options.failing?.includes(ref.machineId)) throw new Error('provider down')

      return options.destroyed === false ? false : fake.driver.destroy(ref)
    },
    resume: async (ref: CloudMachineRef, host: HostStart) => {
      note(`resume:${ref.machineId}:${host.envs.NUPHOS_API_URL ?? ''}`)
    },
    ...options.driver,
  }
  const logged: string[] = []
  const deps: CloudMachineLifecycleDeps = {
    machines,
    drivers: boxDriverRegistry([driver]),
    protect: async (userId, deviceId) => {
      note(`protect:${userId}:${deviceId}`)
    },
    revokeCredential: async (userId, deviceId) => {
      note(`revoke:${userId}:${deviceId}`)

      return true
    },
    disconnect: async (userId, deviceId) => {
      note(`disconnect:${userId}:${deviceId}`)
    },
    deleteJoinTokens: async (deviceId) => {
      note(`tokens:${deviceId}`)
    },
    revokeJoinToken: async (ref) => {
      note(`token:${ref}`)
    },
    releaseKeys: async (userId, deviceId) => {
      note(`release:${userId}:${deviceId}`)
    },
    forgetDeviceShares: async (userId, deviceId) => {
      note(`forget:${userId}:${deviceId}`)
    },
    deleteDevice: async (userId, deviceId) => {
      note(`delete:${userId}:${deviceId}`)

      return true
    },
    settle: async () => {},
    hostEnv: () => ({ NUPHOS_API_URL: 'https://backend.example.test' }),
    log: (event) => {
      logged.push(event)
    },
  }

  return { deps, calls, machines, logged, driver }
}

export const machine = (overrides: Partial<CloudMachine> = {}): CloudMachine => ({
  _id: 'cm1',
  teamId: 'team1',
  provider: 'fake',
  machineId: 'm1',
  userId: 'u1',
  createdBy: 'u1',
  deviceId: 'd1',
  joinTokenRef: 'jt1',
  ephemeral: true,
  createdAt: NOW,
  ...overrides,
})

/** The computer of a machine, removed in this order. */
export const computerRemoved = (userId: string, deviceId: string) => [
  `revoke:${userId}:${deviceId}`,
  `disconnect:${userId}:${deviceId}`,
  `tokens:${deviceId}`,
  `forget:${userId}:${deviceId}`,
  `delete:${userId}:${deviceId}`,
]
