// A new install of a held machine: everything the previous one could sign in with stops.

import { deleteDeviceJoinTokens } from '@/lib/agent/devices/join-tokens'
import { revokeAgentDeviceCredential } from '@/lib/agent/devices/store'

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
  await deleteDeviceJoinTokens(order.deviceId)
  await revokeAgentDeviceCredential(order.userId, order.deviceId)
  await closeStockTunnel(order.userId, order.deviceId, 'revoke', sessions)
}
