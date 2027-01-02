import { createHash } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { stockAccess } from '../cloud-binding/gate'

import type { AgentDevice } from '@/lib/agent/devices/store'

const unavailable = () => new AppError(404, 'device_not_found', 'Device is not available')

function stockBox({ box, deviceId, userId, cloudWork }: AgentDevice, teamId: string) {
  if (!teamId || !userId || !deviceId || cloudWork) throw unavailable()
  if (box?.provider !== 'stock' || box.teamId !== teamId || box.retiredAt) throw unavailable()

  return box
}

/** Recheck the leased computer on every operation. A session owns no stock or billing resource. */
export async function stockBinding(
  device: AgentDevice,
  teamId: string,
  access = stockAccess,
): Promise<string> {
  const { deviceId, userId } = device
  const box = stockBox(device, teamId)
  const install = await access(device)

  if (!install || typeof install === 'string') throw unavailable()
  const { _id, machineId, generation } = install

  if (!_id || !machineId || !Number.isSafeInteger(generation) || generation < 1) throw unavailable()

  const binding = [
    box.provider,
    teamId,
    userId,
    deviceId,
    box.createdBy ?? userId,
    _id,
    machineId,
    generation,
  ]

  return createHash('sha256').update(JSON.stringify(binding)).digest('hex')
}
