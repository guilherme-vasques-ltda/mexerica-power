// A deleted team's order and sale are erased, and the machine they held stays held. Nothing is
// left to read about the customer, so giving it back needs only the operator and a checked wipe.
import { withTransaction } from '@/lib/db'

import { cloudCheckouts } from '../cloud-checkout/store'

import { renewGeneration } from './machines'
import { stockMachines, stockOrders } from './store'

import type { ClientSession } from 'mongodb'

/** Whether neither the order that holds a machine nor its sale exists any more. */
export async function orderErased(orderId: string, session?: ClientSession) {
  const only = { session, projection: { _id: 1 as const } }

  return (
    !(await stockOrders().findOne({ _id: orderId }, only)) &&
    !(await cloudCheckouts().findOne(
      { $or: [{ _id: orderId }, { 'units.orderId': orderId }] },
      only,
    ))
  )
}

/** The machine's new generation, or null when something about it changed meanwhile. */
export async function releaseErasedMachine(
  machineId: string,
  orderId: string,
  now: Date,
): Promise<number | null> {
  let released: number | null = null

  await withTransaction(async (session) => {
    released = null
    const machine = await stockMachines().findOne({ _id: machineId, orderId }, { session })

    if (!machine || !(await orderErased(orderId, session))) return
    // What the previous install signs in with stops with its generation.
    const generation = await renewGeneration(machineId, machine.generation, now, session)

    if (generation === null) return
    await stockMachines().updateOne(
      { _id: machineId, orderId, generation },
      {
        $set: { reentryRequired: true, reentryGeneration: generation },
        $unset: { orderId: '', reentryIsolation: '' },
      },
      { session },
    )
    released = generation
  })

  return released
}

export async function listErasedMachines() {
  const held = await stockMachines()
    .find({ orderId: { $exists: true } })
    .sort({ createdAt: 1 })
    .toArray()
  const machines = []

  for (const machine of held) {
    if (!(await orderErased(machine.orderId!))) continue
    machines.push({
      machineId: machine._id,
      provider: machine.provider,
      providerRef: machine.providerRef,
      region: machine.region,
      generation: machine.generation,
    })
  }

  return machines
}
