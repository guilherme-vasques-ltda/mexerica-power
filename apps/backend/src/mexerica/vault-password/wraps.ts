// Item and entry keys wrapped for the Vault key (MEP-1017), apart from the legacy items and the
// entries so an older app, which rewrites those, never drops one. A wrap names the revision it was
// read at: once its item or entry is written again, the wrap is stale until a device that holds the
// Vault key wraps it again, and one for an item or entry that is gone is dropped.
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { exclusive, items } from '@/lib/vault'
import { assertVaultHolder } from '@/mexerica/vault-approval/approval'
import { entries } from '@/mexerica/vault-entries/store'

import { passwords, recoveryWraps } from './store'

import type { RecoveryWrapDoc } from './store'

export type WrapWrite = Pick<RecoveryWrapDoc, 'target' | 'ref' | 'revision' | 'wrapped'>

/** One wrap at the revision its reader found it. */
export type WrapRef = Pick<RecoveryWrapDoc, 'target' | 'ref' | 'revision'>

type Ref = Pick<RecoveryWrapDoc, 'target' | 'ref'>

const readers = (doc: { keys: { deviceId: string }[] }) => doc.keys.map((key) => key.deviceId)

/** Each named item's and entry's current revision and readers; one that is gone has none. */
async function currentRevisions(userId: string, refs: Ref[]) {
  const names = refs.filter((one) => one.target === 'item').map((one) => one.ref)
  const ids = refs.filter((one) => one.target === 'entry').map((one) => one.ref)
  const [itemDocs, entryDocs] = await Promise.all([
    names.length
      ? items()
          .find(
            { userId, name: { $in: names } },
            { projection: { name: 1, updatedAt: 1, 'keys.deviceId': 1 } },
          )
          .toArray()
      : [],
    ids.length
      ? entries()
          .find({ userId, _id: { $in: ids } }, { projection: { revision: 1, 'keys.deviceId': 1 } })
          .toArray()
      : [],
  ])
  const found = new Map<string, { revision: string; readers: string[] }>()

  for (const doc of itemDocs)
    found.set(`item:${doc.name}`, {
      revision: doc.updatedAt.toISOString(),
      readers: readers(doc),
    })
  for (const doc of entryDocs)
    found.set(`entry:${doc._id}`, { revision: String(doc.revision), readers: readers(doc) })

  return found
}

const keyOf = (one: Ref) => `${one.target}:${one.ref}`
const atOf = (one: WrapRef) => `${keyOf(one)}@${one.revision}`

/** The wraps for the current Vault key, of items and entries still there; none without a password. */
export async function listRecoveryWraps(userId: string) {
  const password = await passwords().findOne({ userId }, { projection: { publicKey: 1 } })

  if (!password) return { publicKey: null, wraps: [] }
  const docs = await recoveryWraps().find({ userId, publicKey: password.publicKey }).toArray()
  const revisions = await currentRevisions(userId, docs)
  const gone = docs.filter((doc) => !revisions.has(keyOf(doc))).map((doc) => doc._id)

  if (gone.length) await recoveryWraps().deleteMany({ userId, _id: { $in: gone } })

  return {
    publicKey: password.publicKey,
    wraps: docs
      .filter((doc) => revisions.has(keyOf(doc)))
      .map((doc) => ({
        target: doc.target,
        ref: doc.ref,
        revision: doc.revision,
        wrapped: doc.wrapped,
        stale: revisions.get(keyOf(doc))?.revision !== doc.revision,
      })),
  }
}

/** Writes the wraps for items and entries at their current revision; the others come back stale. */
export function putRecoveryWraps(
  userId: string,
  sessionId: string | undefined,
  publicKey: string,
  wraps: WrapWrite[],
) {
  return exclusive(userId, async () => {
    await assertVaultHolder(userId, sessionId)
    const password = await passwords().findOne({ userId }, { projection: { publicKey: 1 } })

    if (password?.publicKey !== publicKey)
      throw new AppError(
        409,
        'vault_password_changed',
        'The Vault password changed on another device',
      )
    const revisions = await currentRevisions(userId, wraps)
    const fresh = wraps.filter((one) => revisions.get(keyOf(one))?.revision === one.revision)
    const now = new Date()

    if (fresh.length)
      await recoveryWraps().bulkWrite(
        fresh.map((one) => ({
          updateOne: {
            filter: { userId, target: one.target, ref: one.ref },
            update: {
              $set: { publicKey, revision: one.revision, wrapped: one.wrapped, updatedAt: now },
              $setOnInsert: { _id: randomUUID() },
            },
            upsert: true,
          },
        })),
      )

    return {
      written: fresh.length,
      stale: wraps
        .filter((one) => !fresh.includes(one))
        .map((one) => ({ target: one.target, ref: one.ref })),
    }
  })
}

/**
 * The old Vault key's wraps a new one takes over: each as its writer wrapped it again, at the
 * revision it was stored under. The others go with the old key, so one that still opens an item or
 * entry the writer does not read refuses the change; one the writer tried and the old key did not
 * open, or a stale one, which no app opens, reaches nothing and never does.
 */
export async function wrapsToKeep(
  userId: string,
  /** The devices the writer is tied to: it reads what every one of them does. */
  holders: string[],
  publicKey: string,
  given: { wraps?: WrapWrite[]; unopened?: WrapRef[] },
) {
  const stored = await recoveryWraps().find({ userId, publicKey }).toArray()
  const sent = new Map(given.wraps?.map((one) => [atOf(one), one.wrapped]))
  const unopened = new Set(given.unopened?.map(atOf))
  const kept = stored.flatMap((doc) => {
    const wrapped = sent.get(atOf(doc))

    return wrapped ? [{ _id: doc._id, wrapped }] : []
  })
  const rest = stored.filter((doc) => !sent.has(atOf(doc)) && !unopened.has(atOf(doc)))
  const current = await currentRevisions(userId, rest)
  const left = rest.some((doc) => {
    const now = current.get(keyOf(doc))

    return now?.revision === doc.revision && !holders.every((id) => now.readers.includes(id))
  })

  // 422, not 409: an older Android app has its own general words for a 409 it does not know, and
  // shows these only for another status.
  if (left)
    throw new AppError(
      422,
      'vault_password_items_left',
      'Some items in your Vault have not reached this device yet; the password was not changed',
    )

  return kept
}
