// The simulated provider keeps a refund it owes, and a subscription it must end, after the purchase
// is erased with its team, as a real provider would.
import {
  cloudCheckouts,
  cloudRefundRequests,
  cloudSubscriptionEndings,
} from '../cloud-checkout/store'

import type { SimulatedCheckout } from '../cloud-checkout/store'

/** What the simulated provider knows of a purchase, erased or not. */
export async function simulatedCheckout(orderId: string): Promise<SimulatedCheckout | null> {
  const record = await cloudCheckouts().findOne({ _id: orderId }, { projection: { simulated: 1 } })

  if (record) return record.simulated ?? null
  const only = { projection: { simulated: 1 as const } }
  const [refund, ending] = await Promise.all([
    cloudRefundRequests().findOne({ _id: orderId }, only),
    cloudSubscriptionEndings().findOne({ _id: orderId }, only),
  ])

  return refund?.simulated ?? ending?.simulated ?? null
}

/** Copies what each refund still needs before its team's purchases are erased. */
export async function keepSimulatedRefunds(teamId: string | RegExp) {
  const sales = await cloudCheckouts()
    .find({ teamId, simulated: { $exists: true } }, { projection: { simulated: 1 } })
    .toArray()

  for (const { _id, simulated } of sales) {
    if (!simulated) continue
    const kept = {
      $set: {
        simulated: {
          ...simulated,
          // The plan's customer is the team itself, which is being erased.
          invoices: simulated.invoices.map((invoice) => ({
            ...invoice,
            autumn: invoice.autumn && { ...invoice.autumn, customerId: '' },
          })),
        },
      },
    }

    await cloudRefundRequests().updateOne({ _id }, kept)
    await cloudSubscriptionEndings().updateOne({ _id }, kept)
  }
}

/** Ends the subscription at once, whatever its newest invoice says and wherever it is kept. */
export async function endSimulated(orderId: string) {
  const simulation = await simulatedCheckout(orderId)
  const latest = simulation?.invoices.at(-1)

  if (!simulation || !latest) throw new Error('Simulated subscription not found')
  const stripe = latest.stripe ?? {
    ...latest.cycle,
    orderId,
    customerId: simulation.session.stripeCustomerId,
    quote: latest.quote,
    amountPaidMinor: 0,
    paidAt: null,
    settlement: 'failed' as const,
  }
  const filter = { _id: orderId, 'simulated.invoices.cycle.invoiceId': latest.cycle.invoiceId }
  const update = {
    $set: {
      'simulated.invoices.$[invoice].stripe': { ...stripe, subscriptionActive: false },
      ...(latest.autumn ? { 'simulated.invoices.$[invoice].autumn.granted': false } : {}),
    },
  }
  const options = { arrayFilters: [{ 'invoice.cycle.invoiceId': latest.cycle.invoiceId }] }

  for (const store of [cloudCheckouts(), cloudRefundRequests(), cloudSubscriptionEndings()])
    await store.updateOne(filter as never, update as never, options)
}

const isRefunded = (simulation: SimulatedCheckout | null, invoiceId: string) => {
  const stripe = simulation?.invoices.find(({ cycle }) => cycle.invoiceId === invoiceId)?.stripe

  return stripe?.settlement === 'refunded' && !stripe.subscriptionActive
}

export async function refundSimulated(
  orderId: string,
  idempotencyKey: string,
  invoiceId?: string,
): Promise<'pending' | 'refunded'> {
  const simulation = await simulatedCheckout(orderId)
  const target = invoiceId
    ? simulation?.invoices.find(({ cycle }) => cycle.invoiceId === invoiceId)
    : simulation?.invoices.at(-1)

  if (!simulation || !target?.stripe) return 'pending'
  const targetId = target.cycle.invoiceId

  if (isRefunded(simulation, targetId)) return 'refunded'
  if (target.stripe.settlement !== 'paid') return 'pending'
  const filter = {
    _id: orderId,
    'simulated.refundKeys': { $ne: idempotencyKey },
    'simulated.invoices.cycle.invoiceId': targetId,
  }
  const update = {
    $set: {
      'simulated.invoices.$[invoice]': {
        ...target,
        stripe: { ...target.stripe, settlement: 'refunded' as const, subscriptionActive: false },
        autumn: target.autumn ? { ...target.autumn, granted: false } : null,
      },
      'simulated.refundStatus': 'refunded' as const,
    },
    $addToSet: { 'simulated.refundKeys': idempotencyKey },
  }
  const options = { arrayFilters: [{ 'invoice.cycle.invoiceId': targetId }] }
  const changed = await cloudCheckouts().updateOne(filter, update, options)

  if (changed.modifiedCount) return 'refunded'
  if (!(await cloudCheckouts().findOne({ _id: orderId }, { projection: { _id: 1 } })))
    await cloudRefundRequests().updateOne(filter, update, options)

  return isRefunded(await simulatedCheckout(orderId), targetId) ? 'refunded' : 'pending'
}
