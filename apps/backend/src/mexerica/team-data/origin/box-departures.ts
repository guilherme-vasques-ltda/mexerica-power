// The Boxes a deleted team had (MEP-183). Deleting a team deletes its Boxes at once, and the row
// goes even when the provider did not confirm the kill. Each Box is written here first, so the
// team's erasure 30 days later still knows which machine and which key to confirm gone.
import { boxConnection } from '@/lib/agent/devices/box-instabox-account'
import { QUICK_TIMEOUT_MS, killBoxMachine } from '@/lib/agent/devices/box-instabox-client'
import { db } from '@/lib/db'
import { logError } from '@/lib/observability'

import type { AgentDevice, AgentDeviceBox } from '@/lib/agent/devices/store'

export type BoxDeparture = {
  _id: string
  userId: string
  deviceId: string
  teamId: string
  box: AgentDeviceBox
  recordedAt: Date
}

export const boxDepartures = () => db().collection<BoxDeparture>('mexerica_box_departures')

export const departureId = (userId: string, deviceId: string) => `${userId}:${deviceId}`

/**
 * Keeps a Box's references before its row goes; false when they could not be written, and then the
 * row must stay for the erasure to find. A pod of a managed runtime is not a Box here.
 */
export async function keepBoxDeparture({ userId, deviceId, box }: AgentDevice): Promise<boolean> {
  if (!box || box.provider === 'k8s') return true
  try {
    await boxDepartures().updateOne(
      { _id: departureId(userId, deviceId) },
      { $setOnInsert: { userId, deviceId, teamId: box.teamId, box, recordedAt: new Date() } },
      { upsert: true },
    )

    return true
  } catch (error) {
    logError('mexerica.box_departure.keep_failed', error, { user_id: userId, device_id: deviceId })

    return false
  }
}

/** Kills a Box's machine from its kept references. An unreachable provider throws. */
export async function killDepartedBox(departure: BoxDeparture): Promise<boolean> {
  const conn = await boxConnection(departure.box, QUICK_TIMEOUT_MS)

  await killBoxMachine(conn, departure.box.sandboxId, departure.deviceId)

  return true
}

/** A key OpenRouter kept when its Box was already gone: its revocation is still owed. */
export type OrphanKey = {
  _id: string
  teamId: string
  userId: string
  deviceId: string
  recordedAt: Date
}

export const orphanKeys = () => db().collection<OrphanKey>('mexerica_box_orphan_keys')

/**
 * Keeps the hash of a key given to a Box that was deleted meanwhile, when its revocation was not
 * confirmed, so the team's erasure revokes it. Never throws: a write that fails is logged.
 */
export async function keepOrphanKey(
  hash: string,
  teamId: string,
  userId: string,
  deviceId: string,
) {
  await orphanKeys()
    .updateOne(
      { _id: hash },
      { $setOnInsert: { teamId, userId, deviceId, recordedAt: new Date() } },
      { upsert: true },
    )
    .catch((error: unknown) => {
      logError('mexerica.box_departure.orphan_key_failed', error, {
        user_id: userId,
        device_id: deviceId,
        openrouter_key_hash: hash,
      })
    })
}
