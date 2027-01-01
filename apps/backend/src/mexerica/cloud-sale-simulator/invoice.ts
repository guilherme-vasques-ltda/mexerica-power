import { randomUUID } from 'node:crypto'

import type { CheckoutRecord, SimulatedCheckout, SimulatedInvoice } from '../cloud-checkout/store'

const addPeriod = (start: Date, interval: 'month' | 'year') => {
  const end = new Date(start)

  if (interval === 'month') end.setUTCMonth(end.getUTCMonth() + 1)
  else end.setUTCFullYear(end.getUTCFullYear() + 1)

  return end
}

export function nextInvoice(
  record: CheckoutRecord,
  simulation?: SimulatedCheckout,
  now = new Date(),
  restartCycle = false,
): SimulatedInvoice {
  const previous = simulation?.invoices.at(-1)
  const periodStart = restartCycle ? now : (previous?.cycle.periodEnd ?? now)
  const interval = record.quote.interval
  const cycle = {
    subscriptionId: previous?.cycle.subscriptionId ?? `sim-sub-${record._id}`,
    invoiceId: `sim-invoice-${randomUUID()}`,
    periodStart,
    periodEnd: addPeriod(periodStart, interval),
  }

  return { cycle, payment: 'none', stripe: null, autumn: null, createdAt: now }
}
