// Reserving a computer and writing the command that opens its checkout, in one transaction.

import { AppError } from '@/lib/errors'

import { appendCloudHistory, ensureCloudHistoryIndexes } from '../cloud-history/store'
import { reserveMachine, unitOf } from '../cloud-stock/orders'

import { cloudCheckouts, ensureCheckoutIndexes } from './store'

export async function reserveForCheckout(
  input: Parameters<typeof reserveMachine>[0] & {
    returnTo?: 'web' | 'desktop'
    returnUrl?: string
  },
  now = new Date(),
) {
  const { teamId, attemptKey, returnTo, returnUrl } = input

  await Promise.all([ensureCheckoutIndexes(), ensureCloudHistoryIndexes()])
  if (
    await cloudCheckouts().findOne({ teamId, attemptKey, phase: { $in: ['released', 'closed'] } })
  )
    throw new AppError(409, 'order_released', 'This attempt has ended; start a new one')

  return reserveMachine(input, now, async (order, session, units) => {
    await cloudCheckouts().insertOne(
      {
        _id: order._id,
        teamId,
        attemptKey,
        machineId: order.machineId,
        generation: order.generation,
        quote: order.quote,
        ...(returnTo ? { returnTo } : {}),
        ...(returnUrl ? { returnUrl } : {}),
        units: units.map((unit) => ({
          orderId: unit._id,
          unit: unitOf(unit),
          machineId: unit.machineId,
          generation: unit.generation,
        })),
        phase: 'pending',
        checkedAt: now,
        createdAt: now,
      },
      { session },
    )
    await appendCloudHistory(
      {
        purchase: order._id,
        team: teamId,
        customerId: order.userId,
        kind: 'reserved',
        time: now,
        actor: 'customer',
        idempotencyKey: `reserved:${attemptKey}`,
      },
      session,
    )
  })
}
