import { AppError } from '@/lib/errors'
import { sha256Hex } from '@/mexerica/sha256-hex'

import type { AgentDevice } from '@/lib/agent/devices/store'

/** Bind an authorized tunnel to its machine, without waking it or reading the account key. */
export function instaboxBinding(device: AgentDevice, teamId: string): Promise<string> {
  const { box, userId, deviceId } = device

  if (
    box?.provider !== 'instabox' ||
    device.cloudWork ||
    box.retiredAt ||
    !userId ||
    !deviceId ||
    !teamId ||
    box.teamId !== teamId ||
    !box.sandboxId?.trim() ||
    (box.accountId !== undefined && !box.accountId.trim())
  )
    return Promise.reject(new AppError(404, 'device_not_found', 'Device is not available'))

  // An absent account means the deployment's. The transport user stays when ownership changes.
  const binding = [
    box.provider,
    teamId,
    userId,
    deviceId,
    box.createdBy ?? userId,
    box.accountId,
    box.sandboxId,
  ]

  return Promise.resolve(sha256Hex(JSON.stringify(binding)))
}
