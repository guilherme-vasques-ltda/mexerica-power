import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { withTransaction } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import {
  cloudBillingActions,
  cloudCheckouts,
  ensureBillingActionIndexes,
} from '../cloud-checkout/store'
import { eligibleMachines } from '../cloud-stock/machines'
import { ordersInPurchase } from '../cloud-stock/orders'
import { ensureStockIndexes, stockMachines, stockOrders } from '../cloud-stock/store'
import { seatsUsed } from '../plans'

import { billingActionFingerprint } from './billing-action-state'

import type { BillingActionIntent } from './billing-action-state'
import type {
  BillingActionCommand,
  CloudBillingAction,
  CheckoutRecord,
} from '../cloud-checkout/store'
import type { ClientSession } from 'mongodb'
import type { StockOrder } from '../cloud-stock/store'

type StartInput = {
  purchaseId: string
  teamId: string
  operatorId: string
  attemptKey: string
  fingerprint: string
  intent: BillingActionIntent
  expiresAt: Date
  command: BillingActionCommand
  now: Date
}

export type StartResult =
  | { status: 'started' | 'pending' | 'done'; action: CloudBillingAction }
  | { status: 'busy' | 'changed' | 'not_found' | 'no_stock' | 'attempt_conflict' }
  | { status: 'computers_in_use'; computers: string[] }
  | { status: 'seats_in_use' }

class AbortStart extends Error {
  constructor(readonly result: StartResult) {
    super(result.status)
  }
}

export const billingActionDocumentId = (purchaseId: string, attemptKey: string) =>
  `${purchaseId}:${attemptKey}`

const outcome = (action: CloudBillingAction): StartResult => ({ status: action.status, action })

async function addUnits(
  sale: CheckoutRecord,
  orders: StockOrder[],
  targetUnits: number,
  now: Date,
  session: ClientSession,
) {
  const active = orders.filter((order) => order.status !== 'closed')
  const linked = active.filter((order) => order.status === 'linked')

  if (targetUnits < active.length) {
    const extras = linked.slice(Math.min(targetUnits, linked.length))

    throw new AbortStart({
      status: 'computers_in_use',
      computers: (extras.length ? extras : linked).flatMap((order) =>
        order.deviceId ? [order.deviceId] : [],
      ),
    })
  }
  const existingUnits = new Set(active.map((order) => order.unit ?? 1))
  let nextUnit = Math.max(0, ...existingUnits)
  const owner = active[0]

  if (!owner) throw new AbortStart({ status: 'not_found' })
  for (let count = active.length; count < targetUnits; count++) {
    nextUnit += 1
    const id = randomUUID()
    const machine = await stockMachines().findOneAndUpdate(
      eligibleMachines(now),
      { $set: { orderId: id } },
      { session, sort: { createdAt: 1 } },
    )

    if (!machine) throw new AbortStart({ status: 'no_stock' })
    await stockOrders().insertOne(
      {
        _id: id,
        purchaseId: sale._id,
        unit: nextUnit,
        teamId: sale.teamId,
        userId: owner.userId,
        quote: sale.quote,
        attemptKey: sale.attemptKey,
        machineId: machine._id,
        generation: machine.generation,
        status: 'reserved',
        createdAt: now,
      },
      { session },
    )
    active.push({
      _id: id,
      purchaseId: sale._id,
      unit: nextUnit,
      teamId: sale.teamId,
      userId: owner.userId,
      quote: sale.quote,
      attemptKey: sale.attemptKey,
      machineId: machine._id,
      generation: machine.generation,
      status: 'reserved',
      createdAt: now,
    })
  }
}

export async function startBillingAction(input: StartInput): Promise<StartResult> {
  const id = billingActionDocumentId(input.purchaseId, input.attemptKey)
  const previous = await cloudBillingActions().findOne({ _id: id })

  if (previous) {
    if (
      previous.teamId !== input.teamId ||
      previous.operatorId !== input.operatorId ||
      previous.fingerprint !== input.fingerprint ||
      previous.command.action !== input.command.action
    )
      return { status: 'attempt_conflict' }

    return outcome(previous)
  }
  await Promise.all([ensureBillingActionIndexes(), ensureStockIndexes()])
  const command: Omit<CloudBillingAction, 'priorStatus'> = {
    _id: id,
    purchaseId: input.purchaseId,
    teamId: input.teamId,
    operatorId: input.operatorId,
    attemptKey: input.attemptKey,
    idempotencyKey: `cloud:management:${randomUUID()}`,
    fingerprint: input.fingerprint,
    reason: input.intent.reason,
    command: input.command,
    status: 'pending',
    createdAt: input.now,
  }

  let result: StartResult | undefined

  try {
    await withTransaction(async (session) => {
      const sale = await cloudCheckouts().findOne(
        { _id: input.purchaseId, teamId: input.teamId, phase: 'linked' },
        { session },
      )

      if (!sale?.renewal) throw new AbortStart({ status: 'not_found' })
      if (sale.billingActionId) throw new AbortStart({ status: 'busy' })
      if (
        sale.resumeAttempt &&
        sale.resumeAttempt.status !== 'complete' &&
        sale.resumeAttempt.keepUntil > input.now
      )
        throw new AbortStart({ status: 'busy' })
      const orders = await ordersInPurchase(sale._id, session)
      let expansionDeliveryPending = false

      if (
        billingActionFingerprint(sale, orders, input.intent, input.expiresAt) !== input.fingerprint
      )
        throw new AbortStart({ status: 'changed' })
      if (input.command.action === 'change_plan') {
        const team = ObjectId.isValid(input.teamId)
          ? await teams().findOne(
              { _id: new ObjectId(input.teamId), deletedAt: { $exists: false } },
              { session, projection: { members: 1 } },
            )
          : null

        if (!team) throw new AbortStart({ status: 'not_found' })
        if (
          input.command.quote.people !== undefined &&
          input.command.quote.people < seatsUsed(team.members)
        )
          throw new AbortStart({ status: 'seats_in_use' })
        const existing = new Set(orders.map((order) => order._id))

        await addUnits(sale, orders, input.command.quote.units ?? 1, input.now, session)
        expansionDeliveryPending = (await ordersInPurchase(sale._id, session)).some(
          (order) => order.status === 'reserved' && !existing.has(order._id),
        )
      }
      const currentOrders = await ordersInPurchase(sale._id, session)
      const units = currentOrders.map((order) => ({
        orderId: order._id,
        unit: order.unit ?? 1,
        machineId: order.machineId,
        generation: order.generation,
      }))
      const locked = await cloudCheckouts().updateOne(
        { _id: sale._id, billingActionId: { $exists: false } },
        {
          $set: {
            billingActionId: id,
            units,
            ...(expansionDeliveryPending ? { expansionDeliveryPending: true } : {}),
          },
        },
        { session },
      )

      if (!locked.matchedCount) throw new AbortStart({ status: 'busy' })
      const action: CloudBillingAction = { ...command, priorStatus: sale.renewal.status }

      await cloudBillingActions().insertOne(action, { session })
      result = { status: 'started', action }
    })

    return result ?? { status: 'changed' }
  } catch (error) {
    if (error instanceof AbortStart) return error.result
    const repeated = await cloudBillingActions().findOne({ _id: id })

    if (repeated) return outcome(repeated)
    const current = await cloudCheckouts().findOne({ _id: input.purchaseId, teamId: input.teamId })

    if (
      current?.billingActionId ||
      (current?.resumeAttempt &&
        current.resumeAttempt.status !== 'complete' &&
        current.resumeAttempt.keepUntil > input.now)
    )
      return { status: 'busy' }
    throw error
  }
}
