// Whether a stock computer may be used now. The order and the machine are read every time, so a
// reinstall or a suspension holds on every path that asks, whatever the device row still says.

import { isActiveTeamMember } from '@/lib/agent/devices/team-membership'

import { stockMachines, stockOrders } from '../cloud-stock/store'

import type { StockOrder } from '../cloud-stock/store'
import type { AgentDevice } from '@/lib/agent/devices/store'

type Denial = 'ended' | 'suspended'
type Installation = Pick<StockOrder, '_id' | 'machineId' | 'generation'>

/**
 * `ended`: this install is no longer the order's, so its identity is over. `suspended`: the same
 * binding is kept and comes back. Null for an open stock computer and for any other device.
 */
export async function stockDenial(device: AgentDevice): Promise<Denial | null> {
  const access = await stockAccess(device)

  return typeof access === 'string' ? access : null
}

/** Return the installation we actually checked, so a session never needs a second order lookup. */
export async function stockAccess(device: AgentDevice): Promise<Denial | Installation | null> {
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
  if (order.access?.suspendedAt || order.access?.operatorSuspendedAt) return 'suspended'

  // Whoever answers for it must be in the team. When they leave, it passes to the team's owner like
  // every other cloud computer; `order.userId` stays as its address only.
  if (!(await isActiveTeamMember(box.createdBy ?? userId, order.teamId))) return 'suspended'

  return { _id: order._id, machineId: order.machineId, generation: order.generation }
}
