import { paymentIdOf } from '../cloud-checkout/payment-id'
import { cloudCheckouts } from '../cloud-checkout/store'

import type { SalePayment, SalePaymentPage } from '../cloud-checkout/ports'
import type { SimulatedCheckout } from '../cloud-checkout/store'

const PAGE_SIZE = 20

function cursorOf(value: string | undefined): { date: Date; id: string } | null {
  if (!value) return null
  try {
    const decoded = JSON.parse(Buffer.from(value, 'base64url').toString()) as {
      date?: unknown
      id?: unknown
    }
    const date = typeof decoded.date === 'string' ? new Date(decoded.date) : null

    if (!date || Number.isNaN(date.getTime()) || typeof decoded.id !== 'string')
      throw new Error('invalid cursor')

    return { date, id: decoded.id }
  } catch {
    throw new Error('Invalid simulator payment cursor')
  }
}

function paymentsOf(simulated: SimulatedCheckout | undefined): SalePayment[] {
  return (simulated?.invoices ?? []).flatMap((invoice) => {
    const stripe = invoice.stripe

    if (!stripe) return []
    // This id leaves the server, so the provider's own number never travels in it.
    const id = paymentIdOf(stripe.invoiceId)
    const status: SalePayment['status'] =
      simulated?.refundStatus === 'pending' && invoice === simulated.invoices.at(-1)
        ? 'refund_pending'
        : stripe.settlement === 'review'
          ? 'pending'
          : stripe.settlement
    const quote = stripe.quote

    return [
      {
        id,
        date: stripe.paidAt ?? invoice.createdAt,
        description: 'Mexerica Cloud subscription payment',
        amountMinor: stripe.amountPaidMinor || quote.amountMinor,
        currency: quote.currency,
        methodKind: 'simulated',
        status,
        ...(invoice.refundedMinor ? { refundedMinor: invoice.refundedMinor } : {}),
      },
    ]
  })
}

export async function simulatorPayment(orderId: string, paymentId: string) {
  const record = await cloudCheckouts().findOne({ _id: orderId }, { projection: { simulated: 1 } })

  return paymentsOf(record?.simulated).find(({ id }) => id === paymentId) ?? null
}

export async function simulatorPayments(
  purchaseId: string,
  cursor?: string,
): Promise<SalePaymentPage> {
  const record = await cloudCheckouts().findOne(
    { _id: purchaseId },
    { projection: { simulated: 1 } },
  )
  const simulated = record?.simulated
  const after = cursorOf(cursor)
  const payments = paymentsOf(simulated)
    .sort(
      (left, right) => right.date.getTime() - left.date.getTime() || (right.id > left.id ? 1 : -1),
    )
    .filter(
      (payment) =>
        !after ||
        payment.date < after.date ||
        (payment.date.getTime() === after.date.getTime() && payment.id < after.id),
    )
  const page = payments.slice(0, PAGE_SIZE)
  const last = page.at(-1)

  return {
    payments: page,
    nextCursor:
      payments.length > PAGE_SIZE && last
        ? Buffer.from(JSON.stringify({ date: last.date.toISOString(), id: last.id })).toString(
            'base64url',
          )
        : null,
  }
}
