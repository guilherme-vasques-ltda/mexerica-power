// In-memory doubles for the box driver seams: a provider that keeps its machines in a map, the
// driver that talks to it, and a machine record store.
import type { FakeProviderServer } from './driver-contract'
import type { CloudMachine, CloudMachineStore } from './machines'
import type { BoxDriver, CloudMachineState } from './types'

type FakeOptions = { ephemeral?: boolean; macos?: boolean; desktop?: boolean }

export function fakeBoxDriver(provider: string, options: FakeOptions = {}) {
  const machines = new Map<string, { state: CloudMachineState; hostStarts: number }>()
  let next = 0
  const known = (machineId: string) => {
    const machine = machines.get(machineId)

    if (!machine || machine.state === 'gone') throw new Error(`No machine ${machineId}`)

    return machine
  }
  const driver: BoxDriver = {
    provider,
    ephemeral: options.ephemeral ?? false,
    macos: options.macos ?? false,
    desktop: options.desktop ?? false,
    create: async (input) => {
      next += 1
      const machineId = `${provider}-${String(next)}`

      machines.set(machineId, { state: 'running', hostStarts: 1 })

      return { machineId, ...(input.accountId ? { accountId: input.accountId } : {}) }
    },
    pause: async ({ machineId }) => {
      known(machineId).state = 'paused'
    },
    resume: async ({ machineId }) => {
      const machine = known(machineId)

      machine.state = 'running'
      machine.hostStarts++
    },
    destroy: async ({ machineId }) => {
      const machine = machines.get(machineId)

      if (machine) machine.state = 'gone'

      return true
    },
    state: async ({ machineId }) => machines.get(machineId)?.state ?? 'gone',
  }
  const server: FakeProviderServer = {
    machineState: (machineId) => machines.get(machineId)?.state,
    hostStarts: (machineId) => machines.get(machineId)?.hostStarts ?? 0,
  }

  return { driver, server }
}

export function memoryCloudMachineStore(): CloudMachineStore {
  const rows = new Map<string, CloudMachine>()

  return {
    insert: async (machine) => {
      if (rows.has(machine._id)) throw new Error('duplicate')
      rows.set(machine._id, { ...machine })
    },
    setDevice: async (id, deviceId) => {
      const row = rows.get(id)

      if (!row || row.deviceId) return false
      row.deviceId = deviceId

      return true
    },
    findByDevice: async (userId, deviceId) =>
      [...rows.values()].find((row) => row.userId === userId && row.deviceId === deviceId) ?? null,
    listTeam: async (teamId) => [...rows.values()].filter((row) => row.teamId === teamId),
    listExpired: async (now, limit) =>
      [...rows.values()]
        .flatMap((row) =>
          row.expiresAt && row.expiresAt <= now ? [{ row, at: row.expiresAt }] : [],
        )
        .sort((a, b) => a.at.getTime() - b.at.getTime())
        .map(({ row }) => row)
        .slice(0, limit),
    remove: async (id) => {
      rows.delete(id)
    },
  }
}
