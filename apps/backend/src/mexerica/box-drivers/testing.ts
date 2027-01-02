// In-memory doubles for the box driver seams: a provider that keeps its machines in a map, the
// driver that talks to it, and a machine record store.
import type { FakeProviderServer } from './driver-contract'
import type { CloudMachine, CloudMachineStore } from './machines'
import type { BoxDriver, CloudMachineState } from './types'

type FakeOptions = { ephemeral?: boolean; macos?: boolean; desktop?: boolean; pausable?: boolean }

type FakeMachine = { state: CloudMachineState; hostRunning: boolean }

export function fakeBoxDriver(provider: string, options: FakeOptions = {}) {
  const machines = new Map<string, FakeMachine>()
  let next = 0
  const known = (machineId: string) => {
    const machine = machines.get(machineId)

    if (!machine || machine.state === 'gone') throw new Error(`No machine ${machineId}`)

    return machine
  }
  const pausing: Pick<BoxDriver, 'pause' | 'resume'> = {
    pause: async ({ machineId }) => {
      Object.assign(known(machineId), { state: 'paused', hostRunning: false })
    },
    resume: async ({ machineId }) => {
      Object.assign(known(machineId), { state: 'running', hostRunning: true })
    },
  }
  const driver: BoxDriver = {
    provider,
    ephemeral: options.ephemeral ?? false,
    macos: options.macos ?? false,
    desktop: options.desktop ?? false,
    create: async (input) => {
      next += 1
      const machineId = `${provider}-${String(next)}`

      machines.set(machineId, { state: 'running', hostRunning: true })

      return { machineId, ...(input.accountId ? { accountId: input.accountId } : {}) }
    },
    destroy: async ({ machineId }) => {
      const machine = machines.get(machineId)

      if (machine) Object.assign(machine, { state: 'gone', hostRunning: false })

      return true
    },
    state: async ({ machineId }) => machines.get(machineId)?.state ?? 'gone',
    ...(options.pausable === false ? {} : pausing),
  }
  const server: FakeProviderServer = {
    machineState: (machineId) => machines.get(machineId)?.state,
    hostRunning: (machineId) => machines.get(machineId)?.hostRunning ?? false,
  }

  return { driver, server }
}

export function memoryCloudMachineStore(): CloudMachineStore {
  const rows = new Map<string, CloudMachine>()
  const copy = (row: CloudMachine | undefined) => (row ? { ...row } : null)
  const setWhileKept = async (id: string, fields: Partial<CloudMachine>) => {
    const row = rows.get(id)

    if (!row || row.endingAt) return false
    Object.assign(row, fields)

    return true
  }

  return {
    setMachine: (id, machineId) => setWhileKept(id, { machineId }),
    claimDelivery: async (id) => {
      const by = crypto.randomUUID()
      const taken = (rows.get(id)?.delivering?.until.getTime() ?? 0) > Date.now()
      const until = new Date(Date.now() + 120_000)

      return !taken && (await setWhileKept(id, { delivering: { by, until } })) ? by : null
    },
    holdDelivery: async (id, by) => rows.get(id)?.delivering?.by === by && !rows.get(id)?.endingAt,
    releaseDelivery: async (id) => {
      delete rows.get(id)?.delivering
    },
    markDelivered: async (id, by) =>
      rows.get(id)?.delivering?.by === by &&
      setWhileKept(id, { delivered: true, endingAt: new Date() }),
    setJoinToken: (id, joinTokenRef) => setWhileKept(id, { joinTokenRef }),
    find: async (id) => copy(rows.get(id)),
    findByWork: async (workId) => copy([...rows.values()].find((row) => row.workId === workId)),
    listWork: async () => [...rows.values()].filter((row) => row.workId).map((row) => ({ ...row })),
    insert: async (machine) => {
      if (rows.has(machine._id)) throw new Error('duplicate')
      rows.set(machine._id, { ...machine })
    },
    setDevice: async (id, userId, deviceId) => {
      const row = rows.get(id)

      if (!row || row.userId !== userId || row.deviceId || row.endingAt) return false
      row.deviceId = deviceId

      return true
    },
    markEnding: async (id, now) => {
      const row = rows.get(id)

      if (row) row.endingAt ??= now

      return copy(row)
    },
    markUnjoinedEnding: async (id, now) => {
      const row = rows.get(id)

      if (!row || row.deviceId) return false
      row.endingAt ??= now

      return true
    },
    setExpiresAt: (id, expiresAt) => setWhileKept(id, { expiresAt }),
    addTasks: async (id, sessionIds) => {
      const row = rows.get(id)

      if (row) row.tasks = [...new Set([...(row.tasks ?? []), ...sessionIds])]
    },
    setUnkept: (id, unkept) => setWhileKept(id, { unkept }),
    setNotice: (id, notice) => setWhileKept(id, { notice }),
    setSaved: (id, saved) => setWhileKept(id, { saved }),
    clearSaved: async (id) => {
      delete rows.get(id)?.saved
    },
    setCopied: (id, copiedAt) => setWhileKept(id, { copiedAt }),
    setRenewed: (id, renewedAt) => setWhileKept(id, { renewedAt }),
    clearTold: async (id) => {
      const row = rows.get(id)

      delete row?.notice
      delete row?.unkept
    },
    setSize: async (id, size) => {
      const row = rows.get(id)

      if (row) row.size = size
    },
    findByDevice: async (userId, deviceId) =>
      copy([...rows.values()].find((row) => row.userId === userId && row.deviceId === deviceId)),
    listTeam: async (teamId) => [...rows.values()].filter((row) => row.teamId === teamId),
    listDue: async (now, limit, afterId) =>
      [...rows.values()]
        .filter((row) => (!row.workId && row.expiresAt && row.expiresAt <= now) || row.endingAt)
        .filter((row) => !afterId || row._id > afterId)
        .sort((a, b) => a._id.localeCompare(b._id))
        .slice(0, limit),
    remove: async (id) => {
      rows.delete(id)
    },
  }
}
