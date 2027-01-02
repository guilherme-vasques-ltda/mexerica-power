import { createHash } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { mongoCloudMachineStore } from '../box-drivers/machines'

import type { AgentDevice } from '@/lib/agent/devices/store'

/** A team's connected SDK computer cannot become a personal computer on another team. */
export async function externalBinding(
  device: AgentDevice,
  teamId: string,
  machines: Pick<ReturnType<typeof mongoCloudMachineStore>, 'find'> = mongoCloudMachineStore(),
): Promise<string> {
  const { driverMachine: link, deviceId, userId } = device
  const row = link && link.teamId === teamId ? await machines.find(link.cloudMachineId) : null

  if (
    !link ||
    device.box ||
    device.cloudWork ||
    !row?.machineId ||
    !row.accountId ||
    row.endingAt ||
    row.workId ||
    row.sandboxTask ||
    row.teamId !== teamId ||
    row.userId !== userId ||
    row.deviceId !== deviceId ||
    row.accountId !== link.accountId ||
    row.provider !== link.provider ||
    !row.expiresAt ||
    !Number.isFinite(row.expiresAt.getTime()) ||
    row.expiresAt <= new Date()
  )
    throw new AppError(404, 'device_not_found', 'Device is not available')

  return createHash('sha256')
    .update(
      JSON.stringify([
        teamId,
        userId,
        deviceId,
        row._id,
        row.provider,
        row.accountId,
        row.machineId,
      ]),
    )
    .digest('hex')
}
