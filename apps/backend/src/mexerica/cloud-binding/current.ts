// The team's binding as recovery reads it: which install is the team's, and whether an earlier
// one is confirmed stopped.

import { agentMachines } from '../cloud-agent/store'
import { healthyMachine } from '../cloud-stock/machines'
import { stockMachines, stockOrders } from '../cloud-stock/store'

import type { ClientSession } from 'mongodb'

export type Install = { machineId: string; generation: number }

export async function enrolledInstall({ machineId, generation }: Install, session?: ClientSession) {
  return Boolean(
    await agentMachines().findOne(
      { _id: machineId, generation, publicKey: { $exists: true }, quarantine: { $exists: false } },
      { session, projection: { _id: 1 } },
    ),
  )
}

export async function provenDestination(teamId: string, target: Install, now = new Date()) {
  const order = await stockOrders().findOne({
    teamId,
    status: 'linked',
    $or: [
      {
        'relocation.target.machineId': target.machineId,
        'relocation.target.generation': target.generation,
      },
      {
        relocation: { $exists: false },
        previous: { $exists: true },
        ...target,
      },
    ],
  })
  const install = { _id: target.machineId, generation: target.generation }

  return Boolean(
    order &&
    (await stockMachines().findOne({ ...healthyMachine(now), ...install, orderId: order._id })) &&
    (await enrolledInstall(target)),
  )
}

export async function currentBinding(teamId: string): Promise<Install | null> {
  const order = await stockOrders().findOne(
    { teamId, status: 'linked' },
    { sort: { unit: 1, createdAt: 1 } },
  )

  return order && { machineId: order.machineId, generation: order.generation }
}

/** `stopped` only on an operator's recorded proof; a closed tunnel or a suspension is not one. */
export async function fenceState(teamId: string, old: Install): Promise<'stopped' | 'unconfirmed'> {
  const order = await stockOrders().findOne(
    { teamId, status: 'linked' },
    { sort: { unit: 1, createdAt: 1 } },
  )
  const same = (install: Install) =>
    install.machineId === old.machineId && install.generation === old.generation
  const proven = order?.relocation?.isolated && same(order)

  return proven || (order?.previous && same(order.previous)) ? 'stopped' : 'unconfirmed'
}
