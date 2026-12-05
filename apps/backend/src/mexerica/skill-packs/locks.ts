// One writer at a time per skill name (pack-writes.ts). A lock has an owner and
// a lease its owner renews, so a server that stops mid-write never holds a name
// for good.
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { installId } from './provenance'

type SkillLock = { _id: string; owner: string; until: Date }

export type Locks = {
  /** Takes every name or none; false when another owner holds one. */
  acquire: (scope: string, names: string[], owner: string, ms: number) => Promise<boolean>
  /** Extends the owner's locks; a lock another owner took after a lapse is left alone. */
  renew: (scope: string, names: string[], owner: string, ms: number) => Promise<boolean>
  /** Whether the owner still holds every one of the locks. */
  owns: (scope: string, names: string[], owner: string) => Promise<boolean>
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
  renew: async (scope, names, owner, ms) => {
    const ids = [...new Set(names.map((name) => installId(scope, name)))]
    const now = new Date()
    const { matchedCount } = await skillLocks().updateMany(
      { _id: { $in: ids }, owner, until: { $gt: now } },
      { $set: { until: new Date(now.getTime() + ms) } },
    )

    return matchedCount === ids.length
  },
  owns: async (scope, names, owner) => {
    const ids = [...new Set(names.map((name) => installId(scope, name)))]
    const held = await skillLocks().countDocuments({
      _id: { $in: ids },
      owner,
      until: { $gt: new Date() },
    })

    return held === ids.length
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
