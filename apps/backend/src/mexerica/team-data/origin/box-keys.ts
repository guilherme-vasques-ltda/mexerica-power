// The OpenRouter keys still owed a revocation (MEP-183). A key given to a Box is owed from before
// OpenRouter is asked for it until it is on the Box's row or revoked; a key whose revocation failed
// after its Box was gone stays owed. A team's erasure waits for its team's, and a sweep revokes
// whatever is left of any team.
import { randomUUID } from 'node:crypto'

import { agentDevices } from '@/lib/agent/devices/store'
import { db } from '@/lib/db'
import { logError } from '@/lib/observability'

/** A key owed a revocation; without `hash`, one being given whose hash is not known yet. */
export type OwedKey = {
  _id: string
  teamId: string
  userId: string
  deviceId: string
  hash?: string
  recordedAt: Date
}

export const owedKeys = () => db().collection<OwedKey>('mexerica_box_orphan_keys')

/** How long a key being given may take before a sweep treats it as left behind. */
export const GIFT_GRACE_MS = 10 * 60 * 1000

const logged = (event: string, owed: Partial<OwedKey>) => (error: unknown) => {
  logError(event, error, {
    user_id: owed.userId ?? null,
    device_id: owed.deviceId ?? null,
    openrouter_key_hash: owed.hash ?? null,
  })
}

/** Opens the debt of a key about to be given. Throws when it cannot be written: then no key. */
export async function openKeyGift(teamId: string, userId: string, deviceId: string) {
  const _id = `gift:${randomUUID()}`

  await owedKeys().insertOne({ _id, teamId, userId, deviceId, recordedAt: new Date() })

  return _id
}

/** The hash of the key being given, once OpenRouter made it. */
export async function noteKeyGift(id: string, hash: string) {
  await owedKeys()
    .updateOne({ _id: id }, { $set: { hash } })
    .catch(logged('mexerica.box_keys.note_failed', { hash }))
}

/** The key is on its Box's row, or confirmed revoked: nothing is owed. */
export async function closeKeyGift(id: string) {
  await owedKeys().deleteOne({ _id: id }).catch(logged('mexerica.box_keys.close_failed', {}))
}

/** A key whose revocation failed once its Box's row was gone. Never throws: a failure is logged. */
export async function keepOrphanKey(
  hash: string,
  teamId: string,
  userId: string,
  deviceId: string,
) {
  const owed = { teamId, userId, deviceId, hash }

  await owedKeys()
    .updateOne(
      { _id: `key:${hash}` },
      { $setOnInsert: { ...owed, recordedAt: new Date() } },
      { upsert: true },
    )
    .catch(logged('mexerica.box_keys.keep_failed', owed))
}

/**
 * Revokes every owed key past the grace, whatever its team, so one owed after a team's receipt is
 * not left alive. A key a Box row carries is that Box's: the debt only goes. Returns how many went.
 */
export async function sweepOwedKeys(revoke: (hash: string) => Promise<boolean>, now = new Date()) {
  let settled = 0

  for await (const owed of owedKeys().find({
    hash: { $exists: true },
    recordedAt: { $lte: new Date(now.getTime() - GIFT_GRACE_MS) },
  })) {
    const carried = await agentDevices().countDocuments({ 'box.openRouterKeyHash': owed.hash })

    if (carried || (await revoke(owed.hash!))) {
      await owedKeys().deleteOne({ _id: owed._id, hash: owed.hash })
      settled++
    }
  }

  return settled
}
