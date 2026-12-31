// A computer whose server is stopping redials at once and is back on another one within a second.
// Input that lands in between waits for it instead of hearing that the computer is offline (MEP-2656).
// One whose line dropped redials the same way; one that was turned off says so as it closes.
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { withRedis } from '@/lib/redis'

import type { LocalRuntimePresence } from '@/lib/agent/devices/local-runtime/presence'

const MOVE_MS = 8_000
/** A computer that was away for a few seconds redials half a second, 1, 2 and 5 seconds apart. */
const REDIAL_MS = 12_000
const POLL_MS = 150

const movingKey = (userId: string, deviceId: string) => `atlas:device:moving:${userId}:${deviceId}`

/** What a line that dropped, rather than being closed by either side, ends with. */
export const LINE_DROPPED = 1006

/** Said as a computer's tunnel ends and it will redial. Without Redis no other server takes it. */
export async function markMoving(userId: string, deviceId: string, dropped = false): Promise<void> {
  const ms = dropped ? REDIAL_MS : MOVE_MS

  await withRedis((redis) => redis.set(movingKey(userId, deviceId), '1', 'PX', ms))
}

/** Where the computer is now; with `wait`, once it arrives when it is changing servers. */
export async function presenceOf(
  userId: string,
  deviceId: string,
  wait = false,
  read = () => runtimePresenceStore().get(userId, deviceId),
): Promise<LocalRuntimePresence | null> {
  const found = await read()

  if (!wait) return found
  const moving = () => withRedis((redis) => redis.exists(movingKey(userId, deviceId)))
  let presence = found

  // Its agents come in the first report, right after the tunnel opens.
  while (!presence?.status && (await moving())) {
    await Bun.sleep(POLL_MS)
    presence = await read()
  }

  return presence
}

/** Whether a computer whose connection just closed is on a server again, waiting for one on its way. */
export const cameBack = async (computer?: { userId: string; deviceId: string }) =>
  Boolean(computer && (await presenceOf(computer.userId, computer.deviceId, true))?.status)
