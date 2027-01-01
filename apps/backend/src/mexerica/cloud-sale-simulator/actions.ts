import { randomUUID } from 'node:crypto'

import { cloudCheckouts } from '../cloud-checkout/store'

import { nextInvoice } from './invoice'

import type { SalePorts } from '../cloud-checkout/ports'
import type { CheckoutRecord } from '../cloud-checkout/store'
import type { SimulatedAction, SimulatorDelivery, SimulatorSettings } from './types'

export function createSimulatorActions(
  ports: SalePorts,
  dispatch: (record: CheckoutRecord, delivery: SimulatorDelivery) => Promise<void>,
  now: () => Date,
  settings: SimulatorSettings,
) {
  async function checkoutByToken(token: string) {
    return cloudCheckouts().findOne({ 'simulated.session.checkoutId': token })
  }

  async function act(token: string, action: SimulatedAction, delivery: SimulatorDelivery = 'once') {
    const record = await checkoutByToken(token)
    const simulation = record?.simulated
    const previous = simulation?.invoices.at(-1)

    if (!record || !simulation || !previous) throw new Error('Simulated checkout not found')
    const quote =
      action === 'renew'
        ? (simulation.scheduledQuote ?? record.quote)
        : (previous.quote ?? record.quote)

    if (action === 'refund') {
      await ports.refund(record._id, `sim-refund:${token}`)
    } else if (action === 'renew') {
      const invoice = nextInvoice(record, simulation, now())

      if (simulation.scheduledQuote) {
        invoice.quote = quote
        delete simulation.scheduledQuote
      }
      invoice.payment = 'pending'
      invoice.stripe = {
        ...invoice.cycle,
        orderId: record._id,
        customerId: simulation.session.stripeCustomerId,
        invoiceId: invoice.cycle.invoiceId,
        quote,
        amountPaidMinor: 0,
        paidAt: null,
        settlement: 'pending',
        subscriptionActive: true,
      }
      invoice.autumn = {
        ...invoice.cycle,
        customerId: record.teamId,
        planId: quote.planId,
        version: quote.version,
        periodStart: invoice.cycle.periodStart,
        periodEnd: invoice.cycle.periodEnd,
        granted: false,
      }
      simulation.invoices.push(invoice)
      simulation.state = 'open'
      const openedAt = now()

      simulation.session = {
        ...simulation.session,
        openedAt,
        expiresAt: new Date(openedAt.getTime() + settings.sessionTtlMs),
      }
      await cloudCheckouts().updateOne(
        { _id: record._id },
        { $set: { simulated: simulation, session: simulation.session } },
      )
    } else {
      const invoice = { ...previous }
      const stamp = now()
      const paidAt =
        action === 'late' ? new Date(simulation.session.expiresAt.getTime() + 1) : stamp
      const paid = ['approve', 'late', 'pause'].includes(action)

      if (action === 'refuse' || action === 'expire') {
        invoice.payment = 'none'
        invoice.stripe = null
        invoice.autumn = null
        simulation.state = 'expired'
      } else if (action === 'incomplete') {
        invoice.payment = 'unknown'
        invoice.stripe = null
        invoice.autumn = null
        simulation.state = 'complete'
      } else if (action === 'cancel') {
        const wasPaid = invoice.payment === 'paid'

        if (!wasPaid) invoice.payment = 'none'
        invoice.stripe =
          wasPaid && invoice.stripe
            ? { ...invoice.stripe, subscriptionActive: false }
            : {
                ...invoice.cycle,
                orderId: record._id,
                customerId: simulation.session.stripeCustomerId,
                quote,
                amountPaidMinor: 0,
                paidAt: null,
                settlement: 'failed',
                subscriptionActive: false,
              }
        invoice.autumn = invoice.autumn ? { ...invoice.autumn, granted: false } : null
        simulation.state = 'complete'
      } else if (paid) {
        invoice.payment = 'paid'
        invoice.stripe = {
          ...invoice.cycle,
          orderId: record._id,
          customerId: simulation.session.stripeCustomerId,
          invoiceId: invoice.cycle.invoiceId,
          quote,
          amountPaidMinor: quote.amountMinor,
          paidAt,
          settlement: 'paid',
          subscriptionActive: true,
        }
        invoice.autumn = {
          ...invoice.cycle,
          customerId: record.teamId,
          planId: quote.planId,
          version: quote.version,
          periodStart: invoice.cycle.periodStart,
          periodEnd: invoice.cycle.periodEnd,
          granted: action !== 'pause',
        }
        simulation.state = 'complete'
      }

      simulation.invoices[simulation.invoices.length - 1] = invoice
      await cloudCheckouts().updateOne({ _id: record._id }, { $set: { simulated: simulation } })
    }

    const updated = await cloudCheckouts().findOne({ _id: record._id })

    if (updated) await dispatch(updated, delivery)
  }

  return { checkoutByToken, act }
}
