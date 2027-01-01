import { ObjectId } from 'mongodb'

import { users, teams } from '@/lib/identity/shared'

import { cloudCheckouts } from '../cloud-checkout/store'
import { purchaseIdOf } from '../cloud-stock/orders'
import { stockMachines, stockOrders } from '../cloud-stock/store'

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Resolve a panel search term to purchase ids without returning any provider references. */
export async function purchaseIdsFor(search: string): Promise<string[]> {
  const pattern = new RegExp(escapeRegExp(search), 'i')
  const id = /^[a-f\d]{24}$/i.test(search) ? new ObjectId(search) : null
  const [teamMatches, personMatches, machineMatches] = await Promise.all([
    teams()
      .find(
        {
          deletedAt: { $exists: false },
          $or: [...(id ? [{ _id: id }] : []), { name: pattern }],
        },
        { projection: { _id: 1 } },
      )
      .toArray(),
    users()
      .find(
        {
          deletedAt: { $exists: false },
          $or: [...(id ? [{ _id: id }] : []), { name: pattern }, { email: pattern }],
        },
        { projection: { _id: 1 } },
      )
      .toArray(),
    stockMachines()
      .find({ providerRef: pattern }, { projection: { _id: 1 } })
      .toArray(),
  ])
  const teamIds = teamMatches.map((team) => team._id.toHexString())
  const userIds = personMatches.map((person) => person._id.toHexString())
  const machineIds = machineMatches.map((machine) => machine._id)
  const orderFilter = [
    ...(teamIds.length ? [{ teamId: { $in: teamIds } }] : []),
    ...(userIds.length ? [{ userId: { $in: userIds } }] : []),
    ...(machineIds.length ? [{ machineId: { $in: machineIds } }] : []),
    { machineId: pattern },
    { deviceId: pattern },
    { _id: pattern },
    { purchaseId: pattern },
  ]
  // A released reservation leaves no order, so the purchase itself is searched too.
  const [orders, sales] = await Promise.all([
    stockOrders().find({ $or: orderFilter }).toArray(),
    cloudCheckouts()
      .find(
        {
          $or: [{ _id: pattern }, { teamId: { $in: teamIds } }, { machineId: { $in: machineIds } }],
        },
        { projection: { _id: 1 } },
      )
      .toArray(),
  ])

  return [...new Set([...orders.map(purchaseIdOf), ...sales.map(({ _id }) => _id)])]
}
