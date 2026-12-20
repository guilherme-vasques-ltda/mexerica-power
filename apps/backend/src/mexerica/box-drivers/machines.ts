// mexerica_cloud_machines: the machines a team ordered from a provider other than instabox and k8s.
// Each joins as a plain computer of the person who ordered it; this record says which machine at
// which provider it is, so its end of life can remove both.
import { db } from '@/lib/db'

import type { Collection } from 'mongodb'

export type CloudMachine = {
  _id: string
  teamId: string
  provider: string
  machineId: string
  /** The team's account with the provider; none for the server's own. */
  accountId?: string
  /** Whose computer it becomes. */
  userId: string
  createdBy: string
  /** Set once the machine joined. */
  deviceId?: string
  ephemeral: boolean
  /** When the machine and its computer are removed; none for a machine that lasts. */
  expiresAt?: Date
  createdAt: Date
}

export type CloudMachineStore = {
  insert: (machine: CloudMachine) => Promise<void>
  setDevice: (id: string, deviceId: string) => Promise<boolean>
  findByDevice: (userId: string, deviceId: string) => Promise<CloudMachine | null>
  listTeam: (teamId: string) => Promise<CloudMachine[]>
  listExpired: (now: Date, limit: number) => Promise<CloudMachine[]>
  remove: (id: string) => Promise<void>
}

export const CLOUD_MACHINES = 'mexerica_cloud_machines'

export const cloudMachines = (): Collection<CloudMachine> =>
  db().collection<CloudMachine>(CLOUD_MACHINES)

let indexed: Promise<unknown> | null = null

function ensureIndexes(): Promise<unknown> {
  indexed ??= Promise.all([
    cloudMachines().createIndex({ teamId: 1 }),
    cloudMachines().createIndex({ userId: 1, deviceId: 1 }),
    cloudMachines().createIndex({ expiresAt: 1 }),
  ]).catch((error: unknown) => {
    indexed = null
    throw error
  })

  return indexed
}

export function mongoCloudMachineStore(): CloudMachineStore {
  return {
    insert: async (machine) => {
      await ensureIndexes()
      await cloudMachines().insertOne(machine)
    },
    setDevice: async (id, deviceId) =>
      (
        await cloudMachines().updateOne(
          { _id: id, deviceId: { $exists: false } },
          { $set: { deviceId } },
        )
      ).modifiedCount > 0,
    findByDevice: (userId, deviceId) => cloudMachines().findOne({ userId, deviceId }),
    listTeam: (teamId) => cloudMachines().find({ teamId }).toArray(),
    listExpired: (now, limit) =>
      cloudMachines()
        .find({ expiresAt: { $lte: now } })
        .sort({ expiresAt: 1 })
        .limit(limit)
        .toArray(),
    remove: async (id) => {
      await cloudMachines().deleteOne({ _id: id })
    },
  }
}
