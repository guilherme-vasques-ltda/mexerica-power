// Mexerica (MEP-1241): the switches a new Desktop starts with, noted once on the server.
import { agentDevices } from '@/lib/agent/devices/store'

import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'

type Access = { screen: boolean; apps: boolean; terminal: boolean }

/**
 * The computer keeps the switches. A person's own computer whose app announces the freer
 * switches, and on which nobody chose anything here yet, has its announced access noted so the
 * server agrees with it. A Box, a computer someone already chose for and an app from before
 * these switches (the CLI included) are left as they are.
 */
export async function adoptAnnouncedAccess(
  userId: string,
  deviceId: string,
  status: Pick<LocalRuntimeStatus, 'computerAccess' | 'computerPreferences'>,
  update: (userId: string, deviceId: string, access: Access) => Promise<unknown> = (
    owner,
    id,
    access,
  ) =>
    agentDevices().updateOne(
      { userId: owner, deviceId: id, computerAccess: { $exists: false }, box: { $exists: false } },
      { $set: { computerAccess: access, updatedAt: new Date() } },
    ),
): Promise<void> {
  const announced = status.computerAccess

  if (!status.computerPreferences || !announced) return
  const access = {
    screen: announced.screen === true,
    apps: announced.apps === true,
    terminal: announced.terminal === true,
  }

  if (!access.screen && !access.apps && !access.terminal) return
  await update(userId, deviceId, access)
}
