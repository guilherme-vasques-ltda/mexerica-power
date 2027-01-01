// The simulated provider keeps a refund it owes after the purchase is erased with its team, as a
// real provider would.
import { cloudCheckouts, cloudRefundRequests } from '../cloud-checkout/store'

import type { SimulatedCheckout } from '../cloud-checkout/store'

/** What the simulated provider knows of a purchase, erased or not. */
export async function simulatedCheckout(orderId: string): Promise<SimulatedCheckout | null> {
  const record = await cloudCheckouts().findOne({ _id: orderId }, { projection: { simulated: 1 } })

  if (record) return record.simulated ?? null
  const request = await cloudRefundRequests().findOne(
    { _id: orderId },
    { projection: { simulated: 1 } },
  )

  return request?.simulated ?? null
}

/** Copies what each refund still needs before its team's purchases are erased. */
export async function keepSimulatedRefunds(teamId: string | RegExp) {
  const sales = await cloudCheckouts()
    .find({ teamId, simulated: { $exists: true } }, { projection: { simulated: 1 } })
    .toArray()

  for (const { _id, simulated } of sales) {
    if (!simulated) continue
    await cloudRefundRequests().updateOne(
      { _id },
      {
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
      },
    )
  }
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
