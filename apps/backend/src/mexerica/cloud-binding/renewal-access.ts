// The technical side of a renewal decision: suspend or resume the use of the same binding. It
// never releases the machine, revokes its identity or deletes anything.

import { AppError } from '@/lib/errors'

import { cloudCheckouts } from '../cloud-checkout/store'
import { healthyMachine } from '../cloud-stock/machines'
import { purchaseIdOf } from '../cloud-stock/orders'
import { stockMachines, stockOrders } from '../cloud-stock/store'

import { closeStockTunnel } from './sessions'

import type { RenewalCommand } from '../cloud-commerce/renewal-delivery'
import type { SessionDeps } from './sessions'

/** `retain` ends the paid use and keeps everything, so here it is a suspension. */
export const isAccessAction = ({ kind }: Pick<RenewalCommand, 'kind'>) =>
  kind === 'suspend' || kind === 'resume' || kind === 'retain'

const superseded = () =>
  new AppError(409, 'action_superseded', 'This action no longer applies to this computer')

/** The binding and the intention as they are at the moment of acting. */
async function current(command: RenewalCommand, now: Date) {
  const { id, kind, revision, orderId, teamId, deviceId, machineId, generation } = command
  const order = await stockOrders().findOne({
    _id: orderId,
    teamId,
    deviceId,
    machineId,
    generation,
    status: 'linked',
    relocation: { $exists: false },
  })
  const sale = order
    ? await cloudCheckouts().findOne({
        _id: purchaseIdOf(order),
        teamId,
        phase: { $in: ['linked', 'open'] },
        reclaiming: { $exists: false },
      })
    : null
  const renewal = sale?.renewal

  if (
    !order ||
    !renewal?.pending.some(
      (action) =>
        action.id === id &&
        action.kind === kind &&
        action.revision === revision &&
        (action.orderId ?? sale?._id) === orderId,
    )
  )
    throw superseded()
  const machine = { _id: machineId, orderId, generation }

  if (!(await stockMachines().findOne(machine, { projection: { _id: 1 } }))) throw superseded()
  if (kind !== 'resume') {
    if (renewal.status !== (kind === 'retain' ? 'retained' : 'suspended')) throw superseded()

    return order
  }
  const paid = ['active', 'ending'].includes(renewal.status) && now < renewal.cycle.periodEnd

  if (!paid || renewal.review) throw superseded()
  if (!(await stockMachines().findOne({ ...healthyMachine(now), ...machine })))
    throw new AppError(409, 'machine_unavailable', 'The computer is not ready')

  return order
}

/**
 * The port for `deliverRenewalAction`: it returns only after the effect holds, and throws
 * otherwise, so the action stays pending. Repeating one already applied changes nothing.
 */
export async function applyRenewalAccess(
  command: RenewalCommand,
  now = new Date(),
  sessions?: SessionDeps,
): Promise<void> {
  if (!isAccessAction(command))
    throw new AppError(409, 'not_an_access_action', 'This action does not change access')
  const order = await current(command, now)
  const { revision } = command
  const suspend = command.kind !== 'resume'
  const binding = {
    _id: order._id,
    teamId: order.teamId,
    machineId: order.machineId,
    generation: order.generation,
    deviceId: order.deviceId,
    relocation: { $exists: false } as const,
  }
  const applied = await stockOrders().updateOne(
    {
      ...binding,
      $or: [{ 'access.revision': { $exists: false } }, { 'access.revision': { $lt: revision } }],
    },
    {
      $set: {
        'access.revision': revision,
        ...(suspend ? { 'access.suspendedAt': now } : {}),
      },
      ...(!suspend ? { $unset: { 'access.suspendedAt': '' } } : {}),
    },
  )

  if (
    !applied.matchedCount &&
    !(await stockOrders().findOne({ ...binding, 'access.revision': revision }))
  )
    throw superseded()
  if (suspend) await closeStockTunnel(order.userId, order.deviceId!, 'suspend', sessions)
}
