// One writer at a time per skill name: a pack install, update or removal and
// the plain GitHub install or update on the Skills page take the same lock on
// scope and name before they check and write. A lock has an owner and a
// deadline, so a server that stops mid-write never holds a name for good.
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { installId } from './provenance'

/** Long enough for a pack's download and write; released as soon as it ends. */
export const PACK_LOCK_MS = 15 * 60 * 1000
/** The Skills page releases nothing: its lock covers its own write, then lapses. */
export const PLAIN_LOCK_MS = 5 * 60 * 1000

type SkillLock = { _id: string; owner: string; until: Date }

export type Locks = {
  /** Takes every name or none; false when another owner holds one. */
  acquire: (scope: string, names: string[], owner: string, ms: number) => Promise<boolean>
  release: (scope: string, names: string[], owner: string) => Promise<void>
}

const skillLocks = () => db().collection<SkillLock>('mexerica_skill_pack_locks')
let indexes: Promise<unknown> | undefined

const ready = () => {
  indexes ??= skillLocks()
    .createIndex({ until: 1 }, { expireAfterSeconds: 0 })
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

const isDuplicateKey = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000

export const locks: Locks = {
  acquire: async (scope, names, owner, ms) => {
    await ready()
    const now = new Date()
    const taken: string[] = []

    for (const name of names) {
      try {
        // A live lock of another owner fails the filter, and the upsert then collides on _id.
        await skillLocks().updateOne(
          { _id: installId(scope, name), $or: [{ until: { $lte: now } }, { owner }] },
          { $set: { owner, until: new Date(now.getTime() + ms) } },
          { upsert: true },
        )
        taken.push(name)
      } catch (error) {
        if (!isDuplicateKey(error)) throw error
        await locks.release(scope, taken, owner)

        return false
      }
    }

    return true
  },
  release: async (scope, names, owner) => {
    if (names.length === 0) return
    await skillLocks().deleteMany({
      _id: { $in: names.map((name) => installId(scope, name)) },
      owner,
    })
  },
}

export const skillsBusy = () =>
  new AppError(409, 'skill_pack_busy', 'These skills are being changed; try again in a few minutes')
