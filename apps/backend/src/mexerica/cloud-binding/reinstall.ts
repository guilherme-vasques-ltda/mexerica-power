// A new install of a held machine: everything the previous one could sign in with stops.

import { deleteDeviceJoinTokens } from '@/lib/agent/devices/join-tokens'
import { agentDevices, revokeAgentDeviceCredential } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'

import { stockMachines, stockOrders } from '../cloud-stock/store'

import { closeStockTunnel } from './sessions'

import type { SessionDeps } from './sessions'

/**
 * The order stays on the machine and is not linked again here: a new install has none of the
 * team's data, so it takes a controlled recovery. Safe to repeat.
 */
export async function endPreviousInstall(machineId: string, sessions?: SessionDeps): Promise<void> {
  const order = await stockOrders().findOne({ machineId, status: 'linked' })

  if (!order?.deviceId) return
  const machine = await stockMachines().findOne({ _id: machineId })

  if (machine?.generation === order.generation) return
  const device = await agentDevices().findOne({
    deviceId: order.deviceId,
    'box.teamId': order.teamId,
    'box.provider': 'stock',
  })

  if (!device?.userId)
    throw new AppError(409, 'previous_install_missing', 'The previous device owner is unavailable')
  await deleteDeviceJoinTokens(order.deviceId)
  await revokeAgentDeviceCredential(device.userId, order.deviceId)
  await closeStockTunnel(device.userId, order.deviceId, 'revoke', sessions)
  const retired = await agentDevices().updateOne(
    {
      userId: device.userId,
      deviceId: order.deviceId,
      'box.teamId': order.teamId,
      'box.provider': 'stock',
    },
    {
      $set: { 'box.retiredAt': device.box?.retiredAt ?? new Date() },
      $unset: { credentialHash: '' },
    },
  )

  if (!retired.matchedCount)
    throw new AppError(409, 'previous_install_missing', 'The previous device changed meanwhile')
}
