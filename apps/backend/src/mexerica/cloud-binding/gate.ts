// Whether a stock computer may be used now. The order and the machine are read every time, so a
// reinstall or a suspension holds on every path that asks, whatever the device row still says.

import { isActiveTeamMember } from '@/lib/agent/devices/team-membership'

import { stockMachines, stockOrders } from '../cloud-stock/store'

import type { AgentDevice } from '@/lib/agent/devices/store'

/**
 * `ended`: this install is no longer the order's, so its identity is over. `suspended`: the same
 * binding is kept and comes back. Null for an open stock computer and for any other device.
 */
export async function stockDenial(device: AgentDevice): Promise<'ended' | 'suspended' | null> {
  const { box, deviceId, userId } = device

  if (box?.provider !== 'stock') return null
  const order = await stockOrders().findOne({
    deviceId,
    userId,
    teamId: box.teamId,
    status: 'linked',
  })
  const current =
    order &&
    (await stockMachines().findOne(
      { _id: order.machineId, orderId: order._id, generation: order.generation },
      { projection: { _id: 1 } },
    ))

  // While it moves, no install is served.
  if (!order || !current || order.relocation) return 'ended'
  if (order.access?.suspendedAt) return 'suspended'

  // Whoever answers for it left the team: no new work until an authorized transfer.
  return (await isActiveTeamMember(order.userId, order.teamId)) ? null : 'suspended'
}
