// mexerica_cloud_machines: the machines a team ordered from a provider other than instabox and k8s.
// Each joins as a plain computer of the person who ordered it; this record says which machine at
// which provider it is, so its end of life can remove both.
import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'

import type { Collection, Filter } from 'mongodb'

export type EndingNotice = {
  span: string
  until: Date
  /** Every Task there, the one it was said in first. */
  tasks: string[]
  /** Told because its person archived them all, which one brought back undoes. */
  done: boolean
}

export type Unkept = { at: Date; told?: string[]; last?: true }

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
  /** The project's keys: asked of its person, given by a device of theirs, or done without. */
  keys?: {
    state: 'asked' | 'given' | 'none'
    at: Date
    /** The computer's own, X25519 in base64. */
    publicKey: string
    projectId: string
    items: { id: string; name: string; updatedAt: Date }[]
    /** The device of the person's Vault that gave them. */
    by?: string
  }
  /** The package of its files as it was put to sleep at the end of `span`; worth nothing once it was
   * on again. */
  saved?: { span: string; sha256: string }
  /** When its files were last copied, or tried, with the work still going on. */
  copiedAt?: Date
  /** Since when files of its work are only there, and the Tasks named when the person was told so, the
   * one it was said in first; `last` once told that the provider's days run out. */
  unkept?: Unkept
  /** Told that it goes at `until`; holds for the sleep that came after `span`. */
  notice?: EndingNotice
  /** When a base was last turned on only to keep its disk. */
  renewedAt?: Date
  /** The rest whose risk to its files its person was told of (cloud-work/base). */
  riskTold?: Date
  /** The server taking its files, which says so again and again until it is through. */
  delivering?: { by: string; until: Date; ending?: true }
  /** The size it was ordered or resized to; unknown keeps an account's dollar cap asking. */
  size?: string
  /** A single command on a fresh sandbox. It has no join token or desktop. */
  sandboxTask?: true
  ephemeral: boolean
  /** When the machine and its computer are removed; none for a machine that lasts. */
  expiresAt?: Date
  /** Every Task seen with files on the computer of a deleted Agent (left-behind). */
  tasks?: string[]
  createdAt: Date
}

/** Whether the machine, with its disk, is going or gone. */
export const goes = (row: CloudMachine | null) =>
  !row ||
  row.endingAt !== undefined ||
  (row.delivering?.ending === true && row.delivering.until.getTime() > Date.now())

/** Waiting for its person to answer about the keys, when nothing needs the computer on. */
export const waitsForKeys = ({ keys }: CloudMachine) => keys?.state === 'asked'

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
  /**
   * One server at a time takes its files, or, with `ending`, its disk, and then no start begins; null
   * while another does, or when it is ending.
   */
  claimDelivery: (id: string, ending?: true) => Promise<string | null>
  /** False once the claim, or the machine, is no longer this server's. */
  holdDelivery: (id: string, by: string) => Promise<boolean>
  releaseDelivery: (id: string, by: string) => Promise<void>
  /** Only whoever holds the claim. It is ending from then on, so the sweep finishes what stops here. */
  markDelivered: (id: string, by: string) => Promise<boolean>
  setUnkept: (id: string, unkept: Unkept) => Promise<boolean>
  setNotice: (id: string, notice: EndingNotice) => Promise<boolean>
  setSaved: (id: string, saved: { span: string; sha256: string }) => Promise<boolean>
  clearSaved: (id: string) => Promise<void>
  setCopied: (id: string, copiedAt: Date) => Promise<boolean>
  setRenewed: (id: string, renewedAt: Date) => Promise<boolean>
  /** Nothing its person was told still holds. */
  clearTold: (id: string) => Promise<void>
  setSize: (id: string, size: string) => Promise<void>
  /** Expired or ending machines, by id, after `afterId`. The time of one with work is its sweep's to judge. */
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

/** A server that stopped is believed gone after this long without a word. */
const CLAIM_MS = 2 * 60_000

const claimOf = (by: string) => ({ by, until: new Date(Date.now() + CLAIM_MS) })

async function setWhileKept(
  id: string,
  fields: Partial<CloudMachine>,
  when: Filter<CloudMachine> = {},
): Promise<boolean> {
  const { matchedCount } = await cloudMachines().updateOne(
    { ...when, _id: id, endingAt: { $exists: false } },
    { $set: fields },
  )

  return matchedCount > 0
}

export function mongoCloudMachineStore(): CloudMachineStore {
  return {
    setMachine: (id, machineId) => setWhileKept(id, { machineId }),
    claimDelivery: async (id, ending) => {
      const by = randomUUID()
      const free = [
        { delivering: { $exists: false } },
        { 'delivering.until': { $lte: new Date() } },
      ]

      const delivering = { ...claimOf(by), ...(ending ? { ending } : {}) }

      return (await setWhileKept(id, { delivering }, { $or: free })) ? by : null
    },
    holdDelivery: (id, by) =>
      setWhileKept(id, { delivering: claimOf(by) }, { 'delivering.by': by }),
    releaseDelivery: async (id, by) => {
      await cloudMachines().updateOne(
        { _id: id, 'delivering.by': by },
        { $unset: { delivering: '' } },
      )
    },
    markDelivered: (id, by) =>
      setWhileKept(id, { delivered: true, endingAt: new Date() }, { 'delivering.by': by }),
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
    setUnkept: (id, unkept) => setWhileKept(id, { unkept }),
    setNotice: (id, notice) => setWhileKept(id, { notice }),
    setSaved: (id, saved) => setWhileKept(id, { saved }),
    clearSaved: async (id) => {
      await cloudMachines().updateOne({ _id: id }, { $unset: { saved: '' } })
    },
    setCopied: (id, copiedAt) => setWhileKept(id, { copiedAt }),
    setRenewed: (id, renewedAt) => setWhileKept(id, { renewedAt }),
    clearTold: async (id) => {
      await cloudMachines().updateOne({ _id: id }, { $unset: { notice: '', unkept: '' } })
    },
    setSize: async (id, size) => {
      await cloudMachines().updateOne({ _id: id }, { $set: { size } })
    },
    findByDevice: (userId, deviceId) => cloudMachines().findOne({ userId, deviceId }),
    listTeam: (teamId) => cloudMachines().find({ teamId }).toArray(),
    listDue: (now, limit, afterId) =>
      cloudMachines()
        .find({
          $or: [
            { expiresAt: { $lte: now }, workId: { $exists: false } },
            { endingAt: { $exists: true } },
          ],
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
