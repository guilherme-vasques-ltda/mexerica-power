import type { AgentDevice } from '@/lib/agent/devices/store'

import { isDevicePresent } from '@/lib/agent/devices/presence'
import { agentDevices } from '@/lib/agent/devices/store'

export async function listPersonalComputers(userId: string) {
  const rows = await agentDevices()
    .find<Pick<AgentDevice, 'deviceId' | 'label'>>(
      {
        userId,
        box: { $exists: false },
        platform: { $in: ['darwin', 'linux', 'win32'] },
      },
      { projection: { _id: 0, deviceId: 1, label: 1 } },
    )
    .toArray()

  return Promise.all(
    rows.map(async ({ deviceId, label }) => ({
      deviceId,
      label,
      online: await isDevicePresent(userId, deviceId),
    })),
  )
}
