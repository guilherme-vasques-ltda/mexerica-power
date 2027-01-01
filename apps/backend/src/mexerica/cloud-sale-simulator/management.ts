import { resolveCloudOffer } from '../cloud-commerce/offer'
import { cloudCheckouts } from '../cloud-checkout/store'
import { paymentIdOf } from '../cloud-checkout/payment-id'
import { purchaseIdOf } from '../cloud-stock/commerce'
import { endSimulated } from './refund'
import type { UpdateOptions } from 'mongodb'

import type {
  CreditBalance,
  PlanChangePreview,
  ProviderActionResult,
} from '../cloud-checkout/ports'
import type { SimulatedCheckout } from '../cloud-checkout/store'
import type { StockQuote } from '../cloud-stock/commerce'
import type { StockOrder } from '../cloud-stock/store'
import type { SimulatorSettings } from './types'
import type { PlanSelection } from '../plans'

type ActionKind = NonNullable<SimulatedCheckout['managementActions']>[number]['kind']

const actionResult = (status: ProviderActionResult['status'], effectiveAt?: Date) => ({
  status,
  ...(effectiveAt ? { effectiveAt } : {}),
})

export function createSimulatorManagement(settings: SimulatorSettings, now: () => Date) {
  async function prior(orderId: string, key: string) {
    const record = await cloudCheckouts().findOne(
      { _id: orderId, 'simulated.managementActions.key': key },
      { projection: { simulated: 1 } },
    )

    return record?.simulated?.managementActions?.find((entry) => entry.key === key)?.result
  }

  async function saveAction(
    orderId: string,
    key: string,
    kind: ActionKind,
    result: ProviderActionResult,
    set: Record<string, unknown> = {},
    unset: Record<string, ''> = {},
    invoiceId?: string,
    options?: Pick<UpdateOptions, 'arrayFilters'>,
    credits?: number,
  ): Promise<ProviderActionResult> {
    const saved = await prior(orderId, key)

    if (saved) return saved
    const setFields = { ...set }
    const filter = {
      _id: orderId,
      'simulated.managementActions.key': { $ne: key },
      ...(invoiceId ? { 'simulated.invoices.cycle.invoiceId': invoiceId } : {}),
    }
    const outcome = await cloudCheckouts().updateOne(
      filter,
      {
        ...(Object.keys(setFields).length ? { $set: setFields } : {}),
        ...(Object.keys(unset).length ? { $unset: unset } : {}),
        $push: {
          'simulated.managementActions': { key, kind, result, ...(credits ? { credits } : {}) },
        },
      },
      options,
    )

    if (outcome.modifiedCount) return result
    const repeated = await prior(orderId, key)

    if (repeated) return repeated
    throw new Error('Simulated subscription changed during a management action')
  }

  async function latestInvoice(orderId: string) {
    const record = await cloudCheckouts().findOne({ _id: orderId })
    const simulation = record?.simulated
    const invoice = simulation?.invoices.at(-1)

    if (!record || !simulation || !invoice?.stripe)
      throw new Error('Simulated subscription not found')

    return { record, invoice }
  }

  async function previewPlanChange(
    order: StockOrder,
    selection: PlanSelection & { interval: StockQuote['interval'] },
    at: Date,
  ): Promise<PlanChangePreview> {
    const context = await settings.offerContext(order.teamId, selection)

    if (!context?.enabledRegion || !context.compatibleAI) throw new Error('offer_unavailable')
    const resolved = resolveCloudOffer(context.offer, context.market, true, selection.interval)

    if (!('quote' in resolved)) throw new Error('offer_unavailable')
    const sale = await cloudCheckouts().findOne({ _id: purchaseIdOf(order) })
    const cycle = sale?.renewal?.cycle

    if (!sale || !cycle) throw new Error('subscription_unavailable')
    if (resolved.quote.currency !== sale.quote.currency) throw new Error('offer_unavailable')
    const amountDelta = resolved.quote.amountMinor - sale.quote.amountMinor
    const direction = amountDelta > 0 ? 'up' : amountDelta < 0 ? 'down' : 'same'
    const duration = cycle.periodEnd.getTime() - cycle.periodStart.getTime()
    const remaining = Math.max(0, cycle.periodEnd.getTime() - at.getTime())
    const amountMinor =
      direction === 'up' && duration > 0 ? Math.ceil((amountDelta * remaining) / duration) : 0

    return {
      quote: resolved.quote,
      amountMinor,
      effectiveAt: direction === 'down' ? cycle.periodEnd : at,
      direction,
    }
  }

  async function changePlan(
    orderId: string,
    quote: StockQuote,
    effectiveAt: Date,
    amountMinor: number,
    key: string,
  ) {
    const previous = await prior(orderId, key)

    if (previous) return previous
    const { invoice } = await latestInvoice(orderId)
    const later = effectiveAt.getTime() > now().getTime()
    const fields = later
      ? { 'simulated.scheduledQuote': quote }
      : {
          'simulated.invoices.$[invoice].quote': quote,
          'simulated.invoices.$[invoice].stripe.quote': quote,
          'simulated.invoices.$[invoice].stripe.amountPaidMinor': quote.amountMinor,
          ...(invoice.autumn
            ? {
                'simulated.invoices.$[invoice].autumn.planId': quote.planId,
                'simulated.invoices.$[invoice].autumn.version': quote.version,
              }
            : {}),
        }
    const result = { ...actionResult('applied', effectiveAt), amountMinor }

    if (later) return saveAction(orderId, key, 'change_plan', result, fields)
    const changed = await cloudCheckouts().updateOne(
      {
        _id: orderId,
        'simulated.managementActions.key': { $ne: key },
        'simulated.invoices.cycle.invoiceId': invoice.cycle.invoiceId,
      },
      {
        $set: fields,
        $unset: { 'simulated.scheduledQuote': '' },
        $push: { 'simulated.managementActions': { key, kind: 'change_plan', result } },
      },
      { arrayFilters: [{ 'invoice.cycle.invoiceId': invoice.cycle.invoiceId }] },
    )

    if (changed.modifiedCount) return result

    return (
      (await prior(orderId, key)) ?? Promise.reject(new Error('Simulated subscription changed'))
    )
  }

  async function cancel(orderId: string, when: 'period_end' | 'now', key: string) {
    const previous = await prior(orderId, key)

    if (previous) return previous
    const record = await cloudCheckouts().findOne({ _id: orderId })

    if (when === 'now' && !record?.simulated?.invoices.at(-1)?.stripe) {
      await endSimulated(orderId)

      return actionResult('applied', now())
    }
    const { invoice } = await latestInvoice(orderId)
    const effectiveAt = when === 'now' ? now() : invoice.cycle.periodEnd
    const result = actionResult('applied', effectiveAt)
    const path = 'simulated.invoices.$[invoice].stripe'

    return saveAction(
      orderId,
      key,
      'cancel',
      result,
      when === 'now'
        ? { [`${path}.subscriptionActive`]: false }
        : { [`${path}.cancelAt`]: effectiveAt },
      {},
      invoice.cycle.invoiceId,
      { arrayFilters: [{ 'invoice.cycle.invoiceId': invoice.cycle.invoiceId }] },
    )
  }

  async function undoCancel(orderId: string, key: string) {
    const previous = await prior(orderId, key)

    if (previous) return previous
    const { invoice } = await latestInvoice(orderId)
    const result = actionResult('applied', now())

    return saveAction(
      orderId,
      key,
      'undo_cancel',
      result,
      {},
      { 'simulated.invoices.$[invoice].stripe.cancelAt': '' },
      invoice.cycle.invoiceId,
      { arrayFilters: [{ 'invoice.cycle.invoiceId': invoice.cycle.invoiceId }] },
    )
  }

  async function accessAction(orderId: string, key: string, kind: 'suspend' | 'resume') {
    const previous = await prior(orderId, key)

    if (previous) return previous

    return saveAction(orderId, key, kind, actionResult('applied', now()))
  }

  async function refundPayment(
    orderId: string,
    paymentId: string,
    amountMinor: number,
    key: string,
  ) {
    const previous = await prior(orderId, key)

    if (previous) return previous
    const record = await cloudCheckouts().findOne({ _id: orderId })
    const invoice = record?.simulated?.invoices.find(
      ({ cycle }) => paymentIdOf(cycle.invoiceId) === paymentId,
    )
    const returned = (invoice?.refundedMinor ?? 0) + amountMinor

    if (invoice?.stripe?.settlement !== 'paid' || returned > invoice.stripe.amountPaidMinor)
      return actionResult('refused')
    const path = 'simulated.invoices.$[invoice]'

    return saveAction(
      orderId,
      key,
      'refund',
      { ...actionResult('applied', now()), amountMinor },
      {
        [`${path}.refundedMinor`]: returned,
        ...(returned === invoice.stripe.amountPaidMinor
          ? { [`${path}.stripe.settlement`]: 'refunded' }
          : {}),
      },
      {},
      invoice.cycle.invoiceId,
      { arrayFilters: [{ 'invoice.cycle.invoiceId': invoice.cycle.invoiceId }] },
    )
  }

  async function creditBalance(teamId: string): Promise<CreditBalance> {
    const sales = await cloudCheckouts()
      .find({ teamId }, { projection: { 'simulated.managementActions': 1 } })
      .toArray()
    const granted = sales.flatMap(({ simulated }) => simulated?.managementActions ?? [])

    return {
      monthly: null,
      purchased: granted.reduce((total, { credits }) => total + (credits ?? 0), 0),
    }
  }

  return {
    refundPayment,
    grantCredits: (_teamId: string, orderId: string, credits: number, key: string) =>
      saveAction(
        orderId,
        key,
        'grant_credits',
        actionResult('applied', now()),
        {},
        {},
        undefined,
        undefined,
        credits,
      ),
    creditBalance,
    previewPlanChange,
    changePlan,
    cancel,
    undoCancel,
    suspend: (orderId: string, key: string) => accessAction(orderId, key, 'suspend'),
    resume: (orderId: string, key: string) => accessAction(orderId, key, 'resume'),
  }
}
