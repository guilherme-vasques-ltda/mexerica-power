// mexerica_cloud_machines: the machines a team ordered from a provider other than instabox and k8s.
// Each joins as a plain computer of the person who ordered it; this record says which machine at
// which provider it is, so its end of life can remove both.
import { db } from '@/lib/db'

import type { Collection } from 'mongodb'

export type CloudMachine = {
  _id: string
  teamId: string
  provider: string
  /** Unset until the provider took the order. */
  machineId?: string
  /** The work it was ordered for, which has one machine at a time. */
  workId?: string
  /** The team's account with the provider; none for the server's own. */
  accountId?: string
  /** Whose computer it becomes. */
  userId: string
  createdBy: string
  /** Set once the machine joined. */
  deviceId?: string
  /** The id of the join token issued for it, never the token, so it can be revoked before it is used. */
  joinTokenRef?: string
  /** Set once its end began; from then on no computer may join through it. */
  endingAt?: Date
  /** It ends alone: its work goes on, and the computer waits for the next machine. */
  delivered?: true
  /** When its work's files could not be kept; `told` once the person knows. */
  unkept?: { at: Date; told?: true }
  /** The size it was ordered or resized to; unknown keeps an account's dollar cap asking. */
  size?: string
  ephemeral: boolean
  /** When the machine and its computer are removed; none for a machine that lasts. */
  expiresAt?: Date
  /** Every Task seen with files on the computer of a deleted Agent (left-behind). */
  tasks?: string[]
  createdAt: Date
}

export type CloudMachineStore = {
  insert: (machine: CloudMachine) => Promise<void>
  /** Keeps which machine the order became; false once its end began. */
  setMachine: (id: string, machineId: string) => Promise<boolean>
  /** Kept before the token is handed out, so an end that begins meanwhile revokes it. */
  setJoinToken: (id: string, joinTokenRef: string) => Promise<boolean>
  find: (id: string) => Promise<CloudMachine | null>
  findByWork: (workId: string) => Promise<CloudMachine | null>
  /** Every machine ordered for a piece of work. */
  listWork: () => Promise<CloudMachine[]>
  /** Links the computer that joined; false once the machine is ending, gone or already linked. */
  setDevice: (id: string, userId: string, deviceId: string) => Promise<boolean>
  /** Marks the machine ending, keeping the first time, and returns it as it is now; null when gone. */
  markEnding: (id: string, now: Date) => Promise<CloudMachine | null>
  findByDevice: (userId: string, deviceId: string) => Promise<CloudMachine | null>
  /** Marks it ending only while no computer joined through it; false otherwise. */
  markUnjoinedEnding: (id: string, now: Date) => Promise<boolean>
  listTeam: (teamId: string) => Promise<CloudMachine[]>
  /** Moves the expiry of a machine that is not ending; false when it is ending or gone. */
  setExpiresAt: (id: string, expiresAt: Date) => Promise<boolean>
  addTasks: (id: string, sessionIds: string[]) => Promise<void>
  markDelivered: (id: string) => Promise<boolean>
  setUnkept: (id: string, unkept: { at: Date; told?: true }) => Promise<boolean>
  /** It lasts again, and nothing it was told about still holds. */
  clearEnding: (id: string) => Promise<void>
  /** It lasts again. */
  clearExpiresAt: (id: string) => Promise<void>
  setSize: (id: string, size: string) => Promise<void>
  /** Expired or ending machines, by id, after `afterId`. */
  listDue: (now: Date, limit: number, afterId?: string) => Promise<CloudMachine[]>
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
    cloudMachines().createIndex({ endingAt: 1 }),
    cloudMachines().createIndex(
      { workId: 1 },
      { unique: true, partialFilterExpression: { workId: { $exists: true } } },
    ),
  ]).catch((error: unknown) => {
    indexed = null
    throw error
  })

  return indexed
}

async function setWhileKept(id: string, fields: Partial<CloudMachine>): Promise<boolean> {
  const { matchedCount } = await cloudMachines().updateOne(
    { _id: id, endingAt: { $exists: false } },
    { $set: fields },
  )

  return matchedCount > 0
}

export function mongoCloudMachineStore(): CloudMachineStore {
  return {
    setMachine: (id, machineId) => setWhileKept(id, { machineId }),
    markDelivered: (id) => setWhileKept(id, { delivered: true }),
    setUnkept: (id, unkept) => setWhileKept(id, { unkept }),
    setJoinToken: (id, joinTokenRef) => setWhileKept(id, { joinTokenRef }),
    find: (id) => cloudMachines().findOne({ _id: id }),
    findByWork: (workId) => cloudMachines().findOne({ workId }),
    listWork: () =>
      cloudMachines()
        .find({ workId: { $exists: true } })
        .toArray(),
    insert: async (machine) => {
      await ensureIndexes()
      await cloudMachines().insertOne(machine)
    },
    setDevice: async (id, userId, deviceId) =>
      (
        await cloudMachines().updateOne(
          { _id: id, userId, deviceId: { $exists: false }, endingAt: { $exists: false } },
          { $set: { deviceId } },
        )
      ).modifiedCount > 0,
    markEnding: (id, now) =>
      cloudMachines().findOneAndUpdate(
        { _id: id },
        [{ $set: { endingAt: { $ifNull: ['$endingAt', now] } } }],
        { returnDocument: 'after' },
      ),
    markUnjoinedEnding: async (id, now) =>
      (
        await cloudMachines().updateOne({ _id: id, deviceId: { $exists: false } }, [
          { $set: { endingAt: { $ifNull: ['$endingAt', now] } } },
        ])
      ).matchedCount > 0,
    setExpiresAt: (id, expiresAt) => setWhileKept(id, { expiresAt }),
    addTasks: async (id, sessionIds) => {
      await cloudMachines().updateOne({ _id: id }, { $addToSet: { tasks: { $each: sessionIds } } })
    },
    clearEnding: async (id) => {
      await cloudMachines().updateOne({ _id: id }, { $unset: { expiresAt: '', unkept: '' } })
    },
    clearExpiresAt: async (id) => {
      await cloudMachines().updateOne({ _id: id }, { $unset: { expiresAt: '' } })
    },
    setSize: async (id, size) => {
      await cloudMachines().updateOne({ _id: id }, { $set: { size } })
    },
    findByDevice: (userId, deviceId) => cloudMachines().findOne({ userId, deviceId }),
    listTeam: (teamId) => cloudMachines().find({ teamId }).toArray(),
    listDue: (now, limit, afterId) =>
      cloudMachines()
        .find({
          $or: [{ expiresAt: { $lte: now } }, { endingAt: { $exists: true } }],
          ...(afterId ? { _id: { $gt: afterId } } : {}),
        })
        .sort({ _id: 1 })
        .limit(limit)
        .toArray(),
    remove: async (id) => {
      await cloudMachines().deleteOne({ _id: id })
    },
  }
}
